import { randomUUID } from 'node:crypto';
import type { IsoDate } from '../dates.js';
import { assertIsoDate, validationError } from '../agreements/compose.js';
import { isDownloadable } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import { idNumberTaken } from '../platform/people/id-taken.js';
import type {
  AuditEventInput,
  EmployeeChecklistItemRecord,
  EmployeePatch,
  EmployeeRecord,
  LedgerStore,
  PayrollFileRecord,
} from '../repositories/ports.js';
import { usageEvent } from '../usage/event.js';
import { stockLimitOf } from '../usage/caps.js';
import type { DoorPrincipal } from '../usage/kinds.js';
import { usageStampFor } from '../usage/plan-of.js';
import type { PayrollActor } from './access.js';
import { checkPayrollFile, PAYROLL_DOWNLOAD_TTL_SECONDS, payrollStorageKey } from './files.js';
import { parseIdNumber, type IdNumberType, type IdNumberVault } from './id-number.js';
import { currentTemplate, itemsToCopy, templateItemOf } from './templates/index.js';
import { newUploadToken, uploadLinkExpiry, uploadTokenDigest } from './links.js';
import { rulesOf } from '../jurisdictions/index.js';

/**
 * MUT-992 (epic MUT-989, ADR-395, ADR-396): the one payroll service both doors call, so the owner and the accountant can
 * never drift apart. Every write and every read of a file or of a full ID number writes an audit row with ids, item keys
 * and codes only (never a name, an ID number or a file name); the actor is the signed-in person, owner or accountant.
 */

/** v1 serves Israel only; the checklist is the jurisdiction's current template. */
const DAY_MS = 86_400_000;

export interface PayrollRequest {
  actor: PayrollActor;
  now: Date;
  requestId: string | null;
  /** How the person reached the server, for the usage stamp (MUT-735). */
  principal: DoorPrincipal;
  /** Whether a paid plan can be bought here (the Upgrade on a PLAN_LIMIT refusal). */
  planCheckout: boolean;
}

export interface PayrollServiceOptions {
  store: LedgerStore;
  vault: IdNumberVault;
  /** Null where no bucket is configured: the file routes answer 503 ATTACHMENTS_NOT_CONFIGURED. */
  storage: AttachmentStorage | null;
  /** The signed upload URL's lifetime (ATTACHMENT_URL_TTL_SECONDS). Downloads are always 60 s (ADR-396 d3). */
  uploadTtlSeconds: number;
  /** MUT-56: false only where no scanner exists (never the hosted server). */
  scanning: boolean;
  /** MUT-993: the session pepper, which keys an upload token's digest. */
  pepper: string;
}

export type EmployeeStatus = 'ACTIVE' | 'LEFT';

export const employeeStatusOf = (employee: Pick<EmployeeRecord, 'endOn'>, today: IsoDate): EmployeeStatus => (employee.endOn !== null && employee.endOn < today ? 'LEFT' : 'ACTIVE');

const DONE: ReadonlySet<string> = new Set(['UPLOADED', 'CONFIRMED', 'NOT_APPLICABLE']);

/** Required items done, out of the required items the employee has. */
export function checklistCounts(items: readonly EmployeeChecklistItemRecord[]): { required: number; done: number } {
  const required = items.filter((i) => i.required);
  return { required: required.length, done: required.filter((i) => DONE.has(i.status)).length };
}

function employeeFields(employee: EmployeeRecord, today: IsoDate) {
  return {
    id: employee.id,
    firstName: employee.firstName,
    lastName: employee.lastName,
    idNumberLast4: employee.idNumberLast4,
    position: employee.position,
    startOn: employee.startOn,
    endOn: employee.endOn,
    status: employeeStatusOf(employee, today),
    jurisdiction: employee.jurisdiction,
    createdByUserId: employee.createdByUserId,
    createdAt: employee.createdAt.toISOString(),
    updatedAt: employee.updatedAt.toISOString(),
  };
}

export function itemView(employee: Pick<EmployeeRecord, 'jurisdiction'>, item: EmployeeChecklistItemRecord, file: PayrollFileRecord | null) {
  const template = templateItemOf(employee.jurisdiction, item.templateVersion, item.itemKey);
  return {
    key: item.itemKey,
    group: item.group,
    required: item.required,
    names: template?.names ?? { ar: item.itemKey, en: item.itemKey, he: item.itemKey },
    status: item.status,
    file: file
      ? { id: file.id, filename: file.filename, mimeType: file.mimeType, sizeBytes: file.sizeBytes, scanStatus: file.scanStatus ?? 'PENDING', uploadedAt: file.completedAt?.toISOString() ?? null }
      : null,
    statusByUserId: item.statusByUserId,
    statusAt: item.statusAt?.toISOString() ?? null,
  };
}

