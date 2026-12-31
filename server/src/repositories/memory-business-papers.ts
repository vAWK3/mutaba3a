import { copyChange } from '../business-papers/custom-types.js';
import { ForeignKeyViolation, UniqueViolation } from './memory.js';
import type { MemoryPaperCopies, PaperSource } from './memory-paper-copies.js';
import type { AttachmentRecord, BusinessPaperLinkRecord, BusinessPaperRecord, BusinessPaperRepository, BusinessPaperTypeRecord, Organization } from './ports.js';

const PAPER_FILE = 'BUSINESS_PAPER';
const isPaperFile = (f: AttachmentRecord | undefined): f is AttachmentRecord => f !== undefined && (f.kind as string) === PAPER_FILE;
const live = (p: BusinessPaperRecord) => p.replacedAt === null && p.deletedAt === null;

/**
 * MUT-2012 (ADR-656): business papers on the memory store. Files share the store's files map (kind BUSINESS_PAPER,
 * which every attachments read leaves out); papers and links are this class's own maps.
 */
export class MemoryBusinessPapers implements BusinessPaperRepository {
  readonly #papers = new Map<string, BusinessPaperRecord>();
  readonly #links = new Map<string, BusinessPaperLinkRecord>();
  /** MUT-2400: by profile and kind. */
  readonly #types = new Map<string, BusinessPaperTypeRecord>();

  /** MUT-2398: by office. */
  readonly #readings = new Map<string, { ticket: number; applied: number }>();

  constructor(
    private readonly files: Map<string, AttachmentRecord>,
    private readonly orgs: Map<string, Organization>,
    /** MUT-2496: every change below is told to it before the turn of the loop ends, as Postgres does in one transaction. */
    private readonly copies: Pick<MemoryPaperCopies, 'changed' | 'gone'>,
  ) {}

  /** MUT-2496: the papers as their copies are made from. */
  readonly source: PaperSource = {
    all: () => this.#papers.values(),
    typeName: (organizationId, kind) => this.#types.get(`${organizationId}:${kind}`)?.name ?? null,
    file: (attachmentId) => this.files.get(attachmentId),
  };

