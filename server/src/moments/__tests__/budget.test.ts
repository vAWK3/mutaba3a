import { describe, expect, it } from 'vitest';
import cases from './fixtures/budget-cases.json' with { type: 'json' };
import { allowanceOf, budgetLeft, classRefusal, DEFAULT_MOMENTS_BUDGET, scaledTotals, spendsInApp, type BudgetEvent, type MomentChannel, type MomentEventKind, type TipsLevel } from '../budget.js';
import { momentEntry } from '../catalog.js';

/** MUT-1224 (ADR-442): the shared budget vectors (the phone runs the same file for its offline allowance). */
const NOW = new Date('2026-12-04T12:00:00Z');

interface CaseEvent {
  momentId: string;
  kind: string;
  channel: string;
  hoursAgo: number;
  meta?: Record<string, unknown>;
  answer?: string;
}

const toEvent = (e: CaseEvent): BudgetEvent => {
  const entry = momentEntry(e.momentId);
  if (!entry) throw new Error(`unknown moment ${e.momentId}`);
  return { momentId: e.momentId, class: entry.class, kind: e.kind as MomentEventKind, channel: e.channel as MomentChannel, interrupting: entry.interrupting, at: new Date(NOW.getTime() - e.hoursAgo * 3_600_000), meta: e.meta ?? null, answer: e.answer ?? null };
};

describe('budget vectors (budget-cases.json)', () => {
  for (const c of cases.cases) {
    it(c.name, () => {
      const events = (c.events as CaseEvent[]).map(toEvent);
      const budget = budgetLeft(events, DEFAULT_MOMENTS_BUDGET, NOW);
      expect(budget.inApp.left, 'inAppLeft').toBe(c.expect.inAppLeft);
      expect(budget.push.left, 'pushLeft').toBe(c.expect.pushLeft);
      expect(allowanceOf(budget, NOW).inApp, 'allowanceInApp').toBe(c.expect.allowanceInApp);
      if ('spentInApp' in c) expect(budget.inApp.week).toBe(c.spentInApp);
      for (const [id, reason] of Object.entries(c.expect.refusals as Record<string, string | null>)) {
        const entry = momentEntry(id)!;
        expect(classRefusal(entry, { events, budget, config: DEFAULT_MOMENTS_BUDGET, tipsLevel: c.tipsLevel as TipsLevel, now: NOW }), id).toBe(reason);
      }
    });
  }
});

describe('budget rules outside the vectors', () => {
  it('a celebration placed in the save confirmation passes even with the budget spent', () => {
    const events = ['ask.rhythm', 'ask.daily_checkin'].map((id, i) => toEvent({ momentId: id, kind: 'shown', channel: 'phone', hoursAgo: 30 + i * 30 }));
    const budget = budgetLeft(events, DEFAULT_MOMENTS_BUDGET, NOW);
    expect(budget.inApp.left).toBe(0);
    const entry = momentEntry('celebration.milestone')!;
    expect(classRefusal(entry, { events, budget, config: DEFAULT_MOMENTS_BUDGET, tipsLevel: 'normal', now: NOW, placement: 'save_confirmation' })).toBeNull();
    expect(classRefusal(entry, { events, budget, config: DEFAULT_MOMENTS_BUDGET, tipsLevel: 'normal', now: NOW })).toBe('budget');
  });

  it('MOMENTS_ACCOUNTANT_SPENDS off: accountant messages spend nothing', () => {
    const event = toEvent({ momentId: 'accountant.message', kind: 'shown', channel: 'portal', hoursAgo: 1 });
    expect(spendsInApp(event, DEFAULT_MOMENTS_BUDGET)).toBe(true);
    expect(spendsInApp(event, { ...DEFAULT_MOMENTS_BUDGET, accountantSpends: false })).toBe(false);
  });

  it('a non-interrupting moment and a non-shown row never spend', () => {
    expect(spendsInApp(toEvent({ momentId: 'service.backoff_line', kind: 'shown', channel: 'phone', hoursAgo: 1 }), DEFAULT_MOMENTS_BUDGET)).toBe(false);
    expect(spendsInApp(toEvent({ momentId: 'tip.scan', kind: 'answered', channel: 'phone', hoursAgo: 1, answer: 'ignored' }), DEFAULT_MOMENTS_BUDGET)).toBe(false);
  });

  it('the learned multiplier scales the totals within the floors and ceilings (MUT-1230)', () => {
    expect(scaledTotals(DEFAULT_MOMENTS_BUDGET)).toEqual({ inAppPerWeek: 2, pushPerWeek: 3 });
    expect(scaledTotals(DEFAULT_MOMENTS_BUDGET, 0.1)).toEqual({ inAppPerWeek: 1, pushPerWeek: 2 });
    expect(scaledTotals(DEFAULT_MOMENTS_BUDGET, 9)).toEqual({ inAppPerWeek: 3, pushPerWeek: 4 });
  });

  it('the allowance is at most one in-app moment for 24 hours', () => {
    const allowance = allowanceOf(budgetLeft([], { ...DEFAULT_MOMENTS_BUDGET, inAppPerDay: 3, inAppPerWeek: 5 }, NOW), NOW);
    expect(allowance).toEqual({ inApp: 1, push: 1, validUntil: '2026-12-05T12:00:00.000Z' });
  });
});
