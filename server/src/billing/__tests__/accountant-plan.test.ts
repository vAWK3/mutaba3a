import { describe, expect, it } from 'vitest';
import {
  ACCOUNTANT_FREE_CLIENTS_DEFAULT,
  clientBooksSummaryOf,
  clientCapOf,
  planCovers,
  resolveAccountantPlan,
  type AccountantPlan,
  type AccountantPlanFacts,
} from '../accountant-plan.js';
import { PERIOD_GRACE_DAYS, profileFacts, profilePlanSubscriptions, resolveEntitlement, type GrantFact, type ProfileFacts, type SubscriptionFact } from '../entitlement.js';

/**
 * MUT-565 (ADR-251): the Accountant plan of one person, and the filter that keeps it off their personal profile.
 * MUT-1724 (ADR-512 §13.2): client books are never capped (ACCOUNTANT_PLAN retired); the plan reaches own businesses.
 */
const NOW = new Date('2026-11-08T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY);
const ME = 'user-accountant';
const OTHER = 'user-other';

function sub(partial: Partial<SubscriptionFact & { cancelAtPeriodEnd: boolean }> = {}): SubscriptionFact & { cancelAtPeriodEnd: boolean } {
  return { userId: ME, organizationId: null, tier: 'ACCOUNTANT', status: 'active', currentPeriodEnd: daysFromNow(20), cancelAtPeriodEnd: false, ...partial };
}
function grant(partial: Partial<GrantFact> = {}): GrantFact {
  return { userId: ME, organizationId: null, tier: 'ACCOUNTANT', expiresAt: null, revokedAt: null, ...partial };
}
const facts = (partial: Partial<AccountantPlanFacts> = {}): AccountantPlanFacts => ({ subscriptions: [], grants: [], ...partial });
const plan = (partial: Partial<AccountantPlan> = {}): AccountantPlan => ({ state: 'NONE', source: null, until: null, cancelAtPeriodEnd: false, ...partial });

describe('resolveAccountantPlan (T1)', () => {
  it('NONE with nothing, and with only Freelancer or Firm facts', () => {
    expect(resolveAccountantPlan(ME, facts(), NOW)).toEqual(plan());
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ tier: 'FREELANCER' })], grants: [grant({ tier: 'FIRM' })] }), NOW)).toEqual(plan());
  });

  it('a live operator grant on the person is ACTIVE/OPERATOR until it expires; expired or revoked is not', () => {
    expect(resolveAccountantPlan(ME, facts({ grants: [grant()] }), NOW)).toEqual(plan({ state: 'ACTIVE', source: 'OPERATOR' }));
    expect(resolveAccountantPlan(ME, facts({ grants: [grant({ expiresAt: daysFromNow(5) })] }), NOW)).toEqual(plan({ state: 'ACTIVE', source: 'OPERATOR', until: daysFromNow(5) }));
    expect(resolveAccountantPlan(ME, facts({ grants: [grant({ expiresAt: daysFromNow(-1) })] }), NOW).state).toBe('NONE');
    expect(resolveAccountantPlan(ME, facts({ grants: [grant({ revokedAt: daysFromNow(-1) })] }), NOW).state).toBe('NONE');
  });

  it('the longest grant wins (no expiry beats any expiry)', () => {
    expect(resolveAccountantPlan(ME, facts({ grants: [grant({ expiresAt: daysFromNow(5) }), grant()] }), NOW).until).toBeNull();
  });

  it('only the person’s own facts count: another person’s grant or subscription, or an organization grant, never', () => {
    expect(resolveAccountantPlan(ME, facts({ grants: [grant({ userId: OTHER })], subscriptions: [sub({ userId: OTHER })] }), NOW).state).toBe('NONE');
    expect(resolveAccountantPlan(ME, facts({ grants: [grant({ userId: null, organizationId: 'org-1' })] }), NOW).state).toBe('NONE');
  });

  it('a covering subscription: active and trialing are ACTIVE, past_due is GRACE; until its period end', () => {
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub()] }), NOW)).toEqual(plan({ state: 'ACTIVE', source: 'STRIPE', until: daysFromNow(20) }));
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ status: 'trialing' })] }), NOW).state).toBe('ACTIVE');
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ status: 'past_due' })] }), NOW)).toEqual(plan({ state: 'GRACE', source: 'STRIPE', until: daysFromNow(20) }));
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ cancelAtPeriodEnd: true })] }), NOW).cancelAtPeriodEnd).toBe(true);
  });

  it('unpaid, canceled, paused, a pause running now, or a period over by the grace days are LAPSED', () => {
    for (const status of ['unpaid', 'canceled', 'paused']) expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ status })] }), NOW)).toEqual(plan({ state: 'LAPSED', source: 'STRIPE' }));
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ pausedFrom: daysFromNow(-1), pauseResumesAt: null })] }), NOW).state).toBe('LAPSED');
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ currentPeriodEnd: daysFromNow(-PERIOD_GRACE_DAYS) })] }), NOW).state).toBe('LAPSED');
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ currentPeriodEnd: daysFromNow(-PERIOD_GRACE_DAYS + 1) })] }), NOW).state).toBe('ACTIVE');
  });

  it('an abandoned Checkout (incomplete, incomplete_expired) never paid: NONE, not LAPSED', () => {
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ status: 'incomplete' }), sub({ status: 'incomplete_expired' })] }), NOW).state).toBe('NONE');
  });

  it('a grant beats a subscription; ACTIVE beats GRACE between subscriptions', () => {
    expect(resolveAccountantPlan(ME, facts({ grants: [grant()], subscriptions: [sub({ status: 'past_due' })] }), NOW).source).toBe('OPERATOR');
    expect(resolveAccountantPlan(ME, facts({ subscriptions: [sub({ status: 'past_due', currentPeriodEnd: daysFromNow(40) }), sub()] }), NOW).state).toBe('ACTIVE');
  });

  it('planCovers: ACTIVE and GRACE only', () => {
    expect(['NONE', 'ACTIVE', 'GRACE', 'LAPSED'].map((state) => planCovers(plan({ state: state as AccountantPlan['state'] })))).toEqual([false, true, true, false]);
  });
});

