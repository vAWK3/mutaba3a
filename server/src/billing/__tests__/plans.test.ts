import { describe, expect, it } from 'vitest';
import {
  changeTimingOf,
  cheapestPlanWith,
  ENFORCED_BUSINESS_CAPS,
  enforcedBusinessCapsOf,
  PAID_HARD_CAP_PLANS,
  currentPlanOf,
  FREE_PLAN,
  HARD_CAP_PLANS,
  nextPlanAbove,
  PLAN_FEATURES,
  PLAN_LIMITS,
  PLAN_NAMES,
  planOfTier,
  RANK,
  TIER_OF,
  type ProfilePlanTier,
  ALL_PLAN_LOOKUP_KEYS,
  intervalOfLookupKey,
  listLookupKey,
  planOfLookupKey,
} from '../plans.js';
import { ALL_ACCOUNTANT_LOOKUP_KEYS, GA_PRICE_LOOKUP_KEYS } from '../checkout.js';

/** MUT-702 Part A (ADR-275): Solo, Business and Firm as provider-neutral tiers; legacy Freelancer kept. */
describe('plans', () => {
  it('sells Solo, Business and Firm, in rank order', () => {
    expect(PLAN_NAMES).toEqual(['solo', 'business', 'firm']);
  });

  it('maps each plan, legacy freelancer and (MUT-1724) accountant, to its tier and back', () => {
    expect(TIER_OF).toEqual({ starter: 'STARTER', solo: 'SOLO', business: 'BUSINESS', firm: 'FIRM', freelancer: 'FREELANCER', accountant: 'ACCOUNTANT' });
    for (const [plan, tier] of Object.entries(TIER_OF)) expect(planOfTier(tier)).toBe(plan);
  });

  it('ranks Solo = Freelancer < Business < Firm', () => {
    expect(RANK.SOLO).toBe(RANK.FREELANCER);
    expect(RANK.SOLO).toBeLessThan(RANK.BUSINESS);
    expect(RANK.BUSINESS).toBeLessThan(RANK.FIRM);
    expect(Object.keys(RANK).sort()).toEqual(['ACCOUNTANT', 'BUSINESS', 'FIRM', 'FREELANCER', 'SOLO', 'STARTER']);
  });

  describe('changeTimingOf: up now, same or lower rank at the period end', () => {
    const cases: Array<[ProfilePlanTier, 'solo' | 'business' | 'firm', 'now' | 'period_end' | 'same']> = [
      ['SOLO', 'solo', 'same'],
      ['SOLO', 'business', 'now'],
      ['SOLO', 'firm', 'now'],
      ['BUSINESS', 'solo', 'period_end'],
      ['BUSINESS', 'business', 'same'],
      ['BUSINESS', 'firm', 'now'],
      ['FIRM', 'solo', 'period_end'],
      ['FIRM', 'business', 'period_end'],
      ['FIRM', 'firm', 'same'],
      ['FREELANCER', 'solo', 'period_end'],
      ['FREELANCER', 'business', 'now'],
      ['FREELANCER', 'firm', 'now'],
    ];
    it.each(cases)('%s → %s is %s', (current, target, timing) => {
      expect(changeTimingOf(current, target)).toBe(timing);
    });
  });

  it('nextPlanAbove: the cheapest plan that ranks higher, none above Firm', () => {
    // MUT-2630: only the per-business plan is on sale, so nothing is offered above it.
    expect(nextPlanAbove('STARTER')).toBe('solo');
    expect(nextPlanAbove('SOLO')).toBeNull();
    expect(nextPlanAbove('FREELANCER')).toBeNull();
    expect(nextPlanAbove('BUSINESS')).toBeNull();
    expect(nextPlanAbove('FIRM')).toBeNull();
    // MUT-1724: the Accountant plan ranks at or above Firm: nothing is offered above it.
    expect(nextPlanAbove('ACCOUNTANT')).toBeNull();
  });

  it('holds the plan limits MUT-704 enforces (businesses exclude the personal profile)', () => {
    expect(PLAN_LIMITS).toEqual({
      starter: { businesses: 1, partners: 0, documentsPerMonth: 3, scansPerMonth: 12, aiReadsPerMonth: 18, aiReadsPerWeek: 3, emailReceiptsPerMonth: 0, accountantMessagesPerMonth: 100, documentSmsPerMonth: 0, members: 0, employees: 1_000_000, savedItemsMax: 500, budgetLinesMax: 25, budgetYears: 1 },
      solo: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100, aiReadsPerMonth: 100, aiReadsPerWeek: 100, emailReceiptsPerMonth: 50, accountantMessagesPerMonth: 300, documentSmsPerMonth: 0, members: 0, employees: 1_000_000, savedItemsMax: 500, budgetLinesMax: 100, budgetYears: 2 },
      business: { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500, aiReadsPerMonth: 500, aiReadsPerWeek: 500, emailReceiptsPerMonth: 200, accountantMessagesPerMonth: 1000, documentSmsPerMonth: 50, members: 2, employees: 1_000_000, savedItemsMax: 500, budgetLinesMax: 1000000, budgetYears: 2 },
      firm: { businesses: 6, partners: 3, documentsPerMonth: 1000, scansPerMonth: 2000, aiReadsPerMonth: 2000, aiReadsPerWeek: 2000, emailReceiptsPerMonth: 1000, accountantMessagesPerMonth: 3000, documentSmsPerMonth: 200, members: 5, employees: 1_000_000, savedItemsMax: 500, budgetLinesMax: 1000000, budgetYears: 2 },
      // MUT-959 (B5): the Accountant plan's row, seeded equal to Firm.
      accountant: { businesses: 6, partners: 3, documentsPerMonth: 1000, scansPerMonth: 2000, aiReadsPerMonth: 2000, aiReadsPerWeek: 2000, emailReceiptsPerMonth: 1000, accountantMessagesPerMonth: 3000, documentSmsPerMonth: 200, members: 5, employees: 1_000_000, savedItemsMax: 500, budgetLinesMax: 1000000, budgetYears: 2 },
    });
    for (const [lower, higher] of [['starter', 'solo'], ['solo', 'business'], ['business', 'firm']] as const) {
      for (const key of ['businesses', 'partners', 'documentsPerMonth', 'scansPerMonth'] as const) {
        expect(PLAN_LIMITS[higher][key]).toBeGreaterThanOrEqual(PLAN_LIMITS[lower][key]);
      }
    }
  });

  describe('currentPlanOf: the best covering tier across the person’s own profiles', () => {
    const active = (tier: ProfilePlanTier | null) => ({ state: 'ACTIVE' as const, tier });
    it('is null with nothing covering', () => {
      expect(currentPlanOf([])).toBeNull();
      expect(currentPlanOf([{ state: 'READ_ONLY', tier: null }])).toBeNull();
    });

    it('ignores read-only and locked profiles, whatever their tier, and Malafat (no tier)', () => {
      expect(currentPlanOf([{ state: 'READ_ONLY', tier: 'BUSINESS' }, { state: 'LOCKED', tier: 'BUSINESS' }, active(null)])).toBeNull();
    });

    it('counts ACTIVE and GRACE', () => {
      expect(currentPlanOf([active('SOLO')])).toBe('solo');
      expect(currentPlanOf([{ state: 'GRACE', tier: 'FREELANCER' }])).toBe('freelancer');
    });

    it('takes the highest rank, Firm over Business over Solo', () => {
      expect(currentPlanOf([active('SOLO'), active('FIRM'), active('BUSINESS')])).toBe('firm');
      expect(currentPlanOf([active('SOLO'), active('BUSINESS')])).toBe('business');
    });

    it('prefers Solo over legacy Freelancer on a tie of rank', () => {
      expect(currentPlanOf([active('FREELANCER'), active('SOLO')])).toBe('solo');
      expect(currentPlanOf([active('SOLO'), active('FREELANCER')])).toBe('solo');
    });
  });

  describe('PLAN_FEATURES (MUT-736): the Tax Authority connection is on the paid plans only', () => {
    it('is off on the free plan, on for every paid plan and legacy Freelancer', () => {
      expect(FREE_PLAN).toBe('starter');
      expect(PLAN_FEATURES.starter.taxAuthority).toBe(false);
      for (const plan of [...PLAN_NAMES, 'freelancer'] as const) expect(PLAN_FEATURES[plan].taxAuthority, plan).toBe(true);
    });

    it('names Solo as the cheapest plan on sale with the connection', () => {
      expect(cheapestPlanWith('taxAuthority')).toBe('solo');
    });

    it('never puts the free plan on sale', () => {
      expect(PLAN_NAMES).not.toContain(FREE_PLAN);
    });
  });

  describe('Starter (MUT-731, ADR-284): the free plan, rank 0', () => {
    it('is rank 0, below every paid plan, and maps to its tier and back', () => {
      expect(RANK.STARTER).toBe(0);
      for (const plan of PLAN_NAMES) expect(RANK[TIER_OF[plan]]).toBeGreaterThan(RANK.STARTER);
      expect(TIER_OF.starter).toBe('STARTER');
      expect(planOfTier('STARTER')).toBe('starter');
    });

    it('upgrades to Solo, now', () => {
      expect(nextPlanAbove('STARTER')).toBe('solo');
      for (const plan of PLAN_NAMES) expect(changeTimingOf('STARTER', plan)).toBe('now');
    });

    it('is the only hard-capped plan and the only one whose business count is enforced (until MUT-704/733)', () => {
      expect([...HARD_CAP_PLANS]).toEqual(['starter']);
      expect([...ENFORCED_BUSINESS_CAPS]).toEqual(['starter']);
    });

    it('currentPlanOf: Starter alone is starter; any paid plan alongside wins (legacy Freelancer included)', () => {
      expect(currentPlanOf([{ state: 'ACTIVE', tier: 'STARTER' }])).toBe('starter');
      expect(currentPlanOf([{ state: 'ACTIVE', tier: 'STARTER' }, { state: 'ACTIVE', tier: 'SOLO' }])).toBe('solo');
      expect(currentPlanOf([{ state: 'ACTIVE', tier: 'STARTER' }, { state: 'GRACE', tier: 'FREELANCER' }])).toBe('freelancer');
    });
  });

  describe('list lookup keys (MUT-702 Part B, ADR-288)', () => {
    it('names each plan, interval and currency', () => {
      expect(listLookupKey('solo', 'month', 'ILS')).toBe('solo_list_monthly_ils');
      expect(listLookupKey('business', 'year', 'USD')).toBe('business_list_yearly_usd');
      expect(listLookupKey('firm', 'month', 'USD')).toBe('firm_list_monthly_usd');
    });

    it('lists all twelve, four per plan', () => {
      expect(ALL_PLAN_LOOKUP_KEYS).toHaveLength(12);
      expect(new Set(ALL_PLAN_LOOKUP_KEYS).size).toBe(12);
      for (const plan of PLAN_NAMES) expect(ALL_PLAN_LOOKUP_KEYS.filter((k) => k.startsWith(`${plan}_`))).toHaveLength(4);
    });

    it('reads the plan back from any key; legacy and unknown keys name none', () => {
      for (const key of ALL_PLAN_LOOKUP_KEYS) expect(listLookupKey(planOfLookupKey(key)!, key.includes('yearly') ? 'year' : 'month', key.endsWith('_ils') ? 'ILS' : 'USD')).toBe(key);
      expect(planOfLookupKey('freelancer_list_monthly_ils')).toBeNull();
      expect(planOfLookupKey('freelancer_founder_yearly_ils')).toBeNull();
      expect(planOfLookupKey('accountant_list_monthly_ils')).toBeNull();
      expect(planOfLookupKey('solo_list_weekly_ils')).toBeNull();
    });
  });

  describe('the Accountant plan (MUT-1724, ADR-512 §13.2)', () => {
    const active = (tier: ProfilePlanTier) => ({ state: 'ACTIVE' as const, tier });
    it('ranks at or above Firm and reads the accountant limits row', () => {
      expect(RANK.ACCOUNTANT).toBeGreaterThanOrEqual(RANK.FIRM);
      expect(planOfTier('ACCOUNTANT')).toBe('accountant');
      expect(currentPlanOf([active('FIRM'), active('ACCOUNTANT')])).toBe('accountant');
      expect(currentPlanOf([active('ACCOUNTANT'), active('SOLO')])).toBe('accountant');
    });

    it('is a step down to any plan on sale (never an upgrade), and has Firm’s features', () => {
      expect(changeTimingOf('ACCOUNTANT', 'firm')).toBe('period_end');
      expect(PLAN_FEATURES.accountant).toEqual(PLAN_FEATURES.firm);
    });

    it('enforces its business count with PAID_BUSINESS_CAPS on, like Firm', () => {
      expect(enforcedBusinessCapsOf(true).has('accountant')).toBe(true);
      expect(enforcedBusinessCapsOf(false).has('accountant')).toBe(false);
    });

    it('stays off every soft-cap upsell list: its monthly meters count, like Firm', () => {
      expect(PAID_HARD_CAP_PLANS.has('accountant')).toBe(false);
    });
  });
});

describe('intervalOfLookupKey (MUT-929)', () => {
  it('reads the interval of every price we sell, and of the founder prices', () => {
    for (const plan of PLAN_NAMES) for (const interval of ['month', 'year'] as const) for (const currency of ['ILS', 'USD'] as const) expect(intervalOfLookupKey(listLookupKey(plan, interval, currency))).toBe(interval);
    for (const keys of Object.values(GA_PRICE_LOOKUP_KEYS)) for (const interval of ['month', 'year'] as const) expect(intervalOfLookupKey(keys[interval])).toBe(interval);
    expect(ALL_ACCOUNTANT_LOOKUP_KEYS.map(intervalOfLookupKey)).toEqual(ALL_ACCOUNTANT_LOOKUP_KEYS.map(() => 'month'));
    expect(intervalOfLookupKey('freelancer_founder_yearly_ils')).toBe('year');
    expect(intervalOfLookupKey('firm_founder_monthly_usd')).toBe('month');
  });

  it('says nothing for a price we did not name', () => {
    expect(intervalOfLookupKey(null)).toBeNull();
    expect(intervalOfLookupKey('custom_deal_ils')).toBeNull();
  });
});
