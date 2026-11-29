import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS } from '../plans.js';
import { highWaterOf, LIMIT_MAX, limitsAt, PlanLimitsInvalid, planLimitChange, scheduledAfter, validateTable, type LimitsTable, type PlanLimitRow } from '../plan-limits.js';

/** MUT-950: plan limits as data. Pure rules over stored change rows; the code values are the fallback. */
const NOW = new Date('2026-11-29T12:00:00Z');
const NEXT_MONTH = new Date('2026-11-30T22:00:00Z'); // 2026-12-01 00:00 in Asia/Jerusalem (UTC+2)

let seq = 0;
function row(over: Partial<PlanLimitRow> & Pick<PlanLimitRow, 'plan' | 'field' | 'value'>): PlanLimitRow {
  seq += 1;
  return { id: `r${seq}`, previousValue: 0, effectiveFrom: new Date('2026-11-01T00:00:00Z'), createdAt: new Date('2026-11-01T00:00:00Z'), createdBy: 'operator:x', batchId: 'b1', cancelledAt: null, ...over };
}

const tableWith = (over: Partial<Record<keyof typeof PLAN_LIMITS, Partial<LimitsTable['solo']>>>): LimitsTable => {
  const out: Record<string, unknown> = {};
  for (const plan of Object.keys(PLAN_LIMITS) as (keyof typeof PLAN_LIMITS)[]) out[plan] = { ...PLAN_LIMITS[plan], ...over[plan] };
  return out as LimitsTable;
};

describe('limitsAt', () => {
  it('equals the code values when nothing is stored (AC1)', () => {
    expect(limitsAt([], NOW)).toEqual(PLAN_LIMITS);
  });

  it('applies a row that is already effective (AC2)', () => {
    const rows = [row({ plan: 'solo', field: 'documentsPerMonth', value: 80 })];
    expect(limitsAt(rows, NOW).solo.documentsPerMonth).toBe(80);
    expect(limitsAt(rows, NOW).solo.scansPerMonth).toBe(PLAN_LIMITS.solo.scansPerMonth);
  });

  it('ignores a row that is not effective yet, and applies it from its instant', () => {
    const rows = [row({ plan: 'business', field: 'scansPerMonth', value: 400, effectiveFrom: NEXT_MONTH })];
    expect(limitsAt(rows, NOW).business.scansPerMonth).toBe(PLAN_LIMITS.business.scansPerMonth);
    expect(limitsAt(rows, NEXT_MONTH).business.scansPerMonth).toBe(400);
  });

  it('takes the latest effective row, and the latest created on a tie', () => {
    const rows = [
      row({ plan: 'firm', field: 'businesses', value: 7, effectiveFrom: new Date('2026-10-01T00:00:00Z') }),
      row({ plan: 'firm', field: 'businesses', value: 8, effectiveFrom: new Date('2026-11-01T00:00:00Z'), createdAt: new Date('2026-11-01T01:00:00Z') }),
      row({ plan: 'firm', field: 'businesses', value: 9, effectiveFrom: new Date('2026-11-01T00:00:00Z'), createdAt: new Date('2026-11-01T02:00:00Z') }),
    ];
    expect(limitsAt(rows, NOW).firm.businesses).toBe(9);
  });

  it('ignores a cancelled row', () => {
    const rows = [row({ plan: 'solo', field: 'scansPerMonth', value: 1, cancelledAt: new Date('2026-11-02T00:00:00Z') })];
    expect(limitsAt(rows, NOW).solo.scansPerMonth).toBe(PLAN_LIMITS.solo.scansPerMonth);
  });
});

describe('scheduledAfter', () => {
  it('lists only live rows that are not effective yet, soonest first', () => {
    const rows = [
      row({ plan: 'solo', field: 'documentsPerMonth', value: 40, effectiveFrom: NEXT_MONTH }),
      row({ plan: 'solo', field: 'scansPerMonth', value: 90, effectiveFrom: NEXT_MONTH, cancelledAt: NOW }),
      row({ plan: 'solo', field: 'businesses', value: 2, effectiveFrom: new Date('2026-11-01T00:00:00Z') }),
    ];
    expect(scheduledAfter(rows, NOW)).toEqual([{ plan: 'solo', field: 'documentsPerMonth', value: 40, effectiveFrom: NEXT_MONTH }]);
  });
});

describe('highWaterOf', () => {
  it('is the code value when nothing was ever higher', () => {
    expect(highWaterOf([], NOW)).toEqual(PLAN_LIMITS);
    const lowered = [row({ plan: 'business', field: 'businesses', value: 2 })];
    expect(highWaterOf(lowered, NOW).business.businesses).toBe(PLAN_LIMITS.business.businesses);
  });

  it('keeps the highest value that was ever in force, so a decrease never locks', () => {
    const rows = [
      row({ plan: 'business', field: 'businesses', value: 5, effectiveFrom: new Date('2026-10-01T00:00:00Z') }),
      row({ plan: 'business', field: 'businesses', value: 4, effectiveFrom: new Date('2026-11-01T00:00:00Z') }),
    ];
    expect(limitsAt(rows, NOW).business.businesses).toBe(4);
    expect(highWaterOf(rows, NOW).business.businesses).toBe(5);
  });

  it('does not count a value that is not in force yet or was cancelled', () => {
    const rows = [
      row({ plan: 'firm', field: 'businesses', value: 20, effectiveFrom: NEXT_MONTH }),
      row({ plan: 'firm', field: 'partners', value: 20, cancelledAt: NOW }),
    ];
    expect(highWaterOf(rows, NOW).firm.businesses).toBe(PLAN_LIMITS.firm.businesses);
    expect(highWaterOf(rows, NOW).firm.partners).toBe(PLAN_LIMITS.firm.partners);
  });
});

