import { describe, expect, it } from 'vitest';
import { grantSource, resolveEntitlement, wireSource, type BillingFacts, type GrantFact, type ProfileFacts, type SubscriptionFact } from '../entitlement.js';
import { serializeEntitlement } from '../coverage.js';

/**
 * MUT-1102 (epic MUT-1101, ADR-388, plan T1/T3/T7/T16): the 7-day pilot grace in resolveEntitlement. A pilot grant
 * that ended by expiry keeps its tier until the end of the 7th Asia/Jerusalem day after the last day, then the normal
 * order (Starter with STARTER_PLAN on).
 */
const CREATOR = 'user-creator';
const ENDS = new Date('2027-01-28T21:59:59Z'); // 28 Jan 23:59:59 Jerusalem
const GRACE_ENDS = new Date('2027-02-04T21:59:59Z'); // 4 Feb 23:59:59 Jerusalem
const DURING = new Date('2027-02-01T10:00:00Z');
const PERSONAL: ProfileFacts = { organizationId: 'org-personal', ownerUserId: CREATOR, malafatConnected: false };
// A business the creator made and shares with a co-owner (ADR-163): its owner is still the creator.
const CO_OWNED: ProfileFacts = { organizationId: 'org-business', ownerUserId: CREATOR, malafatConnected: false };
const ON = { starter: true, pilotEnd: true } as const;
const OFF = { starter: true, pilotEnd: false } as const;

function pilot(over: Partial<GrantFact> = {}): GrantFact {
  return { userId: CREATOR, organizationId: null, tier: 'BUSINESS', expiresAt: ENDS, revokedAt: null, cohort: 'dec-2026', ...over };
}

function sub(over: Partial<SubscriptionFact> = {}): SubscriptionFact {
  return { userId: CREATOR, organizationId: null, tier: 'SOLO', status: 'active', currentPeriodEnd: new Date('2027-03-01T00:00:00Z'), ...over };
}

function facts(over: Partial<BillingFacts> = {}): BillingFacts {
  return { subscriptions: [], grants: [pilot()], trialStarts: new Map(), ...over };
}

const GRACE = { state: 'ACTIVE', source: 'PILOT_GRACE', tier: 'BUSINESS', until: GRACE_ENDS } as const;
const STARTER = { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null } as const;

