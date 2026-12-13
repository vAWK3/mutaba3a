import { validationError } from '../../agreements/compose.js';
import type { AttachmentStorage } from '../../attachments/storage.js';
import type { Mailer } from '../../email/ports.js';
import { ApiError } from '../../errors.js';
import type { DocumentSigner } from '../../issuing/pdf/sign/index.js';
import type { AuditEventInput, EmployeeRecord, LedgerStore } from '../../repositories/ports.js';
import type { SmsTransport } from '../../sms/ports.js';
import { PAYROLL_DOWNLOAD_TTL_SECONDS } from '../files.js';
import type { PayrollRequest } from '../service.js';
import type { Form101Events } from './events.js';
import { keepPdf, readFileBytes } from './files.js';
import { renderForm101Pdf } from './pdf.js';
import type { Form101Full, Form101VersionRecord } from './repository.js';
import type { Form101Sealer } from './seal.js';
import { signInApp, verifyEmployerSigned, type Form101SignerKind } from './signer.js';
import type { Form101Data } from './types.js';

/**
 * MUT-1903 (rules ב.2.ז–ט, ADR-546 d6–d7): the employer's review of a sent Form 101, through payroll's two doors (an
 * accountant with payroll access reviews too: ADR-395 d3 as amended, audited under their own id). Read it (audited;
 * ID numbers masked unless revealed, audited again), check the documents, then accept with an approved electronic
 * signature (U: the employer's own signed upload, verified; A: MTB3A's certificate on the employer's behalf) or reject
 * with a reason. The employee is told the decision and the employer's name, nothing else. Never a half state: the
 * version is ACCEPTED only once the signed file is verified and kept.
 */
export interface Form101ReviewOptions {
  /** The store under the request's guard. */
  store: LedgerStore;
  sealer: Form101Sealer;
  storage: AttachmentStorage | null;
  signing: { kind: Form101SignerKind; trustAnchors: readonly Uint8Array[]; documentSigner: DocumentSigner | null };
  events: Form101Events;
  notify: { sms: { transport: SmsTransport; senderId: string } | null; mailer: Mailer };
  /** A's retries before answering F101_SIGNING_PENDING (the time-stamp authority is down). */
  signRetryDelaysMs?: readonly number[];
}

/** ADR-395 d3 as amended (Basel's inbox item mut-1887-1213081349, built as yes): false closes Form 101 to the accountant's door. */
export const ACCOUNTANT_REVIEWS_FORM_101 = true;

export const FORM_101_SIGNED_MAX_BYTES = 15 * 1024 * 1024;
const QUEUE_PAGE = 50;
const notFound = () => new ApiError('NOT_FOUND', 'Not found');
const REFUSAL_MESSAGE: Record<string, string> = {
  F101_WRONG_FILE: 'This is not the file the employee sent',
  F101_NO_SIGNATURE: 'The file has no approved electronic signature',
  F101_MODIFIED: 'The file was changed after it was signed',
  F101_UNTRUSTED_CERT: 'The signature is not from a licensed certification authority',
  F101_CERT_EXPIRED: 'The signing certificate was not valid when it signed',
};

/** Shows the last 4 of an ID or passport number. */
const masked = (value: unknown) => (typeof value === 'string' && value.length > 4 ? `•••••${value.slice(-4)}` : value);

