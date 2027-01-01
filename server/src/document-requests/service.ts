import { createHash, randomUUID } from 'node:crypto';
import { matchesDeclaredType } from '../attachments/magic-bytes.js';
import type { ServerEvents } from '../analytics/server-events.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { readOfficeTypes } from '../business-papers/office-types.js';
import { customKindOf } from '../business-papers/custom-types.js';
import { businessPaperStorageKey } from '../business-papers/papers.js';
import type { DocumentTypeLibrary } from '../business-papers/type-library.js';
import type { Logger } from '../logger.js';
import { MakhzanRefused, MakhzanUnavailable, MAX_MAKHZAN_FILE_BYTES, type MakhzanClient } from '../makhzan/client.js';
import { isRequestEvent, TYPES_CHANGED_EVENT, type MakhzanRequest, type NewRequest } from '../makhzan/contract.js';
import type { AttachmentRecord, BusinessPaperRecord, LedgerStore } from '../repositories/ports.js';
import type { ClientTeller } from './client-news.js';
import type { OfficeTeller } from './office-news.js';
import { isOpen, REMIND_EVERY_MS, signerMarkOf, type DocumentRequestRecord, type MakhzanEventRecord, type RequestFileRecord, type RequestItem, type RequestReading } from './records.js';
import { silentFor } from '../reviewers.js';

/**
 * MUT-2398 (ADR-774): what MTB3A does with a request made through Makhzan, whoever asks: a route, the webhook's sweep or
 * a retry. Every step can be run twice. Logs carry our ids and codes only.
 */
export interface DocumentRequestDeps {
  /** Beneath every guard: the routes check the grant and the office first. */
  store: LedgerStore;
  client: MakhzanClient;
  library: DocumentTypeLibrary;
  storage: AttachmentStorage | null;
  logger: Logger;
  now: () => Date;
  /** MUT-1850: `doc_request_sent` and `_completed`, which only the server sees. */
  events?: ServerEvents;
  /** MUT-2687 (CLIENT_ANSWERS): tells the client's owners in MTB3A. Null: only Makhzan's email reaches them. */
  tellClient?: ClientTeller | null;
  /** MUT-2696: tells the person who asked that it is answered. */
  tellOffice?: OfficeTeller | null;
}

/** What a request belongs to in MTB3A, as Makhzan keeps it. */
export const REQUEST_REF_TYPE = 'document_request';
/** Opening a request reads Makhzan again when what we hold is older than this. */
export const FRESH_FOR_MS = 60_000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Longer than a fetch with its time limits, so no two sweeps work on one row. */
export const LEASE_MS = 5 * MINUTE;
/** As long as Makhzan itself keeps trying a webhook. */
export const GIVE_UP_MS = 72 * HOUR;
const RETRY_MINUTES = [1, 5, 15, 60] as const;
/** MUT-1850: whose requests are counted, as Makhzan's own events name theirs. */
const COUNTED = { source_app: 'mtb3a' } as const;
const nextTry = (tries: number, at: Date) => new Date(at.getTime() + RETRY_MINUTES[Math.min(tries, RETRY_MINUTES.length) - 1]! * MINUTE);

