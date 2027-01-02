import { describe, expect, it } from 'vitest';
import { REVIEWERS_PROFILE_ID } from '../reviewers.js';
import { givenRightOf, heldMoneyRight, makeOwnerRefusal, mayEndOwnership, moneyRightRefusal, MONEY_RIGHTS, moneyStandingOf, raisesMoneyRight, roleFromSeat, seatRoleAtSignIn, storedMoneyRight } from '../auth/money-rights.js';

/** MUT-2856 (ADR-841): one person's money right, as it is kept, read and compared. */
const firm = { id: 'firm', ownerUserId: null, personalOwnerUserId: null };
const on = { on: true, malafatConnected: true };

describe('a money right', () => {
  it('is kept and read back as itself, and grows from NONE to MANAGE', () => {
    for (const [i, right] of MONEY_RIGHTS.entries()) {
      expect(heldMoneyRight(storedMoneyRight(right))).toBe(right);
      for (const [j, next] of MONEY_RIGHTS.entries()) expect(raisesMoneyRight(right, next)).toBe(j > i);
      expect(raisesMoneyRight(null, right)).toBe(true);
    }
  });

  it('is the role’s for a membership nobody gave one, and the lower of the two where they disagree', () => {
    expect(heldMoneyRight({ role: 'OWNER' })).toBeNull();
    expect(heldMoneyRight({ role: 'OWNER', moneyRight: 'SEE' })).toBeNull();
    expect(heldMoneyRight({ role: 'BOOKKEEPER' })).toBe('RECORD');
    expect(heldMoneyRight({ role: 'SUBMITTER' })).toBe('NONE');
    expect(heldMoneyRight({ role: 'SUBMITTER', moneyRight: 'MANAGE' })).toBe('NONE');
    expect(heldMoneyRight({ role: 'BOOKKEEPER', moneyRight: 'SEE' })).toBe('SEE');
  });

  it('changes nothing with the switch off: the role stands, and SEE falls to its own expenses', () => {
    const off = { on: false, malafatConnected: true };
    expect(moneyStandingOf(storedMoneyRight('SEE'), off)).toEqual({ role: 'SUBMITTER', moneyRole: 'SUBMITTER', readOnly: false, manages: false });
    expect(moneyStandingOf(storedMoneyRight('MANAGE'), off)).toEqual({ role: 'BOOKKEEPER', moneyRole: 'BOOKKEEPER', readOnly: false, manages: false });
  });

  it('opens money to MANAGE only on a firm connected to Malafat, and never the owner’s role', () => {
    expect(moneyStandingOf(storedMoneyRight('MANAGE'), on)).toEqual({ role: 'BOOKKEEPER', moneyRole: 'OWNER', readOnly: false, manages: true });
    expect(moneyStandingOf(storedMoneyRight('MANAGE'), { on: true, malafatConnected: false })).toMatchObject({ moneyRole: 'BOOKKEEPER', manages: false });
    expect(moneyStandingOf(storedMoneyRight('SEE'), on)).toMatchObject({ role: 'BOOKKEEPER', readOnly: true });
    expect(moneyStandingOf({ role: 'OWNER' }, on)).toEqual({ role: 'OWNER', moneyRole: 'OWNER', readOnly: false, manages: false });
  });

  it('never touches an owner, and never rises where raising isn’t allowed', () => {
    expect(moneyRightRefusal(firm, 'u', { role: 'OWNER' }, 'NONE', true)).toEqual({ kind: 'owner' });
    expect(moneyRightRefusal({ ...firm, ownerUserId: 'u' }, 'u', null, 'MANAGE', true)).toEqual({ kind: 'owner' });
    expect(moneyRightRefusal(firm, 'u', storedMoneyRight('SEE'), 'RECORD', false)).toEqual({ kind: 'raise_refused' });
    expect(moneyRightRefusal({ ...firm, id: REVIEWERS_PROFILE_ID }, 'u', storedMoneyRight('SEE'), 'NONE', true)).toEqual({ kind: 'not_found' });
    expect(moneyRightRefusal(firm, 'u', null, 'NONE', false)).toEqual({ kind: 'not_found' });
    expect(moneyRightRefusal(firm, 'u', storedMoneyRight('MANAGE'), 'SEE', false)).toBeNull();
  });

  it('a seat from Malafat’s list gives no right where owners give them, and decides elsewhere', () => {
    const given = { role: 'SUBMITTER' as const, moneyRightAt: new Date() };
    expect(roleFromSeat(null, 'BOOKKEEPER', 'SIGN_IN_RIGHTS')).toBe('SUBMITTER');
    expect(roleFromSeat(null, 'OWNER', 'SIGN_IN_RIGHTS')).toBe('OWNER');
    expect(roleFromSeat({ role: 'BOOKKEEPER' }, 'SUBMITTER', 'SIGN_IN_RIGHTS')).toBeNull();
    for (const source of ['SIGN_IN', 'SIGN_IN_RIGHTS'] as const) expect(roleFromSeat(given, 'OWNER', source)).toBeNull();
    expect(roleFromSeat(null, 'BOOKKEEPER', 'SIGN_IN')).toBe('BOOKKEEPER');
    expect(roleFromSeat(given, 'BOOKKEEPER', 'LIST')).toBe('BOOKKEEPER');
    expect(seatRoleAtSignIn('OWNER', 'SUBMITTER', true)).toBe('SUBMITTER');
    expect(seatRoleAtSignIn('OWNER', 'OWNER', true)).toBe('OWNER');
    expect(seatRoleAtSignIn('OWNER', 'SUBMITTER', false)).toBe('OWNER');
  });
});

