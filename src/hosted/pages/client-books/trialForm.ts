import type { Schemas } from '../../api/client';

/**
 * MUT-1353 (epic MUT-1351, ADR-469): the pure half of Add client's trial section (DeskTrial.tsx draws it): its state,
 * its checks before Add, and the request's `trial`.
 */
export type TrialPolicy = NonNullable<Schemas['ProvisionedCustomers']['trialPolicy']>;
export type TrialPlan = 'SOLO' | 'BUSINESS' | 'FIRM';
/** MUT-2630: only the plan on sale can be tried or bought for a client. */
export const PLANS: readonly TrialPlan[] = ['SOLO'];

export interface TrialValue {
  on: boolean;
  /** The field's text, so a half-typed number stays as typed. */
  days: string;
  plan: TrialPlan | null;
}

/** Q3 (Basel): on by default, at the cap; after the pilot no plan is chosen for the accountant (T16). */
export function initialTrial(policy: TrialPolicy): TrialValue {
  return { on: true, days: String(policy.maxDays), plan: policy.phase === 'pilot' ? 'BUSINESS' : null };
}

export type TrialFieldError = { field: 'days'; max: number } | { field: 'plan' } | null;

/** The section's own checks before Add: 1..cap whole days, and a plan after the pilot. */
export function checkTrial(policy: TrialPolicy, value: TrialValue): TrialFieldError {
  if (!value.on) return null;
  if (policy.phase === 'after' && !value.plan) return { field: 'plan' };
  const days = daysOf(value.days);
  if (!Number.isInteger(days) || days < 1 || days > policy.maxDays) return { field: 'days', max: policy.maxDays };
  return null;
}

/** The request's `trial`, or undefined when it is off. In the pilot the plan is left out (always Business). */
export function trialRequestOf(policy: TrialPolicy, value: TrialValue): Schemas['ProvisionCustomerRequest']['trial'] {
  if (!value.on) return undefined;
  return policy.phase === 'pilot' ? { days: daysOf(value.days) } : { days: daysOf(value.days), plan: value.plan! };
}

/**
 * The days field's whole number, or NaN when it isn't one. Days are a count, not an amount, but the portal reads no
 * number with Number()/parseInt (hosted-portal.md §7.3), so the digits are read here.
 */
export function daysOf(text: string): number {
  if (!/^[0-9]{1,4}$/.test(text)) return Number.NaN;
  let days = 0;
  for (const digit of text) days = days * 10 + (digit.charCodeAt(0) - 48);
  return days;
}
