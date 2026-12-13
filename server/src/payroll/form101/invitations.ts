import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { ApiError } from '../../errors.js';
import type { EmployeeRecord } from '../../repositories/ports.js';
import type { Form101ContactKind, Form101InvitationRecord } from './repository.js';

/**
 * MUT-1902 (ADR-546 d5): the employee's door to their Form 101, with no account. The link's token is 32 random bytes,
 * shown once; only its keyed digest is stored. First visit: the code (to the mobile or e-mail the employer gave), then
 * the personal passcode. Later visits: passcode, then code. Recovery only through a new invitation from the employer.
 */
export const FORM_101_INVITE_POLICY = {
  /** Days to the first sign-in; once the passcode is set the door stays until revoked, replaced or the employee leaves. */
  firstSignInDays: 14,
  codeDigits: 6,
  codeValidMinutes: 10,
  /** A new code only this long after the last one. */
  resendSeconds: 30,
  /** Wrong codes before a lock (ticket AC3), wrong passcodes before a lock (ux E1). */
  codeTriesPerLock: 3,
  passcodeTriesPerLock: 5,
  lockMinutes: 15,
  /** The third lock revokes the invitation (MUT-710's repeated-lockout rule). */
  locksBeforeRevoke: 3,
  /** The session ends after this long without a request. */
  sessionIdleMinutes: 30,
  /** Public routes: per client address, and per invitation. */
  perIpPerHour: 120,
  perInvitationPerHour: 120,
} as const;

const DAY_MS = 86_400_000;

export function newInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

export function inviteTokenDigest(pepper: string, token: string): string {
  return createHmac('sha256', pepper).update(`form101-invite\u0000${token}`).digest('hex');
}

export function codeDigest(pepper: string, invitationId: string, code: string): string {
  return createHmac('sha256', pepper).update(`form101-code\u0000${invitationId}\u0000${code}`).digest('hex');
}

export function newCode(): string {
  return String(randomInt(0, 10 ** FORM_101_INVITE_POLICY.codeDigits)).padStart(FORM_101_INVITE_POLICY.codeDigits, '0');
}

export const inviteExpiry = (at: Date): Date => new Date(at.getTime() + FORM_101_INVITE_POLICY.firstSignInDays * DAY_MS);

export interface Contact {
  kind: Form101ContactKind;
  /** E.164 for a mobile, lower-cased for an e-mail. */
  value: string;
}

/** A mobile (Israeli 05x…, or E.164) or an e-mail, from one field. Null when it is neither. */
export function parseContact(raw: string): Contact | null {
  const trimmed = raw.trim();
  if (trimmed.includes('@')) {
    const email = trimmed.toLowerCase();
    return email.length <= 254 && /^[^\s@,;:<>"'()[\]\\]+@[^\s@,;:<>"'()[\]\\]+\.[a-z]{2,}$/.test(email) ? { kind: 'EMAIL', value: email } : null;
  }
  const digits = trimmed.replace(/[\s\-().]/g, '');
  if (/^05\d{8}$/.test(digits)) return { kind: 'MOBILE', value: `+972${digits.slice(1)}` };
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return { kind: 'MOBILE', value: digits };
  return null;
}

/** «•• ••• 1234» for a mobile, «s•••@studio.ps» for an e-mail: enough to know where the code goes. */
export function maskContact(contact: Contact): string {
  if (contact.kind === 'MOBILE') return `•• ••• ${contact.value.slice(-4)}`;
  const [name = '', domain = ''] = contact.value.split('@');
  return `${name.slice(0, 1)}•••@${domain}`;
}

/** One answer for every refusal of a link (unknown, expired, revoked, replaced, the employee gone): no oracle. */
export function inviteNotUsable(): ApiError {
  return new ApiError('NOT_FOUND', 'This link can no longer be used', { reason: 'LINK_NOT_USABLE' });
}

/** Whether the door opens now: not revoked; the employee there and not past the end day; the 14 days only before the passcode. */
export function invitationUsable(invitation: Form101InvitationRecord | null, employee: EmployeeRecord | null, now: Date): boolean {
  if (!invitation || !employee || invitation.revokedAt !== null || employee.id !== invitation.employeeId) return false;
  if (employee.endOn !== null && employee.endOn < now.toISOString().slice(0, 10)) return false;
  return invitation.passcodeSetAt !== null || invitation.expiresAt.getTime() > now.getTime();
}

export const isLocked = (invitation: Form101InvitationRecord, now: Date): boolean => invitation.lockedUntil !== null && invitation.lockedUntil.getTime() > now.getTime();
