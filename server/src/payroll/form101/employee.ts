import { randomUUID } from 'node:crypto';
import { validationError } from '../../agreements/compose.js';
import type { AttachmentStorage } from '../../attachments/storage.js';
import { verifyUploadedObject } from '../../attachments/verify.js';
import type { PasswordHasher } from '../../auth/users.js';
import type { Mailer } from '../../email/ports.js';
import { ApiError } from '../../errors.js';
import type { AuditEventInput, EmployeeRecord, LedgerStore, Organization } from '../../repositories/ports.js';
import type { SmsTransport } from '../../sms/ports.js';
import { checkPayrollFile, PAYROLL_DOWNLOAD_TTL_SECONDS, payrollStorageKey } from '../files.js';
import { carryOver } from './carry-over.js';
import { declarationHash, declarationText } from './declaration.js';
import type { Form101Events } from './events.js';
import { codeDigest, FORM_101_INVITE_POLICY, inviteNotUsable, inviteTokenDigest, invitationUsable, isLocked, maskContact, newCode, type Contact } from './invitations.js';
import { keepPdf } from './files.js';
import { renderForm101Pdf, type Form101PdfVariant } from './pdf.js';
import type { Form101Full, Form101InvitationPatch, Form101InvitationRecord, Form101VersionRecord } from './repository.js';
import { applyDerived, validate, type ValidationResult } from './rules.js';
import type { Form101Sealer } from './seal.js';
import { payrollAccountantIds } from '../access.js';
import { pushUsers, type EventPush } from '../../push/event-push.js';
import { readSession, signSession, type Form101SessionStage } from './session.js';
import { CARRY_OVER_PARTS, FORM_101_ATTACHMENT_KINDS, FORM_101_RULES_VERSION, type CarryOverPart, type Form101AttachmentKind, type Form101Data, type Form101Employer, type Form101Part } from './types.js';
import { isReviewers, silenceThisCall } from '../../reviewers.js';

/**
 * MUT-1902 (story MUT-1887, ADR-546 d5): everything the employee does with their Form 101 through the invitation, up to
 * the lock (rules ב.2.א–ו). Runs on the store beneath the guard: no person stands behind the request; the invitation,
 * the code and the passcode do. Every refusal of a link is one 404 (no oracle). The form's content never reaches a log,
 * an audit payload or an event: audits carry the employee's id and the tax year; events the tax year, whether the
 * draft came by carry-over, and the part.
 */
export type Form101Locale = 'ar' | 'he' | 'en';

/** The form as the response types it (JSON objects and rows; the shape is `Form101Data`). */
type WireData = Record<string, Record<string, string> | Array<Record<string, string>>>;

export interface Form101EmployeeOptions {
  /** The base store (no guard). */
  store: LedgerStore;
  sealer: Form101Sealer;
  pepper: string;
  hasher: PasswordHasher;
  sms: { transport: SmsTransport; senderId: string } | null;
  mailer: Mailer;
  storage: AttachmentStorage | null;
  uploadTtlSeconds: number;
  events: Form101Events;
  /** MUT-1995: the owners' phones hear a sent form (ADR-563). Left out: no push. */
  eventPush?: EventPush;
  /** ACCOUNTANT_OFFICE: office staff are reached through their desk scope (as the payroll door). */
  accountantOffice?: boolean;
  /** The portal's host for the WebOTP line (`@<portal host> #123456`); null leaves it out. */
  portalHost: string | null;
}

interface Opened {
  invitation: Form101InvitationRecord;
  employee: EmployeeRecord;
  organization: Organization;
}

/** Where each part lives in the data (part א is the server's, part י is the lock's). */
const PART_KEY: Readonly<Partial<Record<Form101Part, keyof Form101Data>>> = { B: 'employee', C: 'children', D: 'income', E: 'otherIncome', F: 'spouse', H: 'reliefs', I: 'taxCoordination' };
const CODE_MS = FORM_101_INVITE_POLICY.codeValidMinutes * 60_000;
const LOCK_MS = FORM_101_INVITE_POLICY.lockMinutes * 60_000;

const unauthenticated = () => new ApiError('UNAUTHENTICATED', 'Sign in again', { reason: 'F101_SESSION' });
const belongsTo = (path: string, key: string) => path === key || path.startsWith(`${key}.`) || path.startsWith(`${key}[`);

/** The parts the employee answers to (ג with an Israeli ID, ו when married). */
export function applicableCarryParts(data: Form101Data): CarryOverPart[] {
  return CARRY_OVER_PARTS.filter((p) => p === 'B' || (p === 'C' && data.employee?.hasIlId === true) || (p === 'F' && data.employee?.maritalStatus === 'MARRIED'));
}

