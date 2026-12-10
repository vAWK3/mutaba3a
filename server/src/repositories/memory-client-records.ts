import type { ClientRecord, ClientRecordRepository } from '../client-records/records.js';
import { NUMBERING_CATEGORIES, type NumberingCategory, type NumberRange } from '../client-records/numbering.js';
import { ForeignKeyViolation } from './memory.js';

const keyOf = (accountantUserId: string, organizationId: string) => `${accountantUserId}:${organizationId}`;

/** MUT-1407 (ADR-474): accountant client records and ranges in memory, one definition with the Postgres one (the contract tests). */
export class MemoryClientRecords implements ClientRecordRepository {
  readonly #rows = new Map<string, ClientRecord>();
  readonly #ranges = new Map<string, Map<NumberingCategory, NumberRange>>();

  constructor(private readonly exists: { person: (userId: string) => boolean; profile: (organizationId: string) => boolean }) {}

  #copy = (r: ClientRecord): ClientRecord => ({ ...r });

  #check(accountantUserId: string, organizationId?: string): void {
    if (!this.exists.person(accountantUserId)) throw new ForeignKeyViolation('accountant_client_records.accountantUserId');
    if (organizationId !== undefined && !this.exists.profile(organizationId)) throw new ForeignKeyViolation('accountant_client_records.organizationId');
  }

  get: ClientRecordRepository['get'] = async (accountantUserId, organizationId) => {
    const r = this.#rows.get(keyOf(accountantUserId, organizationId));
    return r ? this.#copy(r) : null;
  };

  listFor: ClientRecordRepository['listFor'] = async (accountantUserId) => [...this.#rows.values()].filter((r) => r.accountantUserId === accountantUserId).map(this.#copy);

  put: ClientRecordRepository['put'] = async (accountantUserId, organizationId, write, expectedVersion, at) => {
    this.#check(accountantUserId, organizationId);
    const existing = this.#rows.get(keyOf(accountantUserId, organizationId));
    if (expectedVersion === null && existing) return { kind: 'stale', record: this.#copy(existing) };
    if (expectedVersion !== null && !existing) return { kind: 'not_found' };
    if (existing && existing.version !== expectedVersion) return { kind: 'stale', record: this.#copy(existing) };
    if (write.clientNumber !== undefined && write.clientNumber !== null) {
      const holder = [...this.#rows.values()].find((r) => r.accountantUserId === accountantUserId && r.clientNumber === write.clientNumber && r.organizationId !== organizationId);
      if (holder) return { kind: 'taken', heldBy: holder.organizationId };
    }
    const base: ClientRecord = existing ?? { accountantUserId, organizationId, clientNumber: null, notes: null, identitySeenAt: null, version: 0, createdAt: at, updatedAt: at };
    const next: ClientRecord = {
      ...base,
      ...(write.clientNumber !== undefined ? { clientNumber: write.clientNumber } : {}),
      ...(write.notes !== undefined ? { notes: write.notes } : {}),
      version: base.version + 1,
      updatedAt: at,
    };
    this.#rows.set(keyOf(accountantUserId, organizationId), next);
    return { kind: existing ? 'updated' : 'created', record: this.#copy(next) };
  };

  markIdentitySeen: ClientRecordRepository['markIdentitySeen'] = async (accountantUserId, organizationId, at) => {
    this.#check(accountantUserId, organizationId);
    const key = keyOf(accountantUserId, organizationId);
    const row: ClientRecord = { ...(this.#rows.get(key) ?? { accountantUserId, organizationId, clientNumber: null, notes: null, version: 1, createdAt: at }), identitySeenAt: at, updatedAt: at } as ClientRecord;
    this.#rows.set(key, row);
    return this.#copy(row);
  };

  rangesOf: ClientRecordRepository['rangesOf'] = async (accountantUserId) => new Map([...(this.#ranges.get(accountantUserId) ?? new Map<NumberingCategory, NumberRange>())].map(([k, v]) => [k, { ...v }]));

  setRanges: ClientRecordRepository['setRanges'] = async (accountantUserId, ranges) => {
    if (!this.exists.person(accountantUserId)) throw new ForeignKeyViolation('accountant_numbering_ranges.accountantUserId');
    this.#ranges.set(accountantUserId, new Map(NUMBERING_CATEGORIES.map((c) => [c, { ...ranges[c] }])));
  };

  /** The person is deleted: their records and ranges go (ON DELETE CASCADE). */
  forgetPerson(userId: string): void {
    for (const [key, r] of this.#rows) if (r.accountantUserId === userId) this.#rows.delete(key);
    this.#ranges.delete(userId);
  }

  /** Profiles are deleted: their records go (ON DELETE CASCADE). */
  dropProfiles(organizationIds: ReadonlySet<string>): void {
    for (const [key, r] of this.#rows) if (organizationIds.has(r.organizationId)) this.#rows.delete(key);
  }
}
