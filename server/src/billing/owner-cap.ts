import { businessesWithOwnLine } from './per-business.js';
import { enforcedBusinessCapsOf } from './plans.js';
import { limitsOf } from './plan-limits-store.js';
import type { LimitsTable } from './plan-limits.js';
import { ownedProfilesOf } from '../personal-profile.js';
import { ownLineMeterOf, personPlanOf } from '../usage/plan-of.js';
import { hasLimits, limitsPlanOf, stockLimitOf } from '../usage/caps.js';
import { OWNERS_CEILING } from '../co-owners.js';
import type { UsagePlan } from '../usage/kinds.js';
import { malafatCovered } from './malafat-cover.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-704 (amends ADR-163 and ADR-387): how many owners a business may have follows its creator's plan, from the plan
 * limits as data (MUT-950): Starter is the creator alone, a paid plan has no number (MUT-2634, `OWNERS_CEILING`). Null is
 * the legacy cap (`MAX_PROFILE_OWNERS`): PAID_BUSINESS_CAPS off, a creator with no plan row (legacy Freelancer,
 * none), and a profile with no creator (a firm an operator made). Only a new invite is checked against it; owners a
 * profile already has are never removed, and an accept or an operator grant is held to the ceiling only, so a seat a pending
 * invite already holds can't be taken back by a later plan change.
 */
export function ownerCapForPlan(plan: UsagePlan | null, paidBusinessCaps: boolean, limits: LimitsTable): number | null {
  if (!paidBusinessCaps || plan === null) return null;
  if (!hasLimits(limitsPlanOf(plan))) return null;
  const partners = stockLimitOf(plan, 'partners', limits);
  return partners === null ? OWNERS_CEILING : 1 + partners;
}

type OwnerCapStore = Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'planLimits'>;

/** The cap for a business created by `userId`, resolved now (one plan read, the limits cached by the store). */
export async function creatorOwnerCap(store: OwnerCapStore, userId: string, now: Date): Promise<{ cap: number | null; plan: UsagePlan }> {
  if (!store.billing.paidBusinessCaps) return { cap: null, plan: 'none' };
  const plan = (await ownedProfilesOf(store, userId)).length === 0 ? 'none' : await personPlanOf(store, userId, now);
  return { cap: ownerCapForPlan(plan, true, await limitsOf(store, now)), plan };
}

/**
 * MUT-1722 (ADR-512 B7): the owner seats of one profile. A Malafat-covered profile takes Firm's (Malafat is its plan: no number, MUT-2634);
 * every other follows its creator's plan (`creatorOwnerCap`).
 */
export async function profileOwnerCap(store: OwnerCapStore, organization: Pick<Organization, 'id'>, creatorUserId: string, now: Date): Promise<{ cap: number | null; plan: UsagePlan }> {
  const malafat = (await malafatCovered(store, [organization.id], now)).has(organization.id);
  if (!malafat) {
    const business = store.billing.paidBusinessCaps ? await store.organizations.getById(organization.id) : null;
    const own = business ? await ownLineMeterOf(store, business, now) : null;
    return own ? { cap: ownerCapForPlan(own.plan, true, own.limits!), plan: own.plan } : creatorOwnerCap(store, creatorUserId, now);
  }
  return { cap: ownerCapForPlan('malafat', store.billing.paidBusinessCaps, await limitsOf(store, now)), plan: 'malafat' };
}

/**
 * MUT-834: the businesses `userId`'s plan allows where a cap is enforced (MUT-731 Starter; MUT-734 the paid plans with
 * PAID_BUSINESS_CAPS on), else null. POST /v1/profiles refuses a new business at it, and a handover refuses to make
 * them the main owner of one more (409 PLAN_LIMIT, limit businesses), so the shared books never lapse to read-only.
 * MUT-1722 (ADR-512 B7): `uncounted` is how many of their businesses Malafat covers; those never count toward the cap,
 * so a count of owned profiles subtracts them (and a store-side count adds them to the cap).
 */
export async function businessCapFor(
  store: Parameters<typeof personPlanOf>[0] & Parameters<typeof limitsOf>[0] & Pick<LedgerStore, 'billing'>,
  userId: string,
  now: Date,
): Promise<{ plan: UsagePlan; cap: number; uncounted: number } | null> {
  const plan = await personPlanOf(store, userId, now);
  const cap = stockLimitOf(plan, 'businesses', await limitsOf(store, now));
  if (!(plan && cap !== null && enforcedBusinessCapsOf(store.billing.paidBusinessCaps).has(plan))) return null;
  return { plan, cap, uncounted: (await uncountedBusinessesOf(store, userId, now)).size };
}

/**
 * BAR-76: where a plan cap is enforced (`businessCapFor`), the businesses `userId` owns against it, and the cap on every
 * profile they own that the store checks under the user's row lock (`createOwned`): the plan's businesses plus the
 * profiles that never count (the personal one, Malafat-covered businesses). Only businesses whose `ownerUserId` is the
 * person count: a co-owned profile is its creator's. Null = no plan cap: the flat safety ceiling (MAX_OWNED_PROFILES).
 */
export interface PlanBusinessCount {
  plan: UsagePlan;
  cap: number;
  /** The businesses counted against `cap`; past it (a carried-over business, a lowered plan) they are kept, none added. */
  owned: number;
  /** The cap on `countOwnedBy` that holds `owned` at `cap`. */
  storeCap: number;
}

export async function planBusinessCountOf(store: Parameters<typeof businessCapFor>[0] & Pick<LedgerStore, 'organizations'>, userId: string, now: Date): Promise<PlanBusinessCount | null> {
  const cap = await businessCapFor(store, userId, now);
  if (!cap) return null;
  const all = await store.organizations.listOwnedBy(userId);
  const uncounted = all.filter((o) => o.personalOwnerUserId !== null).length + cap.uncounted;
  return { plan: cap.plan, cap: cap.cap, owned: Math.max(0, all.length - uncounted), storeCap: cap.cap + uncounted };
}

/**
 * The businesses `userId` created that don't count against their plan: Malafat covers them (MUT-1722,
 * `malafatCovered`) or they pay with a line of their own (MUT-2630). Never their personal profile.
 */
export async function uncountedBusinessesOf(store: Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations' | 'billing'>, userId: string, now: Date): Promise<Set<string>> {
  const ids = (await ownedProfilesOf(store, userId)).filter((p) => p.personalOwnerUserId === null).map((p) => p.id);
  return new Set([...(await malafatCovered(store, ids, now)), ...(await businessesWithOwnLine(store, userId, ids, now))]);
}

/** MUT-1722: the cap a store-side count of owned businesses is checked against (a handover): Malafat's are added back. */
export function storeBusinessCapOf(cap: { cap: number; uncounted: number } | null): number | null {
  return cap === null ? null : cap.cap + cap.uncounted;
}