describe('validateTable', () => {
  it('accepts the code values', () => {
    expect(validateTable(PLAN_LIMITS)).toEqual([]);
  });

  it('rejects an out-of-order field (AC5)', () => {
    const problems = validateTable(tableWith({ solo: { documentsPerMonth: 300 } }));
    expect(problems).toContainEqual(expect.objectContaining({ field: 'documentsPerMonth', reason: 'order' }));
  });

  it('allows equal neighbours', () => {
    expect(validateTable(tableWith({ business: { businesses: 1 } }))).toEqual([]);
  });

  it('rejects negatives, non-integers and values over the cap', () => {
    expect(validateTable(tableWith({ firm: { partners: -1 } }))).toContainEqual(expect.objectContaining({ plan: 'firm', field: 'partners', reason: 'range' }));
    expect(validateTable(tableWith({ firm: { scansPerMonth: 2000.5 } }))).toContainEqual(expect.objectContaining({ reason: 'range' }));
    expect(validateTable(tableWith({ firm: { scansPerMonth: LIMIT_MAX + 1 } }))).toContainEqual(expect.objectContaining({ reason: 'range' }));
  });

  it('requires at least 1 business, document and scan, and allows 0 partners', () => {
    expect(validateTable(tableWith({ starter: { documentsPerMonth: 0 } }))).toContainEqual(expect.objectContaining({ plan: 'starter', field: 'documentsPerMonth', reason: 'range' }));
    expect(validateTable(tableWith({ starter: { businesses: 0 } }))).toContainEqual(expect.objectContaining({ field: 'businesses', reason: 'range' }));
    expect(validateTable(tableWith({}))).toEqual([]);
  });

  it('keeps Starter partners at 0', () => {
    expect(validateTable(tableWith({ starter: { partners: 1 } }))).toContainEqual(expect.objectContaining({ plan: 'starter', field: 'partners', reason: 'starter-partners' }));
  });
});

describe('planLimitChange', () => {
  it('makes an increase effective now (AC2)', () => {
    const out = planLimitChange([], tableWith({ solo: { documentsPerMonth: 80 } }), NOW);
    expect(out.changes).toEqual([{ plan: 'solo', field: 'documentsPerMonth', value: 80, previousValue: 50, effectiveFrom: NOW }]);
    expect(out.cancel).toEqual([]);
  });

  it('makes a decrease effective on the first instant of next month in Asia/Jerusalem (AC3)', () => {
    const out = planLimitChange([], tableWith({ solo: { documentsPerMonth: 40 } }), NOW);
    expect(out.changes).toEqual([{ plan: 'solo', field: 'documentsPerMonth', value: 40, previousValue: 50, effectiveFrom: NEXT_MONTH }]);
  });

  it('rolls over December and uses the summer offset', () => {
    const december = planLimitChange([], tableWith({ solo: { documentsPerMonth: 40 } }), new Date('2026-12-15T12:00:00Z'));
    expect(december.changes[0]?.effectiveFrom).toEqual(new Date('2026-12-31T22:00:00Z'));
    const summer = planLimitChange([], tableWith({ solo: { documentsPerMonth: 40 } }), new Date('2026-07-10T12:00:00Z'));
    expect(summer.changes[0]?.effectiveFrom).toEqual(new Date('2026-07-31T21:00:00Z'));
  });

  it('splits a mixed proposal per field and writes nothing for an unchanged field', () => {
    const out = planLimitChange([], tableWith({ business: { documentsPerMonth: 300, scansPerMonth: 400 } }), NOW);
    expect(out.changes).toHaveLength(2);
    expect(out.changes.find((c) => c.field === 'documentsPerMonth')?.effectiveFrom).toEqual(NOW);
    expect(out.changes.find((c) => c.field === 'scansPerMonth')?.effectiveFrom).toEqual(NEXT_MONTH);
  });

  it('cancels a pending decrease that a new proposal replaces', () => {
    const pending = row({ plan: 'solo', field: 'documentsPerMonth', value: 40, effectiveFrom: NEXT_MONTH });
    const replaced = planLimitChange([pending], tableWith({ solo: { documentsPerMonth: 45 } }), NOW);
    expect(replaced.cancel).toEqual([{ plan: 'solo', field: 'documentsPerMonth' }]);
    expect(replaced.changes).toEqual([{ plan: 'solo', field: 'documentsPerMonth', value: 45, previousValue: 50, effectiveFrom: NEXT_MONTH }]);
  });

  it('only cancels when the proposal returns to the value in force', () => {
    const pending = row({ plan: 'solo', field: 'documentsPerMonth', value: 40, effectiveFrom: NEXT_MONTH });
    const out = planLimitChange([pending], PLAN_LIMITS, NOW);
    expect(out.changes).toEqual([]);
    expect(out.cancel).toEqual([{ plan: 'solo', field: 'documentsPerMonth' }]);
  });

  it('refuses an invalid table, now or after the next change takes effect (AC5)', () => {
    expect(() => planLimitChange([], tableWith({ solo: { documentsPerMonth: 300 } }), NOW)).toThrow(PlanLimitsInvalid);
    // Lowering Business below Solo is valid now only because it waits; the table after it takes effect is not.
    const pending = row({ plan: 'solo', field: 'scansPerMonth', value: 100, effectiveFrom: NOW });
    expect(() => planLimitChange([pending], tableWith({ business: { scansPerMonth: 50 } }), NOW)).toThrow(PlanLimitsInvalid);
  });

  it('carries the problems on the error', () => {
    try {
      planLimitChange([], tableWith({ starter: { partners: 2 } }), NOW);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(PlanLimitsInvalid);
      expect((err as PlanLimitsInvalid).problems.length).toBeGreaterThan(0);
    }
  });
});