describe('MUT-1102 pilot grace', () => {
  it('starts at the end instant (the day after the last day) and keeps the grant’s tier', () => {
    expect(resolveEntitlement(PERSONAL, facts(), new Date(ENDS.getTime() - 1), ON)).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: ENDS });
    expect(resolveEntitlement(PERSONAL, facts(), ENDS, ON)).toEqual(GRACE);
    expect(resolveEntitlement(PERSONAL, facts(), DURING, ON)).toEqual(GRACE);
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot({ tier: 'FIRM' })] }), DURING, ON)).toEqual({ ...GRACE, tier: 'FIRM' });
  });

  it('lasts 7 Jerusalem days, then the normal order (Starter)', () => {
    expect(resolveEntitlement(PERSONAL, facts(), new Date(GRACE_ENDS.getTime() - 1), ON)).toEqual(GRACE);
    expect(resolveEntitlement(PERSONAL, facts(), GRACE_ENDS, ON)).toEqual(STARTER);
    // Without Starter: read-only, as an ended pilot is today.
    expect(resolveEntitlement(PERSONAL, facts(), GRACE_ENDS, { starter: false, pilotEnd: true })).toEqual({ state: 'READ_ONLY', source: 'NONE', tier: null, until: null });
  });

  it('PILOT_END off resolves exactly as before: straight to Starter at the end', () => {
    expect(resolveEntitlement(PERSONAL, facts(), DURING, OFF)).toEqual(STARTER);
    expect(resolveEntitlement(PERSONAL, facts(), DURING, { starter: true })).toEqual(STARTER);
    expect(resolveEntitlement(PERSONAL, facts(), DURING)).toEqual({ state: 'READ_ONLY', source: 'NONE', tier: null, until: null });
  });

  it('a revoke ends the pilot at once: no grace, also when revoked during the grace', () => {
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot({ revokedAt: new Date('2027-01-20T10:00:00Z') })] }), DURING, ON)).toEqual(STARTER);
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot({ revokedAt: new Date('2027-01-30T10:00:00Z') })] }), DURING, ON)).toEqual(STARTER);
  });

  it('an extension (revoke + new grant): the live grant covers; the revoked first grant never gives a grace', () => {
    const first = pilot({ revokedAt: new Date('2027-01-20T10:00:00Z') });
    const extension = pilot({ expiresAt: new Date('2027-02-14T21:59:59Z') });
    expect(resolveEntitlement(PERSONAL, facts({ grants: [first, extension] }), DURING, ON)).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: extension.expiresAt });
    // The grace follows the extension's own end.
    expect(resolveEntitlement(PERSONAL, facts({ grants: [first, extension] }), new Date('2027-02-16T10:00:00Z'), ON)).toEqual({ ...GRACE, until: new Date('2027-02-21T21:59:59Z') });
  });

  it('an expired grant followed by a revoked extension: the latest end is the revoke, so no grace', () => {
    const expired = pilot({ expiresAt: new Date('2027-01-30T21:59:59Z') });
    const revokedExtension = pilot({ expiresAt: new Date('2027-02-28T21:59:59Z'), revokedAt: new Date('2027-01-31T10:00:00Z') });
    expect(resolveEntitlement(PERSONAL, facts({ grants: [expired, revokedExtension] }), DURING, ON)).toEqual(STARTER);
  });

  it('a Stripe subscription ends the grace: a paying one covers first, a lapsed paid one leaves no grace', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [sub()] }), DURING, ON)).toMatchObject({ source: 'STRIPE', tier: 'SOLO' });
    const lapsed = sub({ status: 'canceled', currentPeriodEnd: new Date('2027-01-31T00:00:00Z'), endedAt: new Date('2027-01-31T00:00:00Z'), endedReason: 'cancellation_requested' });
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [lapsed] }), DURING, ON)).toMatchObject({ source: 'STRIPE', state: 'READ_ONLY' });
  });

  it('a subscription that never took money (an abandoned checkout, a trial cancelled at its end) keeps the grace', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [sub({ status: 'incomplete_expired' })] }), DURING, ON)).toEqual(GRACE);
    const trialEnd = new Date('2027-01-25T10:00:00Z');
    const cancelledTrial = sub({ status: 'canceled', trialEnd, endedAt: trialEnd, currentPeriodEnd: trialEnd });
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [cancelledTrial] }), DURING, ON)).toEqual(GRACE);
  });

  it('a subscription paid by someone else, unlinked to the creator, does not end the creator’s grace', () => {
    expect(resolveEntitlement(PERSONAL, facts({ subscriptions: [sub({ userId: 'user-stranger', status: 'canceled' })] }), DURING, ON)).toEqual(GRACE);
  });

  it('co-owned profiles follow the creator’s grace (ADR-163: the owner is the creator)', () => {
    expect(resolveEntitlement(CO_OWNED, facts(), DURING, ON)).toEqual(GRACE);
    expect(resolveEntitlement(CO_OWNED, facts(), GRACE_ENDS, ON)).toEqual(STARTER);
  });

  it('only the owner’s own pilot grants: not a plain grant, not ACCOUNTANT, not a profile grant, not someone else’s', () => {
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot({ cohort: null })] }), DURING, ON)).toEqual(STARTER);
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot({ tier: 'ACCOUNTANT' })] }), DURING, ON)).toEqual(STARTER);
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot({ userId: null, organizationId: PERSONAL.organizationId })] }), DURING, ON)).toEqual(STARTER);
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot({ userId: 'user-other' })] }), DURING, ON)).toEqual(STARTER);
    expect(resolveEntitlement({ ...PERSONAL, ownerUserId: null }, facts(), DURING, ON)).toMatchObject({ state: 'READ_ONLY' });
  });

  it('a grant whose cohort the facts don’t carry (an older double) is not a pilot', () => {
    const noCohort: GrantFact = { userId: CREATOR, organizationId: null, tier: 'BUSINESS', expiresAt: ENDS, revokedAt: null };
    expect(resolveEntitlement(PERSONAL, facts({ grants: [noCohort] }), DURING, ON)).toEqual(STARTER);
  });

  it('Malafat still wins; a live plain grant still wins', () => {
    expect(resolveEntitlement({ ...PERSONAL, malafatConnected: true }, facts(), DURING, ON)).toMatchObject({ source: 'MALAFAT' });
    expect(resolveEntitlement(PERSONAL, facts({ grants: [pilot(), pilot({ cohort: null, expiresAt: null, tier: 'SOLO' })] }), DURING, ON)).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'SOLO', until: null });
  });
});

describe('MUT-1102 older clients (plan T3)', () => {
  it('the wire says OPERATOR during the grace, with the grace end as `until`', () => {
    expect(wireSource('PILOT_GRACE')).toBe('OPERATOR');
    expect(wireSource('STARTER')).toBe('STARTER');
    expect(serializeEntitlement(resolveEntitlement(PERSONAL, facts(), DURING, ON))).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: GRACE_ENDS.toISOString(), paused: false });
  });

  it('readers that mean "a grant covers" count the grace', () => {
    expect(grantSource('PILOT_GRACE')).toBe(true);
    expect(grantSource('OPERATOR')).toBe(true);
    expect(grantSource('STARTER')).toBe(false);
    expect(grantSource(undefined)).toBe(false);
  });
});