const notFound = () => new ApiError('NOT_FOUND', 'Not found');

export class PayrollService {
  constructor(readonly options: PayrollServiceOptions) {}

  private get store(): LedgerStore {
    return this.options.store;
  }

  storage(): AttachmentStorage {
    if (!this.options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return this.options.storage;
  }

  private audit(req: PayrollRequest, action: string, entityType: string, entityId: string | null, metadata: Record<string, string | number | boolean | null> = {}): AuditEventInput {
    return { organizationId: req.actor.organization.id, actorType: 'USER', actorId: req.actor.userId, action, entityType, entityId, metadata: { ...metadata, as: req.actor.as }, requestId: req.requestId };
  }

  private today(req: PayrollRequest): IsoDate {
    return todayIn(req.actor.organization.timezone, req.now);
  }

  private async employeeOf(req: PayrollRequest, employeeId: string): Promise<EmployeeRecord> {
    const employee = await this.store.payroll.getEmployee(req.actor.organization.id, employeeId);
    if (!employee) throw notFound();
    return employee;
  }

  private idColumns(raw: string | null | undefined, type: IdNumberType | undefined) {
    if (raw === undefined) return undefined;
    if (raw === null || raw.trim() === '') return this.options.vault.columns(null);
    const parsed = parseIdNumber(raw, type);
    if (!parsed.ok) throw validationError(parsed.reason, 'Not a valid ID or passport number', { field: 'idNumber' });
    return this.options.vault.columns(parsed.id);
  }

  /**
   * MUT-1882: an employee added through the people directory has no checklist yet (the directory is not payroll's). The
   * first time payroll opens them it copies the template's items, as `create` does; idempotent, so a repeat adds nothing.
   */
  private async adopt(req: PayrollRequest, employees: readonly EmployeeRecord[], items: Map<string, EmployeeChecklistItemRecord[]>): Promise<void> {
    for (const employee of employees) {
      if ((items.get(employee.id) ?? []).length > 0) continue;
      const template = currentTemplate(employee.jurisdiction);
      if (!template) continue;
      const addItems = [...itemsToCopy(template, 'START'), ...(employee.endOn ? itemsToCopy(template, 'LEAVING') : [])];
      const result = await this.store.payroll.updateEmployee({ organizationId: req.actor.organization.id, employeeId: employee.id, patch: {}, addItems, at: req.now, audit: [] });
      if (result.kind === 'ok') items.set(employee.id, await this.store.payroll.listItems(req.actor.organization.id, employee.id));
    }
  }

  async list(req: PayrollRequest) {
    const organizationId = req.actor.organization.id;
    const employees = await this.store.payroll.listEmployees(organizationId);
    const items = await this.store.payroll.itemsOf(organizationId, employees.map((e) => e.id));
    await this.adopt(req, employees, items);
    const today = this.today(req);
    return { items: employees.map((e) => ({ ...employeeFields(e, today), checklist: checklistCounts(items.get(e.id) ?? []) })) };
  }

  /** The employee with their items and files; `idNumber` only when `withIdNumber` (the audited single read). */
  async detail(req: PayrollRequest, employee: EmployeeRecord, withIdNumber: boolean) {
    const organizationId = req.actor.organization.id;
    const adopted = new Map([[employee.id, await this.store.payroll.listItems(organizationId, employee.id)]]);
    await this.adopt(req, [employee], adopted);
    const [items, files, link] = [adopted.get(employee.id)!, await this.store.payroll.listFiles(organizationId, employee.id), await this.store.payroll.currentUploadLink(organizationId, employee.id)];
    const byId = new Map(files.map((f) => [f.id, f]));
    const opened = withIdNumber ? this.options.vault.open(employee.idNumberSealed) : null;
    return {
      ...employeeFields(employee, this.today(req)),
      idNumber: opened,
      // MUT-993: the live link (never its token), or null.
      uploadLink: link ? { createdAt: link.createdAt.toISOString(), expiresAt: link.expiresAt.toISOString(), expired: link.expiresAt.getTime() <= req.now.getTime(), uploadsCount: link.uploadsCount, lastUsedAt: link.lastUsedAt?.toISOString() ?? null, createdByUserId: link.createdByUserId } : null,
      items: items.map((item) => itemView(employee, item, item.attachmentId ? (byId.get(item.attachmentId) ?? null) : null)),
    };
  }

  async create(req: PayrollRequest, body: { firstName: string; lastName: string; idNumber?: string | null | undefined; idNumberType?: IdNumberType | undefined; position?: string | null | undefined; startOn: string; endOn?: string | null | undefined }) {
    const startOn = assertIsoDate(body.startOn, 'startOn');
    const endOn = body.endOn ? assertIsoDate(body.endOn, 'endOn') : null;
    if (endOn !== null && endOn < startOn) throw validationError('END_BEFORE_START', 'The end day is before the start day', { field: 'endOn' });
    const rules = await rulesOf(this.store, req.actor.organization.id);
    const template = rules.offers.payroll ? currentTemplate(rules.country) : null;
    if (!template) throw new ApiError('VALIDATION_FAILED', 'Payroll is not available in the country of this business', { reason: 'PAYROLL_NOT_IN_COUNTRY' });
    await this.assertUnderEmployeeLimit(req);
    const result = await this.store.payroll.createEmployee({
      organizationId: req.actor.organization.id,
      firstName: body.firstName,
      lastName: body.lastName,
      ...(this.idColumns(body.idNumber ?? null, body.idNumberType) ?? this.options.vault.columns(null)),
      position: body.position?.trim() ? body.position.trim() : null,
      startOn,
      endOn,
      jurisdiction: template.jurisdiction,
      createdByUserId: req.actor.userId,
      items: [...itemsToCopy(template, 'START'), ...(endOn ? itemsToCopy(template, 'LEAVING') : [])],
      at: req.now,
      // entityId is filled with the new employee's id by the store.
      audit: [this.audit(req, 'payroll.employee.created', 'employee', null, { templateVersion: template.version })],
    });
    if (result.kind === 'duplicate_id') throw idNumberTaken('This profile already has an employee with this ID number', result.existing, this.today(req));
    if (result.kind !== 'ok') throw notFound();
    return this.detail(req, result.employee, false);
  }

  async get(req: PayrollRequest, employeeId: string) {
    const employee = await this.employeeOf(req, employeeId);
    // ADR-396 d2: the full number is read here only, audited once per person, employee and UTC day.
    if (employee.idNumberSealed) {
      await this.store.payroll.recordIdView({
        organizationId: req.actor.organization.id,
        employeeId: employee.id,
        userId: req.actor.userId,
        dayStart: new Date(Math.floor(req.now.getTime() / DAY_MS) * DAY_MS),
        at: req.now,
        audit: this.audit(req, 'payroll.employee.id_viewed', 'employee', employee.id),
      });
    }
    return this.detail(req, employee, true);
  }

  async update(req: PayrollRequest, employeeId: string, body: { firstName?: string | undefined; lastName?: string | undefined; idNumber?: string | null | undefined; idNumberType?: IdNumberType | undefined; position?: string | null | undefined; startOn?: string | undefined; endOn?: string | null | undefined }) {
    const employee = await this.employeeOf(req, employeeId);
    const patch: EmployeePatch = {};
    if (body.firstName !== undefined) patch.firstName = body.firstName;
    if (body.lastName !== undefined) patch.lastName = body.lastName;
    if (body.position !== undefined) patch.position = body.position?.trim() ? body.position.trim() : null;
    if (body.startOn !== undefined) patch.startOn = assertIsoDate(body.startOn, 'startOn');
    if (body.endOn !== undefined) patch.endOn = body.endOn === null ? null : assertIsoDate(body.endOn, 'endOn');
    const id = this.idColumns(body.idNumber, body.idNumberType);
    if (id) Object.assign(patch, id);
    const startOn = patch.startOn ?? employee.startOn;
    const endOn = patch.endOn === undefined ? employee.endOn : patch.endOn;
    if (endOn !== null && endOn < startOn) throw validationError('END_BEFORE_START', 'The end day is before the start day', { field: 'endOn' });

    const ended = employee.endOn === null && endOn !== null;
    const reopened = employee.endOn !== null && endOn === null;
    // Which fields changed, by name only (never a value): the audit row's metadata.
    const changed: string[] = (['firstName', 'lastName', 'position', 'startOn'] as const).filter((k) => patch[k] !== undefined);
    if (id) changed.push('idNumber');
    const template = currentTemplate(employee.jurisdiction);
    const audit: AuditEventInput[] = [];
    if (changed.length > 0) audit.push(this.audit(req, 'payroll.employee.updated', 'employee', employee.id, { fields: changed.sort().join(',') }));
    if (ended) audit.push(this.audit(req, 'payroll.employee.ended', 'employee', employee.id));
    if (reopened) audit.push(this.audit(req, 'payroll.employee.reopened', 'employee', employee.id));
    if (!ended && !reopened && patch.endOn !== undefined && patch.endOn !== employee.endOn) audit.push(this.audit(req, 'payroll.employee.updated', 'employee', employee.id, { fields: 'endOn' }));
    const result = await this.store.payroll.updateEmployee({
      organizationId: req.actor.organization.id,
      employeeId: employee.id,
      patch,
      // The Leaving items, the first time an end day is set (they stay, as history, when the employee is reopened).
      addItems: endOn !== null && template ? itemsToCopy(template, 'LEAVING') : [],
      at: req.now,
      audit,
    });
    if (result.kind === 'duplicate_id') throw idNumberTaken('This profile already has an employee with this ID number', result.existing, this.today(req));
    if (result.kind === 'not_found') throw notFound();
    return this.detail(req, result.employee, false);
  }

  async remove(req: PayrollRequest, employeeId: string): Promise<void> {
    const removed = await this.store.payroll.deleteEmployee({ organizationId: req.actor.organization.id, employeeId, at: req.now, audit: [this.audit(req, 'payroll.employee.deleted', 'employee', employeeId)] });
    if (!removed) throw notFound();
  }

  private async itemOf(req: PayrollRequest, employee: EmployeeRecord, itemKey: string): Promise<EmployeeChecklistItemRecord> {
    const item = (await this.store.payroll.listItems(req.actor.organization.id, employee.id)).find((i) => i.itemKey === itemKey);
    if (!item) throw notFound();
    return item;
  }

  async startUpload(req: PayrollRequest, employeeId: string, itemKey: string, body: { filename: string; mimeType: string; sizeBytes: number }) {
    const storage = this.storage();
    const employee = await this.employeeOf(req, employeeId);
    await this.itemOf(req, employee, itemKey);
    const check = checkPayrollFile(body);
    if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`);
    const id = randomUUID();
    const organizationId = req.actor.organization.id;
    const file = await this.store.payroll.startFile({ id, organizationId, employeeId: employee.id, kind: 'EMPLOYEE_DOCUMENT', filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, storageKey: payrollStorageKey(organizationId, id), requestId: req.requestId, at: req.now });
    const upload = await storage.signUpload(file.storageKey, { mimeType: file.mimeType, sizeBytes: file.sizeBytes, ttlSeconds: this.options.uploadTtlSeconds, now: req.now });
    return { fileId: file.id, upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } };
  }

  async completeUpload(req: PayrollRequest, employeeId: string, itemKey: string, fileId: string) {
    const storage = this.storage();
    const employee = await this.employeeOf(req, employeeId);
    const item = await this.itemOf(req, employee, itemKey);
    const file = await this.store.payroll.getFile(req.actor.organization.id, fileId);
    if (!file || file.employeeId !== employee.id || file.kind !== 'EMPLOYEE_DOCUMENT') throw notFound();
    const already = item.attachmentId === file.id && file.status === 'READY';
    const generation = already ? (file.objectGeneration ?? null) : (await verifyUploadedObject(storage, file)).generation;
    const result = await this.store.payroll.completeItemFile({
      organizationId: req.actor.organization.id,
      employeeId: employee.id,
      itemKey,
      fileId: file.id,
      generation,
      userId: req.actor.userId,
      at: req.now,
      audit: already ? [] : [this.audit(req, 'payroll.document.uploaded', 'employee_document', file.id, { employeeId: employee.id, itemKey, replaced: item.attachmentId !== null })],
    });
    if (result.kind !== 'ok') throw notFound();
    if (!already) await this.meterUpload(req, file.id);
    return itemView(employee, result.item, result.file);
  }

  async setStatus(req: PayrollRequest, employeeId: string, itemKey: string, status: 'CONFIRMED' | 'NOT_APPLICABLE' | 'PENDING') {
    const employee = await this.employeeOf(req, employeeId);
    const result = await this.store.payroll.setItemStatus({
      organizationId: req.actor.organization.id,
      employeeId: employee.id,
      itemKey,
      status,
      userId: req.actor.userId,
      at: req.now,
      audit: [this.audit(req, 'payroll.document.status_changed', 'employee', employee.id, { itemKey, status })],
    });
    if (result.kind === 'not_found') throw notFound();
    if (result.kind === 'no_file') throw new ApiError('CONFLICT', 'There is no file to confirm yet', { reason: 'NO_FILE' });
    const file = result.item.attachmentId ? await this.store.payroll.getFile(req.actor.organization.id, result.item.attachmentId) : null;
    return itemView(employee, result.item, file);
  }

  async download(req: PayrollRequest, employeeId: string, itemKey: string, disposition: 'attachment' | 'inline') {
    const storage = this.storage();
    const employee = await this.employeeOf(req, employeeId);
    const item = await this.itemOf(req, employee, itemKey);
    const file = item.attachmentId ? await this.store.payroll.getFile(req.actor.organization.id, item.attachmentId) : null;
    if (!file) throw notFound();
    // MUT-56: served only when uploaded and scanned clean; the link is pinned to the scanned version.
    if (!isDownloadable(file, this.options.scanning)) throw validationError('ATTACHMENT_NOT_READY', file.status === 'READY' ? 'The file has not been checked yet' : 'The upload has not been completed', file.status === 'READY' ? { scanStatus: file.scanStatus ?? 'PENDING' } : {});
    const signed = await storage.signDownload(file.storageKey, { filename: file.filename, mimeType: file.mimeType, ttlSeconds: PAYROLL_DOWNLOAD_TTL_SECONDS, now: req.now, disposition, generation: file.objectGeneration ?? null });
    await this.store.audit.append(this.audit(req, disposition === 'inline' ? 'payroll.document.viewed' : 'payroll.document.downloaded', 'employee_document', file.id, { employeeId: employee.id, itemKey }));
    return { url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: file.filename, mimeType: file.mimeType };
  }

  /**
   * MUT-993: a new upload link for the employee (the previous one revoked in the same transaction). The token is in this
   * answer only; the store keeps its digest.
   */
  async createLink(req: PayrollRequest, employeeId: string): Promise<{ token: string; expiresAt: string }> {
    const employee = await this.employeeOf(req, employeeId);
    const token = newUploadToken();
    const id = randomUUID();
    const result = await this.store.payroll.createUploadLink({
      id,
      organizationId: req.actor.organization.id,
      employeeId: employee.id,
      tokenDigest: uploadTokenDigest(this.options.pepper, token),
      expiresAt: uploadLinkExpiry(req.now),
      createdByUserId: req.actor.userId,
      at: req.now,
      audit: [this.audit(req, 'payroll.link.created', 'employee_upload_link', id, { employeeId: employee.id })],
      revokedAudit: this.audit(req, 'payroll.link.revoked', 'employee_upload_link', null, { employeeId: employee.id, reason: 'replaced' }),
    });
    if (result.kind !== 'ok') throw notFound();
    return { token, expiresAt: result.link.expiresAt.toISOString() };
  }

  /** MUT-993: revoke the employee's live link; a repeat (or none) changes nothing. */
  async revokeLink(req: PayrollRequest, employeeId: string): Promise<void> {
    const employee = await this.employeeOf(req, employeeId);
    await this.store.payroll.revokeUploadLinks({ organizationId: req.actor.organization.id, employeeId: employee.id, at: req.now, revokedAudit: this.audit(req, 'payroll.link.revoked', 'employee_upload_link', null, { employeeId: employee.id, reason: 'revoked' }) });
  }

  /** ADR-281: the `employees` stock limit (active employees per business), read live like `businesses`. */
  private async assertUnderEmployeeLimit(req: PayrollRequest): Promise<void> {
    const stamp = await usageStampFor(this.store, { organization: req.actor.organization, principal: req.principal, actorUserId: req.actor.userId }, req.now);
    const cap = stockLimitOf(stamp.plan, 'employees', stamp.limits);
    if (cap === null) return;
    const used = await this.store.payroll.countActiveEmployees(req.actor.organization.id, this.today(req));
    if (used >= cap) throw planLimitError({ limit: 'employees', plan: stamp.plan, nextPlan: nextPlanFor(stamp.plan), canUpgrade: req.planCheckout, used, cap });
  }

  /** MUT-735: metered, never capped (no USAGE_METERS entry). Who uploaded is a code: OWNER or ACCOUNTANT. */
  private async meterUpload(req: PayrollRequest, fileId: string): Promise<void> {
    const stamp = await usageStampFor(this.store, { organization: req.actor.organization, principal: req.principal, actorUserId: req.actor.userId }, req.now);
    await this.store.usage.record(usageEvent(stamp, { kind: 'EMPLOYEE_DOCUMENT_UPLOADED', detail: req.actor.as === 'owner' ? 'OWNER' : 'ACCOUNTANT', entityKey: fileId, organizationId: req.actor.organization.id }, req.now), null);
  }
}
