import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchPlans, firstCurrency, visitorTimeZone, type PlanCurrency, type PlanPeriod, type PublicPlanName } from '../../../lib/pricing/plans';
import type { ChoosePlanSearch } from './choosePlan';

/** MUT-365: the /signup plan picker's state and data (the component is SignupPlans.tsx). */

export interface SignupPick {
  plan: PublicPlanName;
  period: PlanPeriod;
  currency: PlanCurrency;
}

const PLANS_KEY = ['public-plans'] as const;
const PLANS_STALE_MS = 60_000;

export function usePublicPlans() {
  return useQuery({ queryKey: PLANS_KEY, queryFn: () => fetchPlans(''), staleTime: PLANS_STALE_MS, retry: false, refetchOnWindowFocus: false });
}

/** The picker's state, opened on the plan and period from the link (the website's Choose), else Starter and Yearly. */
export function useSignupPick(chosen: ChoosePlanSearch | undefined) {
  return useState<SignupPick>(() => ({ plan: chosen?.plan ?? 'starter', period: chosen?.period ?? 'year', currency: firstCurrency(visitorTimeZone()) }));
}

/** What the sign-up request carries: a paid plan only (Starter needs no choice). */
export function wantedPlanOf(pick: SignupPick): { plan: Exclude<PublicPlanName, 'starter'>; period: PlanPeriod } | undefined {
  return pick.plan === 'starter' ? undefined : { plan: pick.plan, period: pick.period };
}
