import { describe, expect, it } from 'vitest';
import type { Catalog, PlanCatalogs } from '../checkout.js';
import { OFFERS, offerEligible, offerFromCoupon, oneOfferOf, pilotOfferFor, resolvePilotOffer, type CouponFact, type IntervalOfferEntry, type Offer, type OfferCatalogs } from '../offer.js';
import { pilotOf, type PilotFacts, type PilotGrantFact } from '../pilot.js';

/**
 * MUT-1105 (epic MUT-1101, ADR-388, plan T13): the pilot offer. The public launch coupon ends 21 Feb 2027 (Jerusalem),
 * before every dec-2026 pilot ends (27 Feb – 3 Mar 2027), so a tester's own coupon stays open until their pilot's end
 * minus a Checkout's TTL (1 h). Pure: `pilotOf` says whose pilot it is (the creator's own, running, unpaid, unrevoked);
 * `pilotOfferFor` cuts the coupon's offer to that window; `oneOfferOf` keeps one discount.
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PLANS = ['solo', 'business', 'firm'] as const;
const PILOT_ENTRY = OFFERS.find((e) => e.kind === 'pilot') as IntervalOfferEntry;
const LAUNCH_ENTRY = OFFERS.find((e) => e.kind === 'launch' && e.plans.includes('solo')) as IntervalOfferEntry;
/** The live coupons as `billing:plans` makes them (COUPON_SPEC). */
const PILOT_REDEEM_BY = new Date('2027-12-31T21:59:00.000Z');
const LAUNCH_REDEEM_BY = new Date('2027-02-21T22:59:00.000Z');
/** A dec-2026 grant ends 23:59:59 Jerusalem on its last day (pilot-runbook): 27 Feb 2027 is UTC+2. */
const ENDS_WINTER = new Date('2027-02-27T21:59:59.000Z');
/** Israel moves to summer time on Fri 26 Mar 2027: a grant ending 31 Mar 2027 23:59:59 Jerusalem is UTC+3. */
const ENDS_SUMMER = new Date('2027-03-31T20:59:59.000Z');

const planCatalog = (plan: string, month: number, usd: number): Catalog => ({
  ILS: { month: { id: `price_${plan}_m_ils`, unitAmount: month, productId: `prod_${plan}` }, year: { id: `price_${plan}_y_ils`, unitAmount: month * 10, productId: `prod_${plan}` } },
  USD: { month: { id: `price_${plan}_m_usd`, unitAmount: usd, productId: `prod_${plan}` }, year: { id: `price_${plan}_y_usd`, unitAmount: usd * 10, productId: `prod_${plan}` } },
});
const PLAN_CATALOGS: PlanCatalogs = { solo: planCatalog('solo', 3900, 1200), business: planCatalog('business', 8900, 2700), firm: planCatalog('firm', 24900, 7500) };
const CATALOGS: OfferCatalogs = { legacy: { ILS: null, USD: null }, plans: PLAN_CATALOGS };
const PRODUCTS = new Set(PLANS.map((p) => `prod_${p}`));

const coupon = (id: string, redeemBy: Date, over: Partial<CouponFact> = {}): CouponFact => ({
  id,
  valid: true,
  percentOff: 50,
  amountOff: null,
  amountOffIn: { ILS: null, USD: null },
  duration: 'once',
  durationInMonths: null,
  redeemBy,
  appliesToProducts: [...PRODUCTS],
  ...over,
});
const pilotBase = (now: Date): Offer | null => offerFromCoupon(PILOT_ENTRY, coupon(PILOT_ENTRY.couponId, PILOT_REDEEM_BY), PRODUCTS, now);
/** Jerusalem wall clock, as Basel reads the dates. */
const jerusalem = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(at);

describe('offers.json and the coupon (T13)', () => {
  it('one pilot entry: its own coupon, yearly, on Solo, Business and Firm; not the launch’s coupon', () => {
    expect(PILOT_ENTRY).toEqual({ id: 'pilot-plans-2026', couponId: 'mtb3a_pilot_yearly_plans_50', kind: 'pilot', interval: 'year', plans: [...PLANS] });
    expect(PILOT_ENTRY.couponId).not.toBe(LAUNCH_ENTRY.couponId);
  });
});

