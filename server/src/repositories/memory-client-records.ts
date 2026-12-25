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
  /** MUT-1549: office member scopes, by `${officeId}:${userId}`. */
  readonly #scopes = new Map<string, { allClients: boolean; payroll: boolean }>();

  constructor(private readonly exists: { person: (userId: string) => boolean; profile: (organizationId: string) => boolean; customer?: (customerId: string) => boolean }) {}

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
    const base: ClientRecord = existing ?? { accountantUserId: key.accountantUserId, officeOrganizationId: null, organizationId, clientNumber: null, notes: null, identitySeenAt: null, managerUserId: null, customerId: null, customerLinkedAt: null, version: 0, createdAt: at, updatedAt: at };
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
    const base: ClientRecord = this.#find(key, organizationId) ?? { accountantUserId: key.accountantUserId, officeOrganizationId: null, organizationId, clientNumber: null, notes: null, identitySeenAt: null, managerUserId: null, customerId: null, customerLinkedAt: null, version: 1, createdAt: at, updatedAt: at };
    return this.#copy(this.#store({ ...base, identitySeenAt: at, updatedAt: at }, key));
  };

  setManager: ClientRecordRepository['setManager'] = async (key, organizationId, managerUserId, at) => {
    this.#check(key, organizationId);
    if (managerUserId !== null && !this.exists.person(managerUserId)) throw new ForeignKeyViolation('accountant_client_records.managerUserId');
    const base: ClientRecord = this.#find(key, organizationId) ?? { accountantUserId: key.accountantUserId, officeOrganizationId: null, organizationId, clientNumber: null, notes: null, identitySeenAt: null, managerUserId: null, customerId: null, customerLinkedAt: null, version: 1, createdAt: at, updatedAt: at };
    return this.#copy(this.#store({ ...base, managerUserId, updatedAt: at }, key));
  };

  setCustomerLink: ClientRecordRepository['setCustomerLink'] = async (key, organizationId, customerId, at) => {
    this.#check(key, organizationId);
    if (customerId !== null && this.exists.customer && !this.exists.customer(customerId)) throw new ForeignKeyViolation('accountant_client_records.customerId');
    const existing = this.#find(key, organizationId);
    const officeId = key.officeId ?? existing?.officeOrganizationId ?? null;
    if (customerId !== null && officeId !== null) {
      const holder = [...this.#rows.values()].find((r) => r.officeOrganizationId === officeId && r.customerId === customerId && r.organizationId !== organizationId);
      if (holder) return { kind: 'taken', heldBy: holder.organizationId };
    }
    const base: ClientRecord = existing ?? { accountantUserId: key.accountantUserId, officeOrganizationId: null, organizationId, clientNumber: null, notes: null, identitySeenAt: null, managerUserId: null, customerId: null, customerLinkedAt: null, version: 1, createdAt: at, updatedAt: at };
    return { kind: 'set', record: this.#copy(this.#store({ ...base, customerId, customerLinkedAt: base.customerLinkedAt ?? at, updatedAt: at }, key)) };
  };

  clientsOfCustomers: ClientRecordRepository['clientsOfCustomers'] = async (officeId, customerIds) => {
    const wanted = new Set(customerIds);
    return new Map([...this.#rows.values()].filter((r) => r.officeOrganizationId === officeId && r.customerId !== null && wanted.has(r.customerId)).map((r) => [r.customerId as string, r.organizationId]));
  };

  managedBy: ClientRecordRepository['managedBy'] = async (officeId, userId) =>
    [...this.#rows.values()].filter((r) => r.officeOrganizationId === officeId && r.managerUserId === userId).map((r) => r.organizationId);

  reassignManager: ClientRecordRepository['reassignManager'] = async (officeId, fromUserId, toUserId, at) => {
    if (toUserId !== null && !this.exists.person(toUserId)) throw new ForeignKeyViolation('accountant_client_records.managerUserId');
    let moved = 0;
    for (const r of this.#rows.values()) {
      if (r.officeOrganizationId === officeId && r.managerUserId === fromUserId) {
        r.managerUserId = toUserId;
        r.updatedAt = at;
        moved++;
      }
    }
    return moved;
  };

  dropMember: ClientRecordRepository['dropMember'] = async (officeId, userId) => {
    for (const r of this.#rows.values()) if (r.officeOrganizationId === officeId && r.managerUserId === userId) r.managerUserId = null;
    this.#scopes.delete(`${officeId}:${userId}`);
  };

  allClientsOf: ClientRecordRepository['allClientsOf'] = async (officeId, userId) => this.#scopes.get(`${officeId}:${userId}`)?.allClients ?? false;

  setAllClients: ClientRecordRepository['setAllClients'] = async (officeId, userId, allClients) => this.#setScope(officeId, userId, { allClients });

  payrollAllowed: ClientRecordRepository['payrollAllowed'] = async (officeId, userId) => this.#scopes.get(`${officeId}:${userId}`)?.payroll ?? false;

  setPayrollAllowed: ClientRecordRepository['setPayrollAllowed'] = async (officeId, userId, payroll) => this.#setScope(officeId, userId, { payroll });

  payrollAllowedIn: ClientRecordRepository['payrollAllowedIn'] = async (officeId) =>
    [...this.#scopes].filter(([key, scope]) => scope.payroll && key.startsWith(`${officeId}:`)).map(([key]) => key.slice(officeId.length + 1));

  /** MUT-2574: their role in the office changed, so an owner decides about payroll again (the Prisma store's `endStaffPayroll`). */
  endStaffPayroll(officeId: string, userId: string): void {
    const scope = this.#scopes.get(`${officeId}:${userId}`);
    if (scope) scope.payroll = false;
  }

  #setScope(officeId: string, userId: string, change: Partial<{ allClients: boolean; payroll: boolean }>): void {
    if (!this.exists.person(userId)) throw new ForeignKeyViolation('office_member_scopes.userId');
    if (!this.exists.profile(officeId)) throw new ForeignKeyViolation('office_member_scopes.officeOrganizationId');
    this.#scopes.set(`${officeId}:${userId}`, { allClients: false, payroll: false, ...this.#scopes.get(`${officeId}:${userId}`), ...change });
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
