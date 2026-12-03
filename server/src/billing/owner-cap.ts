import { enforcedBusinessCapsOf } from './plans.js';
import { limitsOf } from './plan-limits-store.js';
import type { LimitsTable } from './plan-limits.js';
import { ownedProfilesOf } from '../personal-profile.js';
import { personPlanOf } from '../usage/plan-of.js';
import { stockLimitOf } from '../usage/caps.js';
import type { UsagePlan } from '../usage/kinds.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-704 (amends ADR-163 and ADR-387): how many owners a business may have follows its creator's plan, from the plan
 * limits as data (MUT-950): the creator plus the plan's `partners` (Starter and Solo 0, Business and Firm 2). Null is
 * the legacy cap (`MAX_PROFILE_OWNERS`): PAID_BUSINESS_CAPS off, a creator with no plan row (legacy Freelancer, Malafat,
 * none), and a profile with no creator (a firm an operator made). Only a new invite is checked against it; owners a
 * profile already has are never removed, and an accept or an operator grant keeps the legacy cap, so a seat a pending
 * invite already holds can't be taken back by a later plan change.
 */
export function ownerCapForPlan(plan: UsagePlan | null, paidBusinessCaps: boolean, limits: LimitsTable): number | null {
  if (!paidBusinessCaps || plan === null) return null;
  const partners = stockLimitOf(plan, 'partners', limits);
  return partners === null ? null : 1 + partners;
}

type OwnerCapStore = Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'planLimits'>;

/** The cap for a business created by `userId`, resolved now (one plan read, the limits cached by the store). */
export async function creatorOwnerCap(store: OwnerCapStore, userId: string, now: Date): Promise<{ cap: number | null; plan: UsagePlan }> {
  if (!store.billing.paidBusinessCaps) return { cap: null, plan: 'none' };
  const plan = (await ownedProfilesOf(store, userId)).length === 0 ? 'none' : await personPlanOf(store, userId, now);
  return { cap: ownerCapForPlan(plan, true, await limitsOf(store, now)), plan };
}

/**
 * MUT-834: the businesses `userId`'s plan allows where a cap is enforced (MUT-731 Starter; MUT-734 the paid plans with
 * PAID_BUSINESS_CAPS on), else null. POST /v1/profiles refuses a new business at it, and a handover refuses to make
 * them the main owner of one more (409 PLAN_LIMIT, limit businesses), so the shared books never lapse to read-only.
 */
export async function businessCapFor(store: Parameters<typeof personPlanOf>[0] & Parameters<typeof limitsOf>[0] & Pick<LedgerStore, 'billing'>, userId: string, now: Date): Promise<{ plan: UsagePlan; cap: number } | null> {
  const plan = await personPlanOf(store, userId, now);
  const cap = stockLimitOf(plan, 'businesses', await limitsOf(store, now));
  return plan && cap !== null && enforcedBusinessCapsOf(store.billing.paidBusinessCaps).has(plan) ? { plan, cap } : null;
}