export class Form101EmployeeService {
  constructor(private readonly o: Form101EmployeeOptions) {}

  private get store(): LedgerStore {
    return this.o.store;
  }

  // ---- the door ------------------------------------------------------------------------------------------------

  /** The invitation the token names, usable now; else one 404. The same reads whatever the token is. */
  async open(token: string, now: Date): Promise<Opened> {
    const invitation = await this.store.form101.findInvitationByDigest(inviteTokenDigest(this.o.pepper, token));
    return this.opened(invitation, now);
  }

  private async opened(invitation: Form101InvitationRecord | null, now: Date): Promise<Opened> {
    const [employee, organization] = await Promise.all([
      invitation ? this.store.payroll.getEmployee(invitation.organizationId, invitation.employeeId) : Promise.resolve(null),
      invitation ? this.store.organizations.getById(invitation.organizationId) : Promise.resolve(null),
    ]);
    if (!invitationUsable(invitation, employee, now) || !organization || organization.personalOwnerUserId !== null) throw inviteNotUsable();
    // MUT-2860: the store reviewers' employees are not counted.
    if (isReviewers(organization.id)) silenceThisCall();
    return { invitation: invitation!, employee: employee!, organization };
  }

  private contact(invitation: Form101InvitationRecord): Contact {
    const value = this.o.sealer.openValue(invitation.contactSealed);
    if (!value) throw inviteNotUsable();
    return { kind: invitation.contactKind, value };
  }

  private audit(o: Opened, action: string, entityType: string, entityId: string | null, requestId: string | null): AuditEventInput {
    return { organizationId: o.organization.id, actorType: 'GUEST_LINK', actorId: o.invitation.id, action, entityType, entityId, metadata: { employeeId: o.employee.id, taxYear: o.invitation.taxYear }, requestId };
  }

  private locked(invitation: Form101InvitationRecord, now: Date): ApiError {
    return new ApiError('RATE_LIMITED', 'Signing in is stopped for a while', { reason: 'F101_LOCKED', lockedUntil: invitation.lockedUntil?.toISOString() ?? null, retryAfterSeconds: Math.max(1, Math.ceil(((invitation.lockedUntil?.getTime() ?? 0) - now.getTime()) / 1000)) });
  }

  /** What the link's page shows before anyone signs in: nothing of the form. */
  async hello(token: string, now: Date) {
    const o = await this.open(token, now);
    return {
      employerName: await this.employerName(o.organization),
      firstName: o.employee.firstName,
      taxYear: o.invitation.taxYear,
      contactKind: o.invitation.contactKind,
      contactMasked: maskContact(this.contact(o.invitation)),
      step: o.invitation.passcodeSetAt ? ('PASSWORD' as const) : ('SEND_CODE' as const),
      lockedUntil: isLocked(o.invitation, now) ? o.invitation.lockedUntil!.toISOString() : null,
    };
  }

  /**
   * A wrong code or passcode: counted; at each multiple of the policy's tries the door locks for a while
   * (form101_signin_locked), and the third lock revokes the invitation. Always throws.
   */
  private async failed(o: Opened, kind: 'CODE' | 'PASSCODE', now: Date, requestId: string | null): Promise<never> {
    const inv = o.invitation;
    const per = kind === 'CODE' ? FORM_101_INVITE_POLICY.codeTriesPerLock : FORM_101_INVITE_POLICY.passcodeTriesPerLock;
    const count = (kind === 'CODE' ? inv.codeAttempts : inv.failedAttempts) + 1;
    const patch: Form101InvitationPatch = kind === 'CODE' ? { codeAttempts: count } : { failedAttempts: count };
    if (count % per !== 0) {
      await this.store.form101.updateInvitation(inv.id, patch);
      throw new ApiError('INVALID_CREDENTIALS', kind === 'CODE' ? 'The code is not right' : 'The password is not right', { reason: kind === 'CODE' ? 'F101_CODE_WRONG' : 'F101_PASSWORD_WRONG', triesLeft: per - (count % per) });
    }
    const codeLocks = Math.floor((kind === 'CODE' ? count : inv.codeAttempts) / FORM_101_INVITE_POLICY.codeTriesPerLock);
    const passLocks = Math.floor((kind === 'PASSCODE' ? count : inv.failedAttempts) / FORM_101_INVITE_POLICY.passcodeTriesPerLock);
    const revoke = codeLocks + passLocks >= FORM_101_INVITE_POLICY.locksBeforeRevoke;
    const updated = await this.store.form101.updateInvitation(inv.id, { ...patch, lockedUntil: new Date(now.getTime() + LOCK_MS), codeDigest: null, codeExpiresAt: null, ...(revoke ? { revokedAt: now } : {}) });
    this.o.events.emit('form101_signin_locked', { taxYear: inv.taxYear });
    await this.store.audit.append(this.audit(o, revoke ? 'payroll.form101.invitation_revoked' : 'payroll.form101.signin_locked', 'form101_invitation', inv.id, requestId));
    if (revoke) throw inviteNotUsable();
    throw this.locked(updated ?? inv, now);
  }