describe('the profile filter (T2, MUT-1724): an ACCOUNTANT fact never reaches the personal profile', () => {
  const PERSONAL: ProfileFacts = { organizationId: 'org-personal', ownerUserId: ME, malafatConnected: false };
  const trialStarts = new Map([[ME, null]]);

  it('an ACCOUNTANT subscription or grant leaves the accountant’s personal profile as it was (no trial: READ_ONLY/NONE)', () => {
    const before = resolveEntitlement(PERSONAL, { subscriptions: [], grants: [], trialStarts }, NOW);
    expect(before).toEqual({ state: 'READ_ONLY', source: 'NONE', tier: null, until: null });
    expect(resolveEntitlement(PERSONAL, { subscriptions: [sub()], grants: [grant()], trialStarts }, NOW)).toEqual(before);
  });

  it('a lapsed ACCOUNTANT subscription never flips everPaid: a trial past the lock (day 46) still locks', () => {
    const trialled = new Map([[ME, daysFromNow(-60)]]);
    const locked = resolveEntitlement(PERSONAL, { subscriptions: [], grants: [], trialStarts: trialled }, NOW);
    expect(locked.state).toBe('LOCKED');
    expect(resolveEntitlement(PERSONAL, { subscriptions: [sub({ status: 'canceled' })], grants: [], trialStarts: trialled }, NOW)).toEqual(locked);
  });

  it('a Freelancer subscription beside it still covers the profile', () => {
    expect(resolveEntitlement(PERSONAL, { subscriptions: [sub(), sub({ tier: 'FREELANCER' })], grants: [], trialStarts }, NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FREELANCER' });
  });

  it('profileFacts and profilePlanSubscriptions keep every other tier, in order', () => {
    const subs = [sub({ tier: 'FREELANCER' }), sub(), sub({ tier: 'FIRM' })];
    expect(profilePlanSubscriptions(subs).map((s) => s.tier)).toEqual(['FREELANCER', 'FIRM']);
    const f = profileFacts({ subscriptions: subs, grants: [grant(), grant({ tier: 'FREELANCER' })], trialStarts });
    expect(f.subscriptions.map((s) => s.tier)).toEqual(['FREELANCER', 'FIRM']);
    expect(f.grants.map((g) => g.tier)).toEqual(['FREELANCER']);
    expect(f.trialStarts).toBe(trialStarts);
  });
});

describe('MUT-1724: client books are never capped', () => {
  it('clientCapOf is null whatever the plan', () => {
    for (const state of ['NONE', 'ACTIVE', 'GRACE', 'LAPSED'] as const) expect(clientCapOf(plan({ state }))).toBeNull();
  });

  it('clientBooksSummaryOf: every client book readable, cap null, the plan on the wire', () => {
    expect(clientBooksSummaryOf(5, plan())).toEqual({ count: 5, freeLimit: ACCOUNTANT_FREE_CLIENTS_DEFAULT, cap: null, readable: 5, plan: { state: 'NONE', source: null, until: null, cancelAtPeriodEnd: false } });
    expect(clientBooksSummaryOf(120, plan({ state: 'LAPSED', source: 'STRIPE' }))).toMatchObject({ count: 120, cap: null, readable: 120 });
    expect(clientBooksSummaryOf(1, plan({ state: 'ACTIVE', source: 'STRIPE', until: daysFromNow(3) })).plan).toEqual({ state: 'ACTIVE', source: 'STRIPE', until: daysFromNow(3).toISOString(), cancelAtPeriodEnd: false });
  });
});
