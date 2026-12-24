import type { QuoteDraftRecord, QuoteDraftRepository } from './ports.js';

const copy = (d: QuoteDraftRecord): QuoteDraftRecord => ({ ...d, body: structuredClone(d.body) });

/** MUT-2545 (ADR-764): quotes not sent yet, on the memory store (not in the local-mode snapshot, like issued documents). */
export class MemoryQuoteDrafts implements QuoteDraftRepository {
  readonly #drafts = new Map<string, QuoteDraftRecord>();

  #own(organizationId: string, id: string): QuoteDraftRecord | undefined {
    const row = this.#drafts.get(id);
    return row?.organizationId === organizationId ? row : undefined;
  }

  create: QuoteDraftRepository['create'] = async (record) => {
    const row: QuoteDraftRecord = copy({ ...record, version: 1, updatedAt: record.createdAt });
    this.#drafts.set(row.id, row);
    return copy(row);
  };

  get: QuoteDraftRepository['get'] = async (organizationId, id) => {
    const row = this.#own(organizationId, id);
    return row ? copy(row) : null;
  };

  list: QuoteDraftRepository['list'] = async (organizationId) =>
    [...this.#drafts.values()]
      .filter((d) => d.organizationId === organizationId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? 1 : -1))
      .map(copy);

  update: QuoteDraftRepository['update'] = async (organizationId, id, patch, at, expectedVersion) => {
    const row = this.#own(organizationId, id);
    if (!row) return { kind: 'not_found' };
    if (row.version !== expectedVersion) return { kind: 'version_mismatch', draft: copy(row) };
    Object.assign(row, structuredClone(patch), { version: row.version + 1, updatedAt: at });
    return { kind: 'updated', draft: copy(row) };
  };

  remove: QuoteDraftRepository['remove'] = async (organizationId, id) => (this.#own(organizationId, id) ? this.#drafts.delete(id) : false);

  /** ON DELETE CASCADE. */
  dropOrganizations(deleted: ReadonlySet<string>): void {
    for (const [id, d] of this.#drafts) if (deleted.has(d.organizationId)) this.#drafts.delete(id);
  }

  /** PURGE_UNKEYED_USER_COLUMNS: who saved it is forgotten with the person. */
  forgetUser(userId: string): void {
    for (const d of this.#drafts.values()) if (d.createdByUserId === userId) d.createdByUserId = null;
  }
}