export function maskIds(data: Form101Data): Form101Data {
  const out = structuredClone(data);
  if (out.employee) Object.assign(out.employee, { idNumber: masked(out.employee.idNumber), passportNumber: masked(out.employee.passportNumber) });
  if (out.spouse) Object.assign(out.spouse, { idNumber: masked(out.spouse.idNumber), passportNumber: masked(out.spouse.passportNumber) });
  for (const child of out.children ?? []) if (child.idNumber !== undefined) child.idNumber = masked(child.idNumber) as string;
  for (const part of [out.employee, out.spouse]) for (const [k, v] of Object.entries(part ?? {})) if (v === undefined) delete (part as Record<string, unknown>)[k];
  for (const child of out.children ?? []) if (child.idNumber === undefined) delete child.idNumber;
  return out;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class Form101ReviewService {
  constructor(private readonly o: Form101ReviewOptions) {}

  private get store(): LedgerStore {
    return this.o.store;
  }

  private storage(): AttachmentStorage {
    if (!this.o.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return this.o.storage;
  }

  private audit(req: PayrollRequest, action: string, entityId: string | null, metadata: Record<string, string | number | boolean | null>): AuditEventInput {
    return { organizationId: req.actor.organization.id, actorType: 'USER', actorId: req.actor.userId, action, entityType: 'form101_version', entityId, metadata: { ...metadata, as: req.actor.as }, requestId: req.requestId };
  }

  private async employeeOf(req: PayrollRequest, employeeId: string): Promise<EmployeeRecord> {
    const employee = await this.store.payroll.getEmployee(req.actor.organization.id, employeeId);
    if (!employee) throw notFound();
    return employee;
  }

  private async versionOf(req: PayrollRequest, employeeId: string, versionId: string): Promise<{ employee: EmployeeRecord; full: Form101Full }> {
    const employee = await this.employeeOf(req, employeeId);
    const full = await this.store.form101.getVersion(req.actor.organization.id, versionId);
    if (!full || full.version.employeeId !== employee.id) throw notFound();
    return { employee, full };
  }

  private summary(v: Form101VersionRecord) {
    return {
      id: v.id,
      taxYear: v.taxYear,
      versionNo: v.versionNo,
      status: v.status,
      lockedAt: v.lockedAt?.toISOString() ?? null,
      acceptedAt: v.acceptedAt?.toISOString() ?? null,
      rejectedAt: v.rejectedAt?.toISOString() ?? null,
      rejectedReason: v.rejectedReason,
      signedAt: v.signedAt?.toISOString() ?? null,
      signatureMethod: v.signatureMethod,
    };
  }

  /** Forms waiting for review, oldest sent first (the Employees list's group and the Home to-do). */
  async queue(req: PayrollRequest, cursor: string | undefined) {
    let after: { lockedAt: Date; id: string } | undefined;
    if (cursor) {
      const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
      if (!at || !id || Number.isNaN(Date.parse(at))) throw validationError('CURSOR_INVALID', 'Unknown cursor');
      after = { lockedAt: new Date(at), id };
    }
    const rows = await this.store.form101.listQueue(req.actor.organization.id, { limit: QUEUE_PAGE + 1, ...(after ? { after } : {}) });
    const page = rows.slice(0, QUEUE_PAGE);
    const employees = new Map((await this.store.payroll.listEmployees(req.actor.organization.id)).map((e) => [e.id, e]));
    const last = page.at(-1);
    return {
      items: page.map((v) => ({ versionId: v.id, employeeId: v.employeeId, firstName: employees.get(v.employeeId)?.firstName ?? null, lastName: employees.get(v.employeeId)?.lastName ?? null, taxYear: v.taxYear, versionNo: v.versionNo, lockedAt: v.lockedAt!.toISOString() })),
      next: rows.length > QUEUE_PAGE && last ? Buffer.from(`${last.lockedAt!.toISOString()}|${last.id}`).toString('base64url') : null,
    };
  }

  /** Every version of the employee (a year, or all): the archive (rule ב.2.יא). `missing`: a year asked for has no accepted form. */
  async archive(req: PayrollRequest, employeeId: string, taxYear: number | undefined) {
    const employee = await this.employeeOf(req, employeeId);
    const versions = await this.store.form101.listVersions(req.actor.organization.id, employee.id, taxYear);
    return { versions: versions.map((v) => this.summary(v)), missing: taxYear === undefined ? null : !versions.some((v) => v.status === 'ACCEPTED') };
  }

  /** One version to review (audited); ID numbers masked unless `reveal` (audited too). */
  async view(req: PayrollRequest, employeeId: string, versionId: string, reveal: boolean) {
    const { employee, full } = await this.versionOf(req, employeeId, versionId);
    const data = this.o.sealer.open(full.version.data, full.children);
    const attachments = await this.store.form101.listAttachments(req.actor.organization.id, full.version.id);
    await this.store.audit.append(this.audit(req, reveal ? 'payroll.form101.revealed' : 'payroll.form101.viewed', full.version.id, { employeeId: employee.id, taxYear: full.version.taxYear }));
    return {
      version: this.summary(full.version),
      data: (reveal ? data : maskIds(data)) as unknown as Record<string, Record<string, string> | Array<Record<string, string>>>,
      attachments: attachments.map((a) => ({ id: a.id, kind: a.kind, row: a.row })),
      declaration: { text: full.version.declarationText, hash: full.version.declarationHash, locale: full.version.declarationLocale },
      signing: this.o.signing.kind,
    };
  }

  private async link(req: PayrollRequest, fileId: string | null, action: string, versionId: string, employeeId: string, extra: Record<string, string | number | boolean | null> = {}) {
    const storage = this.storage();
    const file = fileId ? await this.store.payroll.getFile(req.actor.organization.id, fileId) : null;
    if (!file || file.status !== 'READY') throw notFound();
    const signed = await storage.signDownload(file.storageKey, { filename: file.filename, mimeType: file.mimeType, ttlSeconds: PAYROLL_DOWNLOAD_TTL_SECONDS, now: req.now, disposition: 'attachment', generation: file.objectGeneration ?? null });
    await this.store.audit.append(this.audit(req, action, versionId, { employeeId, ...extra }));
    return { url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: file.filename };
  }

  /** A document the employee attached (rule ב.2.ז: the employer checks them): a 60-second link, audited. */
  async attachment(req: PayrollRequest, employeeId: string, versionId: string, attachmentRowId: string) {
    const { employee, full } = await this.versionOf(req, employeeId, versionId);
    const row = (await this.store.form101.listAttachments(req.actor.organization.id, full.version.id)).find((a) => a.id === attachmentRowId);
    if (!row) throw notFound();
    return this.link(req, row.attachmentId, 'payroll.form101.document_opened', full.version.id, employee.id, { kind: row.kind });
  }

  /** The version's PDFs: the to-sign file (U), the employee's copy, or the signed form. */
  async pdf(req: PayrollRequest, employeeId: string, versionId: string, file: 'to-sign' | 'copy' | 'signed') {
    const { employee, full } = await this.versionOf(req, employeeId, versionId);
    const v = full.version;
    const id = file === 'to-sign' ? v.toSignPdfAttachmentId : file === 'copy' ? v.employeePdfAttachmentId : v.signedPdfAttachmentId;
    return this.link(req, id, 'payroll.form101.pdf_downloaded', v.id, employee.id, { file });
  }

  private waiting(full: Form101Full): void {
    if (full.version.status !== 'EMPLOYEE_SIGNED') throw new ApiError('CONFLICT', 'This form is not waiting for review', { reason: 'F101_NOT_WAITING', status: full.version.status });
  }

  private async decided(req: PayrollRequest, employee: EmployeeRecord, full: Form101Full, decision: Parameters<LedgerStore['form101']['decide']>[2]) {
    const result = await this.store.form101.decide(req.actor.organization.id, full.version.id, decision);
    if (result.kind === 'locked') throw new ApiError('CONFLICT', 'This form is not waiting for review', { reason: 'F101_NOT_WAITING' });
    if (result.kind !== 'ok') throw notFound();
    const accepted = decision.status === 'ACCEPTED';
    await this.store.audit.append(this.audit(req, accepted ? 'payroll.form101.accepted' : 'payroll.form101.rejected', full.version.id, { employeeId: employee.id, taxYear: full.version.taxYear, ...(accepted ? { method: decision.signatureMethod } : {}) }));
    this.o.events.emit(accepted ? 'form101_accepted' : 'form101_rejected', { taxYear: full.version.taxYear, ...(accepted ? { method: decision.signatureMethod === 'UPLOAD' ? ('upload' as const) : ('in_app' as const) } : {}) });
    await this.tell(req, employee, full.version.taxYear, accepted ? 'accepted' : 'rejected');
    return this.summary(result.value);
  }

  /** The employee hears the decision and the employer's name only (lock-screen rule), on the invitation's contact. */
  private async tell(req: PayrollRequest, employee: EmployeeRecord, taxYear: number, decision: 'accepted' | 'rejected'): Promise<void> {
    const invitation = await this.store.form101.currentInvitation(req.actor.organization.id, employee.id, taxYear);
    const contact = invitation ? this.o.sealer.openValue(invitation.contactSealed) : null;
    if (!invitation || !contact) return;
    const employerName = (await this.store.issuing.getIssuer(req.actor.organization.id))?.legalName?.trim() || req.actor.organization.name;
    const locale = (['ar', 'he', 'en'] as const).find((l) => l === invitation.locale) ?? 'ar';
    if (invitation.contactKind === 'EMAIL') {
      await this.o.notify.mailer.send({ to: contact, template: 'form101-decision', locale, vars: { employerName, taxYear, decision }, idempotencyKey: `form101-decision:${invitation.id}:${taxYear}:${req.now.getTime()}` });
      return;
    }
    if (!this.o.notify.sms) return;
    const text = {
      ar: `${employerName}: نموذج 101 لسنة ${taxYear} ${decision === 'accepted' ? 'قُبل' : 'رُفض'}.`,
      he: `${employerName}: טופס 101 לשנת ${taxYear} ${decision === 'accepted' ? 'התקבל' : 'נדחה'}.`,
      en: `${employerName}: your Form 101 for ${taxYear} was ${decision}.`,
    }[locale];
    try {
      await this.o.notify.sms.transport.send({ to: contact, text, senderId: this.o.notify.sms.senderId });
    } catch {
      // The decision stands; the employee sees it on the page.
    }
  }

  /**
   * U: the employer's own signed file. Accepted only when it is the to-sign file (an incremental update of its exact
   * bytes), intact, and signed by a certificate a configured licensed CA vouches for; then kept, and the version ACCEPTED.
   */
  async uploadSigned(req: PayrollRequest, employeeId: string, versionId: string, bytes: Uint8Array) {
    if (this.o.signing.kind !== 'upload') throw notFound();
    const storage = this.storage();
    const { employee, full } = await this.versionOf(req, employeeId, versionId);
    this.waiting(full);
    if (bytes.byteLength === 0 || bytes.byteLength > FORM_101_SIGNED_MAX_BYTES) throw validationError('FILE_TOO_LARGE', 'Upload the signed PDF (at most 15 MB)');
    if (Buffer.from(bytes.subarray(0, 5)).toString('latin1') !== '%PDF-') throw validationError('MIME_TYPE_UNSUPPORTED', 'Upload a PDF');
    const toSignFile = full.version.toSignPdfAttachmentId ? await this.store.payroll.getFile(req.actor.organization.id, full.version.toSignPdfAttachmentId) : null;
    if (!toSignFile) throw notFound();
    const toSign = await readFileBytes(storage, toSignFile.storageKey, toSignFile.objectGeneration ?? null);
    const check = verifyEmployerSigned(toSign, bytes, this.o.signing.trustAnchors, req.now);
    if (!check.ok) throw validationError(check.reason, REFUSAL_MESSAGE[check.reason] ?? 'The signed file was refused');
    const signedId = await keepPdf(this.store, storage, { organizationId: req.actor.organization.id, employeeId: employee.id }, bytes, `form-101-${full.version.taxYear}-v${full.version.versionNo}-signed.pdf`, req.now, req.requestId);
    return this.decided(req, employee, full, { status: 'ACCEPTED', reviewedByUserId: req.actor.userId, signedPdfAttachmentId: signedId, signedAt: check.signedAt, signatureMethod: 'UPLOAD', signatureValidationAt: req.now, at: req.now });
  }

  /**
   * A: the employer approves, and MTB3A signs on their behalf (the signing date printed on the form, rule ב.2.ח). The
   * time-stamp authority down: a few retries, then 503 F101_SIGNING_PENDING with the version still waiting.
   */
  async acceptInApp(req: PayrollRequest, employeeId: string, versionId: string) {
    if (this.o.signing.kind !== 'inApp' || !this.o.signing.documentSigner) throw notFound();
    const storage = this.storage();
    const { employee, full } = await this.versionOf(req, employeeId, versionId);
    this.waiting(full);
    const data = this.o.sealer.open(full.version.data, full.children);
    const employerName = data.employer?.name ?? req.actor.organization.name;
    const attachments = await this.store.form101.listAttachments(req.actor.organization.id, full.version.id);
    const rendered = await renderForm101Pdf({ data, taxYear: full.version.taxYear, versionNo: full.version.versionNo, employerName, declarationText: full.version.declarationText ?? '', producedAt: full.version.lockedAt ?? req.now, attachments, variant: 'IN_APP', signedAt: req.now });
    let signed: Uint8Array | null = null;
    for (const delay of [0, ...(this.o.signRetryDelaysMs ?? [500, 2000])]) {
      if (delay > 0) await wait(delay);
      try {
        signed = await signInApp(this.o.signing.documentSigner, rendered, employerName, req.now);
        break;
      } catch {
        signed = null;
      }
    }
    if (!signed) throw new ApiError('SIGNING_UNAVAILABLE', 'The signature could not be completed; try again', { reason: 'F101_SIGNING_PENDING' });
    const signedId = await keepPdf(this.store, storage, { organizationId: req.actor.organization.id, employeeId: employee.id }, signed, `form-101-${full.version.taxYear}-v${full.version.versionNo}-signed.pdf`, req.now, req.requestId);
    return this.decided(req, employee, full, { status: 'ACCEPTED', reviewedByUserId: req.actor.userId, signedPdfAttachmentId: signedId, signedAt: req.now, signatureMethod: 'IN_APP', signatureValidationAt: req.now, at: req.now });
  }

  /** Rejected with a reason (the employee sees it and starts a new version; the rejected one stays in the archive). */
  async reject(req: PayrollRequest, employeeId: string, versionId: string, reason: string) {
    const { employee, full } = await this.versionOf(req, employeeId, versionId);
    this.waiting(full);
    return this.decided(req, employee, full, { status: 'REJECTED', reviewedByUserId: req.actor.userId, rejectedReason: reason.trim(), at: req.now });
  }
}
