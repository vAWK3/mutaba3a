import { randomUUID } from 'node:crypto';
import { validationError } from '../../agreements/compose.js';
import { ApiError } from '../../errors.js';
import type { AuditEventInput, LedgerStore } from '../../repositories/ports.js';
import type { PayrollRequest } from '../service.js';
import { inviteExpiry, inviteTokenDigest, maskContact, newInviteToken, parseContact } from './invitations.js';
import type { Form101InvitationRecord } from './repository.js';
import type { Form101Sealer } from './seal.js';

/**
 * MUT-1902 (ADR-546, ux.md E5): the employer's side of the invitation, through payroll's two doors (owner, accountant
 * with payroll access: ADR-395 d3 as amended). One live invitation per employee and tax year: a new one replaces the
 * old in the same step. The token is in the answer only; the contact (mobile or e-mail) is sealed. Audited with the
 * actor's own id; nothing of the contact in the audit row.
 */
export interface Form101EmployerOptions {
  /** The store under the request's guard. */
  store: LedgerStore;
  sealer: Form101Sealer;
  pepper: string;
}

const notFound = () => new ApiError('NOT_FOUND', 'Not found');

export class Form101EmployerService {
  constructor(private readonly options: Form101EmployerOptions) {}

  private audit(req: PayrollRequest, action: string, entityId: string | null, metadata: Record<string, string | number | boolean | null>): AuditEventInput {
    return { organizationId: req.actor.organization.id, actorType: 'USER', actorId: req.actor.userId, action, entityType: 'form101_invitation', entityId, metadata: { ...metadata, as: req.actor.as }, requestId: req.requestId };
  }

  private async employeeOf(req: PayrollRequest, employeeId: string) {
    const employee = await this.options.store.payroll.getEmployee(req.actor.organization.id, employeeId);
    if (!employee) throw notFound();
    return employee;
  }

  /** This year, the one before, or the next (December's invitations are for the coming year). */
  private assertYear(req: PayrollRequest, taxYear: number): void {
    const year = req.now.getUTCFullYear();
    if (!Number.isInteger(taxYear) || taxYear < year - 1 || taxYear > year + 1) throw validationError('F101_TAX_YEAR', 'Choose this tax year, the one before or the next', { field: 'taxYear' });
  }

  private view(invitation: Form101InvitationRecord) {
    const contact = this.options.sealer.openValue(invitation.contactSealed);
    return {
      taxYear: invitation.taxYear,
      contactKind: invitation.contactKind,
      contactMasked: contact ? maskContact({ kind: invitation.contactKind, value: contact }) : null,
      createdAt: invitation.createdAt.toISOString(),
      expiresAt: invitation.expiresAt.toISOString(),
      passcodeSet: invitation.passcodeSetAt !== null,
      lockedUntil: invitation.lockedUntil?.toISOString() ?? null,
    };
  }

  async create(req: PayrollRequest, employeeId: string, body: { taxYear: number; contact: string; locale?: 'ar' | 'he' | 'en' | undefined }) {
    const employee = await this.employeeOf(req, employeeId);
    this.assertYear(req, body.taxYear);
    const contact = parseContact(body.contact);
    if (!contact) throw validationError('F101_CONTACT_INVALID', 'Enter a mobile number or an e-mail address', { field: 'contact' });
    const token = newInviteToken();
    const created = await this.options.store.form101.createInvitation({
      id: randomUUID(),
      organizationId: req.actor.organization.id,
      employeeId: employee.id,
      taxYear: body.taxYear,
      tokenDigest: inviteTokenDigest(this.options.pepper, token),
      contactKind: contact.kind,
      contactSealed: this.options.sealer.sealValue(contact.value),
      locale: body.locale ?? 'ar',
      expiresAt: inviteExpiry(req.now),
      createdByUserId: req.actor.userId,
      at: req.now,
    });
    if (created.kind !== 'created') throw notFound();
    await this.options.store.audit.append(this.audit(req, 'payroll.form101.invited', created.invitation.id, { employeeId: employee.id, taxYear: body.taxYear, contactKind: contact.kind }));
    return { token, ...this.view(created.invitation) };
  }

  async current(req: PayrollRequest, employeeId: string, taxYear: number) {
    const employee = await this.employeeOf(req, employeeId);
    const invitation = await this.options.store.form101.currentInvitation(req.actor.organization.id, employee.id, taxYear);
    return { invitation: invitation ? this.view(invitation) : null };
  }

  async revoke(req: PayrollRequest, employeeId: string, taxYear: number): Promise<void> {
    const employee = await this.employeeOf(req, employeeId);
    if (await this.options.store.form101.revokeInvitations(req.actor.organization.id, employee.id, taxYear, req.now)) {
      await this.options.store.audit.append(this.audit(req, 'payroll.form101.invitation_revoked', null, { employeeId: employee.id, taxYear, reason: 'revoked' }));
    }
  }
}