/** The same person and Idempotency-Key give the same request, so a retry after a lost answer finds the first one. */
export function requestIdFrom(userId: string, key: string): string {
  const hex = createHash('sha256').update(`document_request\n${userId}\n${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
/** The key a change goes to Makhzan under: this person's own, never one another could send. */
export const changeKeyFrom = (userId: string, action: string, key: string): string => createHash('sha256').update(`${action}\n${userId}\n${key}`).digest('hex');

export const requestedDocumentStorageKey = (organizationId: string, fileId: string): string => `org/${organizationId}/document-requests/${fileId}`;

/** Makhzan's types, as business papers file them. A document asked for by name only has no place there. */
const PAPER_KIND_OF: Readonly<Record<string, string>> = { id_card: 'owner_id', company_registration: 'incorporation_certificate', bank_confirmation: 'bank_account_approval' };
export function paperKindOf(officeId: string, item: Pick<RequestItem, 'kind' | 'documentType' | 'typeId'>): string | null {
  if (item.kind !== 'UPLOAD') return null;
  if (item.documentType === 'custom') return item.typeId ? customKindOf(officeId, item.typeId) : null;
  return PAPER_KIND_OF[item.documentType] ?? null;
}

const EXTENSION: Readonly<Record<string, string>> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

export function readingOf(r: MakhzanRequest): RequestReading {
  const signer = r.items.some((i) => i.kind === 'SIGN') ? r.recipient : null;
  return {
    makhzanId: r.id,
    status: r.status,
    version: r.version ?? 0,
    dueOn: r.dueOn ?? null,
    mailFailed: Boolean(r.mailFailedAt),
    snapshot: {
      items: r.items.map((i) => ({
        id: i.id,
        kind: i.kind,
        documentType: i.documentType,
        name: i.name ?? null,
        typeId: i.typeId ?? null,
        status: i.status,
        // A signed document is sealed once and carries no count.
        submission: i.submission ?? (i.status === 'SIGNED' ? 1 : 0),
        rejectReason: i.rejectReason ?? null,
        problem: i.problem ?? null,
        receivedAt: i.receivedAt ?? null,
        ...(i.checking ? { checking: true as const } : {}),
      })),
      sentAt: r.sentAt ?? null,
      remindedAt: r.remindedAt ?? null,
      linkExpiresAt: r.linkExpiresAt ?? null,
      mailWaiting: r.mailWaiting ?? false,
      declineReason: r.declineReason ?? null,
      declineNote: r.declineNote ?? null,
      signerName: signer?.name ?? null,
      signerMark: signer?.email ? signerMarkOf(r.id, signer.email) : null,
      told: null,
      appRemindedAt: null,
      officeTold: null,
    },
  };
}

/** Why something failed, in a word that names nobody. */
const reasonOf = (err: unknown): string => (err instanceof MakhzanUnavailable ? err.reason : err instanceof MakhzanRefused ? err.code : err instanceof Error ? err.name : 'error');
const isGone = (err: unknown) => err instanceof MakhzanRefused && err.status === 404;

export interface SweepSummary {
  events: number;
  files: number;
  retried: number;
  failed: number;
}

export class DocumentRequests {
  constructor(readonly deps: DocumentRequestDeps) {}

  get #rows() {
    return this.deps.store.documentRequests;
  }

  /** Our row first, then Makhzan with its id as the key: whatever is lost on the way, the same call again makes no second request. */
  async send(input: { id: string; organizationId: string; officeId: string; userId: string; request: Omit<NewRequest, 'ref'> }): Promise<{ kind: 'sent'; request: DocumentRequestRecord } | { kind: 'conflict' }> {
    const { id, organizationId, officeId, request } = input;
    const row = await this.#rows.start({ id, organizationId, askingOrganizationId: officeId, byEmail: request.recipient.email !== undefined, dueOn: request.dueOn ?? null, createdByUserId: input.userId, createdAt: this.deps.now() });
    if (!row) return { kind: 'conflict' };
    if (row.makhzanId) return { kind: 'sent', request: row };
    try {
      const made = await this.deps.client.createRequest(officeId, { ...request, ref: { entityType: REQUEST_REF_TYPE, entityId: id } }, id);
      return { kind: 'sent', request: await this.keep(row, made) };
    } catch (err) {
      // Refused: nothing was made. An idempotency code is about another call with this key, whose row this is.
      if (err instanceof MakhzanRefused && !err.code.startsWith('IDEMPOTENCY_')) await this.#rows.abandon(organizationId, id);
      throw err;
    }
  }

  /** Keeps what Makhzan answered; when something newer is already kept, that is the answer. */
  async keep(row: DocumentRequestRecord, read: MakhzanRequest): Promise<DocumentRequestRecord> {
    const kept = await this.#apply(row.id, row.askingOrganizationId, read);
    return kept ?? (await this.#rows.get(row.organizationId, row.askingOrganizationId, row.id)) ?? row;
  }

  /** Every reading is kept here, so what changed is counted, and told to the client, once. */
  async #apply(id: string, askingOrganizationId: string, read: MakhzanRequest): Promise<DocumentRequestRecord | null> {
    const kept = await this.#rows.applyReading({ id, askingOrganizationId, reading: readingOf(read), at: this.deps.now() });
    if (!kept) return null;
    const { request, was, news, officeNews } = kept;
    // MUT-2688: a request with a document to sign is counted as a signature, and only as one.
    const signature = request.snapshot.items.some((i) => i.kind === 'SIGN');
    silentFor(askingOrganizationId, () => {
      if (was === 'SENDING') this.deps.events?.emit(signature ? 'signature_request_sent' : 'doc_request_sent', { ...COUNTED });
      if (request.status === 'COMPLETED' && was !== 'COMPLETED') this.deps.events?.emit(signature ? 'signature_request_signed' : 'doc_request_completed', { ...COUNTED });
      if (signature && request.status === 'DECLINED' && was !== 'DECLINED') this.deps.events?.emit('signature_request_declined', { ...COUNTED });
    });
    if (news) await this.deps.tellClient?.tell(request, news);
    if (officeNews) await this.deps.tellOffice?.tell(request, officeNews);
    return request;
  }

  /**
   * MUT-2687: a client asked without an email is reminded in MTB3A, where an owner has it on a phone. Null: nobody can be
   * reached there. `again`: reminded in the last 24 hours.
   */
  async remindInApp(row: DocumentRequestRecord): Promise<{ kind: 'reminded'; request: DocumentRequestRecord } | { kind: 'again'; retryAfterSeconds: number } | null> {
    const { tellClient, now } = this.deps;
    if (!tellClient || !(await tellClient.reaches(row.organizationId, row.askingOrganizationId))) return null;
    const at = now();
    const request = await this.#rows.remindInApp({ organizationId: row.organizationId, askingOrganizationId: row.askingOrganizationId, id: row.id, at });
    if (request) {
      await tellClient.tell(request, 'REMINDED');
      return { kind: 'reminded', request };
    }
    const last = (await this.#rows.get(row.organizationId, row.askingOrganizationId, row.id))?.snapshot.appRemindedAt;
    return { kind: 'again', retryAfterSeconds: last ? Math.max(1, Math.ceil((Date.parse(last) + REMIND_EVERY_MS - at.getTime()) / 1000)) : 60 };
  }

  async reread(row: DocumentRequestRecord): Promise<DocumentRequestRecord> {
    return row.makhzanId ? this.keep(row, await this.deps.client.getRequest(row.askingOrganizationId, row.makhzanId)) : row;
  }

  /** Catching up on a webhook that never came: an open request read over a minute ago is read again. `latest`: read now, whatever its age. `fresh` false: Makhzan didn't answer, and this is what we last knew. */
  async opened(row: DocumentRequestRecord, { latest = false }: { latest?: boolean } = {}): Promise<{ request: DocumentRequestRecord; fresh: boolean }> {
    if (!isOpen(row.status) || (!latest && row.readAt && this.deps.now().getTime() - row.readAt.getTime() < FRESH_FOR_MS)) return { request: row, fresh: true };
    try {
      return { request: await this.reread(row), fresh: true };
    } catch (err) {
      this.deps.logger.warn({ event: 'document_request_not_read', documentRequestId: row.id, reason: reasonOf(err) }, 'document request: Makhzan did not answer');
      return { request: row, fresh: false };
    }
  }

  /**
   * A copy of a received document becomes the client's paper of that kind, while the paper there is still the one the
   * accountant saw. A paper owns its file, so the object is copied; when nothing is saved the copy goes.
   */
  async addToPapers(input: { file: RequestFileRecord; attachment: AttachmentRecord; kind: string; expectedPaperId: string | null; userId: string | null; requestId: string | null }): Promise<{ kind: 'added'; paper: BusinessPaperRecord; replaced: boolean } | { kind: 'changed' }> {
    const { file, attachment, kind } = input;
    const storage = this.#storage();
    const copyId = randomUUID();
    const storageKey = businessPaperStorageKey(file.organizationId, copyId);
    let saved = false;
    try {
      await storage.copy(attachment.storageKey, storageKey);
      const object = await storage.head(storageKey);
      const result = await this.#rows.addToPapers({
        paperId: randomUUID(),
        organizationId: file.organizationId,
        kind,
        expectedPaperId: input.expectedPaperId,
        requestFileId: file.id,
        file: { id: copyId, filename: `${kind}.${EXTENSION[attachment.mimeType] ?? 'pdf'}`, mimeType: attachment.mimeType, sizeBytes: attachment.sizeBytes, storageKey, generation: object?.generation ?? null },
        userId: input.userId,
        requestId: input.requestId,
        at: this.deps.now(),
      });
      saved = result.kind === 'added';
      return result;
    } finally {
      if (!saved) await storage.remove(storageKey).catch(() => this.deps.logger.warn({ event: 'document_request_copy_left', documentRequestFileId: file.id }, 'document request: an unused copy was not removed'));
    }
  }

  #storage(): AttachmentStorage {
    if (!this.deps.storage) throw new Error('attachments are not configured');
    return this.deps.storage;
  }

  // ---- The sweep: webhooks taken, files to fetch ----

  /** Works what is due until nothing is, the time is up, or Makhzan stops answering (the rest waits for the next run). */
  async sweep(until: Date): Promise<SweepSummary> {
    const { now, logger } = this.deps;
    const summary: SweepSummary = { events: 0, files: 0, retried: 0, failed: 0 };
    while (now() < until) {
      const event = await this.#rows.claimEvent(now(), LEASE_MS);
      if (!event) break;
      try {
        await this.#work(event);
        await this.#rows.settleEvent({ id: event.id, tries: event.tries, result: { doneAt: now() } });
        summary.events += 1;
      } catch (err) {
        const at = now();
        const over = at.getTime() - event.receivedAt.getTime() > GIVE_UP_MS;
        await this.#rows.settleEvent({ id: event.id, tries: event.tries, result: over ? { doneAt: at } : { retryAt: nextTry(event.tries, at) } });
        summary[over ? 'failed' : 'retried'] += 1;
        logger[over ? 'error' : 'warn']({ event: over ? 'makhzan_event_given_up' : 'makhzan_event_retry', eventId: event.id, type: event.type, tries: event.tries, reason: reasonOf(err) }, 'makhzan event not worked');
        if (err instanceof MakhzanUnavailable) break;
      }
    }
    while (this.deps.storage && now() < until) {
      const claimed = await this.#rows.claimFile(now(), LEASE_MS);
      if (!claimed) break;
      const { file, request } = claimed;
      const settle = (result: { retryAt: Date } | { state: 'GONE' | 'FAILED' }) => this.#rows.settleFile({ id: file.id, tries: file.tries, result });
      try {
        const outcome = await this.#fetch(file, request);
        if (outcome === 'stored') summary.files += 1;
        else {
          await settle(outcome === 'refused' ? { state: 'FAILED' } : { retryAt: nextTry(file.tries, now()) });
          summary[outcome === 'refused' ? 'failed' : 'retried'] += 1;
          if (outcome === 'refused') logger.error({ event: 'document_request_file_refused', documentRequestFileId: file.id }, 'document request: a file that is not what it says, or too large');
        }
      } catch (err) {
        const at = now();
        const over = at.getTime() - file.createdAt.getTime() > GIVE_UP_MS;
        await settle(over ? { state: 'FAILED' } : { retryAt: nextTry(file.tries, at) });
        summary[over ? 'failed' : 'retried'] += 1;
        logger[over ? 'error' : 'warn']({ event: over ? 'document_request_file_given_up' : 'document_request_file_retry', documentRequestFileId: file.id, tries: file.tries, reason: reasonOf(err) }, 'document request: file not fetched');
        if (err instanceof MakhzanUnavailable && err.reason !== 'too_large') break;
      }
    }
    await this.#tidy(now());
    return summary;
  }

  async #work(event: MakhzanEventRecord): Promise<void> {
    const officeId = event.askingOrganizationId;
    if (event.type === TYPES_CHANGED_EVENT) {
      await readOfficeTypes({ store: this.deps.store, library: this.deps.library, now: this.deps.now }, officeId);
      return;
    }
    if (!isRequestEvent(event.type) || !event.makhzanRequestId) return;
    const row = await this.#rows.findByMakhzanId(officeId, event.makhzanRequestId);
    // Late or out of order: we already read past it.
    if (row && event.version !== null && event.version <= row.version) return;
    let read: MakhzanRequest;
    try {
      read = await this.deps.client.getRequest(officeId, event.makhzanRequestId);
    } catch (err) {
      // Erased at Makhzan, or never this office's.
      if (isGone(err)) return;
      throw err;
    }
    // A create whose answer we never got: Makhzan kept our id.
    const id = row?.id ?? (read.ref.entityType === REQUEST_REF_TYPE ? read.ref.entityId : undefined);
    if (id && UUID.test(id)) await this.#apply(id, officeId, read);
  }

  async #fetch(file: RequestFileRecord, request: DocumentRequestRecord): Promise<'stored' | 'refused' | 'again'> {
    let got;
    try {
      got = await this.deps.client.file(request.askingOrganizationId, request.makhzanId!, file.itemId);
    } catch (err) {
      if (err instanceof MakhzanUnavailable && err.reason === 'too_large') return 'refused';
      // Sent back or replaced meanwhile: the new reading says which file is wanted now, and lets this one go.
      if (!isGone(err)) throw err;
      await this.reread(request);
      return 'again';
    }
    if (got.submission !== null && got.submission !== file.submission) {
      await this.reread(request);
      return 'again';
    }
    if (!(got.mimeType in EXTENSION) || got.bytes.byteLength === 0 || got.bytes.byteLength > MAX_MAKHZAN_FILE_BYTES || !matchesDeclaredType(got.bytes, got.mimeType)) return 'refused';
    const storage = this.#storage();
    // One key per document and sending: a take cut off after this line is written over by the next.
    const storageKey = requestedDocumentStorageKey(file.organizationId, file.id);
    await storage.write(storageKey, got.bytes, got.mimeType);
    const object = await storage.head(storageKey);
    const stored = await this.#rows.storeFile({ id: file.id, tries: file.tries, filename: `document.${EXTENSION[got.mimeType]}`, mimeType: got.mimeType, sizeBytes: got.bytes.byteLength, storageKey, generation: object?.generation ?? null, at: this.deps.now() });
    if (stored) return 'stored';
    // Sent back, or the client gone, while it was on its way.
    const still = (await this.#rows.filesOf(file.organizationId, file.requestId)).find((f) => f.file.id === file.id);
    if (still?.file.state !== 'STORED') await storage.remove(storageKey);
    return 'again';
  }

  async #tidy(at: Date): Promise<void> {
    await this.#rows.pruneEvents(new Date(at.getTime() - 30 * DAY));
    await this.#rows.dropUnsent(new Date(at.getTime() - DAY));
    for (const key of await this.#rows.dropOrphans(at, 100)) await this.deps.storage?.remove(key).catch(() => this.deps.logger.error({ event: 'document_request_orphan_left' }, 'document request: a file of a closed office was not removed'));
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