  /** Sends the code: on a first visit at once (the press is the consent), on a return visit after the passcode. */
  async sendCode(token: string, body: { password?: string | undefined; locale?: Form101Locale | undefined }, now: Date, requestId: string | null) {
    const o = await this.open(token, now);
    const inv = o.invitation;
    if (isLocked(inv, now)) throw this.locked(inv, now);
    if (inv.passcodeSetAt) {
      if (!body.password || !inv.passcodeHash || !(await this.o.hasher.verify(inv.passcodeHash, body.password))) return this.failed(o, 'PASSCODE', now, requestId);
    }
    if (inv.codeExpiresAt) {
      const sentAt = inv.codeExpiresAt.getTime() - CODE_MS;
      const wait = sentAt + FORM_101_INVITE_POLICY.resendSeconds * 1000 - now.getTime();
      if (wait > 0) throw new ApiError('RATE_LIMITED', 'Wait a little before asking for a new code', { reason: 'F101_CODE_RESEND', retryAfterSeconds: Math.ceil(wait / 1000) });
    }
    const code = newCode();
    const locale = body.locale ?? (inv.locale as Form101Locale);
    await this.store.form101.updateInvitation(inv.id, { codeDigest: codeDigest(this.o.pepper, inv.id, code), codeExpiresAt: new Date(now.getTime() + CODE_MS), locale });
    const contact = this.contact(inv);
    await this.deliver(contact, code, locale, now, inv.id);
    return { sentTo: maskContact(contact), resendAfterSeconds: FORM_101_INVITE_POLICY.resendSeconds };
  }

  private async deliver(contact: Contact, code: string, locale: Form101Locale, now: Date, invitationId: string): Promise<void> {
    if (contact.kind === 'EMAIL') {
      const sent = await this.o.mailer.send({ to: contact.value, template: 'two-factor-code', locale, vars: { code, validMinutes: FORM_101_INVITE_POLICY.codeValidMinutes }, idempotencyKey: `form101-code:${invitationId}:${now.getTime()}` });
      if (sent.status === 'refused' || sent.status === 'failed') throw validationError('F101_CONTACT_UNREACHABLE', 'The code could not be sent');
      return;
    }
    if (!this.o.sms) throw validationError('F101_CONTACT_UNREACHABLE', 'Codes by text message are not configured on this server');
    const lead = { ar: 'رمز نموذج 101:', he: 'קוד לטופס 101:', en: 'Form 101 code:' }[locale];
    const webOtp = this.o.portalHost ? `\n\n@${this.o.portalHost} #${code}` : '';
    try {
      await this.o.sms.transport.send({ to: contact.value, text: `${lead} ${code}${webOtp}`, senderId: this.o.sms.senderId });
    } catch {
      throw validationError('F101_CONTACT_UNREACHABLE', 'The code could not be sent');
    }
  }

  /** The code: a first visit gets a SETUP session (set the passcode next); a return visit a FULL one. */
  async verifyCode(token: string, code: string, now: Date, requestId: string | null) {
    const o = await this.open(token, now);
    const inv = o.invitation;
    if (isLocked(inv, now)) throw this.locked(inv, now);
    if (!inv.codeDigest || !inv.codeExpiresAt || inv.codeExpiresAt.getTime() <= now.getTime()) throw new ApiError('INVALID_CREDENTIALS', 'Ask for a new code', { reason: 'F101_CODE_EXPIRED' });
    if (codeDigest(this.o.pepper, inv.id, code) !== inv.codeDigest) return this.failed(o, 'CODE', now, requestId);
    const stage: Form101SessionStage = inv.passcodeSetAt ? 'FULL' : 'SETUP';
    await this.store.form101.updateInvitation(inv.id, { codeDigest: null, codeExpiresAt: null, codeAttempts: 0, lockedUntil: null, ...(stage === 'FULL' ? { failedAttempts: 0, lastSignInAt: now, usesCount: inv.usesCount + 1 } : {}) });
    if (stage === 'FULL') await this.store.audit.append(this.audit(o, 'payroll.form101.signed_in', 'form101_invitation', inv.id, requestId));
    return { stage, session: signSession(this.o.pepper, { invitationId: inv.id, stage, passcodeAt: inv.passcodeSetAt?.getTime() ?? 0 }, now) };
  }

