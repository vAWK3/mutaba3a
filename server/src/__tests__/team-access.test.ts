import { describe, expect, it } from 'vitest';
import { firmRoleOf } from '../auth/firm-roles.js';
import { roleForNewMembership, teamFeaturesOn, teamGateReason, withOwnerTeamAccess } from '../firm.js';
import { LIMITED_PLANS, PUBLIC_PLANS, validateTable, limitsAt } from '../billing/plan-limits.js';
import { PLAN_LIMITS } from '../billing/plans.js';
import { FEATURES } from '../features.js';

/**
 * MUT-959 (ADR-512, unify business and firm 1/5): team features follow the profile owner's `team_access` feature on a
 * Business profile, or Malafat's roster; never a personal profile. MUT-960 retired the firm flag: an operator firm
 * (no owner) always has a team.
 */
const ON = new Date('2026-12-01T00:00:00Z');
const business = { ownerUserId: 'u1', personalOwnerUserId: null, profileType: 'BUSINESS' as const, memberSyncAt: null };
const ownedPersonal = { ...business, profileType: 'PERSONAL' as const };
const builtIn = { ...business, personalOwnerUserId: 'u1', profileType: 'PERSONAL' as const };
const operatorFirm = { ownerUserId: null, personalOwnerUserId: null, profileType: null, memberSyncAt: null };

describe('teamFeaturesOn and teamGateReason', () => {
  it.each([
    ['a Business profile whose owner holds team_access', { ...business, ownerTeamAccess: true }, true, null],
    ['a Business profile whose owner does not', { ...business, ownerTeamAccess: false }, false, 'TEAM_ACCESS_REQUIRED'],
    ['a Business profile read without the flag', business, false, 'TEAM_ACCESS_REQUIRED'],
    ['a Malafat-synced firm', { ...operatorFirm, memberSyncAt: ON }, true, 'MANAGED_IN_MALAFAT'],
    ['the built-in personal profile, flag or not', { ...builtIn, ownerTeamAccess: true }, false, 'PERSONAL_PROFILE'],
    ['an owned Personal profile, flag or not', { ...ownedPersonal, ownerTeamAccess: true }, false, 'NOT_BUSINESS'],
    ['an operator firm (MUT-960: always a team)', operatorFirm, true, null],
  ])('%s', (_name, organization, on, reason) => {
    expect(teamFeaturesOn(organization)).toBe(on);
    expect(teamGateReason(organization)).toBe(reason);
  });
});

describe('firmRoleOf (D6)', () => {
  it('applies a BOOKKEEPER and a SUBMITTER always, an OWNER only while team features are on', () => {
    expect(firmRoleOf(business, 'SUBMITTER')).toBe('SUBMITTER');
    expect(firmRoleOf(business, 'BOOKKEEPER')).toBe('BOOKKEEPER');
    expect(firmRoleOf(business, 'OWNER')).toBeNull();
    expect(firmRoleOf({ ...business, ownerTeamAccess: true }, 'OWNER')).toBe('OWNER');
    expect(firmRoleOf(business, null)).toBeNull();
  });
});

describe('withOwnerTeamAccess', () => {
  it('reads each owner once, only where the flag can change the answer', async () => {
    const asked: string[] = [];
    const store = { features: { activeFor: async (userId: string) => (asked.push(userId), userId === 'u1' ? ['team_access'] : []) } };
    const rows = [
      { ...business, id: 'a' },
      { ...business, id: 'b' },
      { ...business, id: 'c', ownerUserId: 'u2' },
      { ...builtIn, id: 'd' },
      { ...operatorFirm, id: 'e' },
    ];
    const out = await withOwnerTeamAccess(store as never, rows);
    expect(out.map((o) => o.ownerTeamAccess)).toEqual([true, true, false, false, false]);
    expect(asked.sort()).toEqual(['u1', 'u2']);
  });
});

describe('plan limits (B4, B5)', () => {
  it('has team_access as a feature', () => {
    expect(FEATURES).toContain('team_access');
  });

  it('sets members / co-owners: Starter 0/0, Solo 0/0, Business 2/2, Firm 5/3, Accountant 5/3', () => {
    const table = limitsAt([], ON);
    expect(LIMITED_PLANS.map((p) => [p, table[p].members, table[p].partners])).toEqual([
      ['starter', 0, 0],
      ['solo', 0, 0],
      ['business', 2, 2],
      ['firm', 5, 3],
      ['accountant', 5, 3],
    ]);
  });

  it('seeds the accountant row equal to Firm, keeps the table valid, and leaves it off the public list', () => {
    expect(PLAN_LIMITS.accountant).toEqual(PLAN_LIMITS.firm);
    expect(validateTable(limitsAt([], ON))).toEqual([]);
    expect(PUBLIC_PLANS).not.toContain('accountant');
  });
});

describe('roleForNewMembership (MUT-960)', () => {
  it('is OWNER where no team is on, BOOKKEEPER on an owned profile whose team is on', () => {
    expect(roleForNewMembership({ ...business, ownerTeamAccess: false }, ['OWNER'])).toBe('OWNER');
    expect(roleForNewMembership({ ...business, ownerTeamAccess: true }, ['OWNER'])).toBe('BOOKKEEPER');
    expect(roleForNewMembership({ ...builtIn, ownerTeamAccess: true }, ['OWNER'])).toBe('OWNER');
  });

  it('on an operator or Malafat firm, OWNER for its first owner, then BOOKKEEPER (D3)', () => {
    expect(roleForNewMembership(operatorFirm, [])).toBe('OWNER');
    expect(roleForNewMembership(operatorFirm, ['BOOKKEEPER'])).toBe('OWNER');
    expect(roleForNewMembership(operatorFirm, ['OWNER'])).toBe('BOOKKEEPER');
    expect(roleForNewMembership({ ...operatorFirm, memberSyncAt: ON }, ['OWNER', 'BOOKKEEPER'])).toBe('BOOKKEEPER');
  });
});
