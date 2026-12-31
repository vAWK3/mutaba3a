import type { LimitsTable } from '../billing/plan-limits.js';
import { HARD_CAP_PLANS, PAID_HARD_CAP_PLANS, PLAN_LIMITS } from '../billing/plans.js';
import type { PlanUsageMeter, UsageMeter, UsagePlan } from './kinds.js';

/**
 * MUT-733 (ADR-293): what a stamp carries about the paid caps: PAID_HARD_CAPS, and the meter the over-cap gift lifts
 * this month (null: none). Absent = only Starter is hard-capped (as before).
 */
export interface CapRule {
  paidHardCaps: boolean;
  giftMeter: PlanUsageMeter | null;
  /** The gift can still be offered (a refusal says `gift: 'available'`). */
  giftAvailable: boolean;
}

/**
 * MUT-735 (ADR-281): a plan's monthly cap per meter, and how close a count is to it. Pure. MUT-731 (ADR-284): Starter's
 * row, and `hardCapOf`, the cap a metered write passes to the counter (only the plans that refuse at the cap).
 */

const LIMIT_FIELD: Readonly<Record<UsageMeter, 'documentsPerMonth' | 'scansPerMonth' | 'aiReadsPerMonth' | 'emailReceiptsPerMonth' | 'accountantMessagesPerMonth' | 'documentSmsPerMonth'>> = {
  DOCUMENTS: 'documentsPerMonth',
  SCANS: 'scansPerMonth',
  AI_READS: 'aiReadsPerMonth',
  EMAIL_RECEIPTS: 'emailReceiptsPerMonth',
  ACCT_MESSAGES: 'accountantMessagesPerMonth',
  DOC_SMS: 'documentSmsPerMonth',
};

export function hasLimits(plan: UsagePlan): plan is keyof typeof PLAN_LIMITS {
  return Object.hasOwn(PLAN_LIMITS, plan);
}

/**
 * The cap, or null for no cap: no plan and legacy Freelancer (until MUT-707); Malafat reads Firm's (MUT-1722). MUT-950: `table` is the plans'
 * limits in force (billing/plan-limits.ts, from the stored changes); without one, the code values.
 */
export function capOf(plan: UsagePlan, meter: UsageMeter, table: LimitsTable = PLAN_LIMITS): number | null {
  const limited = limitsPlanOf(plan);
  return hasLimits(limited) ? table[limited][LIMIT_FIELD[meter]] : null;
}

/**
 * MUT-1647 (Basel 2026-12-14): the weekly hard cap of a meter, beside `hardCapOf`'s monthly one (usage/week.ts is the
 * window): only AI reads have one. Null where the plan has no row (none, legacy Freelancer) or the meter has no weekly
 * field; Malafat reads Firm's.
 */
export function weekCapOf(plan: UsagePlan, meter: UsageMeter, table: LimitsTable = PLAN_LIMITS): number | null {
  if (meter !== 'AI_READS') return null;
  const limited = limitsPlanOf(plan);
  return hasLimits(limited) ? table[limited].aiReadsPerWeek : null;
}

/**
 * MUT-1722 (ADR-512 B7, amends ADR-160 rule 1): a Malafat-covered profile is limited by the Firm row, on every meter and
 * stock (replaces Basel 2026-12-06's Business row for emailed receipts). The usage plan stays `malafat`: it names no
 * person's plan (`currentPlanOf` ignores it) and refuses at the cap only where Firm does.
 */
export function limitsPlanOf(plan: UsagePlan): UsagePlan {
  return plan === 'malafat' ? 'firm' : plan;
}

/**
 * MUT-731 (ADR-284): the cap a write passes to the counter's conditional upsert: the plan's cap where the plan refuses
 * at it (HARD_CAP_PLANS: Starter), else null (counted, never refused; MUT-733 adds the paid plans).
 */