describe('owning the business through Malafat (MUT-2863, ADR-843)', () => {
  const business = { id: 'org', ownerUserId: 'main', personalOwnerUserId: null, firmOwnerUserId: null };
  const made = { userId: 'u', role: 'OWNER' as const, ownerThroughMalafatAt: new Date() };
  const asked = { organization: business, by: { userId: 'main', role: 'OWNER' as const }, userId: 'u', usable: true, linkedUid: 'uid-u', uid: 'uid-u' };

  it('ends only one made through Malafat, never the main owner’s or the last', () => {
    expect(mayEndOwnership(business, made, ['main'])).toBe(true);
    expect(mayEndOwnership(business, { userId: 'u', role: 'OWNER' }, ['main'])).toBe(false);
    expect(mayEndOwnership(business, { ...made, role: 'BOOKKEEPER' }, ['main'])).toBe(false);
    expect(mayEndOwnership(business, made, [])).toBe(false);
    expect(mayEndOwnership({ ...business, ownerUserId: 'u' }, made, ['main'])).toBe(false);
    expect(mayEndOwnership({ ...business, ownerUserId: null, firmOwnerUserId: 'u' }, made, ['main'])).toBe(false);
    expect(mayEndOwnership({ ...business, id: REVIEWERS_PROFILE_ID }, made, ['main'])).toBe(false);
  });

  it('is given by an owner alone, to somebody else with their own Barmajiyat account', () => {
    expect(makeOwnerRefusal(asked)).toBeNull();
    expect(makeOwnerRefusal({ ...asked, by: null })).toEqual({ kind: 'not_owner' });
    expect(makeOwnerRefusal({ ...asked, by: { userId: 'b', role: 'BOOKKEEPER' } })).toEqual({ kind: 'not_owner' });
    expect(makeOwnerRefusal({ ...asked, by: { userId: 'u', role: 'OWNER' } })).toEqual({ kind: 'not_owner' });
    expect(makeOwnerRefusal({ ...asked, linkedUid: null })).toEqual({ kind: 'no_account' });
    expect(makeOwnerRefusal({ ...asked, usable: false })).toEqual({ kind: 'not_found' });
    expect(makeOwnerRefusal({ ...asked, organization: { ...business, id: REVIEWERS_PROFILE_ID } })).toEqual({ kind: 'not_found' });
    expect(makeOwnerRefusal({ ...asked, organization: { ...business, personalOwnerUserId: 'main' } })).toEqual({ kind: 'not_found' });
  });

  it('is written in the history as OWNER', () => {
    expect(givenRightOf(made)).toBe('OWNER');
    expect(givenRightOf({ role: 'BOOKKEEPER' })).toBe('RECORD');
    expect(givenRightOf(null)).toBeNull();
  });
});
