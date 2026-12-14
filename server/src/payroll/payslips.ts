import { randomUUID } from 'node:crypto';
import { validationError } from '../agreements/compose.js';
import { checkFile, isDownloadable } from '../attachments/rules.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { monthOf, todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import type { AuditEventInput, EmployeeRecord, PayrollFileRecord, PayslipRecord, PayslipSalary } from '../repositories/ports.js';
import { PayslipReadError, extractPdfLines, readPayslipLines } from './payslip-reader.js';
import { usageEvent } from '../usage/event.js';
import { usageStampFor } from '../usage/plan-of.js';
import { PAYROLL_DOWNLOAD_TTL_SECONDS, payrollStorageKey } from './files.js';
import { activeInMonth } from './month.js';
import { parseIdNumber } from './id-number.js';
import type { PayrollRequest, PayrollService } from './service.js';
import { PAYSLIP_MAX_BYTES } from './schemas.js';

/**
 * MUT-994 (epic MUT-989, ADR-395, ADR-396): payslips, one file per employee and month, filed by the accountant and read
 * by the owner and by the accountant. Files go through the attachments pipeline (signed PUT, verified on complete, MUT-56
 * scan, 60-second downloads). Every change and every download is audited with ids and the month only: never a name, a
 * file name or a number.
 */

const notFound = () => new ApiError('NOT_FOUND', 'Not found');

/** MUT-1575 (ADR-562): the owner and the accountant file, replace, withdraw, read and link payslips alike (the door already decided who may). */
export function payslipView(payslip: PayslipRecord, file: Pick<PayrollFileRecord, 'filename' | 'sizeBytes' | 'scanStatus'> | null, salary: PayslipSalary | null = null) {
  return {
    id: payslip.id,
    employeeId: payslip.employeeId,
    month: payslip.month,
    filename: file?.filename ?? '',
    sizeBytes: file?.sizeBytes ?? 0,
    scanStatus: file?.scanStatus ?? 'PENDING',
    uploadedAt: payslip.uploadedAt.toISOString(),
    uploadedByUserId: payslip.uploadedByUserId,
    salary,
  };
}

export class PayslipService {
  constructor(private readonly payroll: PayrollService) {}

  private get options() {
    return this.payroll.options;
  }

  private get store() {
    return this.options.store;
  }

  private audit(req: PayrollRequest, action: string, entityId: string | null, metadata: Record<string, string | number | boolean | null>): AuditEventInput {
    return { organizationId: req.actor.organization.id, actorType: 'USER', actorId: req.actor.userId, action, entityType: 'payslip', entityId, metadata: { ...metadata, as: req.actor.as }, requestId: req.requestId };
  }

  private async employeeOf(req: PayrollRequest, employeeId: string): Promise<EmployeeRecord> {
    const employee = await this.store.payroll.getEmployee(req.actor.organization.id, employeeId);
    if (!employee) throw notFound();
    return employee;
  }

  /** A month the employee was on the books in, and not after the current one (the profile's calendar). */
  private assertMonth(req: PayrollRequest, employee: EmployeeRecord, month: string): void {
    if (month > monthOf(todayIn(req.actor.organization.timezone, req.now))) throw validationError('MONTH_IN_FUTURE', 'A payslip can’t be filed for a month that has not started', { field: 'month' });
    if (!activeInMonth(employee, month)) throw validationError('EMPLOYEE_NOT_ACTIVE_IN_MONTH', 'The employee was not active in that month', { field: 'month' });
  }

  async list(req: PayrollRequest, employeeId: string) {
    const employee = await this.employeeOf(req, employeeId);
    const rows = await this.store.payroll.listLivePayslips(req.actor.organization.id, employee.id);
    return { items: rows.map(({ payslip, file, salary }) => payslipView(payslip, file, salary)) };
  }

