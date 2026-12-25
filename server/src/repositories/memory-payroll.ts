import { randomUUID } from 'node:crypto';
import { addMonths, endOfMonth, type IsoDate, type IsoMonth } from '../dates.js';
import { presetNameKeys } from '../expenses/presets.js';
import type {
  AttachmentRecord,
  AuditEventInput,
  EmployeeChecklistItemRecord,
  EmployeeRecord,
  EmployeeUploadLinkRecord,
  EmployeeWriteResult,
  NewChecklistItem,
  PayrollFileKind,
  PayrollFileRecord,
  PayrollRepository,
  PayslipRecord,
  PayslipSalary,
  SalaryCandidate,
} from './ports.js';
import { categoryNameKey as categoryNameKeyOf } from '../expenses/names.js';
import { peopleEventOfChange } from '../platform/people/events.js';
import type { MemoryPeople } from './memory-people.js';

/** The attachment kinds payroll owns (ADR-396): `attachments` never reads them, and payroll reads nothing else. */
export const PAYROLL_FILE_KINDS: readonly PayrollFileKind[] = ['EMPLOYEE_DOCUMENT', 'PAYSLIP'];
export const isPayrollKind = (kind: string): kind is PayrollFileKind => (PAYROLL_FILE_KINDS as readonly string[]).includes(kind);

/** A row of the memory store's files map that payroll wrote: an attachment with its employee. */
type FileRow = AttachmentRecord & { employeeId?: string | null };

const REPOSITORY_METHODS = [
  'createEmployee',
  'updateEmployee',
  'deleteEmployee',
  'getEmployee',
  'listEmployees',
  'countActiveEmployees',
  'listItems',
  'itemsOf',
  'setItemStatus',
  'startFile',
  'getFile',
  'completeItemFile',
  'listFiles',
  'recordIdView',
  'createUploadLink',
  'revokeUploadLinks',
  'currentUploadLink',
  'findUploadLinkByDigest',
  'completePayslip',
  'getPayslip',
  'listLivePayslips',
  'withdrawPayslip',
  'monthStatusOf',
  'linkPayslipExpense',
  'salaryCandidates',
  'salariesWithoutPayslip',
  'employeesByIdDigest',
  'listPurgeable',
  'claimForPurge',
  'listFileKeys',
  'purgeEmployee',
] as const satisfies ReadonlyArray<keyof PayrollRepository>;

/** MUT-1575: what payroll reads of the memory store's expenses and categories (Postgres joins them). */
export interface SalaryExpenseSource {
  /** A live (not deleted) expense of any profile, or undefined. */
  expense(id: string): { id: string; organizationId: string; occurredOn: IsoDate; amountMinor: bigint; currency: string; approval: string; paidWith: string | null; billPaymentId: string | null; categoryName: string | null } | undefined;
  /** Every live expense of the profile. */
  expensesOf(organizationId: string): Array<NonNullable<ReturnType<SalaryExpenseSource['expense']>>>;
}

const GROUP_ORDER = { START: 0, LEAVING: 1 } as const;
const byGroupThenOrder = (a: EmployeeChecklistItemRecord, b: EmployeeChecklistItemRecord) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.sortOrder - b.sortOrder;
const byName = (a: EmployeeRecord, b: EmployeeRecord) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName) || a.id.localeCompare(b.id);

/**
 * MUT-992 (epic MUT-989): payroll in memory, one definition with the Postgres one (the shared contract tests). Files
 * live in the store's own files map (so the MUT-56 scan sweep and the profile purge see them, as in Postgres where they
 * are rows of `attachments`), and audit rows go to the store's event list. Each method is synchronous between its
 * reads and writes, standing in for the transaction.
 */
export class MemoryPayroll implements PayrollRepository {
  /** The directory's rows (MUT-1882): payroll's employees are the same rows, and its changes go to the directory's feed. */
  readonly #employees: Map<string, EmployeeRecord>;
  readonly #people: MemoryPeople;
  readonly #items = new Map<string, EmployeeChecklistItemRecord>();
  readonly #links = new Map<string, EmployeeUploadLinkRecord>();
  readonly #payslips = new Map<string, PayslipRecord>();

  readonly #files: Map<string, AttachmentRecord>;
  readonly #appendAudit: (rows: readonly AuditEventInput[], at: Date) => void;
  readonly #auditRows: () => ReadonlyArray<AuditEventInput & { createdAt: Date }>;

