import { describe, expect, it } from 'vitest';
import {
  MALAFAT_GRANTED_BY,
  PERIOD_GRACE_DAYS,
  resolveEntitlement,
  TRIAL_DAYS,
  TRIAL_LOCK_DAYS,
  type BillingFacts,
  type GrantFact,
  type ProfileFacts,
  type SubscriptionFact,
} from '../entitlement.js';

/** MUT-358 (ADR-160, billing-spike.md §4.3): which profile is covered, by what, and in which state. */
const NOW = new Date('2026-11-01T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY);

const OWNER = 'user-owner';
const OTHER = 'user-other';
const PERSONAL: ProfileFacts = { organizationId: 'org-personal', ownerUserId: OWNER, malafatConnected: false };
const BUSINESS: ProfileFacts = { organizationId: 'org-business', ownerUserId: OWNER, malafatConnected: false };
const FIRM_BY_OPERATOR: ProfileFacts = { organizationId: 'org-firm', ownerUserId: null, malafatConnected: false };

function facts(partial: Partial<BillingFacts> = {}): BillingFacts {
  return { subscriptions: [], grants: [], trialStarts: new Map(), ...partial };
}

function sub(partial: Partial<SubscriptionFact>): SubscriptionFact {
  return { userId: OWNER, organizationId: null, tier: 'FREELANCER', status: 'active', currentPeriodEnd: daysFromNow(20), ...partial };
}

function grant(partial: Partial<GrantFact>): GrantFact {
  return { userId: OWNER, organizationId: null, tier: 'FREELANCER', expiresAt: null, revokedAt: null, ...partial };
}

describe('resolveEntitlement', () => {
  describe('MALAFAT', () => {
    it('covers a Malafat-connected profile ahead of everything else', () => {
      const malafat = { ...FIRM_BY_OPERATOR, malafatConnected: true };
      const result = resolveEntitlement(malafat, facts({ subscriptions: [sub({ organizationId: malafat.organizationId, status: 'canceled' })] }), NOW);
      expect(result).toEqual({ state: 'ACTIVE', source: 'MALAFAT', tier: null, until: null });
    });
  });

  describe('MALAFAT_PAYS on (MUT-2812)', () => {
    const ON = { starter: false, malafatPays: true };
    const firm = { ...FIRM_BY_OPERATOR, malafatConnected: true };
    const kept = (partial: Partial<GrantFact> = {}) => grant({ userId: null, organizationId: firm.organizationId, tier: 'FIRM', grantedBy: MALAFAT_GRANTED_BY, ...partial });

    it('a connected firm with no line, grant or trial is not active', () => {
      expect(resolveEntitlement(firm, facts(), NOW, ON)).toEqual({ state: 'READ_ONLY', source: 'NONE', tier: null, until: null });
      // One with an owner is on the free plan, as any business of theirs is.
      expect(resolveEntitlement({ ...BUSINESS, malafatConnected: true }, facts(), NOW, { ...ON, starter: true }).source).toBe('STARTER');
    });

    it('its Malafat grant gives the very answer it had before', () => {
      const before = resolveEntitlement(firm, facts(), NOW);
      expect(resolveEntitlement(firm, facts({ grants: [kept()] }), NOW, ON)).toEqual(before);
      expect(resolveEntitlement(firm, facts({ grants: [kept({ expiresAt: daysFromNow(14) })] }), NOW, ON)).toEqual({ ...before, until: daysFromNow(14) });
    });

    it.each([
      ['ended', { expiresAt: NOW }],
      ['revoked', { revokedAt: NOW }],
      ['another firm’s', { organizationId: 'org-other' }],
    ])('a grant that is %s gives nothing', (_, partial) => {
      expect(resolveEntitlement(firm, facts({ grants: [kept(partial)] }), NOW, ON).state).toBe('READ_ONLY');
    });

    it('the grant is worth nothing without the connection, on or off', () => {
      for (const options of [ON, { starter: false }]) expect(resolveEntitlement(FIRM_BY_OPERATOR, facts({ grants: [kept()] }), NOW, options).state).toBe('READ_ONLY');
    });

    it('its own line, an operator’s grant and a trial count as for any business', () => {
      const line = { organizationId: firm.organizationId, tier: 'SOLO' as const, until: null };
      expect(resolveEntitlement(firm, facts({ lines: [line] }), NOW, ON)).toMatchObject({ state: 'ACTIVE', source: 'ORGANIZATION', tier: 'SOLO' });
      expect(resolveEntitlement(firm, facts({ grants: [kept({ grantedBy: 'admin' })] }), NOW, ON)).toMatchObject({ state: 'ACTIVE', source: 'OPERATOR', tier: 'FIRM' });
      expect(resolveEntitlement({ ...BUSINESS, malafatConnected: true }, facts({ trialStarts: new Map([[OWNER, daysFromNow(-1)]]) }), NOW, ON)).toMatchObject({ state: 'ACTIVE', source: 'TRIAL' });
    });
  });

  describe('OPERATOR', () => {
    it('covers the owner’s profiles through a grant on the person', () => {
      expect(resolveEntitlement(BUSINESS, facts({ grants: [grant({})] }), NOW)).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'FREELANCER', until: null });
    });

    it('covers an operator firm through a grant on the organization, until it expires', () => {
      const until = daysFromNow(10);
      const firmGrant = grant({ userId: null, organizationId: FIRM_BY_OPERATOR.organizationId, tier: 'FIRM', expiresAt: until });
      expect(resolveEntitlement(FIRM_BY_OPERATOR, facts({ grants: [firmGrant] }), NOW)).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'FIRM', until });
    });

    it('ignores an expired grant and a revoked one', () => {
      const lapsed = [grant({ expiresAt: daysFromNow(-1) }), grant({ revokedAt: daysFromNow(-2) })];
      expect(resolveEntitlement(BUSINESS, facts({ grants: lapsed }), NOW)).toEqual({ state: 'READ_ONLY', source: 'NONE', tier: null, until: null });
    });

    it('ignores another person’s grant', () => {
      expect(resolveEntitlement(BUSINESS, facts({ grants: [grant({ userId: OTHER })] }), NOW).source).toBe('NONE');
    });

    it('prefers a grant with no expiry over one that ends', () => {
      const result = resolveEntitlement(BUSINESS, facts({ grants: [grant({ expiresAt: daysFromNow(3) }), grant({})] }), NOW);
      expect(result.until).toBeNull();
    });
  });

  describe('STRIPE', () => {
    it('a Freelancer subscription covers every profile the payer owns', () => {
      const f = facts({ subscriptions: [sub({})] });
      for (const profile of [PERSONAL, BUSINESS]) {
        expect(resolveEntitlement(profile, f, NOW)).toEqual({ state: 'ACTIVE', source: 'STRIPE', tier: 'FREELANCER', until: daysFromNow(20) });
      }
    });

    it('a Freelancer subscription does not cover a firm its payer is only a member of', () => {
      expect(resolveEntitlement(FIRM_BY_OPERATOR, facts({ subscriptions: [sub({})] }), NOW).source).toBe('NONE');
    });

    it('a Firm subscription covers its organization and the payer’s own profiles (Firm includes Freelancer)', () => {
      const firm = sub({ userId: OTHER, organizationId: FIRM_BY_OPERATOR.organizationId, tier: 'FIRM' });
      const payerOwn: ProfileFacts = { organizationId: 'org-other-personal', ownerUserId: OTHER, malafatConnected: false };
      expect(resolveEntitlement(FIRM_BY_OPERATOR, facts({ subscriptions: [firm] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM' });
      expect(resolveEntitlement(payerOwn, facts({ subscriptions: [firm] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM' });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [firm] }), NOW).source).toBe('NONE');
    });

    // MUT-360 D8/D9: Stripe metadata names the organization by hand, so a tie only counts on a firm the payer owns
    // (or an owner-less operator firm), checked here at read time so a later `billing link` needs no re-sync.
    it('a subscription tied to someone else’s owned profile does not cover it', () => {
      const tiedByStranger = sub({ userId: OTHER, organizationId: BUSINESS.organizationId, tier: 'FIRM' });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [tiedByStranger] }), NOW).source).toBe('NONE');
    });

    it('an unlinked customer’s tie covers an operator firm but not an owned profile, until the payer is linked', () => {
      const unlinkedFirm = sub({ userId: null, organizationId: FIRM_BY_OPERATOR.organizationId, tier: 'FIRM' });
      expect(resolveEntitlement(FIRM_BY_OPERATOR, facts({ subscriptions: [unlinkedFirm] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM' });
      const unlinkedOwned = sub({ userId: null, organizationId: BUSINESS.organizationId, tier: 'FIRM' });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [unlinkedOwned] }), NOW).source).toBe('NONE');
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [{ ...unlinkedOwned, userId: OWNER }] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM' });
    });

    it('a lapsed tie to someone else’s owned profile does not count as having paid for it', () => {
      const lapsedStranger = sub({ userId: OTHER, organizationId: BUSINESS.organizationId, status: 'canceled' });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [lapsedStranger] }), NOW).source).toBe('NONE');
    });

    // MUT-360 review: a mirror that stopped syncing (a deleted customer, an untagged product, a dead key) must not
    // cover for ever. A covering status counts only until its period ends plus PERIOD_GRACE_DAYS.
    it('an active subscription past its period plus the grace no longer covers: read-only, as a lapse', () => {
      const stale = sub({ currentPeriodEnd: daysFromNow(-(PERIOD_GRACE_DAYS + 1)) });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [stale] }), NOW)).toEqual({ state: 'READ_ONLY', source: 'STRIPE', tier: 'FREELANCER', until: null });
      const inGrace = sub({ currentPeriodEnd: daysFromNow(-(PERIOD_GRACE_DAYS - 1)) });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [inGrace] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE' });
      const pastDue = sub({ status: 'past_due', currentPeriodEnd: daysFromNow(-(PERIOD_GRACE_DAYS + 1)) });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [pastDue] }), NOW)).toMatchObject({ state: 'READ_ONLY', source: 'STRIPE' });
    });

    it('a stale active row never makes someone LOCKED: having paid still counts', () => {
      const stale = sub({ currentPeriodEnd: daysFromNow(-90) });
      const f = facts({ subscriptions: [stale], trialStarts: new Map([[OWNER, daysFromNow(-60)]]) });
      expect(resolveEntitlement(BUSINESS, f, NOW).state).toBe('READ_ONLY');
    });

    // TD-193 (Basel's open decision): coverage follows the creator, so a co-owner's tie to the shared firm covers
    // nothing yet. Pinned so a change to that rule is a decision, not an accident.
    it('a co-owner paying for a firm they don’t create is not counted (TD-193)', () => {
      const coOwned: ProfileFacts = { organizationId: 'org-shared', ownerUserId: OWNER, malafatConnected: false };
      const byCoOwner = sub({ userId: OTHER, organizationId: 'org-shared', tier: 'FIRM' });
      expect(resolveEntitlement(coOwned, facts({ subscriptions: [byCoOwner] }), NOW).source).toBe('NONE');
    });

    it('treats trialing as active', () => {
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [sub({ status: 'trialing' })] }), NOW).state).toBe('ACTIVE');
    });

    it('past_due is GRACE', () => {
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [sub({ status: 'past_due' })] }), NOW)).toEqual({
        state: 'GRACE',
        source: 'STRIPE',
        tier: 'FREELANCER',
        until: daysFromNow(20),
      });
    });

    it('ACTIVE beats GRACE, and FIRM beats FREELANCER on a tie', () => {
      const graceFirm = sub({ status: 'past_due', tier: 'FIRM' });
      const activeFreelancer = sub({});
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [graceFirm, activeFreelancer] }), NOW)).toMatchObject({ state: 'ACTIVE', tier: 'FREELANCER' });
      const activeFirm = sub({ tier: 'FIRM', currentPeriodEnd: daysFromNow(5) });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [activeFreelancer, activeFirm] }), NOW)).toMatchObject({ tier: 'FIRM', until: daysFromNow(5) });
    });

    it('a lapsed paid subscription leaves the profile read-only for good', () => {
      for (const status of ['unpaid', 'canceled', 'paused']) {
        expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [sub({ status })] }), NOW)).toEqual({ state: 'READ_ONLY', source: 'STRIPE', tier: 'FREELANCER', until: null });
      }
    });

    it('ignores an incomplete subscription (checkout still in progress)', () => {
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [sub({ status: 'incomplete' })] }), NOW).source).toBe('NONE');
    });
  });

  // MUT-702 (ADR-275): a trial gets Business, in every trial state.
  describe('TRIAL (D3, MUT-1721: 30 days active, read-only until day 46, then locked)', () => {
    const started = (days: number) => facts({ trialStarts: new Map([[OWNER, daysFromNow(-days)]]) });
    const end = (days: number) => daysFromNow(TRIAL_DAYS - days);
    const lock = (days: number) => daysFromNow(TRIAL_LOCK_DAYS - days);

    it('is ACTIVE from the start until just before day 30', () => {
      expect(resolveEntitlement(BUSINESS, started(0), NOW)).toEqual({ state: 'ACTIVE', source: 'TRIAL', tier: 'BUSINESS', until: end(0) });
      expect(resolveEntitlement(BUSINESS, started(TRIAL_DAYS - 0.01), NOW)).toMatchObject({ state: 'ACTIVE', source: 'TRIAL' });
    });

    it('is READ_ONLY from day 30 until the lock on day 46', () => {
      expect(resolveEntitlement(BUSINESS, started(TRIAL_DAYS), NOW)).toEqual({ state: 'READ_ONLY', source: 'TRIAL', tier: 'BUSINESS', until: lock(TRIAL_DAYS) });
      expect(resolveEntitlement(BUSINESS, started(TRIAL_LOCK_DAYS - 0.01), NOW)).toMatchObject({ state: 'READ_ONLY', source: 'TRIAL' });
    });

    it('is LOCKED from day 46', () => {
      expect(resolveEntitlement(BUSINESS, started(TRIAL_LOCK_DAYS), NOW)).toEqual({ state: 'LOCKED', source: 'TRIAL', tier: 'BUSINESS', until: null });
    });

    it('a person who once paid is never LOCKED, however old their trial (AC2)', () => {
      const paidThenCanceled = facts({ subscriptions: [sub({ status: 'canceled' })], trialStarts: new Map([[OWNER, daysFromNow(-90)]]) });
      expect(resolveEntitlement(BUSINESS, paidThenCanceled, NOW)).toEqual({ state: 'READ_ONLY', source: 'STRIPE', tier: 'FREELANCER', until: null });
    });

    it('an expired checkout (incomplete_expired) is not paying, so the old trial still locks', () => {
      const neverPaid = facts({ subscriptions: [sub({ status: 'incomplete_expired' })], trialStarts: new Map([[OWNER, daysFromNow(-60)]]) });
      expect(resolveEntitlement(BUSINESS, neverPaid, NOW).state).toBe('LOCKED');
    });

    it('a running trial wins over a lapsed subscription', () => {
      const f = facts({ subscriptions: [sub({ status: 'canceled' })], trialStarts: new Map([[OWNER, daysFromNow(-1)]]) });
      expect(resolveEntitlement(BUSINESS, f, NOW)).toMatchObject({ state: 'ACTIVE', source: 'TRIAL' });
    });

    it('an operator firm with no owner never trials', () => {
      expect(resolveEntitlement(FIRM_BY_OPERATOR, facts(), NOW)).toEqual({ state: 'READ_ONLY', source: 'NONE', tier: null, until: null });
    });
  });

  // MUT-702 Part A (ADR-275): plans.ts RANK orders grants and subscriptions: Firm > Business > Solo = Freelancer.
  describe('plan rank (MUT-702)', () => {
    it('bestGrant prefers Firm, then Business, then Solo', () => {
      const grants = [grant({ tier: 'SOLO' }), grant({ tier: 'FIRM', expiresAt: daysFromNow(3) }), grant({ tier: 'BUSINESS' })];
      expect(resolveEntitlement(BUSINESS, facts({ grants }), NOW)).toMatchObject({ source: 'OPERATOR', tier: 'FIRM' });
      expect(resolveEntitlement(BUSINESS, facts({ grants: [grant({ tier: 'SOLO' }), grant({ tier: 'BUSINESS', expiresAt: daysFromNow(3) })] }), NOW)).toMatchObject({ tier: 'BUSINESS' });
    });

    it('Solo and Freelancer grants rank the same: the longer one wins', () => {
      const result = resolveEntitlement(BUSINESS, facts({ grants: [grant({ tier: 'SOLO', expiresAt: daysFromNow(3) }), grant({ tier: 'FREELANCER' })] }), NOW);
      expect(result).toMatchObject({ tier: 'FREELANCER', until: null });
    });

    it('bestSubscription prefers Firm, then Business, then Solo, before the later period end', () => {
      const solo = sub({ tier: 'SOLO', currentPeriodEnd: daysFromNow(30) });
      const business = sub({ tier: 'BUSINESS', currentPeriodEnd: daysFromNow(10) });
      const firm = sub({ tier: 'FIRM', currentPeriodEnd: daysFromNow(5) });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [solo, business, firm] }), NOW)).toMatchObject({ source: 'STRIPE', tier: 'FIRM' });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [solo, business] }), NOW)).toMatchObject({ tier: 'BUSINESS', until: daysFromNow(10) });
    });

    it('Solo and Freelancer subscriptions rank the same: the later period end wins', () => {
      const solo = sub({ tier: 'SOLO', currentPeriodEnd: daysFromNow(5) });
      const freelancer = sub({ tier: 'FREELANCER', currentPeriodEnd: daysFromNow(25) });
      expect(resolveEntitlement(BUSINESS, facts({ subscriptions: [solo, freelancer] }), NOW)).toMatchObject({ tier: 'FREELANCER', until: daysFromNow(25) });
    });

    it('a legacy Freelancer subscription still covers every profile its owner created', () => {
      for (const profile of [PERSONAL, BUSINESS]) {
        expect(resolveEntitlement(profile, facts({ subscriptions: [sub({ tier: 'FREELANCER' })] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FREELANCER' });
      }
    });

    it('MUT-1724: an Accountant plan never covers the personal profile (it covers own Business profiles only)', () => {
      const accountant = { tier: 'ACCOUNTANT' as const };
      expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [sub(accountant)], grants: [grant(accountant)] }), NOW).source).toBe('NONE');
      expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [sub(accountant), sub({ tier: 'SOLO' })] }), NOW)).toMatchObject({ tier: 'SOLO' });
    });
  });

  describe('NONE', () => {
    it('an operator-issued account with no trial and no coverage is READ_ONLY, never LOCKED', () => {
      expect(resolveEntitlement(BUSINESS, facts({ trialStarts: new Map([[OWNER, null]]) }), NOW)).toEqual({ state: 'READ_ONLY', source: 'NONE', tier: null, until: null });
    });
  });
});

