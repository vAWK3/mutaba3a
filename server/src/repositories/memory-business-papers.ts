import type { IsoDate } from '../dates.js';
import { ForeignKeyViolation, UniqueViolation } from './memory.js';
import type { AttachmentRecord, BusinessPaperLinkRecord, BusinessPaperRecord, BusinessPaperRepository, Organization } from './ports.js';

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

  constructor(
    private readonly files: Map<string, AttachmentRecord>,
    private readonly orgs: Map<string, Organization>,
  ) {}

  /** The profile purge (memory.ts) and the account purge drop a profile's rows. */
  dropOrganizations(ids: ReadonlySet<string>): void {
    for (const [id, p] of this.#papers) if (ids.has(p.organizationId)) this.#papers.delete(id);
    for (const [id, l] of this.#links) if (ids.has(l.organizationId)) this.#links.delete(id);
  }

  /** A deleted person's id leaves the rows (PURGE_UNKEYED_USER_COLUMNS). */
  forgetUser(userId: string): void {
    for (const p of this.#papers.values()) if (p.createdByUserId === userId) p.createdByUserId = null;
    for (const l of this.#links.values()) if (l.createdByUserId === userId) l.createdByUserId = null;
  }

  async startFile(input: Parameters<BusinessPaperRepository['startFile']>[0]): Promise<AttachmentRecord> {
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
  }

  async getFile(organizationId: string, fileId: string): Promise<AttachmentRecord | null> {
    const f = this.files.get(fileId);
    return isPaperFile(f) && f.organizationId === organizationId && !f.deletedAt ? { ...f } : null;
  }

  async completeFile(organizationId: string, fileId: string, at: Date, generation: string | null): Promise<AttachmentRecord | null> {
    const f = this.files.get(fileId);
    if (!isPaperFile(f) || f.organizationId !== organizationId || f.deletedAt) return null;
    if (f.status !== 'READY') {
      f.status = 'READY';
      f.completedAt = at;
      if (generation) Object.assign(f, { objectGeneration: generation });
    }
    return { ...f };
  }

  async current(organizationId: string): Promise<BusinessPaperRecord[]> {
    return [...this.#papers.values()].filter((p) => p.organizationId === organizationId && live(p)).map((p) => ({ ...p }));
  }

  async getById(organizationId: string, id: string): Promise<BusinessPaperRecord | null> {
    const p = this.#papers.get(id);
    return p && p.organizationId === organizationId && live(p) ? { ...p } : null;
  }

  async versionOf(organizationId: string, paperId: string): Promise<BusinessPaperRecord | null> {
    const p = this.#papers.get(paperId);
    return p && p.organizationId === organizationId ? { ...p } : null;
  }

  async fileOf(organizationId: string, attachmentId: string): Promise<AttachmentRecord | null> {
    return this.getFile(organizationId, attachmentId);
  }

  async history(organizationId: string, kind: string): Promise<BusinessPaperRecord[]> {
    const at = (p: BusinessPaperRecord) => (p.replacedAt ?? p.deletedAt ?? p.createdAt).getTime();
    return [...this.#papers.values()]
      .filter((p) => p.organizationId === organizationId && p.kind === kind && !live(p))
      .sort((a, b) => at(b) - at(a))
      .map((p) => ({ ...p }));
  }

  #currentOf(organizationId: string, kind: string): BusinessPaperRecord | undefined {
    return [...this.#papers.values()].find((p) => p.organizationId === organizationId && p.kind === kind && live(p));
  }

  async put(input: Parameters<BusinessPaperRepository['put']>[0]): ReturnType<BusinessPaperRepository['put']> {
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
    return { kind: 'put', paper: { ...paper }, replaced: before !== undefined };
  }

  async patch(input: Parameters<BusinessPaperRepository['patch']>[0]): Promise<BusinessPaperRecord | null> {
    const p = this.#currentOf(input.organizationId, input.kind);
    if (!p) return null;
    if (input.issuedOn !== undefined) p.issuedOn = input.issuedOn;
    if (input.expiresOn !== undefined && input.expiresOn !== p.expiresOn) {
      p.expiresOn = input.expiresOn;
      p.reminderThreshold = null;
    }
    p.updatedAt = input.at;
    return { ...p };
  }

  async remove(input: { organizationId: string; kind: string; at: Date }): Promise<BusinessPaperRecord | null> {
    const p = this.#currentOf(input.organizationId, input.kind);
    if (!p) return null;
    p.deletedAt = input.at;
    p.updatedAt = input.at;
    return { ...p };
  }

  async restore(input: { organizationId: string; kind: string; since: Date; at: Date }): ReturnType<BusinessPaperRepository['restore']> {
    if (this.#currentOf(input.organizationId, input.kind)) return { kind: 'conflict' };
    const removed = [...this.#papers.values()]
      .filter((p) => p.organizationId === input.organizationId && p.kind === input.kind && p.deletedAt !== null && p.replacedAt === null && p.deletedAt >= input.since)
      .sort((a, b) => b.deletedAt!.getTime() - a.deletedAt!.getTime())[0];
    if (!removed) return { kind: 'gone' };
    removed.deletedAt = null;
    removed.updatedAt = input.at;
    return { kind: 'restored', paper: { ...removed } };
  }

  async expiringBy(expiresBy: IsoDate): Promise<BusinessPaperRecord[]> {
    return [...this.#papers.values()].filter((p) => live(p) && p.expiresOn !== null && p.expiresOn <= expiresBy).map((p) => ({ ...p }));
  }

  async markReminded(input: { id: string; threshold: number; expiresOn: IsoDate }): Promise<boolean> {
    const p = this.#papers.get(input.id);
    if (!p || !live(p) || p.expiresOn !== input.expiresOn) return false;
    if (p.reminderThreshold !== null && p.reminderThreshold <= input.threshold) return false;
    p.reminderThreshold = input.threshold;
    return true;
  }

  async purgeOld(before: Date, at: Date): Promise<string[]> {
    const keys: string[] = [];
    for (const [id, p] of this.#papers) {
      const ended = p.replacedAt ?? p.deletedAt;
      if (!ended || ended >= before) continue;
      this.#papers.delete(id);
      for (const [linkId, l] of this.#links) if (l.paperId === id) this.#links.delete(linkId);
      const f = this.files.get(p.attachmentId);
      if (isPaperFile(f) && !f.deletedAt) {
        f.deletedAt = at;
        keys.push(f.storageKey);
      }
    }
    return keys;
  }

  #liveLinks(organizationId: string, at: Date): BusinessPaperLinkRecord[] {
    return [...this.#links.values()].filter((l) => l.organizationId === organizationId && l.revokedAt === null && l.expiresAt > at);
  }

  async createLink(input: Parameters<BusinessPaperRepository['createLink']>[0], max: number): ReturnType<BusinessPaperRepository['createLink']> {
    if (this.#liveLinks(input.organizationId, input.at).length >= max) return { kind: 'cap' };
    if ([...this.#links.values()].some((l) => l.tokenDigest === input.tokenDigest)) throw new UniqueViolation('business_paper_links.tokenDigest');
    const link: BusinessPaperLinkRecord = { id: input.id, organizationId: input.organizationId, paperId: input.paperId, kind: input.kind, tokenDigest: input.tokenDigest, expiresAt: input.expiresAt, revokedAt: null, openCount: 0, lastOpenedAt: null, createdByUserId: input.createdByUserId, createdAt: input.at };
    this.#links.set(link.id, link);
    return { kind: 'created', link: { ...link } };
  }

  async liveLinks(organizationId: string, at: Date): Promise<BusinessPaperLinkRecord[]> {
    return this.#liveLinks(organizationId, at)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((l) => ({ ...l }));
  }

  async revokeLink(input: { organizationId: string; id: string; at: Date }): Promise<BusinessPaperLinkRecord | null> {
    const l = this.#links.get(input.id);
    if (!l || l.organizationId !== input.organizationId || l.revokedAt !== null) return null;
    l.revokedAt = input.at;
    return { ...l };
  }

  async findLinkByDigest(tokenDigest: string): Promise<BusinessPaperLinkRecord | null> {
    const l = [...this.#links.values()].find((x) => x.tokenDigest === tokenDigest);
    return l ? { ...l } : null;
  }

  async recordLinkOpen(input: { id: string; at: Date }): Promise<void> {
    const l = this.#links.get(input.id);
    if (!l) return;
    l.openCount += 1;
    l.lastOpenedAt = input.at;
  }
}