  /** MUT-1901: the employee's Form 101 versions go with the employee (ON DELETE CASCADE in Postgres). */
  readonly #onEmployeePurged: (employeeId: string) => void;
  readonly #expenses: SalaryExpenseSource | null;

  constructor(files: Map<string, AttachmentRecord>, appendAudit: (rows: readonly AuditEventInput[], at: Date) => void, auditRows: () => ReadonlyArray<AuditEventInput & { createdAt: Date }>, people: MemoryPeople, onEmployeePurged: (employeeId: string) => void = () => {}, expenses: SalaryExpenseSource | null = null) {
    this.#expenses = expenses;
    this.#people = people;
    this.#employees = people.rows;
    this.#onEmployeePurged = onEmployeePurged;
    this.#files = files;
    this.#appendAudit = appendAudit;
    this.#auditRows = auditRows;
    // The repository's methods as own properties, like every other memory repository (the guard's catalog test reads them).
    for (const name of REPOSITORY_METHODS) Object.defineProperty(this, name, { value: (this[name] as (...args: never[]) => unknown).bind(this), enumerable: true, writable: true, configurable: true });
  }

  /** The profile purge (ON DELETE CASCADE in Postgres): every employee and item of the deleted profiles. */
  dropProfiles(deleted: ReadonlySet<string>): void {
    this.#people.dropProfiles(deleted);
    for (const [key, row] of this.#items) if (deleted.has(row.organizationId)) this.#items.delete(key);
    for (const [key, row] of this.#links) if (deleted.has(row.organizationId)) this.#links.delete(key);
    for (const [key, row] of this.#payslips) if (deleted.has(row.organizationId)) this.#payslips.delete(key);
  }

  /** PURGE_UNKEYED_USER_COLUMNS: who added an employee or set an item, on profiles that survive. */
  forgetUser(userId: string): void {
    this.#people.forgetUser(userId);
    for (const row of this.#items.values()) if (row.statusByUserId === userId) row.statusByUserId = null;
    for (const row of this.#links.values()) if (row.createdByUserId === userId) row.createdByUserId = null;
    for (const row of this.#payslips.values()) if (row.uploadedByUserId === userId) row.uploadedByUserId = null;
  }

  #live(organizationId: string, employeeId: string): EmployeeRecord | null {
    const row = this.#employees.get(employeeId);
    return row && row.organizationId === organizationId && !row.deletedAt ? row : null;
  }

  #addItems(organizationId: string, employeeId: string, items: readonly NewChecklistItem[]): void {
    const existing = new Set([...this.#items.values()].filter((i) => i.employeeId === employeeId).map((i) => i.itemKey));
    for (const item of items) {
      if (existing.has(item.itemKey)) continue;
      const id = randomUUID();
      this.#items.set(id, { id, organizationId, employeeId, ...item, status: 'PENDING', attachmentId: null, statusByUserId: null, statusAt: null });
    }
  }

  #item(organizationId: string, employeeId: string, itemKey: string): EmployeeChecklistItemRecord | null {
    return [...this.#items.values()].find((i) => i.organizationId === organizationId && i.employeeId === employeeId && i.itemKey === itemKey) ?? null;
  }

  #fileView(row: FileRow): PayrollFileRecord | null {
    const kind: string = row.kind;
    if (!isPayrollKind(kind) || !row.employeeId) return null;
    return {
      id: row.id,
      organizationId: row.organizationId,
      employeeId: row.employeeId,
      kind,
      filename: row.filename,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      storageKey: row.storageKey,
      status: row.status,
      createdAt: row.createdAt,
      completedAt: row.completedAt,
      deletedAt: row.deletedAt,
      scanStatus: row.scanStatus ?? 'PENDING',
      objectGeneration: row.objectGeneration ?? null,
      scanAttempts: row.scanAttempts ?? 0,
      scanLeaseUntil: row.scanLeaseUntil ?? null,
      scanQueuedAt: row.scanQueuedAt ?? null,
      scannedAt: row.scannedAt ?? null,
      scanEngine: row.scanEngine ?? null,
    };
  }

  async createEmployee(input: Parameters<PayrollRepository['createEmployee']>[0]): Promise<EmployeeWriteResult> {
    const existing = this.#people.holderOf(input.organizationId, input.idNumberDigest, null);
    if (existing) return { kind: 'duplicate_id', existing };
    const { items, at, audit, ...fields } = input;
    const employee: EmployeeRecord = { id: randomUUID(), ...fields, linkedUserId: fields.linkedUserId ?? null, createdAt: at, updatedAt: at, deletedAt: null };
    this.#employees.set(employee.id, employee);
    this.#people.record(employee.organizationId, employee.id, 'EMPLOYEE_CREATED', at);
    this.#addItems(employee.organizationId, employee.id, items);
    this.#appendAudit(audit.map((row) => ({ ...row, entityId: row.entityId ?? employee.id })), at);
    return { kind: 'ok', employee: { ...employee } };
  }

  async updateEmployee(input: Parameters<PayrollRepository['updateEmployee']>[0]): Promise<EmployeeWriteResult> {
    const row = this.#live(input.organizationId, input.employeeId);
    if (!row) return { kind: 'not_found' };
    const existing = 'idNumberDigest' in input.patch ? this.#people.holderOf(input.organizationId, input.patch.idNumberDigest, row.id) : null;
    if (existing) return { kind: 'duplicate_id', existing };
    const { position: _position, ...identity } = input.patch;
    void _position;
    const event = peopleEventOfChange(row, identity);
    Object.assign(row, input.patch, { updatedAt: input.at });
    if (event) this.#people.record(row.organizationId, row.id, event, input.at);
    this.#addItems(row.organizationId, row.id, input.addItems);
    this.#appendAudit(input.audit, input.at);
    return { kind: 'ok', employee: { ...row } };
  }

  async deleteEmployee(input: Parameters<PayrollRepository['deleteEmployee']>[0]): Promise<boolean> {
    const row = this.#live(input.organizationId, input.employeeId);
    if (!row) return false;
    Object.assign(row, { deletedAt: input.at, updatedAt: input.at, idNumberSealed: null, idNumberDigest: null, idNumberLast4: null });
    this.#people.record(row.organizationId, row.id, 'EMPLOYEE_ENDED', input.at);
    this.#appendAudit(input.audit, input.at);
    return true;
  }

  async getEmployee(organizationId: string, employeeId: string): Promise<EmployeeRecord | null> {
    const row = this.#live(organizationId, employeeId);
    return row ? { ...row } : null;
  }

  async listEmployees(organizationId: string): Promise<EmployeeRecord[]> {
    return [...this.#employees.values()].filter((e) => e.organizationId === organizationId && !e.deletedAt).sort(byName).map((e) => ({ ...e }));
  }

  async countActiveEmployees(organizationId: string, today: IsoDate): Promise<number> {
    return [...this.#employees.values()].filter((e) => e.organizationId === organizationId && !e.deletedAt && (e.endOn === null || e.endOn >= today)).length;
  }

  async listItems(organizationId: string, employeeId: string): Promise<EmployeeChecklistItemRecord[]> {
    return [...this.#items.values()].filter((i) => i.organizationId === organizationId && i.employeeId === employeeId).sort(byGroupThenOrder).map((i) => ({ ...i }));
  }

  async itemsOf(organizationId: string, employeeIds: readonly string[]): Promise<Map<string, EmployeeChecklistItemRecord[]>> {
    const out = new Map<string, EmployeeChecklistItemRecord[]>(employeeIds.map((id) => [id, []]));
    for (const item of [...this.#items.values()].sort(byGroupThenOrder)) {
      if (item.organizationId === organizationId) out.get(item.employeeId)?.push({ ...item });
    }
    return out;
  }

  async setItemStatus(input: Parameters<PayrollRepository['setItemStatus']>[0]): ReturnType<PayrollRepository['setItemStatus']> {
    if (!this.#live(input.organizationId, input.employeeId)) return { kind: 'not_found' };
    const item = this.#item(input.organizationId, input.employeeId, input.itemKey);
    if (!item) return { kind: 'not_found' };
    if (input.status === 'CONFIRMED' && !item.attachmentId) return { kind: 'no_file' };
    item.status = input.status === 'PENDING' ? (item.attachmentId ? 'UPLOADED' : 'PENDING') : input.status;
    item.statusByUserId = input.userId;
    item.statusAt = input.at;
    this.#appendAudit(input.audit, input.at);
    return { kind: 'ok', item: { ...item } };
  }

  async startFile(input: Parameters<PayrollRepository['startFile']>[0]): Promise<PayrollFileRecord> {
    const row: FileRow = {
      id: input.id,
      organizationId: input.organizationId,
      // The store's own type knows the three API kinds; the row is filtered out of every `attachments` read by its kind.
      kind: input.kind as unknown as AttachmentRecord['kind'],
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
      scanStatus: 'PENDING',
      objectGeneration: null,
      scanAttempts: 0,
      scanLeaseUntil: null,
      scanQueuedAt: null,
      scannedAt: null,
      scanEngine: null,
      employeeId: input.employeeId,
    };
    this.#files.set(row.id, row);
    return this.#fileView(row)!;
  }

  async getFile(organizationId: string, fileId: string): Promise<PayrollFileRecord | null> {
    const row = this.#files.get(fileId) as FileRow | undefined;
    if (!row || row.organizationId !== organizationId || row.deletedAt) return null;
    return this.#fileView(row);
  }

  async completeItemFile(input: Parameters<PayrollRepository['completeItemFile']>[0]): ReturnType<PayrollRepository['completeItemFile']> {
    if (!this.#live(input.organizationId, input.employeeId)) return { kind: 'not_found' };
    const item = this.#item(input.organizationId, input.employeeId, input.itemKey);
    const row = this.#files.get(input.fileId) as FileRow | undefined;
    if (!item || !row || row.organizationId !== input.organizationId || row.employeeId !== input.employeeId || row.kind !== ('EMPLOYEE_DOCUMENT' as string) || row.deletedAt) return { kind: 'not_found' };
    if (item.attachmentId === row.id && row.status === 'READY') return { kind: 'ok', item: { ...item }, file: this.#fileView(row)! };
    if (row.status !== 'READY') Object.assign(row, { status: 'READY', completedAt: input.at, objectGeneration: input.generation });
    const previous = item.attachmentId ? this.#files.get(item.attachmentId) : undefined;
    if (previous && previous.id !== row.id && !previous.deletedAt) previous.deletedAt = input.at;
    Object.assign(item, { attachmentId: row.id, status: 'UPLOADED', statusByUserId: input.userId, statusAt: input.at });
    const link = input.linkId ? this.#links.get(input.linkId) : undefined;
    if (link) Object.assign(link, { uploadsCount: link.uploadsCount + 1, lastUsedAt: input.at });
    this.#appendAudit(input.audit, input.at);
    return { kind: 'ok', item: { ...item }, file: this.#fileView(row)! };
  }

  async listFiles(organizationId: string, employeeId: string): Promise<PayrollFileRecord[]> {
    return [...this.#files.values()]
      .map((row) => row as FileRow)
      .filter((row) => row.organizationId === organizationId && row.employeeId === employeeId && !row.deletedAt)
      .flatMap((row) => this.#fileView(row) ?? [])
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  }

  async recordIdView(input: Parameters<PayrollRepository['recordIdView']>[0]): Promise<boolean> {
    const seen = this.#auditRows().some(
      (e) => e.organizationId === input.organizationId && e.action === input.audit.action && e.entityId === input.employeeId && e.actorId === input.userId && e.createdAt.getTime() >= input.dayStart.getTime(),
    );
    if (seen) return false;
    this.#appendAudit([input.audit], input.at);
    return true;
  }

  #revokeLinks(organizationId: string, employeeId: string, at: Date, revokedAudit: AuditEventInput): number {
    let n = 0;
    for (const link of this.#links.values()) {
      if (link.organizationId !== organizationId || link.employeeId !== employeeId || link.revokedAt) continue;
      link.revokedAt = at;
      this.#appendAudit([{ ...revokedAudit, entityId: link.id }], at);
      n++;
    }
    return n;
  }

  async createUploadLink(input: Parameters<PayrollRepository['createUploadLink']>[0]): ReturnType<PayrollRepository['createUploadLink']> {
    if (!this.#live(input.organizationId, input.employeeId)) return { kind: 'not_found' };
    this.#revokeLinks(input.organizationId, input.employeeId, input.at, input.revokedAudit);
    const link: EmployeeUploadLinkRecord = { id: input.id, organizationId: input.organizationId, employeeId: input.employeeId, tokenDigest: input.tokenDigest, expiresAt: input.expiresAt, revokedAt: null, createdByUserId: input.createdByUserId, createdAt: input.at, uploadsCount: 0, lastUsedAt: null };
    this.#links.set(link.id, link);
    this.#appendAudit(input.audit.map((row) => ({ ...row, entityId: row.entityId ?? link.id })), input.at);
    return { kind: 'ok', link: { ...link } };
  }

  async revokeUploadLinks(input: Parameters<PayrollRepository['revokeUploadLinks']>[0]): Promise<number> {
    return this.#revokeLinks(input.organizationId, input.employeeId, input.at, input.revokedAudit);
  }

  async currentUploadLink(organizationId: string, employeeId: string): Promise<EmployeeUploadLinkRecord | null> {
    const link = [...this.#links.values()].find((l) => l.organizationId === organizationId && l.employeeId === employeeId && !l.revokedAt);
    return link ? { ...link } : null;
  }

  async findUploadLinkByDigest(tokenDigest: string): Promise<EmployeeUploadLinkRecord | null> {
    const link = [...this.#links.values()].find((l) => l.tokenDigest === tokenDigest);
    return link ? { ...link } : null;
  }
  #livePayslip(employeeId: string, month: string): PayslipRecord | undefined {
    return [...this.#payslips.values()].find((p) => p.employeeId === employeeId && p.month === month && !p.supersededAt && !p.withdrawnAt);
  }

  async completePayslip(input: Parameters<PayrollRepository['completePayslip']>[0]): ReturnType<PayrollRepository['completePayslip']> {
    if (!this.#live(input.organizationId, input.employeeId)) return { kind: 'not_found' };
    const row = this.#files.get(input.fileId) as FileRow | undefined;
    if (!row || row.organizationId !== input.organizationId || row.employeeId !== input.employeeId || row.kind !== ('PAYSLIP' as string) || row.deletedAt) return { kind: 'not_found' };
    const existing = this.#payslips.get(row.id);
    if (existing) return existing.employeeId === input.employeeId && existing.month === input.month ? { kind: 'ok', payslip: { ...existing }, file: this.#fileView(row)!, replacedPayslipId: null, filed: false } : { kind: 'not_found' };
    if (row.status !== 'READY') Object.assign(row, { status: 'READY', completedAt: input.at, objectGeneration: input.generation });
    const previous = this.#livePayslip(input.employeeId, input.month);
    // A replacement proves the same salary expense (ADR-628 d3): the earlier row gives its link up (one live payslip per expense).
    const inherited = previous?.expenseId ?? null;
    if (previous) Object.assign(previous, { supersededAt: input.at, expenseId: null });
    
    const payslip: PayslipRecord = { id: row.id, organizationId: input.organizationId, employeeId: input.employeeId, month: input.month, attachmentId: row.id, uploadedByUserId: input.userId, uploadedAt: input.at, supersededAt: null, withdrawnAt: null, expenseId: inherited };
    this.#payslips.set(payslip.id, payslip);
    const audit = previous ? { ...input.replaced, metadata: { ...input.replaced.metadata, replacedPayslipId: previous.id } } : input.uploaded;
    this.#appendAudit([{ ...audit, entityId: payslip.id }], input.at);
    return { kind: 'ok', payslip: { ...payslip }, file: this.#fileView(row)!, replacedPayslipId: previous?.id ?? null, filed: true };
  }

  async getPayslip(organizationId: string, payslipId: string): Promise<PayslipRecord | null> {
    const row = this.#payslips.get(payslipId);
    return row && row.organizationId === organizationId ? { ...row } : null;
  }

  async listLivePayslips(organizationId: string, employeeId: string): ReturnType<PayrollRepository['listLivePayslips']> {
    return [...this.#payslips.values()]
      .filter((p) => p.organizationId === organizationId && p.employeeId === employeeId && !p.supersededAt && !p.withdrawnAt)
      .sort((a, b) => b.month.localeCompare(a.month) || a.id.localeCompare(b.id))
      .map((p) => {
        const file = this.#files.get(p.attachmentId) as FileRow | undefined;
        return { payslip: { ...p }, file: file && !file.deletedAt ? this.#fileView(file) : null, salary: this.#salaryOf(p) };
      });
  }

  async withdrawPayslip(input: Parameters<PayrollRepository['withdrawPayslip']>[0]): Promise<boolean> {
    const row = this.#payslips.get(input.payslipId);
    if (!row || row.organizationId !== input.organizationId || row.employeeId !== input.employeeId || row.supersededAt || row.withdrawnAt || !this.#live(input.organizationId, input.employeeId)) return false;
    row.withdrawnAt = input.at;
    this.#appendAudit([{ ...input.audit, entityId: row.id }], input.at);
    return true;
  }

  #salaryOf(p: PayslipRecord): PayslipSalary | null {
    const expense = p.expenseId ? this.#expenses?.expense(p.expenseId) : undefined;
    return p.expenseId && expense ? { expenseId: p.expenseId, paid: expense.paidWith !== null } : null;
  }

  /** MUT-2431: the live payslip of a month with its file's scan and the day it was paid, as Postgres joins them for a filed month of hours. */
  livePayslipFacts(organizationId: string, employeeId: string, month: string, scanning: boolean): { id: string; scan: 'passed' | 'pending' | 'failed'; paidOn: IsoDate | null } | null {
    const p = this.#livePayslip(employeeId, month);
    if (!p || p.organizationId !== organizationId) return null;
    const file = this.#files.get(p.attachmentId);
    const ready = file && file.status === 'READY' && !file.deletedAt;
    const scan = !ready ? 'failed' : !scanning || file.scanStatus === 'CLEAN' ? 'passed' : (file.scanStatus ?? 'PENDING') === 'PENDING' ? 'pending' : 'failed';
    const expense = p.expenseId ? this.#expenses?.expense(p.expenseId) : undefined;
    return { id: p.id, scan, paidOn: expense && expense.organizationId === organizationId && expense.paidWith !== null ? expense.occurredOn : null };
  }

  payslipFiledAt(payslipId: string): Date | null {
    return this.#payslips.get(payslipId)?.uploadedAt ?? null;
  }

  /** The expense ids a live payslip proves (Needs receipt and Books check read it; Postgres: the partial unique index's rows). */
  hasLivePayslipFor(expenseId: string): boolean {
    for (const p of this.#payslips.values()) if (p.expenseId === expenseId && !p.supersededAt && !p.withdrawnAt) return true;
    return false;
  }

  async linkPayslipExpense(input: Parameters<PayrollRepository['linkPayslipExpense']>[0]): ReturnType<PayrollRepository['linkPayslipExpense']> {
    if (!this.#live(input.organizationId, input.employeeId)) return { kind: 'not_found' };
    const row = this.#payslips.get(input.payslipId);
    if (!row || row.organizationId !== input.organizationId || row.employeeId !== input.employeeId || row.supersededAt || row.withdrawnAt) return { kind: 'not_found' };
    if (row.expenseId === input.expenseId) return { kind: 'ok', payslip: { ...row } };
    if (row.expenseId !== null) return { kind: 'linked_elsewhere' };
    const expense = this.#expenses?.expense(input.expenseId);
    if (!expense || expense.organizationId !== input.organizationId) return { kind: 'expense_not_found' };
    if (this.hasLivePayslipFor(expense.id)) return { kind: 'linked_elsewhere' };
    row.expenseId = expense.id;
    this.#appendAudit([{ ...input.audit, entityId: row.id }], input.at);
    return { kind: 'ok', payslip: { ...row } };
  }

  #salaryRows(organizationId: string): Array<SalaryCandidate & { amountMinor: bigint; currency: string }> {
    const names = new Set(presetNameKeys('salaries'));
    return (this.#expenses?.expensesOf(organizationId) ?? [])
      .filter((e) => e.approval === 'APPROVED' && e.billPaymentId === null && e.categoryName !== null && names.has(categoryNameKeyOf(e.categoryName)) && !this.hasLivePayslipFor(e.id))
      .map((e) => ({ id: e.id, occurredOn: e.occurredOn, amountMinor: e.amountMinor, currency: e.currency }));
  }

  async salaryCandidates(organizationId: string, input: Parameters<PayrollRepository['salaryCandidates']>[1]): ReturnType<PayrollRepository['salaryCandidates']> {
    const from = `${input.month}-01` as IsoDate;
    const to = endOfMonth(`${addMonths(input.month as IsoMonth, 1)}-01` as IsoDate);
    return this.#salaryRows(organizationId)
      .filter((e) => e.currency === input.currency && e.amountMinor === input.amountMinor && e.occurredOn >= from && e.occurredOn <= to)
      .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id))
      .slice(0, 5)
      .map(({ id, occurredOn }) => ({ id, occurredOn }));
  }

  async salariesWithoutPayslip(organizationId: string, range: Parameters<PayrollRepository['salariesWithoutPayslip']>[1]): ReturnType<PayrollRepository['salariesWithoutPayslip']> {
    return this.#salaryRows(organizationId)
      .filter((e) => e.occurredOn >= range.from && e.occurredOn <= range.to)
      .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.id.localeCompare(a.id))
      .map(({ id, occurredOn }) => ({ id, occurredOn }));
  }

  async monthStatusOf(organizationIds: readonly string[], month: string, monthStart: IsoDate, monthEnd: IsoDate): ReturnType<PayrollRepository['monthStatusOf']> {
    const wanted = new Set(organizationIds);
    const out = new Map<string, { active: number; withPayslip: number; paid: number }>();
    for (const e of this.#employees.values()) {
      if (!wanted.has(e.organizationId) || e.deletedAt || e.startOn > monthEnd || (e.endOn !== null && e.endOn < monthStart)) continue;
      const entry = out.get(e.organizationId) ?? { active: 0, withPayslip: 0, paid: 0 };
      entry.active += 1;
      const live = this.#livePayslip(e.id, month);
      if (live) entry.withPayslip += 1;
      if (live && this.#salaryOf(live)?.paid) entry.paid += 1;
      out.set(e.organizationId, entry);
    }
    return out;
  }

  async employeesByIdDigest(organizationId: string, digests: readonly string[]): Promise<Array<{ id: string; idNumberDigest: string }>> {
    const wanted = new Set(digests);
    return [...this.#employees.values()].flatMap((e) => (e.organizationId === organizationId && !e.deletedAt && e.idNumberDigest && wanted.has(e.idNumberDigest) ? [{ id: e.id, idNumberDigest: e.idNumberDigest }] : []));
  }

  async listPurgeable(input: Parameters<PayrollRepository['listPurgeable']>[0]): Promise<Array<{ id: string; organizationId: string }>> {
    return [...this.#employees.values()]
      .filter((e) => e.endOn !== null && e.endOn <= input.endedOnOrBefore)
      .sort((a, b) => (a.endOn as string).localeCompare(b.endOn as string) || a.id.localeCompare(b.id))
      .slice(0, input.limit)
      .map((e) => ({ id: e.id, organizationId: e.organizationId }));
  }

  async claimForPurge(input: Parameters<PayrollRepository['claimForPurge']>[0]): Promise<boolean> {
    const row = this.#employees.get(input.employeeId);
    if (!row || row.organizationId !== input.organizationId || row.endOn === null || row.endOn > input.endedOnOrBefore) return false;
    if (!row.deletedAt) Object.assign(row, { deletedAt: input.at, updatedAt: input.at, idNumberSealed: null, idNumberDigest: null, idNumberLast4: null });
    return true;
  }

  async listFileKeys(organizationId: string, employeeId: string): Promise<string[]> {
    return [...this.#files.values()].map((row) => row as FileRow).filter((row) => row.organizationId === organizationId && row.employeeId === employeeId && isPayrollKind(row.kind)).map((row) => row.storageKey);
  }

  async purgeEmployee(input: Parameters<PayrollRepository['purgeEmployee']>[0]): Promise<{ files: number; payslips: number } | null> {
    const row = this.#employees.get(input.employeeId);
    if (!row || row.organizationId !== input.organizationId || !row.deletedAt || row.endOn === null || row.endOn > input.endedOnOrBefore) return null;
    let payslips = 0;
    for (const [key, p] of this.#payslips) {
      if (p.employeeId !== row.id) continue;
      this.#payslips.delete(key);
      payslips += 1;
    }
    for (const [key, i] of this.#items) if (i.employeeId === row.id) this.#items.delete(key);
    for (const [key, l] of this.#links) if (l.employeeId === row.id) this.#links.delete(key);
    let files = 0;
    for (const [key, f] of this.#files) {
      const file = f as FileRow;
      if (file.organizationId !== input.organizationId || file.employeeId !== row.id || !isPayrollKind(file.kind)) continue;
      this.#files.delete(key);
      files += 1;
    }
    this.#employees.delete(row.id);
    this.#onEmployeePurged(row.id);
    this.#appendAudit([input.audit], input.at);
    return { files, payslips };
  }
}