describe('trialTimelineOf (MUT-361, read by MUT-419)', () => {
  it('ends the trial on day 30 and locks on day 46 (MUT-1721)', async () => {
    const { trialTimelineOf } = await import('../entitlement.js');
    const startedAt = new Date('2026-10-01T09:00:00.000Z');
    expect(trialTimelineOf(startedAt)).toEqual({
      startedAt,
      endsAt: new Date('2026-10-31T09:00:00.000Z'),
      lockAt: new Date('2026-11-16T09:00:00.000Z'),
    });
  });
});

describe('resolveEntitlement: a pause (MUT-532 §2.3: Stripe keeps the status active; the mirror\'s pause fields decide)', () => {
  const from = daysFromNow(-3);
  const until = daysFromNow(40);
  const paused = (over: Partial<SubscriptionFact> = {}) => sub({ pausedFrom: from, pauseResumesAt: until, currentPeriodEnd: daysFromNow(27), ...over });

  it('a pause still to come covers as usual', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused({ pausedFrom: daysFromNow(5) })] }), NOW)).toEqual({ state: 'ACTIVE', source: 'STRIPE', tier: 'FREELANCER', until: daysFromNow(27) });
  });

  it('a running pause is READ_ONLY until it resumes, and says it is a pause', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused()] }), NOW)).toEqual({ state: 'READ_ONLY', source: 'STRIPE', tier: 'FREELANCER', until, paused: true });
  });

  it('starts exactly at pausedFrom and ends exactly at pauseResumesAt', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused({ pausedFrom: NOW })] }), NOW)).toMatchObject({ state: 'READ_ONLY', paused: true });
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused({ pauseResumesAt: new Date(NOW.getTime() + 1) })] }), NOW)).toMatchObject({ state: 'READ_ONLY', paused: true });
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused({ pauseResumesAt: NOW })] }), NOW)).toEqual({ state: 'ACTIVE', source: 'STRIPE', tier: 'FREELANCER', until: daysFromNow(27) });
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused({ pauseResumesAt: new Date(NOW.getTime() - 1) })] }), NOW)).toMatchObject({ state: 'ACTIVE' });
  });

  it('a pause with no resume date stays READ_ONLY with no end', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused({ pauseResumesAt: null })] }), NOW)).toEqual({ state: 'READ_ONLY', source: 'STRIPE', tier: 'FREELANCER', until: null, paused: true });
  });

  it('is never LOCKED, even after an ended trial nobody else paid for', () => {
    const trialStarts = new Map([[OWNER, daysFromNow(-60)]]);
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused()], trialStarts }), NOW)).toMatchObject({ state: 'READ_ONLY', source: 'STRIPE', paused: true });
  });

  it('a Malafat-connected profile stays ACTIVE (D12), and so does one an operator grant covers', () => {
    expect(resolveEntitlement({ ...PERSONAL, malafatConnected: true }, facts({ subscriptions: [paused()] }), NOW)).toEqual({ state: 'ACTIVE', source: 'MALAFAT', tier: null, until: null });
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused()], grants: [grant({})] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'OPERATOR' });
  });

  it('another covering subscription still covers', () => {
    const firm = sub({ tier: 'FIRM', organizationId: PERSONAL.organizationId });
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [paused(), firm] }), NOW)).toMatchObject({ state: 'ACTIVE', tier: 'FIRM' });
  });

  it('Stripe\'s own `paused` status (a trial ended without a card) stays READ_ONLY with no pause flag', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [sub({ status: 'paused' })] }), NOW)).toEqual({ state: 'READ_ONLY', source: 'STRIPE', tier: 'FREELANCER', until: null });
  });
});