  /** First visit, after the code: the personal passcode, bound to this employee of this business. */
  async setPasscode(sessionToken: string | undefined, password: string, now: Date, requestId: string | null) {
    const session = readSession(this.o.pepper, sessionToken, now);
    if (!session || session.stage !== 'SETUP') throw unauthenticated();
    const o = await this.opened(await this.store.form101.getInvitation(session.invitationId), now);
    if (o.invitation.passcodeSetAt) throw new ApiError('CONFLICT', 'The password is already set', { reason: 'F101_PASSCODE_SET' });
    const updated = await this.store.form101.updateInvitation(o.invitation.id, { passcodeHash: await this.o.hasher.hash(password), passcodeSetAt: now, failedAttempts: 0, lastSignInAt: now, usesCount: o.invitation.usesCount + 1 });
    await this.store.audit.append(this.audit(o, 'payroll.form101.passcode_set', 'form101_invitation', o.invitation.id, requestId));
    return { stage: 'FULL' as const, session: signSession(this.o.pepper, { invitationId: o.invitation.id, stage: 'FULL', passcodeAt: updated!.passcodeSetAt!.getTime() }, now) };
  }

  /** A FULL session, still standing (the invitation usable, the same passcode); the renewed session rides along. */
  async authorize(sessionToken: string | undefined, now: Date): Promise<Opened & { renewed: string }> {
    const session = readSession(this.o.pepper, sessionToken, now);
    if (!session || session.stage !== 'FULL') throw unauthenticated();
    const invitation = await this.store.form101.getInvitation(session.invitationId);
    let o: Opened;
    try {
      o = await this.opened(invitation, now);
    } catch {
      throw unauthenticated();
    }
    if (o.invitation.passcodeSetAt?.getTime() !== session.passcodeAt) throw unauthenticated();
    return { ...o, renewed: signSession(this.o.pepper, { invitationId: o.invitation.id, stage: 'FULL', passcodeAt: session.passcodeAt }, now) };
  }

  // ---- the form ------------------------------------------------------------------------------------------------

  private async employerName(organization: Organization): Promise<string> {
    const issuer = await this.store.issuing.getIssuer(organization.id);
    return issuer?.legalName?.trim() || organization.name;
  }

  /** Part א, from the business profile (never typed by the employee). */
  private async employerPart(organization: Organization): Promise<Form101Employer> {
    const [issuer, identity] = await Promise.all([this.store.issuing.getIssuer(organization.id), this.store.taxIdentities.get(organization.id)]);
    const address = [issuer?.address, issuer?.city].filter((v) => v && v.trim()).join(', ');
    return {
      name: issuer?.legalName?.trim() || organization.name,
      ...(address ? { address } : {}),
      ...(issuer?.phone ? { phone: issuer.phone.replace(/[\s\-()]/g, '') } : {}),
      ...(identity?.withholdingFileNumber ? { deductionsFileNumber: identity.withholdingFileNumber } : {}),
    };
  }

  private async latest(o: Opened): Promise<Form101VersionRecord | null> {
    return (await this.store.form101.listVersions(o.organization.id, o.employee.id, o.invitation.taxYear))[0] ?? null;
  }

  private async full(o: Opened, versionId: string): Promise<Form101Full> {
    const full = await this.store.form101.getVersion(o.organization.id, versionId);
    if (!full || full.version.employeeId !== o.employee.id) throw new ApiError('NOT_FOUND', 'Not found');
    return full;
  }

  private dataOf(full: Form101Full): Form101Data {
    return this.o.sealer.open(full.version.data, full.children);
  }

  private async attachmentsOn(o: Opened, versionId: string): Promise<Set<string>> {
    return new Set((await this.store.form101.listAttachments(o.organization.id, versionId)).map((a) => (a.row === null ? a.kind : `${a.kind}:${a.row}`)));
  }

