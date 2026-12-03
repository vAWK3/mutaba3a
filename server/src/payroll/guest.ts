import { randomUUID } from 'node:crypto';
import { validationError } from '../agreements/compose.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { ApiError } from '../errors.js';
import type { AuditEventInput, EmployeeRecord, EmployeeUploadLinkRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { usageEvent } from '../usage/event.js';
import { usageStampFor } from '../usage/plan-of.js';
import { checkPayrollFile, payrollStorageKey } from './files.js';
import { isUsable, linkNotUsable, uploadTokenDigest } from './links.js';
import { templateItemOf } from './templates/index.js';

/**
 * MUT-993 (ADR-396): what an upload link's holder may do, and nothing more: see the employee's first name and the
 * checklist's names with Pending or Done, start an upload onto one item, and finish it. Nothing is read back: no file,
 * no name of a file, no other field of the employee. Every refusal of the token is the same 404 (no oracle); each
 * upload is audited as `GUEST_LINK` with the link's id. Runs on the store beneath the guard (no person stands behind
 * the request; the token does).
 */

export interface GuestUploadOptions {
  /** The base store (no guard): the token is the credential. */
  store: LedgerStore;
  storage: AttachmentStorage | null;
  pepper: string;
  uploadTtlSeconds: number;
}

/** What the holder is shown: DONE for an item uploaded, confirmed or not needed. */
export type GuestItemStatus = 'PENDING' | 'DONE';

/** A guest may add a file to an item still open; a CONFIRMED or NOT_APPLICABLE one is the owner's to reopen. */
const OPEN_FOR_GUEST: ReadonlySet<string> = new Set(['PENDING', 'UPLOADED']);

interface OpenLink {
  link: EmployeeUploadLinkRecord;
  employee: EmployeeRecord;
  organization: Organization;
}

export class GuestUploads {
  constructor(private readonly options: GuestUploadOptions) {}

  private get store(): LedgerStore {
    return this.options.store;
  }

  private storage(): AttachmentStorage {
    if (!this.options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return this.options.storage;
  }

  /**
   * The link the token names, usable now; else one 404. The same reads happen whatever the token is (the lookup by
   * digest, then the employee and profile for the link found, if any), so no answer is quicker for one kind of refusal.
   */
  async open(token: string, now: Date): Promise<OpenLink> {
    const link = await this.store.payroll.findUploadLinkByDigest(uploadTokenDigest(this.options.pepper, token));
    const [employee, organization] = await Promise.all([
      link ? this.store.payroll.getEmployee(link.organizationId, link.employeeId) : Promise.resolve(null),
      link ? this.store.organizations.getById(link.organizationId) : Promise.resolve(null),
    ]);
    if (!isUsable(link, employee, now) || !organization || organization.personalOwnerUserId !== null) throw linkNotUsable();
    return { link: link!, employee: employee!, organization };
  }

  async check(token: string, now: Date) {
    const { employee, organization } = await this.open(token, now);
    const items = await this.store.payroll.listItems(organization.id, employee.id);
    return {
      firstName: employee.firstName,
      locale: 'ar' as const,
      items: items.map((item) => ({
        key: item.itemKey,
        group: item.group,
        required: item.required,
        names: templateItemOf(employee.jurisdiction, item.templateVersion, item.itemKey)?.names ?? { ar: item.itemKey, en: item.itemKey, he: item.itemKey },
        status: (item.status === 'PENDING' ? 'PENDING' : 'DONE') as GuestItemStatus,
      })),
    };
  }

  async startUpload(token: string, now: Date, body: { itemKey: string; filename: string; mimeType: string; sizeBytes: number }, requestId: string | null) {
    const storage = this.storage();
    const { employee, organization } = await this.open(token, now);
    await this.openItem(organization.id, employee.id, body.itemKey);
    const check = checkPayrollFile(body);
    if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`);
    const id = randomUUID();
    const file = await this.store.payroll.startFile({ id, organizationId: organization.id, employeeId: employee.id, kind: 'EMPLOYEE_DOCUMENT', filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, storageKey: payrollStorageKey(organization.id, id), requestId, at: now });
    const upload = await storage.signUpload(file.storageKey, { mimeType: file.mimeType, sizeBytes: file.sizeBytes, ttlSeconds: this.options.uploadTtlSeconds, now });
    return { fileId: file.id, upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } };
  }

  /** The item travels back with the file (the file row names no item; the start chose it): both must match. */
  async completeUpload(token: string, now: Date, body: { itemKey: string; fileId: string }, requestId: string | null): Promise<{ key: string; status: 'DONE' }> {
    const { itemKey, fileId } = body;
    const storage = this.storage();
    const { link, employee, organization } = await this.open(token, now);
    const file = await this.store.payroll.getFile(organization.id, fileId);
    // A file the link didn't start (another employee's, or one of the owner's) is as unknown as no file at all.
    if (!file || file.employeeId !== employee.id || file.kind !== 'EMPLOYEE_DOCUMENT' || file.status !== 'PENDING_UPLOAD') throw new ApiError('NOT_FOUND', 'Not found');
    await this.openItem(organization.id, employee.id, itemKey);
    const { generation } = await verifyUploadedObject(storage, file);
    const audit: AuditEventInput = {
      organizationId: organization.id,
      actorType: 'GUEST_LINK',
      actorId: link.id,
      action: 'payroll.link.used',
      entityType: 'employee_document',
      entityId: file.id,
      metadata: { employeeId: employee.id, itemKey, linkId: link.id },
      requestId,
    };
    const result = await this.store.payroll.completeItemFile({ organizationId: organization.id, employeeId: employee.id, itemKey, fileId: file.id, generation, userId: null, at: now, audit: [audit], linkId: link.id });
    if (result.kind !== 'ok') throw new ApiError('NOT_FOUND', 'Not found');
    const stamp = await usageStampFor(this.store, { organization, principal: { kind: 'session', sessionKind: null, delegated: false }, actorUserId: null }, now);
    await this.store.usage.record(usageEvent(stamp, { kind: 'EMPLOYEE_DOCUMENT_UPLOADED', detail: 'LINK', entityKey: file.id, organizationId: organization.id }, now), null);
    return { key: itemKey, status: 'DONE' };
  }

  private async openItem(organizationId: string, employeeId: string, itemKey: string): Promise<void> {
    const item = (await this.store.payroll.listItems(organizationId, employeeId)).find((i) => i.itemKey === itemKey);
    if (!item) throw new ApiError('NOT_FOUND', 'Not found');
    if (!OPEN_FOR_GUEST.has(item.status)) throw new ApiError('CONFLICT', 'This document is already settled', { reason: 'ITEM_CLOSED' });
  }
}
