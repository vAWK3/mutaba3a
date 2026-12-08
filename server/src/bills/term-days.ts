import type { Organization } from '../repositories/ports.js';

/** MUT-1468 (epic MUT-1402, plan D1): Basel, 2026-12-08: bills default to due in 30 days; each business profile's owner can change it. */
export const BILL_TERM_DAYS_DEFAULT = 30;
export const BILL_TERM_DAYS_MAX = 365;

/** The profile's default "due in" days; an older row or a device's record has none and reads the default. */
export function billTermDaysOf(organization: Pick<Organization, 'billTermDays'>): number {
  return organization.billTermDays ?? BILL_TERM_DAYS_DEFAULT;
}