describe('pilotOfferFor: the window ends a Checkout’s TTL before the tester’s own end (Jerusalem days)', () => {
  it('open on the last day until 22:59:59 Jerusalem, after the public launch has closed', () => {
    const now = new Date('2027-02-27T20:00:00.000Z'); // 22:00 Jerusalem, the last day
    expect(offerFromCoupon(LAUNCH_ENTRY, coupon(LAUNCH_ENTRY.couponId, LAUNCH_REDEEM_BY), PRODUCTS, now)).toBeNull();
    const offer = pilotOfferFor(pilotBase(now), { endsAt: ENDS_WINTER }, now)!;
    expect(offer).toMatchObject({ id: 'pilot-plans-2026', couponId: 'mtb3a_pilot_yearly_plans_50', percentOff: 50, interval: 'year' });
    expect(offer.endsAt.getTime()).toBe(ENDS_WINTER.getTime() - HOUR);
    expect(jerusalem(offer.endsAt)).toBe('2027-02-27, 22:59:59');
  });

  it('closed from the window’s last instant on, through the grace and after', () => {
    const edge = new Date(ENDS_WINTER.getTime() - HOUR);
    expect(pilotOfferFor(pilotBase(new Date(edge.getTime() - 1)), { endsAt: ENDS_WINTER }, new Date(edge.getTime() - 1))).not.toBeNull();
    expect(pilotOfferFor(pilotBase(edge), { endsAt: ENDS_WINTER }, edge)).toBeNull();
    const lastHour = new Date('2027-02-27T21:30:00.000Z'); // 23:30 Jerusalem: a Checkout opened now could outlive the pilot
    expect(pilotOfferFor(pilotBase(lastHour), { endsAt: ENDS_WINTER }, lastHour)).toBeNull();
    // In the grace `pilotOf` is null already; even with a stale window, after the end nothing is offered.
    const grace = new Date(ENDS_WINTER.getTime() + 2 * DAY);
    expect(pilotOfferFor(pilotBase(grace), { endsAt: ENDS_WINTER }, grace)).toBeNull();
  });

  it('a pilot ending after the switch to summer time closes at 22:59:59 Jerusalem (UTC+3), not an hour off', () => {
    const now = new Date('2027-03-31T19:00:00.000Z'); // 22:00 IDT
    const offer = pilotOfferFor(pilotBase(now), { endsAt: ENDS_SUMMER }, now)!;
    expect(jerusalem(offer.endsAt)).toBe('2027-03-31, 22:59:59');
    const after = new Date('2027-03-31T20:00:00.000Z'); // 23:00 IDT
    expect(pilotOfferFor(pilotBase(after), { endsAt: ENDS_SUMMER }, after)).toBeNull();
  });

  it('the coupon’s own end still bounds it: a coupon gone, invalid or ending first closes it', () => {
    const now = new Date('2027-02-20T08:00:00.000Z');
    expect(pilotOfferFor(null, { endsAt: ENDS_WINTER }, now)).toBeNull();
    const early = offerFromCoupon(PILOT_ENTRY, coupon(PILOT_ENTRY.couponId, new Date('2027-02-24T21:59:00.000Z')), PRODUCTS, now);
    expect(pilotOfferFor(early, { endsAt: ENDS_WINTER }, now)!.endsAt).toEqual(new Date('2027-02-24T20:59:00.000Z'));
    expect(offerFromCoupon(PILOT_ENTRY, coupon(PILOT_ENTRY.couponId, PILOT_REDEEM_BY, { valid: false }), PRODUCTS, now)).toBeNull();
  });

  it('no pilot, no offer', () => {
    const now = new Date('2027-02-20T08:00:00.000Z');
    expect(pilotOfferFor(pilotBase(now), null, now)).toBeNull();
  });
});

describe('resolvePilotOffer', () => {
  const now = new Date('2027-02-25T08:00:00.000Z');

  it('reads no coupon for someone with no pilot (nobody else ever gets it)', async () => {
    const read: string[] = [];
    expect(await resolvePilotOffer(OFFERS, 'business', 'year', async (id) => (read.push(id), coupon(id, PILOT_REDEEM_BY)), CATALOGS, null, now)).toBeNull();
    expect(read).toEqual([]);
  });

  it('a tester: the pilot coupon on each plan, yearly only; monthly stays at the list price', async () => {
    for (const plan of PLANS) {
      const read: string[] = [];
      const offer = await resolvePilotOffer(OFFERS, plan, 'year', async (id) => (read.push(id), coupon(id, PILOT_REDEEM_BY)), CATALOGS, { endsAt: ENDS_WINTER }, now);
      expect(offer).toMatchObject({ id: 'pilot-plans-2026', percentOff: 50, endsAt: new Date(ENDS_WINTER.getTime() - HOUR) });
      expect(read).toEqual(['mtb3a_pilot_yearly_plans_50']);
    }
    const read: string[] = [];
    expect(await resolvePilotOffer(OFFERS, 'business', 'month', async (id) => (read.push(id), coupon(id, PILOT_REDEEM_BY)), CATALOGS, { endsAt: ENDS_WINTER }, now)).toBeNull();
    expect(read).toEqual([]);
  });

  it('a coupon on other products (Freelancer) never discounts a plan', async () => {
    const offer = await resolvePilotOffer(OFFERS, 'business', 'year', async (id) => coupon(id, PILOT_REDEEM_BY, { appliesToProducts: ['prod_FREELANCER'] }), CATALOGS, { endsAt: ENDS_WINTER }, now);
    expect(offer).toBeNull();
  });
});