  private async view(o: Opened, versionId: string) {
    const full = await this.full(o, versionId);
    const v = full.version;
    const data = this.dataOf(full);
    const attachments = await this.store.form101.listAttachments(o.organization.id, v.id);
    const present = new Set(attachments.map((a) => (a.row === null ? a.kind : `${a.kind}:${a.row}`)));
    const accepted = await this.store.form101.lastAccepted(o.organization.id, o.employee.id);
    const onFile = accepted && accepted.version.id !== v.id ? await this.store.form101.listAttachments(o.organization.id, accepted.version.id) : [];
    const validation: ValidationResult = validate(data, { taxYear: v.taxYear, attachments: present, stage: 'fill' });
    return {
      version: { id: v.id, versionNo: v.versionNo, status: v.status, taxYear: v.taxYear, carriedParts: v.carriedParts, confirmedParts: v.confirmedParts, lockedAt: v.lockedAt?.toISOString() ?? null, acceptedAt: v.acceptedAt?.toISOString() ?? null, rejectedAt: v.rejectedAt?.toISOString() ?? null, rejectedReason: v.rejectedReason, hasEmployeeCopy: v.employeePdfAttachmentId !== null },
      data: data as unknown as WireData,
      applicableParts: applicableCarryParts(data),
      attachments: attachments.map((a) => ({ kind: a.kind, row: a.row })),
      reusableKinds: [...new Set(onFile.filter((a) => FORM_101_ATTACHMENT_KINDS[a.kind].reusable && !present.has(a.kind)).map((a) => a.kind))],
      validation,
    };
  }

  private async newDraft(o: Opened, base: { data: Form101Data; carried: CarryOverPart[] }, supersedesId: string | null, now: Date) {
    const data = applyDerived({ ...base.data, employer: await this.employerPart(o.organization) });
    delete data.declaration;
    const sealed = this.o.sealer.seal(data);
    const created = await this.store.form101.createVersion({ id: randomUUID(), organizationId: o.organization.id, employeeId: o.employee.id, taxYear: o.invitation.taxYear, supersedesId, rulesVersion: FORM_101_RULES_VERSION, data: sealed.data, children: sealed.children, carriedParts: base.carried, createdByUserId: null, at: now });
    if (created.kind !== 'created') throw inviteNotUsable();
    this.o.events.emit('form101_started', { taxYear: o.invitation.taxYear, carryOver: base.carried.length > 0 });
    return created.version;
  }

  /** The year's form: the latest version, or a new draft carried over from the last accepted one (rule ב.2.ב). */
  async draft(o: Opened, now: Date) {
    let latest = await this.latest(o);
    if (!latest) {
      const accepted = await this.store.form101.lastAccepted(o.organization.id, o.employee.id);
      latest = await this.newDraft(o, accepted ? carryOver(this.dataOf(accepted), o.invitation.taxYear) : { data: {}, carried: [] }, null, now);
    }
    return this.view(o, latest.id);
  }

  /**
   * A change (rule ב.2.י) after an accepted form, carried over from it; or a new version after a rejection, from the
   * rejected data (the employee fixes only what was wrong; ב/ג/ו confirmed again). A draft already open is returned.
   */
  async newVersion(o: Opened, now: Date) {
    const latest = await this.latest(o);
    if (!latest || latest.status === 'DRAFT') return this.draft(o, now);
    if (latest.status === 'EMPLOYEE_SIGNED') throw new ApiError('CONFLICT', 'The form waits for the employer', { reason: 'F101_WAITING_REVIEW' });
    const data = this.dataOf(await this.full(o, latest.id));
    const base = latest.status === 'REJECTED' ? { data, carried: applicableCarryParts(data).filter((p) => p === 'B' || data[PART_KEY[p]!] !== undefined) } : carryOver(data, o.invitation.taxYear);
    const created = await this.newDraft(o, base, latest.id, now);
    return this.view(o, created.id);
  }

  private async openDraft(o: Opened): Promise<{ version: Form101VersionRecord; data: Form101Data }> {
    const latest = await this.latest(o);
    if (!latest) throw new ApiError('NOT_FOUND', 'Not found');
    if (latest.status !== 'DRAFT') throw new ApiError('CONFLICT', 'This form is sent and can no longer change', { reason: 'F101_LOCKED_VERSION' });
    return { version: latest, data: this.dataOf(await this.full(o, latest.id)) };
  }

  private async write(o: Opened, version: Form101VersionRecord, data: Form101Data, confirmedParts: CarryOverPart[], now: Date) {
    const sealed = this.o.sealer.seal(data);
    const written = await this.store.form101.updateDraft(o.organization.id, version.id, { data: sealed.data, children: sealed.children, confirmedParts, at: now });
    if (written.kind === 'locked') throw new ApiError('CONFLICT', 'This form is sent and can no longer change', { reason: 'F101_LOCKED_VERSION' });
    if (written.kind !== 'ok') throw new ApiError('NOT_FOUND', 'Not found');
  }

