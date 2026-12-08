import type { SmallBusinessRule } from '../pack.js';

/**
 * MUT-1406 follow-up (epic MUT-1400, planner 2026-12-08): Israel's small-business income-tax track (בעל עסק זעיר). A
 * person whose yearly turnover stays under the cap is taxed on a fixed share of it. Dated by the tax year it starts in,
 * so the portal and the phone read the figures here and never hard-code ₪122,833 or 70%. Add a step each January.
 */
export const SMALL_BUSINESS_STEPS: readonly ({ from: string } & SmallBusinessRule)[] = [{ from: '2026-01-01', capMinor: 12_283_300, currency: 'ILS', taxableShare: 0.7 }];

/** The rule in force on `date` (YYYY-MM-DD), or null before the first step. */
export function smallBusinessOn(date: string): SmallBusinessRule | null {
  let rule: SmallBusinessRule | null = null;
  for (const { from, ...step } of SMALL_BUSINESS_STEPS) if (date >= from) rule = step;
  return rule;
}