describe('oneOfferOf: one discount per Checkout', () => {
  const now = new Date('2027-02-10T08:00:00.000Z'); // both open
  const pilot = pilotOfferFor(pilotBase(now), { endsAt: ENDS_WINTER }, now);
  const launch = offerFromCoupon(LAUNCH_ENTRY, coupon(LAUNCH_ENTRY.couponId, LAUNCH_REDEEM_BY), PRODUCTS, now);

  it('both open: the pilot’s, never both', () => {
    expect(oneOfferOf(pilot, launch, [], 'year')).toBe(pilot);
  });

  it('no pilot: the launch, as for everyone else', () => {
    expect(oneOfferOf(null, launch, [], 'year')).toBe(launch);
  });

  it('already paid once: the pilot never reaches someone the launch refuses', () => {
    const paid = [{ status: 'canceled', currentPeriodEnd: new Date('2026-06-01T00:00:00.000Z') }];
    const chosen = oneOfferOf(pilot, launch, paid, 'year');
    expect(chosen).toBe(launch);
    expect(offerEligible(chosen, paid, 'year')).toBe(false);
  });

  it('a Checkout that never took money doesn’t use it up', () => {
    expect(oneOfferOf(pilot, launch, [{ status: 'incomplete_expired', currentPeriodEnd: now }], 'year')).toBe(pilot);
  });
});

describe('whose pilot opens it (pilotOf): the creator’s own, running, unpaid, unrevoked', () => {
  const TESTER = 'user-tester';
  const PARTNER = 'user-partner';
  const now = new Date('2027-02-25T08:00:00.000Z');
  const grant = (over: Partial<PilotGrantFact> = {}): PilotGrantFact => ({
    userId: TESTER,
    organizationId: null,
    tier: 'BUSINESS',
    expiresAt: ENDS_WINTER,
    revokedAt: null,
    cohort: 'dec-2026',
    referredByUserId: null,
    createdAt: new Date('2026-12-29T09:00:00.000Z'),
    ...over,
  });
  const facts = (over: Partial<PilotFacts> = {}): PilotFacts => ({ userId: TESTER, grants: [grant()], subscriptions: [], sources: ['OPERATOR'], ...over });

  it('the creator: their pilot’s end opens the window', () => {
    const pilot = pilotOf(facts(), now);
    expect(pilot?.endsAt).toEqual(ENDS_WINTER);
    expect(pilotOfferFor(pilotBase(now), pilot, now)).not.toBeNull();
  });

  it('a co-owner covered through the creator’s business has no pilot of their own: no offer', () => {
    // The co-owner's profile is covered by the creator's grant (source OPERATOR), but the grant is not theirs.
    expect(pilotOf(facts({ userId: PARTNER }), now)).toBeNull();
  });

  it('a revoked pilot opens nothing', () => {
    expect(pilotOf(facts({ grants: [grant({ revokedAt: new Date('2027-02-20T10:00:00.000Z') })] }), now)).toBeNull();
  });

  it('someone already paying for a plan is not in the pilot view: no offer', () => {
    const paying: PilotFacts['subscriptions'][number] = { userId: TESTER, organizationId: null, tier: 'BUSINESS', status: 'active', currentPeriodEnd: new Date('2028-02-25T08:00:00.000Z') };
    expect(pilotOf(facts({ subscriptions: [paying] }), now)).toBeNull();
  });

  it('an accountant grant with a cohort is never a pilot', () => {
    expect(pilotOf(facts({ grants: [grant({ tier: 'ACCOUNTANT' })] }), now)).toBeNull();
  });

  it('an extension (revoke + a new grant) moves the window to the new end', () => {
    const later = new Date('2027-03-14T21:59:59.000Z');
    const grants = [grant({ revokedAt: new Date('2027-02-20T10:00:00.000Z') }), grant({ expiresAt: later, createdAt: new Date('2027-02-20T10:00:00.000Z') })];
    const pilot = pilotOf(facts({ grants }), now)!;
    expect(pilotOfferFor(pilotBase(now), pilot, now)!.endsAt).toEqual(new Date(later.getTime() - HOUR));
  });
});