  /**
   * One part's answers replace that part. Forbidden fields (and fields the table doesn't know) are refused, here,
   * whatever the page drew. Editing a confirmed part takes its confirmation away. A change in ב that hides parts
   * (no Israeli ID: ג and ח; not married: ו) drops what they held.
   */
  async savePart(o: Opened, part: Form101Part, value: unknown, now: Date) {
    const key = PART_KEY[part];
    if (!key) throw validationError('F101_PART_NOT_EDITABLE', 'This part is not filled by the employee');
    const { version, data } = await this.openDraft(o);
    let next: Form101Data = { ...data, [key]: value };
    if (part === 'B') {
      if (next.employee?.hasIlId !== true) {
        delete next.children;
        delete next.reliefs;
      }
      if (next.employee?.maritalStatus !== 'MARRIED') delete next.spouse;
    }
    next = applyDerived(next);
    const result = validate(next, { taxYear: version.taxYear, attachments: await this.attachmentsOn(o, version.id), stage: 'fill' });
    const refused = result.forbidden.filter((path) => belongsTo(path, key));
    if (refused.length > 0) throw validationError('F101_FORBIDDEN_FIELD', 'These fields may not be filled here', { fields: refused });
    const changed = (k: keyof Form101Data) => JSON.stringify(data[k] ?? null) !== JSON.stringify(next[k] ?? null);
    const confirmed = version.confirmedParts.filter((p) => !changed(PART_KEY[p]!) && applicableCarryParts(next).includes(p));
    await this.write(o, version, next, confirmed, now);
    return this.view(o, version.id);
  }

  /** The active confirmation of ב, ג or ו (rule ב.2.ב): the carried ones in order, each only once complete. */
  async confirmPart(o: Opened, part: CarryOverPart, now: Date) {
    const { version, data } = await this.openDraft(o);
    const applicable = applicableCarryParts(data);
    if (!applicable.includes(part)) throw validationError('F101_PART_NOT_APPLICABLE', 'This part is not part of this form');
    const earlier = applicable.slice(0, applicable.indexOf(part)).filter((p) => version.carriedParts.includes(p) && !version.confirmedParts.includes(p));
    if (earlier.length > 0) throw validationError('F101_PART_ORDER', 'Confirm the earlier parts first', { parts: earlier });
    const key = PART_KEY[part]!;
    const result = validate(data, { taxYear: version.taxYear, attachments: await this.attachmentsOn(o, version.id), stage: 'fill' });
    const problems = [...result.missing, ...result.forbidden, ...result.invalid].filter((path) => belongsTo(path, key));
    if (problems.length > 0) throw validationError('F101_PART_INCOMPLETE', 'Complete this part first', { fields: problems });
    if (!version.confirmedParts.includes(part)) {
      await this.write(o, version, data, [...version.confirmedParts, part], now);
      this.o.events.emit('form101_part_confirmed', { taxYear: version.taxYear, carryOver: version.carriedParts.includes(part), part });
    }
    return this.view(o, version.id);
  }

  private kindRow(kind: string, row: number | null | undefined): { kind: Form101AttachmentKind; row: number | null } {
    if (!(kind in FORM_101_ATTACHMENT_KINDS)) throw validationError('F101_ATTACHMENT_KIND', 'Unknown document kind');
    const k = kind as Form101AttachmentKind;
    const perRow = FORM_101_ATTACHMENT_KINDS[k].perRow;
    if (perRow !== (row !== null && row !== undefined)) throw validationError('F101_ATTACHMENT_ROW', perRow ? 'This document belongs to a row' : 'This document has no row');
    return { kind: k, row: perRow ? row! : null };
  }

