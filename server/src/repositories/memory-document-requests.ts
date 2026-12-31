import { randomUUID } from 'node:crypto';
import { isHeld, isOpen, mayRemindInApp, remindedInApp, snapshotAfter, EMPTY_SNAPSHOT, type DocumentRequestRecord, type DocumentRequestRepository, type MakhzanEventRecord, type RequestCounts, type RequestFileRecord } from '../document-requests/records.js';
import type { MemoryBusinessPapers } from './memory-business-papers.js';
import { ForeignKeyViolation } from './memory.js';
import type { AttachmentRecord, Organization } from './ports.js';

const FILE_KIND = 'REQUESTED_DOCUMENT';
const byDue = (a: { nextTryAt: Date; id: string }, b: { nextTryAt: Date; id: string }) => a.nextTryAt.getTime() - b.nextTryAt.getTime() || a.id.localeCompare(b.id);

/** MUT-2398: document requests on the memory store. Their files share the store's files map (kind REQUESTED_DOCUMENT). */
export class MemoryDocumentRequests implements DocumentRequestRepository {
  readonly #requests = new Map<string, DocumentRequestRecord>();
  readonly #files = new Map<string, RequestFileRecord>();
  readonly #events = new Map<string, MakhzanEventRecord>();

  constructor(
    private readonly attachments: Map<string, AttachmentRecord>,
    private readonly orgs: Map<string, Organization>,
    private readonly papers: MemoryBusinessPapers,
  ) {}