  async start(req: PayrollRequest, employeeId: string, body: { month: string; filename: string; mimeType: string; sizeBytes: number }) {
    const storage = this.payroll.storage();
    const employee = await this.employeeOf(req, employeeId);
    this.assertMonth(req, employee, body.month);
    const file = checkFile({ mimeType: 'application/pdf', sizeBytes: 1, filename: body.filename });
    if (!file.ok) throw validationError(file.reason, `Upload refused: ${file.reason}`);
    if (body.mimeType !== 'application/pdf') throw validationError('MIME_TYPE_UNSUPPORTED', 'Upload refused: MIME_TYPE_UNSUPPORTED');
    if (!Number.isInteger(body.sizeBytes) || body.sizeBytes <= 0 || body.sizeBytes > PAYSLIP_MAX_BYTES) throw validationError('FILE_TOO_LARGE', 'Upload refused: FILE_TOO_LARGE');
    const id = randomUUID();
    const organizationId = req.actor.organization.id;
    const row = await this.store.payroll.startFile({ id, organizationId, employeeId: employee.id, kind: 'PAYSLIP', filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, storageKey: payrollStorageKey(organizationId, id), requestId: req.requestId, at: req.now });
    const upload = await storage.signUpload(row.storageKey, { mimeType: row.mimeType, sizeBytes: row.sizeBytes, ttlSeconds: this.options.uploadTtlSeconds, now: req.now });
    return { fileId: row.id, upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } };
  }

  async complete(req: PayrollRequest, employeeId: string, fileId: string, body: { month: string; batch?: 'SINGLE' | 'BULK' | undefined }) {
    const storage = this.payroll.storage();
    const employee = await this.employeeOf(req, employeeId);
    const organizationId = req.actor.organization.id;
    const file = await this.store.payroll.getFile(organizationId, fileId);
    if (!file || file.employeeId !== employee.id || file.kind !== 'PAYSLIP') throw notFound();
    const existing = await this.store.payroll.getPayslip(organizationId, fileId);
    // A repeat of a completed upload answers as before, whatever the month says now.
    if (!existing) this.assertMonth(req, employee, body.month);
    const generation = file.status === 'READY' ? (file.objectGeneration ?? null) : (await verifyUploadedObject(storage, file)).generation;
    const result = await this.store.payroll.completePayslip({
      organizationId,
      employeeId: employee.id,
      month: body.month,
      fileId: file.id,
      generation,
      userId: req.actor.userId,
      at: req.now,
      uploaded: this.audit(req, 'payroll.payslip.uploaded', fileId, { employeeId: employee.id, month: body.month }),
      replaced: this.audit(req, 'payroll.payslip.replaced', fileId, { employeeId: employee.id, month: body.month }),
    });
    if (result.kind === 'conflict') throw new ApiError('CONFLICT', 'A payslip for this month was filed at the same time; try again', { reason: 'PAYSLIP_CONCURRENT' });
    if (result.kind !== 'ok') throw notFound();
    if (result.filed) await this.meter(req, fileId, body.batch ?? 'SINGLE');
    return payslipView(result.payslip, result.file, await this.salaryOf(req, result.payslip));
  }

  private async salaryOf(req: PayrollRequest, payslip: PayslipRecord): Promise<PayslipSalary | null> {
    if (!payslip.expenseId) return null;
    const rows = await this.store.payroll.listLivePayslips(req.actor.organization.id, payslip.employeeId);
    return rows.find((r) => r.payslip.id === payslip.id)?.salary ?? null;
  }

  /** The live, clean payslip and its employee, or 404; 422 ATTACHMENT_NOT_READY until the scan has passed. */
  private async cleanPayslip(req: PayrollRequest, employeeId: string, payslipId: string) {
    const employee = await this.employeeOf(req, employeeId);
    const payslip = await this.store.payroll.getPayslip(req.actor.organization.id, payslipId);
    if (!payslip || payslip.employeeId !== employee.id || payslip.supersededAt || payslip.withdrawnAt) throw notFound();
    const file = await this.store.payroll.getFile(req.actor.organization.id, payslip.attachmentId);
    if (!file) throw notFound();
    if (!isDownloadable(file, this.options.scanning)) throw validationError('ATTACHMENT_NOT_READY', file.status === 'READY' ? 'The file has not been checked yet' : 'The upload has not been completed', file.status === 'READY' ? { scanStatus: file.scanStatus ?? 'PENDING' } : {});
    return { employee, payslip, file };
  }

  /**
   * MUT-1575 (ADR-562): reads the payslip's text layer and proposes its net pay, and lists the Salaries expenses it could
   * attach to. Nothing is stored. The text, the amount and the name stay in this call: the audit row carries ids, the month
   * and the status code only.
   */
  async read(req: PayrollRequest, employeeId: string, payslipId: string) {
    const storage = this.payroll.storage();
    const { employee, payslip, file } = await this.cleanPayslip(req, employeeId, payslipId);
    const organization = req.actor.organization;
    let reading: ReturnType<typeof readPayslipLines> | null = null;
    try {
      const stream = await storage.read(file.storageKey, file.objectGeneration ?? null);
      if (!stream) throw notFound();
      const bytes = await collect(stream, PAYSLIP_MAX_BYTES);
      reading = readPayslipLines(await extractPdfLines(bytes), { currency: organization.defaultCurrency, month: payslip.month, firstName: employee.firstName, lastName: employee.lastName, idNumberLast4: employee.idNumberLast4 });
    } catch (err) {
      // A file that can't be read is a NONE, not an error: the person types the amount and the payslip still files (AC 5).
      if (!(err instanceof PayslipReadError)) throw err;
    }
    const status = reading?.status ?? 'NONE';
    const netMinor = reading?.netMinor ?? null;
    await this.store.audit.append(this.audit(req, 'payroll.payslip.read', payslip.id, { employeeId: employee.id, month: payslip.month, status }));
    const candidates = netMinor === null ? [] : await this.store.payroll.salaryCandidates(organization.id, { currency: organization.defaultCurrency, amountMinor: netMinor, month: payslip.month });
    return {
      status,
      netMinor: netMinor === null ? null : netMinor.toString(),
      currency: organization.defaultCurrency,
      readMonth: reading?.readMonth ?? null,
      monthAgrees: reading?.monthAgrees ?? null,
      employeeAgrees: reading?.employeeAgrees ?? null,
      candidates: candidates.map((c) => ({ expenseId: c.id, occurredOn: c.occurredOn })),
    };
  }

  /** MUT-1575: links the payslip to the salary expense it proves; repeating the same pair changes nothing. */
  async linkExpense(req: PayrollRequest, employeeId: string, payslipId: string, expenseId: string) {
    const employee = await this.employeeOf(req, employeeId);
    const result = await this.store.payroll.linkPayslipExpense({
      organizationId: req.actor.organization.id,
      employeeId: employee.id,
      payslipId,
      expenseId,
      at: req.now,
      audit: this.audit(req, 'payroll.payslip.expense_linked', payslipId, { employeeId: employee.id, expenseId }),
    });
    if (result.kind === 'not_found' || result.kind === 'expense_not_found') throw notFound();
    if (result.kind === 'linked_elsewhere') throw new ApiError('CONFLICT', 'This payslip or this expense is already linked', { reason: 'EXPENSE_ALREADY_LINKED' });
    const rows = await this.store.payroll.listLivePayslips(req.actor.organization.id, employee.id);
    const row = rows.find((r) => r.payslip.id === payslipId);
    if (!row) throw notFound();
    return payslipView(row.payslip, row.file, row.salary);
  }

  async withdraw(req: PayrollRequest, employeeId: string, payslipId: string): Promise<void> {
    const employee = await this.employeeOf(req, employeeId);
    const payslip = await this.store.payroll.getPayslip(req.actor.organization.id, payslipId);
    if (!payslip || payslip.employeeId !== employee.id) throw notFound();
    const done = await this.store.payroll.withdrawPayslip({ organizationId: req.actor.organization.id, employeeId: employee.id, payslipId, at: req.now, audit: this.audit(req, 'payroll.payslip.withdrawn', payslipId, { employeeId: employee.id, month: payslip.month }) });
    if (!done) throw notFound();
  }

  async download(req: PayrollRequest, employeeId: string, payslipId: string) {
    const storage = this.payroll.storage();
    const employee = await this.employeeOf(req, employeeId);
    const payslip = await this.store.payroll.getPayslip(req.actor.organization.id, payslipId);
    // Only the live payslip: a replaced or withdrawn one is reachable through the audit trail, not here (AC 3).
    if (!payslip || payslip.employeeId !== employee.id || payslip.supersededAt || payslip.withdrawnAt) throw notFound();
    const file = await this.store.payroll.getFile(req.actor.organization.id, payslip.attachmentId);
    if (!file) throw notFound();
    if (!isDownloadable(file, this.options.scanning)) throw validationError('ATTACHMENT_NOT_READY', file.status === 'READY' ? 'The file has not been checked yet' : 'The upload has not been completed', file.status === 'READY' ? { scanStatus: file.scanStatus ?? 'PENDING' } : {});
    const signed = await storage.signDownload(file.storageKey, { filename: file.filename, mimeType: file.mimeType, ttlSeconds: PAYROLL_DOWNLOAD_TTL_SECONDS, now: req.now, disposition: 'attachment', generation: file.objectGeneration ?? null });
    await this.store.audit.append(this.audit(req, 'payroll.payslip.downloaded', payslip.id, { employeeId: employee.id, month: payslip.month }));
    return { url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: file.filename, mimeType: file.mimeType };
  }

  /**
   * MUT-997: which of the candidates found on the device are an employee of this client: only digests leave this
   * method's lookup, and only this profile's employees can match. The body is never logged.
   */
  async matchIds(req: PayrollRequest, candidates: readonly string[]) {
    const digestOf = new Map<string, string>();
    for (const candidate of new Set(candidates)) {
      const parsed = parseIdNumber(candidate);
      if (parsed.ok) digestOf.set(candidate, this.options.vault.digest(parsed.id));
    }
    const found = await this.store.payroll.employeesByIdDigest(req.actor.organization.id, [...new Set(digestOf.values())]);
    const employeeOf = new Map(found.map((e) => [e.idNumberDigest, e.id]));
    return { matches: [...digestOf].flatMap(([candidate, digest]) => (employeeOf.has(digest) ? [{ candidate, employeeId: employeeOf.get(digest)! }] : [])) };
  }

  /** MUT-735: metered, never capped. */
  private async meter(req: PayrollRequest, fileId: string, detail: 'SINGLE' | 'BULK'): Promise<void> {
    const stamp = await usageStampFor(this.store, { organization: req.actor.organization, principal: req.principal, actorUserId: req.actor.userId }, req.now);
    await this.store.usage.record(usageEvent(stamp, { kind: 'PAYSLIP_UPLOADED', detail, entityKey: fileId, organizationId: req.actor.organization.id }, req.now), null);
  }
}

/** A stream's bytes, refusing more than `max` (the payslip cap): a hostile object can't fill the heap. */
async function collect(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new PayslipReadError('too_large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