  private storage(): AttachmentStorage {
    if (!this.o.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return this.o.storage;
  }

  /** A document for the draft: a signed PUT URL (payroll's file rules: PDF or a photo, 15 MB). */
  async startAttachment(o: Opened, body: { kind: string; row?: number | null | undefined; filename: string; mimeType: string; sizeBytes: number }, now: Date, requestId: string | null) {
    const storage = this.storage();
    this.kindRow(body.kind, body.row);
    await this.openDraft(o);
    const check = checkPayrollFile(body);
    if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`);
    const id = randomUUID();
    const file = await this.store.payroll.startFile({ id, organizationId: o.organization.id, employeeId: o.employee.id, kind: 'EMPLOYEE_DOCUMENT', filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, storageKey: payrollStorageKey(o.organization.id, id), requestId, at: now });
    const upload = await storage.signUpload(file.storageKey, { mimeType: file.mimeType, sizeBytes: file.sizeBytes, ttlSeconds: this.o.uploadTtlSeconds, now });
    return { fileId: file.id, upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } };
  }

  /** The file is in: verified, made ready, and attached to the draft as this kind and row (replacing an earlier one). */
  async completeAttachment(o: Opened, body: { kind: string; row?: number | null | undefined; fileId: string }, now: Date) {
    const storage = this.storage();
    const { kind, row } = this.kindRow(body.kind, body.row);
    const { version } = await this.openDraft(o);
    const file = await this.store.payroll.getFile(o.organization.id, body.fileId);
    if (!file || file.employeeId !== o.employee.id || file.kind !== 'EMPLOYEE_DOCUMENT' || file.status !== 'PENDING_UPLOAD') throw new ApiError('NOT_FOUND', 'Not found');
    const { generation } = await verifyUploadedObject(storage, file);
    await this.store.form101.completeFiles({ organizationId: o.organization.id, employeeId: o.employee.id, files: [{ id: file.id, generation }], at: now });
    await this.attach(o, version.id, kind, row, file.id, now);
    return this.view(o, version.id);
  }

  /** "Unchanged": a reusable document already on the last accepted form stands in (Appendix A allows it). */
  async reuseAttachment(o: Opened, body: { kind: string }, now: Date) {
    const { kind } = this.kindRow(body.kind, null);
    if (!FORM_101_ATTACHMENT_KINDS[kind].reusable) throw validationError('F101_ATTACHMENT_NOT_REUSABLE', 'This document is attached at every fill');
    const { version } = await this.openDraft(o);
    const accepted = await this.store.form101.lastAccepted(o.organization.id, o.employee.id);
    const earlier = accepted ? (await this.store.form101.listAttachments(o.organization.id, accepted.version.id)).find((a) => a.kind === kind) : undefined;
    if (!earlier) throw new ApiError('NOT_FOUND', 'Not found');
    await this.attach(o, version.id, kind, null, earlier.attachmentId, now);
    return this.view(o, version.id);
  }

  private async attach(o: Opened, versionId: string, kind: Form101AttachmentKind, row: number | null, attachmentId: string, now: Date): Promise<void> {
    const put = await this.store.form101.putAttachment({ id: randomUUID(), organizationId: o.organization.id, versionId, kind, row, attachmentId, at: now });
    if (put.kind === 'locked') throw new ApiError('CONFLICT', 'This form is sent and can no longer change', { reason: 'F101_LOCKED_VERSION' });
    if (put.kind !== 'ok') throw new ApiError('NOT_FOUND', 'Not found');
  }

  /** What still blocks sending (stage lock: the declaration counts). */
  async missing(o: Opened) {
    const latest = await this.latest(o);
    if (!latest) throw new ApiError('NOT_FOUND', 'Not found');
    const data = this.dataOf(await this.full(o, latest.id));
    return { validation: validate(data, { taxYear: latest.taxYear, attachments: await this.attachmentsOn(o, latest.id), stage: 'lock' }), unconfirmedParts: applicableCarryParts(data).filter((p) => latest.carriedParts.includes(p) && !latest.confirmedParts.includes(p)) };
  }

  /**
   * The send (rules ב.2.ג–ו): every mandatory field and document, the carried parts confirmed, the declaration ticked
   * and the passcode typed again. Then the declaration (verbatim, the employer's name filled in) and its SHA-256 are
   * stored, the two PDFs rendered and kept, and the version locked: EMPLOYEE_SIGNED.
   */
  async lock(o: Opened, body: { password: string; declarationAccepted: boolean; locale: Form101Locale }, now: Date, requestId: string | null) {
    const inv = o.invitation;
    if (isLocked(inv, now)) throw this.locked(inv, now);
    const { version, data: draftData } = await this.openDraft(o);
    if (!inv.passcodeHash || !(await this.o.hasher.verify(inv.passcodeHash, body.password))) return this.failed(o, 'PASSCODE', now, requestId);
    if (inv.failedAttempts > 0) await this.store.form101.updateInvitation(inv.id, { failedAttempts: 0 });
    const data: Form101Data = { ...draftData, declaration: { accepted: body.declarationAccepted } };
    const attachments = await this.store.form101.listAttachments(o.organization.id, version.id);
    const result = validate(data, { taxYear: version.taxYear, attachments: new Set(attachments.map((a) => (a.row === null ? a.kind : `${a.kind}:${a.row}`))), stage: 'lock' });
    if (result.missing.length + result.forbidden.length + result.invalid.length + result.attachmentsMissing.length > 0) throw validationError('F101_INCOMPLETE', 'The form is not complete', { ...result });
    const unconfirmed = applicableCarryParts(data).filter((p) => version.carriedParts.includes(p) && !version.confirmedParts.includes(p));
    if (unconfirmed.length > 0) throw validationError('F101_PART_NOT_CONFIRMED', 'Confirm the carried-over parts', { parts: unconfirmed });
    const storage = this.storage();
    const employerName = data.employer?.name ?? (await this.employerName(o.organization));
    const text = declarationText(employerName);
    const pdf = (variant: Form101PdfVariant) => renderForm101Pdf({ data, taxYear: version.taxYear, versionNo: version.versionNo, employerName, declarationText: text, producedAt: now, attachments, variant });
    const [copyId, toSignId] = await Promise.all([keepPdf(this.store, storage, { organizationId: o.organization.id, employeeId: o.employee.id }, await pdf('EMPLOYEE_COPY'), `form-101-${version.taxYear}-v${version.versionNo}.pdf`, now, requestId), keepPdf(this.store, storage, { organizationId: o.organization.id, employeeId: o.employee.id }, await pdf('TO_SIGN'), `form-101-${version.taxYear}-v${version.versionNo}-to-sign.pdf`, now, requestId)]);
    await this.write(o, version, data, version.confirmedParts, now);
    const locked = await this.store.form101.lock(o.organization.id, version.id, { declarationText: text, declarationLocale: body.locale, declarationHash: declarationHash(text), employeePdfAttachmentId: copyId, toSignPdfAttachmentId: toSignId, at: now });
    if (locked.kind === 'locked') throw new ApiError('CONFLICT', 'This form is sent and can no longer change', { reason: 'F101_LOCKED_VERSION' });
    if (locked.kind !== 'ok') throw new ApiError('NOT_FOUND', 'Not found');
    await this.store.audit.append(this.audit(o, 'payroll.form101.locked', 'form101_version', version.id, requestId));
    this.o.events.emit('form101_sent', { taxYear: version.taxYear, carryOver: version.carriedParts.length > 0 });
    await this.pushOwners(o, version.id, now);
    return this.view(o, version.id);
  }

  /** MUT-1995 (ADR-563): each owner, and each accountant the payroll door admits, hears it once; the employee's first name in the line, ids only in `data`. Never throws. */
  private async pushOwners(o: Opened, versionId: string, now: Date): Promise<void> {
    if (!this.o.eventPush) return;
    try {
      const owners = (await this.store.memberships.listOwnersOf([o.organization.id])).map((m) => m.userId);
      const accountants = await payrollAccountantIds(this.store, o.organization, this.o.accountantOffice ?? false);
      await pushUsers(this.o.eventPush, [...owners, ...accountants], 'form101_sent', { eventKey: `form101-sent:${versionId}`, data: { profileId: o.organization.id, employeeId: o.employee.id, versionId }, names: { employee: o.employee.firstName } }, now);
    } catch {
      // A push is a nudge: the review list carries the form.
    }
  }

  /** The employee's copy (or, once accepted, the signed form): a 60-second link (ADR-396 d3). */
  async download(o: Opened, versionId: string, now: Date) {
    const storage = this.storage();
    const { version } = await this.full(o, versionId);
    const fileId = version.signedPdfAttachmentId ?? version.employeePdfAttachmentId;
    const file = fileId ? await this.store.payroll.getFile(o.organization.id, fileId) : null;
    if (!file || file.status !== 'READY') throw new ApiError('NOT_FOUND', 'Not found');
    const signed = await storage.signDownload(file.storageKey, { filename: file.filename, mimeType: file.mimeType, ttlSeconds: PAYROLL_DOWNLOAD_TTL_SECONDS, now, disposition: 'attachment', generation: file.objectGeneration ?? null });
    this.o.events.emit('form101_pdf_downloaded', { taxYear: version.taxYear });
    return { url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: file.filename };
  }

  /** Every version of the year, newest first (the result screens and the archive). */
  async versions(o: Opened) {
    return (await this.store.form101.listVersions(o.organization.id, o.employee.id, o.invitation.taxYear)).map((v) => ({ id: v.id, versionNo: v.versionNo, status: v.status, lockedAt: v.lockedAt?.toISOString() ?? null, acceptedAt: v.acceptedAt?.toISOString() ?? null, rejectedAt: v.rejectedAt?.toISOString() ?? null, rejectedReason: v.rejectedReason }));
  }
}
