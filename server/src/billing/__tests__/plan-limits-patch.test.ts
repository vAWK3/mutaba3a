import { describe, expect, it } from 'vitest';
import { applyPatch, endStateAt, limitsAt, planLimitChange, type PlanLimitRow } from '../plan-limits.js';
import { PLAN_LIMITS } from '../plans.js';

/** MUT-950: the operator names only what changes; the rest is the table as it will end up, so a pending decrease survives. */
const NOW = new Date('2026-11-29T12:00:00Z');
const NEXT_MONTH = new Date('2026-11-30T22:00:00Z');

const pendingDecrease: PlanLimitRow = { id: 'p1', plan: 'business', field: 'scansPerMonth', value: 400, previousValue: 500, effectiveFrom: NEXT_MONTH, createdAt: new Date('2026-11-20T00:00:00Z'), createdBy: 'admin', batchId: 'b', cancelledAt: null };

describe('endStateAt', () => {
  it('is the table in force when nothing is announced', () => {
    expect(endStateAt([], NOW)).toEqual(PLAN_LIMITS);
  });

  it('lays the announced changes over the table in force, the last one of a field winning', () => {
    const later = { ...pendingDecrease, id: 'p2', value: 350, effectiveFrom: new Date('2026-12-31T22:00:00Z'), createdAt: new Date('2026-11-21T00:00:00Z') };
    expect(endStateAt([pendingDecrease], NOW).business.scansPerMonth).toBe(400);
    expect(endStateAt([pendingDecrease, later], NOW).business.scansPerMonth).toBe(350);
    expect(limitsAt([pendingDecrease], NOW).business.scansPerMonth).toBe(500);
  });
});

describe('applyPatch', () => {
  it('replaces only the named fields and leaves the table it was given alone', () => {
    const out = applyPatch(PLAN_LIMITS, { solo: { documentsPerMonth: 80 } });
    expect(out.solo).toEqual({ ...PLAN_LIMITS.solo, documentsPerMonth: 80 });
    expect(out.business).toEqual(PLAN_LIMITS.business);
    expect(PLAN_LIMITS.solo.documentsPerMonth).toBe(50);
  });

  it('an unrelated patch keeps a pending decrease, and naming the value in force cancels it', () => {
    const unrelated = planLimitChange([pendingDecrease], applyPatch(endStateAt([pendingDecrease], NOW), { solo: { documentsPerMonth: 80 } }), NOW);
    expect(unrelated.cancel).toEqual([]);
    expect(unrelated.changes.map((c) => [c.plan, c.field])).toEqual([['solo', 'documentsPerMonth']]);
    const cancelled = planLimitChange([pendingDecrease], applyPatch(endStateAt([pendingDecrease], NOW), { business: { scansPerMonth: 500 } }), NOW);
    expect(cancelled.cancel).toEqual([{ plan: 'business', field: 'scansPerMonth' }]);
    expect(cancelled.changes).toEqual([]);
  });
});
