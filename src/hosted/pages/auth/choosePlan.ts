import type { PaidPlanName, PlanPeriod } from '../../../lib/pricing/plans';

/**
 * MUT-365: the plan and period a person chose before signing up: the website's "Choose <plan>" (`/choose-plan`) and
 * the /signup picker's link (`/signup?plan=&period=`). Only a paid plan counts (Starter needs no choice); the period
 * defaults to a year, the website's default.
 */
export interface ChoosePlanSearch {
  plan?: PaidPlanName;
  period?: PlanPeriod;
}

const PAID: readonly PaidPlanName[] = ['solo', 'business', 'firm'];

export function parseChoosePlan(raw: Record<string, unknown>): ChoosePlanSearch {
  const plan = PAID.find((p) => p === raw.plan);
  if (!plan) return {};
  return { plan, period: raw.period === 'month' ? 'month' : 'year' };
}
