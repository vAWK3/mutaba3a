import type { ClientRecord, ClientRecordRepository, DeskKey } from '../client-records/records.js';
import { NUMBERING_CATEGORIES, type NumberingCategory, type NumberRange } from '../client-records/numbering.js';
import { ForeignKeyViolation } from './memory.js';

const rowKeyOf = (accountantUserId: string, organizationId: string) => `${accountantUserId}:${organizationId}`;

interface RangeRow extends NumberRange {
  accountantUserId: string;
  officeOrganizationId: string | null;
  category: NumberingCategory;
}

/** MUT-1547: the rows a desk key reads (by the office, else by the accountant). */
const onDesk = (key: DeskKey) => (row: { accountantUserId: string; officeOrganizationId: string | null }) =>
  key.byOffice ? row.officeOrganizationId === key.officeId : row.accountantUserId === key.accountantUserId;

/** MUT-1407 (ADR-474): accountant client records and ranges in memory, one definition with the Postgres one (the contract tests). */
export class MemoryClientRecords implements ClientRecordRepository {
  /** By (accountantUserId, organizationId), the primary key. */
  readonly #rows = new Map<string, ClientRecord>();
  /** By (accountantUserId, category), the primary key. */
  readonly #ranges = new Map<string, RangeRow>();

  constructor(private readonly exists: { person: (userId: string) => boolean; profile: (organizationId: string) => boolean }) {}

  #copy = (r: ClientRecord): ClientRecord => ({ ...r });

  #check(key: DeskKey, organizationId?: string): void {
    if (!this.exists.person(key.accountantUserId)) throw new ForeignKeyViolation('accountant_client_records.accountantUserId');
    if (organizationId !== undefined && !this.exists.profile(organizationId)) throw new ForeignKeyViolation('accountant_client_records.organizationId');
    if (key.officeId !== null && !this.exists.profile(key.officeId)) throw new ForeignKeyViolation('accountant_client_records.officeOrganizationId');
  }

  #find(key: DeskKey, organizationId: string): ClientRecord | undefined {
    return [...this.#rows.values()].find((r) => r.organizationId === organizationId && onDesk(key)(r));
  }

  #store(row: ClientRecord, key: DeskKey): ClientRecord {
    const next = key.officeId !== null ? { ...row, officeOrganizationId: key.officeId } : row;
    this.#rows.set(rowKeyOf(next.accountantUserId, next.organizationId), next);
    return next;
  }

  get: ClientRecordRepository['get'] = async (key, organizationId) => {
    const r = this.#find(key, organizationId);
    return r ? this.#copy(r) : null;
  };

  listFor: ClientRecordRepository['listFor'] = async (key) => [...this.#rows.values()].filter(onDesk(key)).map(this.#copy);

  put: ClientRecordRepository['put'] = async (key, organizationId, write, expectedVersion, at) => {
    this.#check(key, organizationId);
    const existing = this.#find(key, organizationId);
    if (expectedVersion === null && existing) return { kind: 'stale', record: this.#copy(existing) };
    if (expectedVersion !== null && !existing) return { kind: 'not_found' };
    if (existing && existing.version !== expectedVersion) return { kind: 'stale', record: this.#copy(existing) };
    if (write.clientNumber !== undefined && write.clientNumber !== null) {
      const holder = [...this.#rows.values()].find((r) => onDesk(key)(r) && r.clientNumber === write.clientNumber && r.organizationId !== organizationId);
      if (holder) return { kind: 'taken', heldBy: holder.organizationId };
    }
    const base: ClientRecord = existing ?? { accountantUserId: key.accountantUserId, officeOrganizationId: null, organizationId, clientNumber: null, notes: null, identitySeenAt: null, version: 0, createdAt: at, updatedAt: at };
    const next = this.#store(
      {
        ...base,
        ...(write.clientNumber !== undefined ? { clientNumber: write.clientNumber } : {}),
        ...(write.notes !== undefined ? { notes: write.notes } : {}),
        version: base.version + 1,
        updatedAt: at,
      },
      key,
    );
    return { kind: existing ? 'updated' : 'created', record: this.#copy(next) };
  };

  markIdentitySeen: ClientRecordRepository['markIdentitySeen'] = async (key, organizationId, at) => {
    this.#check(key, organizationId);
    const base: ClientRecord = this.#find(key, organizationId) ?? { accountantUserId: key.accountantUserId, officeOrganizationId: null, organizationId, clientNumber: null, notes: null, identitySeenAt: null, version: 1, createdAt: at, updatedAt: at };
    return this.#copy(this.#store({ ...base, identitySeenAt: at, updatedAt: at }, key));
  };

  rangesOf: ClientRecordRepository['rangesOf'] = async (key) => new Map([...this.#ranges.values()].filter(onDesk(key)).map((r) => [r.category, { start: r.start, end: r.end }]));

  setRanges: ClientRecordRepository['setRanges'] = async (key, ranges) => {
    if (!this.exists.person(key.accountantUserId)) throw new ForeignKeyViolation('accountant_numbering_ranges.accountantUserId');
    for (const category of NUMBERING_CATEGORIES) {
      const held = [...this.#ranges.values()].find((r) => r.category === category && onDesk(key)(r));
      const accountantUserId = held?.accountantUserId ?? key.accountantUserId;
      const officeOrganizationId = key.officeId ?? held?.officeOrganizationId ?? null;
      this.#ranges.set(rowKeyOf(accountantUserId, category), { accountantUserId, officeOrganizationId, category, ...ranges[category] });
    }
  };

  /** MUT-1547: the accountant adopts an office: their rows with no office key get it (adoptOffice, the migration's backfill). */
  adoptOffice(accountantUserId: string, officeId: string): void {
    for (const [key, r] of this.#rows) if (r.accountantUserId === accountantUserId && r.officeOrganizationId === null) this.#rows.set(key, { ...r, officeOrganizationId: officeId });
    for (const [key, r] of this.#ranges) if (r.accountantUserId === accountantUserId && r.officeOrganizationId === null) this.#ranges.set(key, { ...r, officeOrganizationId: officeId });
  }

  /** The person is deleted: their records and ranges go (ON DELETE CASCADE). */
  forgetPerson(userId: string): void {
    for (const [key, r] of this.#rows) if (r.accountantUserId === userId) this.#rows.delete(key);
    for (const [key, r] of this.#ranges) if (r.accountantUserId === userId) this.#ranges.delete(key);
  }

  /** Profiles are deleted: their records go (ON DELETE CASCADE); as an office, rows lose the office key (SET NULL). */
  dropProfiles(organizationIds: ReadonlySet<string>): void {
    for (const [key, r] of this.#rows) {
      if (organizationIds.has(r.organizationId)) this.#rows.delete(key);
      else if (r.officeOrganizationId !== null && organizationIds.has(r.officeOrganizationId)) this.#rows.set(key, { ...r, officeOrganizationId: null });
    }
    for (const [key, r] of this.#ranges) if (r.officeOrganizationId !== null && organizationIds.has(r.officeOrganizationId)) this.#ranges.set(key, { ...r, officeOrganizationId: null });
  }
}
