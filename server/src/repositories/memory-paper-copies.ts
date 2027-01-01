import { copyCounts, erasureDue, stateOf, type CopyTask, type MakhzanErasure, type PaperCopyRepository, type PaperToCopy } from '../business-papers/copies.js';
import type { AttachmentRecord, AuditEventInput, BusinessPaperRecord, Organization } from './ports.js';

interface Row {
  paperId: string;
  organizationId: string;
  revision: number;
  arrivedRevision: number | null;
  sha256: string | null;
  erase: boolean;
  tries: number;
  nextTryAt: Date | null;
  errorCode: string | null;
}
interface ErasureRow extends MakhzanErasure {
  nextTryAt: Date;
  errorCode: string | null;
}
/** What the papers' own store says of them. */
export interface PaperSource {
  all(): Iterable<BusinessPaperRecord>;
  typeName(organizationId: string, kind: string): string | null;
  file(attachmentId: string): AttachmentRecord | undefined;
}
const due = <T extends { nextTryAt: Date | null }>(rows: Iterable<T>, at: Date, idOf: (row: T) => string): T | undefined =>
  [...rows].filter((r) => r.nextTryAt !== null && r.nextTryAt <= at).sort((a, b) => a.nextTryAt!.getTime() - b.nextTryAt!.getTime() || idOf(a).localeCompare(idOf(b)))[0];

/** MUT-2496: what is owed to Makhzan of the business papers, on the memory store. */
export class MemoryPaperCopies implements PaperCopyRepository {
  readonly #on = new Map<string, Date>();
  readonly #rows = new Map<string, Row>();
  readonly #erasures = new Map<string, ErasureRow>();

  readonly #orgs: Map<string, Organization>;
  readonly #papers: () => PaperSource;
  readonly #audit: (rows: readonly AuditEventInput[], at: Date) => void;

  // `#`, not `private`: the store guard reads this object's keys, and each must be a method of the port.
  constructor(orgs: Map<string, Organization>, papers: () => PaperSource, audit: (rows: readonly AuditEventInput[], at: Date) => void) {
    this.#orgs = orgs;
    this.#papers = papers;
    this.#audit = audit;
  }

