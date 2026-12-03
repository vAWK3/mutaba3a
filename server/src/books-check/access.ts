import type { FirmRole } from '../auth/firm-roles.js';
import { cheapestPlanWith, PLAN_FEATURES, type PlanName } from '../billing/plans.js';
import type { Organization } from '../repositories/ports.js';
import type { UsagePlan } from '../usage/kinds.js';
import { payerPlanOf } from '../usage/plan-of.js';

/**
 * MUT-1060 (plan D9): who sees what of a profile's books check. `full`: findings and their fixes; `counts`: how many per
 * rule, nothing else (no ids, no amounts); `none`: nothing (a firm's SUBMITTER). Decided on the profile's payer
 * (`payerPlanOf`), so an accountant on a client's books gets what the client's plan gives. A running trial is not paid.
 */
export type BooksCheckAccess = 'full' | 'counts' | 'none';

/** Pure: the access a payer's plan (trial already read as no plan) and the caller's firm role give. */
export function booksCheckAccessFor(plan: UsagePlan, firmRole: FirmRole | null | undefined): BooksCheckAccess {
  if (firmRole === 'SUBMITTER') return 'none';
  // Malafat's tenants are never metered or capped (ADR-160): the whole check, like a paid plan.
  if (plan === 'malafat') return 'full';
  if (plan === 'none') return 'counts';
  return PLAN_FEATURES[plan].booksCheck ? 'full' : 'counts';
}

/** The plan a counts-only payer would upgrade to. */
export const BOOKS_CHECK_NEXT_PLAN: PlanName | null = cheapestPlanWith('booksCheck');

export type BooksCheckAccessStore = Parameters<typeof payerPlanOf>[0];

export async function booksCheckAccess(store: BooksCheckAccessStore, organization: Organization, firmRole: FirmRole | null | undefined, now: Date): Promise<BooksCheckAccess> {
  if (firmRole === 'SUBMITTER') return 'none';
  return booksCheckAccessFor(await payerPlanOf(store, organization, now, { paidOnly: true }), firmRole);
}