  /** The profile purge (memory.ts) and the account purge drop a profile's rows. */
  dropOrganizations(ids: ReadonlySet<string>): void {
    for (const [id, p] of this.#papers) if (ids.has(p.organizationId)) this.#papers.delete(id);
    for (const [id, l] of this.#links) if (ids.has(l.organizationId)) this.#links.delete(id);
    for (const [key, t] of this.#types) if (ids.has(t.organizationId)) this.#types.delete(key);
  }

  /** A deleted person's id leaves the rows (PURGE_UNKEYED_USER_COLUMNS). */
  forgetUser(userId: string): void {
    for (const p of this.#papers.values()) if (p.createdByUserId === userId) p.createdByUserId = null;
    for (const l of this.#links.values()) if (l.createdByUserId === userId) l.createdByUserId = null;
    for (const t of this.#types.values()) if (t.createdByUserId === userId) t.createdByUserId = null;
  }

  types: BusinessPaperRepository['types'] = async (organizationId) => {
    return [...this.#types.values()]
      .filter((t) => t.organizationId === organizationId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.kind.localeCompare(b.kind))
      .map((t) => ({ ...t }));
  };

  openTypesReading: BusinessPaperRepository['openTypesReading'] = async (askingOrganizationId) => {
    const reading = this.#readings.get(askingOrganizationId) ?? { ticket: 0, applied: 0 };
    reading.ticket += 1;
    this.#readings.set(askingOrganizationId, reading);
    return reading.ticket;
  };

  /** False when a newer reading was applied. */
  #moveOn(askingOrganizationId: string, ticket: number): boolean {
    const reading = this.#readings.get(askingOrganizationId);
    if (!reading || reading.applied > ticket) return false;
    reading.applied = ticket;
    return true;
  }

  applyTypesReading: BusinessPaperRepository['applyTypesReading'] = async ({ askingOrganizationId, ticket, types, at }) => {
    if (!this.#moveOn(askingOrganizationId, ticket)) return false;
    const listed = new Map(types.map((t) => [t.id, t]));
    for (const copy of this.#types.values()) {
      if (copy.askingOrganizationId !== askingOrganizationId) continue;
      const change = copyChange(copy, listed.get(copy.libraryTypeId) ?? null, at);
      if (change && change.name !== copy.name) this.copies.changed([...this.#papers.values()].filter((p) => p.organizationId === copy.organizationId && p.kind === copy.kind).map((p) => p.id), at);
      Object.assign(copy, change);
    }
    return true;
  };

  saveType: BusinessPaperRepository['saveType'] = async (input, max, ticket) => {
    if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('business_paper_kinds.organizationId');
    if (ticket !== undefined && !this.#moveOn(input.askingOrganizationId, ticket)) return { kind: 'stale' };
    const key = `${input.organizationId}:${input.kind}`;
    const known = this.#types.get(key);
    if (known) {
      Object.assign(known, { name: input.name, removedAt: input.removedAt });
      return { kind: 'saved', type: { ...known }, added: false };
    }
    if ([...this.#types.values()].filter((t) => t.organizationId === input.organizationId && t.removedAt === null).length >= max) return { kind: 'cap' };
    this.#types.set(key, { ...input });
    return { kind: 'saved', type: { ...input }, added: true };
  };

  startFile: BusinessPaperRepository['startFile'] = async (input) => {
    if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('attachments.organizationId');
    const row = {
      id: input.id,
      organizationId: input.organizationId,
      kind: PAPER_FILE as unknown as AttachmentRecord['kind'],
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      storageKey: input.storageKey,
      customerId: null,
      projectId: null,
      paymentId: null,
      invoiceNumber: null,
      invoiceDate: null,
      uploadedByKeyId: null,
      requestId: input.requestId,
      status: 'PENDING_UPLOAD',
      createdAt: input.at,
      completedAt: null,
      deletedAt: null,
    } as AttachmentRecord;
    this.files.set(row.id, row);
    return { ...row };
  };

  getFile: BusinessPaperRepository['getFile'] = async (organizationId, fileId) => {
    const f = this.files.get(fileId);
    return isPaperFile(f) && f.organizationId === organizationId && !f.deletedAt ? { ...f } : null;
  };

  completeFile: BusinessPaperRepository['completeFile'] = async (organizationId, fileId, at, generation) => {
    const f = this.files.get(fileId);
    if (!isPaperFile(f) || f.organizationId !== organizationId || f.deletedAt) return null;
    if (f.status !== 'READY') {
      f.status = 'READY';
      f.completedAt = at;
      if (generation) Object.assign(f, { objectGeneration: generation });
    }
    return { ...f };
  };

  current: BusinessPaperRepository['current'] = async (organizationId) => {
    return [...this.#papers.values()].filter((p) => p.organizationId === organizationId && live(p)).map((p) => ({ ...p }));
  };

  getById: BusinessPaperRepository['getById'] = async (organizationId, id) => {
    const p = this.#papers.get(id);
    return p && p.organizationId === organizationId && live(p) ? { ...p } : null;
  };

  versionOf: BusinessPaperRepository['versionOf'] = async (organizationId, paperId) => {
    const p = this.#papers.get(paperId);
    return p && p.organizationId === organizationId ? { ...p } : null;
  };

  fileOf: BusinessPaperRepository['fileOf'] = async (organizationId, attachmentId) => {
    return this.getFile(organizationId, attachmentId);
  };

  history: BusinessPaperRepository['history'] = async (organizationId, kind) => {
    const at = (p: BusinessPaperRecord) => (p.replacedAt ?? p.deletedAt ?? p.createdAt).getTime();
    return [...this.#papers.values()]
      .filter((p) => p.organizationId === organizationId && p.kind === kind && !live(p))
      .sort((a, b) => at(b) - at(a))
      .map((p) => ({ ...p }));
  };

  /** MUT-2398: the kind's current paper, without a turn of the loop between the look and the write that follows. */
  currentIdOf(organizationId: string, kind: string): string | null {
    return this.#currentOf(organizationId, kind)?.id ?? null;
  }

  #currentOf(organizationId: string, kind: string): BusinessPaperRecord | undefined {
    return [...this.#papers.values()].find((p) => p.organizationId === organizationId && p.kind === kind && live(p));
  }

  put: BusinessPaperRepository['put'] = async (input) => {
    const file = this.files.get(input.attachmentId);
    if (!isPaperFile(file) || file.organizationId !== input.organizationId || file.deletedAt || file.status !== 'READY') return { kind: 'file_not_found' };
    if ([...this.#papers.values()].some((p) => p.attachmentId === input.attachmentId)) return { kind: 'file_not_found' };
    const before = this.#currentOf(input.organizationId, input.kind);
    if (before) {
      before.replacedAt = input.at;
      before.updatedAt = input.at;
    }
    const paper: BusinessPaperRecord = { id: input.id, organizationId: input.organizationId, kind: input.kind, attachmentId: input.attachmentId, issuedOn: input.issuedOn, expiresOn: input.expiresOn, replacedAt: null, deletedAt: null, reminderThreshold: null, createdByUserId: input.userId, createdAt: input.at, updatedAt: input.at };
    this.#papers.set(paper.id, paper);
    this.copies.changed([...(before ? [before.id] : []), paper.id], input.at);
    return { kind: 'put', paper: { ...paper }, replaced: before !== undefined };
  };

  patch: BusinessPaperRepository['patch'] = async (input) => {
    const p = this.#currentOf(input.organizationId, input.kind);
    if (!p) return null;
    if (input.issuedOn !== undefined) p.issuedOn = input.issuedOn;
    if (input.expiresOn !== undefined && input.expiresOn !== p.expiresOn) {
      p.expiresOn = input.expiresOn;
      p.reminderThreshold = null;
    }
    p.updatedAt = input.at;
    this.copies.changed([p.id], input.at);
    return { ...p };
  };

  remove: BusinessPaperRepository['remove'] = async (input) => {
    const p = this.#currentOf(input.organizationId, input.kind);
    if (!p) return null;
    p.deletedAt = input.at;
    p.updatedAt = input.at;
    this.copies.changed([p.id], input.at);
    return { ...p };
  };

  restore: BusinessPaperRepository['restore'] = async (input) => {
    if (this.#currentOf(input.organizationId, input.kind)) return { kind: 'conflict' };
    const removed = [...this.#papers.values()]
      .filter((p) => p.organizationId === input.organizationId && p.kind === input.kind && p.deletedAt !== null && p.replacedAt === null && p.deletedAt >= input.since)
      .sort((a, b) => b.deletedAt!.getTime() - a.deletedAt!.getTime())[0];
    if (!removed) return { kind: 'gone' };
    removed.deletedAt = null;
    removed.updatedAt = input.at;
    this.copies.changed([removed.id], input.at);
    return { kind: 'restored', paper: { ...removed } };
  };

  expiringBy: BusinessPaperRepository['expiringBy'] = async (expiresBy) => {
    return [...this.#papers.values()].filter((p) => live(p) && p.expiresOn !== null && p.expiresOn <= expiresBy).map((p) => ({ ...p }));
  };

  markReminded: BusinessPaperRepository['markReminded'] = async (input) => {
    const p = this.#papers.get(input.id);
    if (!p || !live(p) || p.expiresOn !== input.expiresOn) return false;
    if (p.reminderThreshold !== null && p.reminderThreshold <= input.threshold) return false;
    p.reminderThreshold = input.threshold;
    return true;
  };

  purgeOld: BusinessPaperRepository['purgeOld'] = async (before, at) => {
    const keys: string[] = [];
    for (const [id, p] of this.#papers) {
      const ended = p.replacedAt ?? p.deletedAt;
      if (!ended || ended >= before) continue;
      this.#papers.delete(id);
      this.copies.gone([id], at);
      for (const [linkId, l] of this.#links) if (l.paperId === id) this.#links.delete(linkId);
      const f = this.files.get(p.attachmentId);
      if (isPaperFile(f) && !f.deletedAt) {
        f.deletedAt = at;
        keys.push(f.storageKey);
      }
    }
    return keys;
  };

  #liveLinks(organizationId: string, at: Date): BusinessPaperLinkRecord[] {
    return [...this.#links.values()].filter((l) => l.organizationId === organizationId && l.revokedAt === null && l.expiresAt > at);
  }

  createLink: BusinessPaperRepository['createLink'] = async (input, max) => {
    if (this.#liveLinks(input.organizationId, input.at).length >= max) return { kind: 'cap' };
    if ([...this.#links.values()].some((l) => l.tokenDigest === input.tokenDigest)) throw new UniqueViolation('business_paper_links.tokenDigest');
    const link: BusinessPaperLinkRecord = { id: input.id, organizationId: input.organizationId, paperId: input.paperId, kind: input.kind, tokenDigest: input.tokenDigest, expiresAt: input.expiresAt, revokedAt: null, openCount: 0, lastOpenedAt: null, createdByUserId: input.createdByUserId, createdAt: input.at };
    this.#links.set(link.id, link);
    return { kind: 'created', link: { ...link } };
  };

  liveLinks: BusinessPaperRepository['liveLinks'] = async (organizationId, at) => {
    return this.#liveLinks(organizationId, at)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((l) => ({ ...l }));
  };

  revokeLink: BusinessPaperRepository['revokeLink'] = async (input) => {
    const l = this.#links.get(input.id);
    if (!l || l.organizationId !== input.organizationId || l.revokedAt !== null) return null;
    l.revokedAt = input.at;
    return { ...l };
  };

  findLinkByDigest: BusinessPaperRepository['findLinkByDigest'] = async (tokenDigest) => {
    const l = [...this.#links.values()].find((x) => x.tokenDigest === tokenDigest);
    return l ? { ...l } : null;
  };

  recordLinkOpen: BusinessPaperRepository['recordLinkOpen'] = async (input) => {
    const l = this.#links.get(input.id);
    if (!l) return;
    l.openCount += 1;
    l.lastOpenedAt = input.at;
  };
}
