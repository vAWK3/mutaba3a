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

/**
 * What a seat from Malafat's list makes of a person's membership; null = nothing changes. Where owners give the rights
 * (`rightsGiven`), an old seat never gives or takes one: a Partner's still makes an owner, anybody else starts with
 * their own expenses. Elsewhere, and with the switch off again, the list decides and a right given before it ends.
 */
export function roleFromSeat(existing: Pick<MembershipRecord, 'role' | 'moneyRightAt'> | null, seat: MembershipRole, rightsGiven: boolean): MembershipRole | null {
  if (!rightsGiven) return seat;
  if (existing?.moneyRightAt) return null;
  if (seat === 'OWNER') return 'OWNER';
  return existing ? null : 'SUBMITTER';
}

/** The audit action of every giving and taking (`metadata: { from, to }`; `from` is null for somebody who had no role here). */
export const MONEY_RIGHT_CHANGED_ACTION = 'member.money_right_changed';

/** SEE's refusal, for every write on the profile. */
export function moneySeeOnly(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'You can see this business’s money, not change it', { reason: 'MONEY_SEE_ONLY' });
}