export function hardCapOf(plan: UsagePlan, meter: UsageMeter, rule?: CapRule | null, table: LimitsTable = PLAN_LIMITS): number | null {
  // MUT-1013 (Basel, 2026-12-02): AI reads are a hard cap on every plan with limits, whatever PAID_HARD_CAPS, a pilot
  // or the over-cap gift say. A plan with no row (none, legacy Freelancer) gets no AI reading at all (the gate); Malafat reads Firm's (MUT-1722).
  if (meter === 'AI_READS') return capOf(plan, meter, table);
  // MUT-1072 (Basel, 2026-12-02): emailed receipts are a hard cap on every plan with limits too; over it the intake holds
  // the email until the 1st or an upgrade (MUT-1073), so nothing lifts it.
  if (meter === 'EMAIL_RECEIPTS') return capOf(plan, meter, table);
  // MUT-981 (epic MUT-977): accountant messages are a hard cap on every plan with limits; nothing lifts it.
  if (meter === 'ACCT_MESSAGES') return capOf(plan, meter, table);
  // MUT-1436: SMS costs per message, so a hard cap on every plan with limits (0 = none included).
  if (meter === 'DOC_SMS') return capOf(plan, meter, table);
  if (HARD_CAP_PLANS.has(plan)) return capOf(plan, meter, table);
  // MUT-733: Solo and Business with PAID_HARD_CAPS on, except the meter the gift lifts this month.
  if (rule?.paidHardCaps && PAID_HARD_CAP_PLANS.has(plan) && rule.giftMeter !== meter) return capOf(plan, meter, table);
  return null;
}

/** Basel (2026-11-25): usage lines show 80% (near) and 90% (nudge) before the cap itself. */
export const NEAR_SHARE = 0.8;
export const NUDGE_SHARE = 0.9;
export const USAGE_LEVELS = ['ok', 'near', 'nudge', 'at_cap'] as const;
export type UsageLevel = (typeof USAGE_LEVELS)[number];

/**
 * 80% and 90% of the cap, but never later than two steps and one step before it. Basel (MUT-731, 2026-11-26): on a
 * small cap (Starter's 3 documents) the heads-up and the nudge must still come before the limit: 1 of 3 is the heads-up,
 * 2 of 3 the nudge. For every larger cap (12 scans and up) this is exactly 80% and 90%.
 */
export function levelOf(used: number, limit: number | null): UsageLevel {
  if (limit === null) return 'ok';
  if (used >= limit) return 'at_cap';
  if (used >= Math.min(limit * NUDGE_SHARE, limit - 1)) return 'nudge';
  if (used >= Math.min(limit * NEAR_SHARE, limit - 2)) return 'near';
  return 'ok';
}

export interface MeterView<M extends UsageMeter = UsageMeter> {
  meter: Lowercase<M>;
  used: number;
  limit: number | null;
  level: UsageLevel;
}

export function meterView<M extends UsageMeter>(meter: M, used: number, plan: UsagePlan, table: LimitsTable = PLAN_LIMITS): MeterView<M> {
  const limit = capOf(plan, meter, table);
  return { meter: meter.toLowerCase() as Lowercase<M>, used, limit, level: levelOf(used, limit) };
}

/**
 * MUT-2634 (Basel, 2026-12-31: MTB3A is not sold per person): only the free Starter counts the people on a business. A
 * paid plan, and a business Malafat covers, has no number of partners or staff, whatever the limits rows say.
 */
export function countsPeople(plan: UsagePlan): boolean {
  return plan === 'starter';
}

/** A stock limit of the plan (businesses owned, partners or members on a business), or null for none: no row, or people on a paid plan. */
export function stockLimitOf(plan: UsagePlan, stock: 'businesses' | 'partners' | 'members' | 'employees' | 'savedItemsMax' | 'budgetLinesMax' | 'budgetYears', table: LimitsTable = PLAN_LIMITS): number | null {
  if ((stock === 'partners' || stock === 'members') && !countsPeople(plan)) return null;
  const limited = limitsPlanOf(plan);
  return hasLimits(limited) ? table[limited][stock] : null;
}

export interface UsageView {
  month: string;
  resetsOn: string;
  plan: UsagePlan;
  meters: MeterView<PlanUsageMeter>[];
  businesses: { used: number; limit: number | null };
  partners: { limit: number | null };
}

/** GET /v1/billing's `usage`: this month's counters against the payer's limits. Pure. */
export function usageView(input: { month: string; resetsOn: string; plan: UsagePlan; counts: Readonly<Record<PlanUsageMeter, number>>; businessesOwned: number; limits?: LimitsTable }): UsageView {
  const table = input.limits ?? PLAN_LIMITS;
  return {
    month: input.month,
    resetsOn: input.resetsOn,
    plan: input.plan,
    meters: (['DOCUMENTS', 'SCANS'] as const).map((meter) => meterView(meter, input.counts[meter], input.plan, table)),
    businesses: { used: input.businessesOwned, limit: stockLimitOf(input.plan, 'businesses', table) },
    partners: { limit: stockLimitOf(input.plan, 'partners', table) },
  };
}