  /** These papers changed: owed a revision up, where the business is on or the paper was owed before. */
  changed(paperIds: readonly string[], at: Date): void {
    for (const paper of this.#papers().all()) {
      if (!paperIds.includes(paper.id)) continue;
      const row = this.#rows.get(paper.id);
      if (row) Object.assign(row, { revision: row.revision + 1, tries: 0, nextTryAt: at });
      else if (this.#on.has(paper.organizationId)) this.#add(paper, at);
    }
  }

  /** These papers are deleted for good. */
  gone(paperIds: readonly string[], at: Date): void {
    for (const id of paperIds) {
      const row = this.#rows.get(id);
      if (row) Object.assign(row, { erase: true, tries: 0, nextTryAt: at, errorCode: null });
    }
  }

  /** The account purge: what a deleted business owes, before its rows go. A personal profile has no papers. */
  owe(organizationIds: ReadonlySet<string>, requests: ReadonlyArray<{ askingOrganizationId: string; makhzanId: string }>, at: Date): void {
    const owe = (id: string, organizationId: string, makhzanRequestId: string | null) => this.#erasures.set(id, { id, organizationId, makhzanRequestId, tries: 0, nextTryAt: erasureDue(at), errorCode: null });
    for (const id of organizationIds) if (this.#orgs.get(id)?.profileType !== 'PERSONAL') owe(id, id, null);
    for (const r of requests) owe(r.makhzanId, r.askingOrganizationId, r.makhzanId);
  }

  /** Whether Makhzan has still to erase something of this business. */
  owesErasure(organizationId: string): boolean {
    return [...this.#erasures.values()].some((row) => row.organizationId === organizationId);
  }

  dropOrganizations(ids: ReadonlySet<string>): void {
    for (const id of ids) this.#on.delete(id);
    for (const [id, row] of this.#rows) if (ids.has(row.organizationId)) this.#rows.delete(id);
  }

  #add(paper: BusinessPaperRecord, at: Date): void {
    this.#rows.set(paper.id, { paperId: paper.id, organizationId: paper.organizationId, revision: 1, arrivedRevision: null, sha256: null, erase: false, tries: 0, nextTryAt: at, errorCode: null });
  }

  switchOf: PaperCopyRepository['switchOf'] = async (organizationId) => this.#on.get(organizationId) ?? null;

  setSwitch: PaperCopyRepository['setSwitch'] = async ({ organizationId, enabled, at, audit }) => {
    if (!this.#orgs.has(organizationId)) return false;
    if (!enabled) this.#on.delete(organizationId);
    else if (!this.#on.has(organizationId)) this.#on.set(organizationId, at);
    this.#audit(audit, at);
    return true;
  };

  claimCopy: PaperCopyRepository['claimCopy'] = async (at, leaseMs) => {
    const row = due([...this.#rows.values()].filter((r) => r.erase || this.#on.has(r.organizationId)), at, (r) => r.paperId);
    if (!row) return null;
    row.tries += 1;
    row.nextTryAt = new Date(at.getTime() + leaseMs);
    const { paperId, organizationId, revision, tries, erase }: CopyTask = row;
    return { paperId, organizationId, revision, tries, erase };
  };

  toCopy: PaperCopyRepository['toCopy'] = async (paperId): Promise<PaperToCopy | null> => {
    const row = this.#rows.get(paperId);
    const paper = [...this.#papers().all()].find((p) => p.id === paperId);
    if (!row || row.erase || !paper) return null;
    const file = this.#papers().file(paper.attachmentId);
    return {
      organizationId: paper.organizationId, paperId, revision: row.revision, kind: paper.kind, name: this.#papers().typeName(paper.organizationId, paper.kind), issuedOn: paper.issuedOn, expiresOn: paper.expiresOn,
      state: stateOf(paper), sha256: row.sha256, errorCode: row.errorCode,
      file: file && !file.deletedAt ? { storageKey: file.storageKey, generation: file.objectGeneration ?? null, scanStatus: file.scanStatus ?? 'PENDING' } : null,
    };
  };

  settleCopy: PaperCopyRepository['settleCopy'] = async ({ paperId, revision, tries, erase, at, result }) => {
    const row = this.#rows.get(paperId);
    if (!row || row.erase !== erase) return;
    if (result === 'erased') return void (erase && this.#rows.delete(paperId));
    if ('arrived' in result) {
      if (row.arrivedRevision !== null && row.arrivedRevision >= revision) return;
      Object.assign(row, { arrivedRevision: revision, sha256: result.arrived, ...(row.revision === revision ? { nextTryAt: null, errorCode: null } : {}) });
      return;
    }
    if (row.tries !== tries || row.revision !== revision) return;
    if ('revise' in result) Object.assign(row, { revision: result.revise, tries: 0, nextTryAt: at });
    else if ('stopped' in result) Object.assign(row, { nextTryAt: null, errorCode: result.stopped });
    else Object.assign(row, { nextTryAt: result.retryAt, errorCode: result.code, ...(result.sha256 ? { sha256: result.sha256 } : {}) });
  };

  overview: PaperCopyRepository['overview'] = async () => copyCounts([...this.#rows.values()], new Set(this.#on.keys()));

  papersOf: PaperCopyRepository['papersOf'] = async (organizationId) =>
    [...this.#papers().all()]
      .filter((p) => p.organizationId === organizationId)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => {
        const row = this.#rows.get(p.id);
        return { paperId: p.id, kind: p.kind, issuedOn: p.issuedOn, expiresOn: p.expiresOn, state: stateOf(p), revision: row?.revision ?? null, arrivedRevision: row?.arrivedRevision ?? null, sha256: row?.sha256 ?? null, errorCode: row?.errorCode ?? null };
      });

  queue: PaperCopyRepository['queue'] = async (organizationId, at) => {
    const missing = [...this.#papers().all()].filter((p) => p.organizationId === organizationId && !this.#rows.has(p.id));
    for (const paper of missing) this.#add(paper, at);
    return missing.length;
  };

  again: PaperCopyRepository['again'] = async (organizationId, paperIds, at) => {
    const rows = [...this.#rows.values()].filter((r) => r.organizationId === organizationId && !r.erase && paperIds.includes(r.paperId));
    for (const row of rows) Object.assign(row, { revision: row.revision + 1, arrivedRevision: null, sha256: null, errorCode: null, tries: 0, nextTryAt: at });
    return rows.length;
  };

  claimErasure: PaperCopyRepository['claimErasure'] = async (at, leaseMs) => {
    const row = due(this.#erasures.values(), at, (r) => r.id);
    if (!row) return null;
    row.tries += 1;
    row.nextTryAt = new Date(at.getTime() + leaseMs);
    return { id: row.id, organizationId: row.organizationId, makhzanRequestId: row.makhzanRequestId, tries: row.tries };
  };

  settleErasure: PaperCopyRepository['settleErasure'] = async ({ id, tries, result }) => {
    if (result === 'done') return void this.#erasures.delete(id);
    const row = this.#erasures.get(id);
    if (row?.tries === tries) Object.assign(row, { nextTryAt: result.retryAt, errorCode: result.code });
  };

  erasuresWaiting: PaperCopyRepository['erasuresWaiting'] = async () => {
    const codes: Record<string, number> = {};
    for (const { errorCode } of this.#erasures.values()) if (errorCode) codes[errorCode] = (codes[errorCode] ?? 0) + 1;
    return { waiting: this.#erasures.size, codes };
  };
}