  /** MUT-2496: what these businesses asked for at Makhzan, read before the account purge drops them. */
  atMakhzanOf(ids: ReadonlySet<string>): Array<{ askingOrganizationId: string; makhzanId: string }> {
    return [...this.#requests.values()].flatMap((r) => (r.makhzanId !== null && ids.has(r.askingOrganizationId) ? [{ askingOrganizationId: r.askingOrganizationId, makhzanId: r.makhzanId }] : []));
  }

  /** The profile and account purges. */
  dropOrganizations(ids: ReadonlySet<string>): void {
    for (const [id, r] of this.#requests) if (ids.has(r.organizationId)) this.#drop(id);
  }

  /** A deleted person's id leaves the rows (PURGE_UNKEYED_USER_COLUMNS). */
  forgetUser(userId: string): void {
    for (const r of this.#requests.values()) if (r.createdByUserId === userId) r.createdByUserId = null;
  }

  #drop(id: string): void {
    this.#requests.delete(id);
    for (const [fileId, f] of this.#files) if (f.requestId === id) this.#files.delete(fileId);
  }

  /** MUT-2689: the office's requests, for its batches. */
  askedBy(askingOrganizationId: string, wanted: (r: DocumentRequestRecord) => boolean): DocumentRequestRecord[] {
    return structuredClone([...this.#requests.values()].filter((r) => r.askingOrganizationId === askingOrganizationId && wanted(r)));
  }

  start: DocumentRequestRepository['start'] = async (input) => {
    if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('document_requests.organizationId');
    const known = this.#requests.get(input.id);
    if (known) return known.organizationId === input.organizationId && known.askingOrganizationId === input.askingOrganizationId ? structuredClone(known) : null;
    const row: DocumentRequestRecord = { ...input, makhzanId: null, status: 'SENDING', version: 0, mailFailed: false, snapshot: structuredClone(EMPTY_SNAPSHOT), readAt: null, declineSeenAt: null };
    this.#requests.set(row.id, row);
    return structuredClone(row);
  };

  abandon: DocumentRequestRepository['abandon'] = async (organizationId, id) => {
    const row = this.#requests.get(id);
    if (row?.organizationId === organizationId && row.status === 'SENDING') this.#drop(id);
  };

  get: DocumentRequestRepository['get'] = async (organizationId, askingOrganizationId, id) => {
    const row = this.#requests.get(id);
    return row && row.organizationId === organizationId && row.askingOrganizationId === askingOrganizationId ? structuredClone(row) : null;
  };

  listFor: DocumentRequestRepository['listFor'] = async (organizationId, askingOrganizationId, limit) =>
    [...this.#requests.values()]
      .filter((r) => r.organizationId === organizationId && r.askingOrganizationId === askingOrganizationId && r.status !== 'SENDING')
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map((r) => structuredClone(r));

  listForClient: DocumentRequestRepository['listForClient'] = async (organizationId, askingOrganizationIds, since, limit) =>
    [...this.#requests.values()]
      .filter((r) => r.organizationId === organizationId && askingOrganizationIds.includes(r.askingOrganizationId) && r.status !== 'SENDING' && (isOpen(r.status) || (r.readAt !== null && r.readAt >= since)))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map((r) => structuredClone(r));

  getForClient: DocumentRequestRepository['getForClient'] = async (organizationId, id) => {
    const row = this.#requests.get(id);
    return row && row.organizationId === organizationId && row.status !== 'SENDING' ? structuredClone(row) : null;
  };

  counts: DocumentRequestRepository['counts'] = async (askingOrganizationId, organizationIds, today) => {
    const out = new Map<string, RequestCounts>();
    for (const r of this.#requests.values()) {
      if (r.askingOrganizationId !== askingOrganizationId || !organizationIds.includes(r.organizationId) || r.status === 'SENDING') continue;
      const c = out.get(r.organizationId) ?? { organizationId: r.organizationId, open: 0, overdue: 0, completed: 0, declined: 0, notDelivered: 0 };
      out.set(r.organizationId, c);
      if (isOpen(r.status)) c.open += 1;
      if (isOpen(r.status) && r.dueOn !== null && r.dueOn < today) c.overdue += 1;
      if (isOpen(r.status) && r.mailFailed) c.notDelivered += 1;
      if (r.status === 'COMPLETED') c.completed += 1;
      if (r.status === 'DECLINED') c.declined += 1;
    }
    return [...out.values()].sort((a, b) => a.organizationId.localeCompare(b.organizationId));
  };

  findByMakhzanId: DocumentRequestRepository['findByMakhzanId'] = async (askingOrganizationId, makhzanId) => {
    const row = [...this.#requests.values()].find((r) => r.makhzanId === makhzanId && r.askingOrganizationId === askingOrganizationId);
    return row ? structuredClone(row) : null;
  };

  applyReading: DocumentRequestRepository['applyReading'] = async ({ id, askingOrganizationId, reading, at }) => {
    const row = this.#requests.get(id);
    if (!row || row.askingOrganizationId !== askingOrganizationId || row.version > reading.version || (row.makhzanId !== null && row.makhzanId !== reading.makhzanId)) return null;
    const was = row.status;
    const { snapshot, news, officeNews } = snapshotAfter(row, reading, at);
    Object.assign(row, structuredClone({ ...reading, snapshot }), { readAt: at });
    const held = new Set<string>();
    for (const item of reading.snapshot.items.filter(isHeld)) {
      held.add(`${item.id}:${item.submission}`);
      if ([...this.#files.values()].some((f) => f.requestId === id && f.itemId === item.id && f.submission === item.submission)) continue;
      const file: RequestFileRecord = { id: randomUUID(), organizationId: row.organizationId, requestId: id, itemId: item.id, submission: item.submission, state: 'WANTED', tries: 0, nextTryAt: at, createdAt: at, paperId: null, firstOpenedAt: null };
      this.#files.set(file.id, file);
    }
    for (const f of this.#files.values()) if (f.requestId === id && f.state === 'WANTED' && !held.has(`${f.itemId}:${f.submission}`)) f.state = 'GONE';
    if (was === 'SENDING') {
      for (const r of this.#requests.values()) if (r.id !== id && r.organizationId === row.organizationId && r.askingOrganizationId === askingOrganizationId && r.status === 'DECLINED') r.declineSeenAt ??= at;
    }
    return { request: structuredClone(row), was, news, officeNews };
  };

  waitingForOffice: DocumentRequestRepository['waitingForOffice'] = async (clients, limit) =>
    [...this.#requests.values()]
      .filter((r) => r.status !== 'SENDING' && clients.some((c) => c.organizationId === r.organizationId && c.askingOrganizationId === r.askingOrganizationId))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .flatMap((r) => {
        const files = this.#toReview(r);
        if (files.length === 0 && !(r.status === 'DECLINED' && r.declineSeenAt === null) && !(isOpen(r.status) && r.mailFailed)) return [];
        return [{ request: structuredClone(r), toReview: files.length, toReviewSince: files.length > 0 ? new Date(Math.min(...files.map((f) => f.createdAt.getTime()))) : null }];
      })
      .slice(0, limit);

  #toReview(r: DocumentRequestRecord): RequestFileRecord[] {
    return [...this.#files.values()].filter((f) => {
      const a = this.attachments.get(f.id);
      return (
        f.requestId === r.id && f.state === 'STORED' && f.firstOpenedAt === null && f.paperId === null &&
        a !== undefined && !a.deletedAt && a.scanStatus !== 'INFECTED' && a.scanStatus !== 'FAILED' &&
        r.snapshot.items.some((i) => i.id === f.itemId && i.submission === f.submission && isHeld(i))
      );
    });
  }

  markFileOpened: DocumentRequestRepository['markFileOpened'] = async ({ organizationId, fileId, at }) => {
    const f = this.#files.get(fileId);
    if (f?.organizationId === organizationId && f.state === 'STORED') f.firstOpenedAt ??= at;
  };

  markDeclineSeen: DocumentRequestRepository['markDeclineSeen'] = async ({ organizationId, askingOrganizationId, id, at }) => {
    const r = this.#requests.get(id);
    if (r?.organizationId === organizationId && r.askingOrganizationId === askingOrganizationId && r.status === 'DECLINED') r.declineSeenAt ??= at;
  };

  remindInApp: DocumentRequestRepository['remindInApp'] = async ({ organizationId, askingOrganizationId, id, at }) => {
    const row = this.#requests.get(id);
    if (!row || row.organizationId !== organizationId || row.askingOrganizationId !== askingOrganizationId || !isOpen(row.status) || !mayRemindInApp(row.snapshot, at)) return null;
    row.snapshot = { ...row.snapshot, ...remindedInApp(at) };
    return structuredClone(row);
  };

  filesOf: DocumentRequestRepository['filesOf'] = async (organizationId, requestId) =>
    [...this.#files.values()]
      .filter((f) => f.organizationId === organizationId && f.requestId === requestId)
      .sort((a, b) => a.itemId.localeCompare(b.itemId) || a.submission - b.submission)
      .map((f) => {
        const a = this.attachments.get(f.id);
        return { file: { ...f }, attachment: a && !a.deletedAt ? { ...a } : null };
      });

  claimFile: DocumentRequestRepository['claimFile'] = async (at, leaseMs) => {
    const f = [...this.#files.values()].filter((x) => x.state === 'WANTED' && x.nextTryAt <= at).sort(byDue)[0];
    if (!f) return null;
    f.tries += 1;
    f.nextTryAt = new Date(at.getTime() + leaseMs);
    return { file: { ...f }, request: structuredClone(this.#requests.get(f.requestId)!) };
  };

  storeFile: DocumentRequestRepository['storeFile'] = async (input) => {
    const f = this.#files.get(input.id);
    if (!f || f.state !== 'WANTED' || f.tries !== input.tries) return false;
    this.#attach(f.organizationId, FILE_KIND, { ...input, requestId: null });
    f.state = 'STORED';
    return true;
  };

  settleFile: DocumentRequestRepository['settleFile'] = async ({ id, tries, result }) => {
    const f = this.#files.get(id);
    if (!f || f.state !== 'WANTED' || f.tries !== tries) return;
    if ('state' in result) f.state = result.state;
    else f.nextTryAt = result.retryAt;
  };

  addToPapers: DocumentRequestRepository['addToPapers'] = async (input) => {
    const from = this.#files.get(input.requestFileId);
    if (!from || from.organizationId !== input.organizationId || from.state !== 'STORED') return { kind: 'changed' };
    if (this.papers.currentIdOf(input.organizationId, input.kind) !== input.expectedPaperId) return { kind: 'changed' };
    this.#attach(input.organizationId, 'BUSINESS_PAPER', { ...input.file, requestId: input.requestId, at: input.at });
    const saved = await this.papers.put({ id: input.paperId, organizationId: input.organizationId, kind: input.kind, attachmentId: input.file.id, issuedOn: null, expiresOn: null, userId: input.userId, at: input.at });
    if (saved.kind !== 'put') throw new Error('the copied file is not a paper file');
    from.paperId = saved.paper.id;
    return { kind: 'added', paper: saved.paper, replaced: saved.replaced };
  };

  #attach(organizationId: string, kind: string, file: { id: string; filename: string; mimeType: string; sizeBytes: number; storageKey: string; generation: string | null; requestId: string | null; at: Date }): void {
    this.attachments.set(file.id, {
      id: file.id,
      organizationId,
      kind: kind as AttachmentRecord['kind'],
      filename: file.filename,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      storageKey: file.storageKey,
      customerId: null,
      projectId: null,
      paymentId: null,
      invoiceNumber: null,
      invoiceDate: null,
      uploadedByKeyId: null,
      requestId: file.requestId,
      status: 'READY',
      createdAt: file.at,
      completedAt: file.at,
      deletedAt: null,
      ...(file.generation ? { objectGeneration: file.generation } : {}),
    } as AttachmentRecord);
  }

  takeEvent: DocumentRequestRepository['takeEvent'] = async (event, at) => {
    if (this.#events.has(event.id)) return false;
    this.#events.set(event.id, { ...event, receivedAt: at, doneAt: null, tries: 0, nextTryAt: at });
    return true;
  };

  claimEvent: DocumentRequestRepository['claimEvent'] = async (at, leaseMs) => {
    const e = [...this.#events.values()].filter((x) => x.doneAt === null && x.nextTryAt <= at).sort(byDue)[0];
    if (!e) return null;
    e.tries += 1;
    e.nextTryAt = new Date(at.getTime() + leaseMs);
    return { ...e };
  };

  settleEvent: DocumentRequestRepository['settleEvent'] = async ({ id, tries, result }) => {
    const e = this.#events.get(id);
    if (!e || e.doneAt !== null || e.tries !== tries) return;
    if ('doneAt' in result) e.doneAt = result.doneAt;
    else e.nextTryAt = result.retryAt;
  };

  pruneEvents: DocumentRequestRepository['pruneEvents'] = async (before) => {
    const old = [...this.#events.values()].filter((e) => e.doneAt !== null && e.receivedAt < before);
    for (const e of old) this.#events.delete(e.id);
    return old.length;
  };

  dropUnsent: DocumentRequestRepository['dropUnsent'] = async (before) => {
    const old = [...this.#requests.values()].filter((r) => r.status === 'SENDING' && r.createdAt < before);
    for (const r of old) this.#drop(r.id);
    return old.length;
  };

  dropOrphans: DocumentRequestRepository['dropOrphans'] = async (_at, limit) => {
    const keys: string[] = [];
    for (const r of [...this.#requests.values()].filter((x) => !this.orgs.has(x.askingOrganizationId)).slice(0, limit)) {
      for (const f of this.#files.values()) {
        const a = f.requestId === r.id ? this.attachments.get(f.id) : undefined;
        if (!a) continue;
        keys.push(a.storageKey);
        this.attachments.delete(a.id);
      }
      this.#drop(r.id);
    }
    return keys;
  };
}
