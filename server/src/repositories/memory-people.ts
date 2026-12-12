import { randomUUID } from 'node:crypto';
import { peopleEventOfChange } from '../platform/people/events.js';
import type { AuditEventInput, DirectoryEmployeeRecord, DirectoryWriteResult, EmployeeRecord, PeopleEventRecord, PeopleEventType, PeopleRepository } from './ports.js';

const REPOSITORY_METHODS = ['create', 'update', 'get', 'list', 'listEvents'] as const satisfies ReadonlyArray<keyof PeopleRepository>;

/** The directory view of a payroll row: everything but the job title (payroll's own). */
export function toDirectoryEmployee(row: EmployeeRecord): DirectoryEmployeeRecord {
  const { position: _position, ...directory } = row;
  void _position;
  return { ...directory };
}

/**
 * MUT-1882: the people directory in memory, one definition with the Postgres one (the shared contract tests). It owns
 * the employment rows; payroll (memory-payroll.ts) reads and writes the same map, as `directory_employees` is one table
 * in Postgres, and records its changes in this feed.
 */
export class MemoryPeople implements PeopleRepository {
  /** Payroll's rows and the directory's are the same rows. */
  readonly rows = new Map<string, EmployeeRecord>();
  readonly events: PeopleEventRecord[] = [];
  #seq = 0;
  readonly #appendAudit: (rows: readonly AuditEventInput[], at: Date) => void;

  constructor(appendAudit: (rows: readonly AuditEventInput[], at: Date) => void) {
    this.#appendAudit = appendAudit;
    for (const name of REPOSITORY_METHODS) Object.defineProperty(this, name, { value: (this[name] as (...args: never[]) => unknown).bind(this), enumerable: true, writable: true, configurable: true });
  }

  record(organizationId: string, employeeId: string, type: PeopleEventType, at: Date): void {
    this.events.push({ seq: ++this.#seq, organizationId, employeeId, type, occurredAt: at });
  }

  /** The profile purge (ON DELETE CASCADE): the deleted profiles' rows and feed. */
  dropProfiles(deleted: ReadonlySet<string>): void {
    for (const [key, row] of this.rows) if (deleted.has(row.organizationId)) this.rows.delete(key);
    for (let i = this.events.length - 1; i >= 0; i -= 1) if (deleted.has(this.events[i]!.organizationId)) this.events.splice(i, 1);
  }

  /** PURGE_UNKEYED_USER_COLUMNS: who added an employee, and the linked account, on profiles that survive. */
  forgetUser(userId: string): void {
    for (const row of this.rows.values()) {
      if (row.createdByUserId === userId) row.createdByUserId = null;
      if (row.linkedUserId === userId) row.linkedUserId = null;
    }
  }

  live(organizationId: string, employeeId: string): EmployeeRecord | null {
    const row = this.rows.get(employeeId);
    return row && row.organizationId === organizationId && !row.deletedAt ? row : null;
  }

  duplicate(organizationId: string, digest: string | null | undefined, except: string | null): boolean {
    if (!digest) return false;
    return [...this.rows.values()].some((e) => e.organizationId === organizationId && e.idNumberDigest === digest && e.id !== except);
  }

  async create(input: Parameters<PeopleRepository['create']>[0]): Promise<DirectoryWriteResult> {
    if (this.duplicate(input.organizationId, input.idNumberDigest, null)) return { kind: 'duplicate_id' };
    const { at, audit, ...fields } = input;
    const employee: EmployeeRecord = { id: randomUUID(), ...fields, position: null, createdAt: at, updatedAt: at, deletedAt: null };
    this.rows.set(employee.id, employee);
    this.record(employee.organizationId, employee.id, 'EMPLOYEE_CREATED', at);
    this.#appendAudit(audit.map((row) => ({ ...row, entityId: row.entityId ?? employee.id })), at);
    return { kind: 'ok', employee: toDirectoryEmployee(employee) };
  }

  async update(input: Parameters<PeopleRepository['update']>[0]): Promise<DirectoryWriteResult> {
    const row = this.live(input.organizationId, input.employeeId);
    if (!row) return { kind: 'not_found' };
    if ('idNumberDigest' in input.patch && this.duplicate(input.organizationId, input.patch.idNumberDigest, row.id)) return { kind: 'duplicate_id' };
    const event = peopleEventOfChange(row, input.patch);
    Object.assign(row, input.patch, { updatedAt: input.at });
    if (event) this.record(row.organizationId, row.id, event, input.at);
    this.#appendAudit(input.audit, input.at);
    return { kind: 'ok', employee: toDirectoryEmployee(row) };
  }

  async get(organizationId: string, employeeId: string): Promise<DirectoryEmployeeRecord | null> {
    const row = this.live(organizationId, employeeId);
    return row ? toDirectoryEmployee(row) : null;
  }

  async list(organizationId: string, page: { limit: number; afterId: string | null }): Promise<DirectoryEmployeeRecord[]> {
    return [...this.rows.values()]
      .filter((e) => e.organizationId === organizationId && !e.deletedAt && (page.afterId === null || e.id > page.afterId))
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, page.limit)
      .map(toDirectoryEmployee);
  }

  async listEvents(organizationId: string, page: { afterSeq: number; limit: number }): Promise<PeopleEventRecord[]> {
    return this.events.filter((e) => e.organizationId === organizationId && e.seq > page.afterSeq).slice(0, page.limit).map((e) => ({ ...e }));
  }
}
