import { ApiError } from '../errors.js';
import type { MembershipRecord, MembershipRole, MoneyRightHeld, Organization, StoredMoneyRight } from '../repositories/ports.js';
import { profileOwnerOf } from '../personal-profile.js';

/**
 * MUT-2856 (ADR-841, MALAFAT_MONEY_RIGHTS): the money right an owner gives one person of a Malafat firm.
 *
 *   NONE     their own expenses only (role SUBMITTER)
 *   SEE      reads the firm's money, changes nothing (role SUBMITTER in the row, read as a Bookkeeper)
 *   RECORD   a Bookkeeper, exactly as before
 *   MANAGE   a Bookkeeper, and through Malafat's firm: fee agreements and retainers, owed amounts, money settings
 *
 * SEE is kept on a SUBMITTER row on purpose: with the switch off, or read by anything that knows only roles, the person
 * falls back to their own expenses and never to a Bookkeeper's writes. An owner has every right by their role alone and
 * is never given one. Everything about the right is decided here; nothing else compares a right.
 */
export const MONEY_RIGHTS = ['NONE', 'SEE', 'RECORD', 'MANAGE'] as const satisfies readonly MoneyRightHeld[];

const rankOf = (right: MoneyRightHeld | null): number => (right === null ? -1 : MONEY_RIGHTS.indexOf(right));

/** Whether `next` opens more than `current` (null: no access here at all). */
export function raisesMoneyRight(current: MoneyRightHeld | null, next: MoneyRightHeld): boolean {
  return rankOf(next) > rankOf(current);
}

type RightRow = Pick<MembershipRecord, 'role' | 'moneyRight'>;

/** The right a membership carries; null for an owner, who needs none. Where the role and the right disagree, the lower one holds. */
export function heldMoneyRight(membership: RightRow): MoneyRightHeld | null {
  if (membership.role === 'OWNER') return null;
  if (membership.moneyRight === 'SEE') return 'SEE';
  if (membership.role === 'SUBMITTER') return 'NONE';
  return membership.moneyRight === 'MANAGE' ? 'MANAGE' : 'RECORD';
}

/** How a right is kept: the role every older rule reads, and the column. */
export function storedMoneyRight(right: MoneyRightHeld): { role: MembershipRole; moneyRight: StoredMoneyRight | null } {
  return { role: right === 'NONE' || right === 'SEE' ? 'SUBMITTER' : 'BOOKKEEPER', moneyRight: right === 'NONE' ? null : right };
}

/** What a request acts with on the selected profile. Without the switch: the membership's role, for both. */
export interface MoneyStanding {
  /** The role every rule but money reads. SEE reads as a Bookkeeper. */
  role: MembershipRole;
  /** The role money, agreements and owed amounts ask about (money-roles.ts). MANAGE answers as an owner there and nowhere else. */
  moneyRole: MembershipRole;
  /** SEE: the request changes nothing. */
  readOnly: boolean;
  /** MANAGE, in force: the money settings open too. */
  manages: boolean;
}

export function moneyStandingOf(membership: RightRow, options: { on: boolean; malafatConnected: boolean }): MoneyStanding {
  const asRole = { role: membership.role, moneyRole: membership.role, readOnly: false, manages: false };
  const right = options.on ? heldMoneyRight(membership) : null;
  if (right === 'SEE') return { role: 'BOOKKEEPER', moneyRole: 'BOOKKEEPER', readOnly: true, manages: false };
  // Given for a Malafat firm: away from Malafat it is a Bookkeeper's, as Record.
  if (right === 'MANAGE' && options.malafatConnected) return { ...asRole, moneyRole: 'OWNER', manages: true };
  return asRole;
}

export type MoneyRightRefusal = { kind: 'not_found' } | { kind: 'owner' } | { kind: 'raise_refused' };

/** Why a right is not written, checked under the organization's lock by both stores; `current` is null for somebody with no role here. */
export function moneyRightRefusal(
  organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId'>,
  userId: string,
  current: RightRow | null,
  next: MoneyRightHeld,
  mayRaise: boolean,
): MoneyRightRefusal | null {
  if (organization.personalOwnerUserId) return { kind: 'not_found' };
  if (current?.role === 'OWNER' || profileOwnerOf(organization) === userId) return { kind: 'owner' };
  if (!mayRaise && raisesMoneyRight(current ? heldMoneyRight(current) : null, next)) return current ? { kind: 'raise_refused' } : { kind: 'not_found' };
  return null;
}

/** Where a seat's role comes from: Malafat's list now, or a person's first sign-in claiming a seat kept from it (`RIGHTS`: on a firm whose owners give the rights). */
export type SeatSource = 'LIST' | 'SIGN_IN' | 'SIGN_IN_RIGHTS';

/**
 * What a seat makes of a person's membership; null = nothing changes. Only the list itself ends a right given before it
 * (it is refused while owners give the rights). A kept seat never does, whatever became of the firm's connection. Where
 * owners give the rights it gives none either: a Partner's makes an owner, anybody else starts with their own expenses.
 */
export function roleFromSeat(existing: Pick<MembershipRecord, 'role' | 'moneyRightAt'> | null, seat: MembershipRole, source: SeatSource): MembershipRole | null {
  if (source === 'LIST') return seat;
  if (existing?.moneyRightAt) return null;
  if (source === 'SIGN_IN' || seat === 'OWNER') return seat;
  return existing ? null : 'SUBMITTER';
}

/** The seat's role at a first sign-in: where owners give the rights the list stands still, so a Partner's counts only while Malafat still says so. */
export function seatRoleAtSignIn(kept: MembershipRole, said: MembershipRole, rightsGiven: boolean): MembershipRole {
  return rightsGiven && kept === 'OWNER' && said !== 'OWNER' ? 'SUBMITTER' : kept;
}

/** The audit action of every giving and taking (`metadata: { from, to }`; `from` is null for somebody who had no role here). */
export const MONEY_RIGHT_CHANGED_ACTION = 'member.money_right_changed';

/** SEE's refusal, for every write on the profile. */
export function moneySeeOnly(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'You can see this business’s money, not change it', { reason: 'MONEY_SEE_ONLY' });
}