/**
 * MUT-962 (ADR-512, brief Part II §13.4): Firm is a person's plan. A Firm subscription covers every profile its payer
 * owns, like Solo and Business; a stored organization tie never widens or narrows that. The one compat branch left:
 * an owner-less operator firm stays covered by the subscription tied to it (removed once every such firm has an owner).
 */
describe('MUT-962: the Firm plan is the person’s', () => {
  const SECOND: ProfileFacts = { organizationId: 'org-business-2', ownerUserId: OWNER, malafatConnected: false };
  const STRANGERS: ProfileFacts = { organizationId: 'org-strangers', ownerUserId: OTHER, malafatConnected: false };

  it('a Firm subscriber with two businesses has both covered, and their personal profile too', () => {
    const firm = sub({ tier: 'FIRM' });
    for (const profile of [PERSONAL, BUSINESS, SECOND]) {
      expect(resolveEntitlement(profile, facts({ subscriptions: [firm] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM' });
    }
  });

  it('a legacy tie to one of the payer’s businesses changes nothing: all their profiles stay covered', () => {
    const tied = sub({ tier: 'FIRM', organizationId: BUSINESS.organizationId });
    for (const profile of [PERSONAL, BUSINESS, SECOND]) {
      expect(resolveEntitlement(profile, facts({ subscriptions: [tied] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM' });
    }
  });

  it('a tie never reaches a profile someone else owns, active or lapsed', () => {
    for (const status of ['active', 'past_due', 'canceled']) {
      const tied = sub({ tier: 'FIRM', organizationId: STRANGERS.organizationId, status });
      expect(resolveEntitlement(STRANGERS, facts({ subscriptions: [tied] }), NOW).source).toBe('NONE');
    }
  });

  it('compat: an owner-less operator firm stays covered by the subscription tied to it, and by nothing else', () => {
    const tied = sub({ tier: 'FIRM', organizationId: FIRM_BY_OPERATOR.organizationId });
    expect(resolveEntitlement(FIRM_BY_OPERATOR, facts({ subscriptions: [tied] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'FIRM' });
    expect(resolveEntitlement(FIRM_BY_OPERATOR, facts({ subscriptions: [sub({ tier: 'FIRM' })] }), NOW).source).toBe('NONE');
  });

  it('the Firm plan outranks Business across the payer’s profiles (best plan wins, as for every tier)', () => {
    const subscriptions = [sub({ tier: 'BUSINESS' }), sub({ tier: 'FIRM', organizationId: BUSINESS.organizationId })];
    expect(resolveEntitlement(SECOND, facts({ subscriptions }), NOW)).toMatchObject({ tier: 'FIRM' });
  });
});

/**
 * MUT-1724 (ADR-512, brief Part II §13.2–13.3): the Accountant plan reaches the subscriber's own Business profiles with
 * the accountant limits row (amends ADR-251 d2). Never the personal profile, never a profile someone else owns. Only a
 * covering subscription or a live grant counts: a lapsed ₪0 plan never makes books read-only (the profile falls through
 * to the trial or Starter).
 */
describe('MUT-1724: the Accountant plan covers its subscriber’s own businesses', () => {
  const OFFICE: ProfileFacts = { ...BUSINESS, business: true };
  const STRANGERS: ProfileFacts = { organizationId: 'org-strangers', ownerUserId: OTHER, malafatConnected: false, business: true };
  const accountant = { tier: 'ACCOUNTANT' as const };

  it('a live Accountant subscription covers an owned Business profile: ACTIVE, STRIPE, ACCOUNTANT', () => {
    expect(resolveEntitlement(OFFICE, facts({ subscriptions: [sub(accountant)] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'ACCOUNTANT' });
    expect(resolveEntitlement(OFFICE, facts({ subscriptions: [sub({ ...accountant, status: 'past_due' })] }), NOW)).toMatchObject({ state: 'GRACE', tier: 'ACCOUNTANT' });
  });

  it('an operator ACCOUNTANT grant on the person covers their businesses too', () => {
    expect(resolveEntitlement(OFFICE, facts({ grants: [grant(accountant)] }), NOW)).toMatchObject({ state: 'ACTIVE', source: 'OPERATOR', tier: 'ACCOUNTANT' });
  });

  it('never a business someone else owns', () => {
    expect(resolveEntitlement(STRANGERS, facts({ subscriptions: [sub(accountant)], grants: [grant(accountant)] }), NOW).source).toBe('NONE');
  });

  it('outranks Firm (ACCOUNTANT ≥ FIRM): an accountant who also pays Firm resolves to ACCOUNTANT', () => {
    expect(resolveEntitlement(OFFICE, facts({ subscriptions: [sub({ tier: 'FIRM' }), sub(accountant)] }), NOW)).toMatchObject({ tier: 'ACCOUNTANT' });
  });

  it('a lapsed or paused Accountant plan is not a lapse: the business falls through to its trial or Starter', () => {
    const lapsed = facts({ subscriptions: [sub({ ...accountant, status: 'canceled', endedAt: daysFromNow(-3) })] });
    expect(resolveEntitlement(OFFICE, lapsed, NOW).source).toBe('NONE');
    expect(resolveEntitlement(OFFICE, lapsed, NOW, { starter: true })).toMatchObject({ state: 'ACTIVE', source: 'STARTER' });
    const paused = facts({ subscriptions: [sub({ ...accountant, pausedFrom: daysFromNow(-1), pauseResumesAt: null })] });
    expect(resolveEntitlement(OFFICE, paused, NOW, { starter: true })).toMatchObject({ source: 'STARTER' });
    const old = facts({ subscriptions: [sub({ ...accountant, currentPeriodEnd: daysFromNow(-PERIOD_GRACE_DAYS - 1) })] });
    expect(resolveEntitlement(OFFICE, old, NOW, { starter: true })).toMatchObject({ source: 'STARTER' });
  });

  it('a lapsed Accountant plan beside a lapsed Business one: the Business lapse still decides', () => {
    const subscriptions = [sub({ ...accountant, status: 'canceled' }), sub({ tier: 'BUSINESS', status: 'unpaid' })];
    expect(resolveEntitlement(OFFICE, facts({ subscriptions }), NOW)).toMatchObject({ state: 'READ_ONLY', source: 'STRIPE', tier: 'BUSINESS' });
  });

  it('a revoked or expired ACCOUNTANT grant covers nothing', () => {
    expect(resolveEntitlement(OFFICE, facts({ grants: [grant({ ...accountant, revokedAt: daysFromNow(-1) })] }), NOW).source).toBe('NONE');
    expect(resolveEntitlement(OFFICE, facts({ grants: [grant({ ...accountant, expiresAt: daysFromNow(-1) })] }), NOW).source).toBe('NONE');
  });
});
