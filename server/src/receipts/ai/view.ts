import { memberProfilesForBilling, entitlementsFor } from '../../billing/coverage.js';
import type { Entitlement } from '../../billing/entitlement.js';
import { limitsOf } from '../../billing/plan-limits-store.js';
import { currentPlanOf } from '../../billing/plans.js';
import { profileOwnerOf } from '../../personal-profile.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { capOf, levelOf, type UsageLevel } from '../../usage/caps.js';
import type { UsagePlan } from '../../usage/kinds.js';
import { resetsOn, usageMonthOf } from '../../usage/month.js';
import { userSubjectKey } from '../../usage/subject.js';
import { RECEIPT_AI_CONSENT_VERSION, receiptAiOfferDismissed, receiptAiOn, type ReceiptAiState } from './consent.js';
import { RECEIPT_AI_PLANS } from './gate.js';

/**
 * MUT-1013 (epic MUT-1006): what `GET /v1/me` (and the switch's own routes) say about AI receipt reading:
 *
 *   on         the person agreed under the current consent version
 *   available  RECEIPT_AI is on here and one of the person's profiles is covered by Solo, Business or Firm (else the
 *              clients show no switch and no offer)
 *   offer      the review may show the one-line offer: available, off, "Not now" not answered under this consent
 *              version, and the person's own cap not reached
 *   cap        the person's own AI reads this month against their own plan's cap; null without a paid plan of their own
 */
export interface ReceiptAiView {
  on: boolean;
  available: boolean;
  offer: boolean;
  cap: { used: number; limit: number; level: UsageLevel; resetsOn: string } | null;
}

const COVERING: ReadonlySet<Entitlement['state']> = new Set(['ACTIVE', 'GRACE']);
const AI_TIERS: ReadonlySet<string> = new Set(['SOLO', 'BUSINESS', 'FIRM']);

/** A profile the person belongs to is covered by a plan that reads with AI. */
export function aiAvailableFrom(entitlements: Iterable<Pick<Entitlement, 'state' | 'tier'>>): boolean {
  for (const e of entitlements) if (COVERING.has(e.state) && e.tier !== null && AI_TIERS.has(e.tier)) return true;
  return false;
}

/** Pure: the view from what was read. */
export function receiptAiView(input: {
  flagOn: boolean;
  state: ReceiptAiState | null;
  available: boolean;
  ownPlan: UsagePlan | null;
  used: number;
  limit: number | null;
  month: string;
  consentVersion?: string;
}): ReceiptAiView {
  const version = input.consentVersion ?? RECEIPT_AI_CONSENT_VERSION;
  const available = input.flagOn && input.available;
  const on = receiptAiOn(input.state, version);
  const cap = available && input.ownPlan !== null && RECEIPT_AI_PLANS.has(input.ownPlan) && input.limit !== null ? { used: input.used, limit: input.limit, level: levelOf(input.used, input.limit), resetsOn: resetsOn(input.month) } : null;
  const offer = available && !on && !receiptAiOfferDismissed(input.state, version) && cap?.level !== 'at_cap';
  return { on, available, offer, cap };
}

export interface ProfileEntitlement {
  organization: Pick<Organization, 'id' | 'ownerUserId' | 'personalOwnerUserId'>;
  entitlement: Pick<Entitlement, 'state' | 'tier' | 'source'> | null;
}

/**
 * Loads and builds the view. `profiles`: the person's member profiles with their entitlements when the caller already
 * read them (`buildMe`); otherwise one billing read here. With the flag off it reads nothing.
 */
export async function receiptAiViewFor(
  store: Pick<LedgerStore, 'users' | 'usage' | 'planLimits' | 'memberships' | 'organizations' | 'integrations' | 'billing'>,
  userId: string,
  now: Date,
  flagOn: boolean,
  profiles?: readonly ProfileEntitlement[],
): Promise<ReceiptAiView> {
  const month = usageMonthOf(now);
  if (!flagOn) return receiptAiView({ flagOn, state: null, available: false, ownPlan: null, used: 0, limit: null, month });
  const withEntitlements = profiles ?? (await loadProfileEntitlements(store, userId, now));
  const own = withEntitlements.filter((p) => profileOwnerOf(p.organization) === userId).flatMap((p) => (p.entitlement ? [p.entitlement] : []));
  const ownPlan = currentPlanOf(own.map((e) => ({ state: e.state, tier: e.tier })));
  const [state, counters, limits] = await Promise.all([store.users.receiptAiOf(userId), store.usage.countersFor(userSubjectKey(userId), [month]), limitsOf(store, now)]);
  const used = counters.find((c) => c.meter === 'AI_READS')?.count ?? 0;
  return receiptAiView({
    flagOn,
    state,
    available: aiAvailableFrom(withEntitlements.flatMap((p) => (p.entitlement ? [p.entitlement] : []))),
    ownPlan,
    used,
    limit: ownPlan ? capOf(ownPlan, 'AI_READS', limits) : null,
    month,
  });
}

/** One billing read over the person's member profiles (billing/coverage.ts). */
export async function loadProfileEntitlements(store: Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations' | 'billing'>, userId: string, now: Date): Promise<ProfileEntitlement[]> {
  const loaded = await memberProfilesForBilling(store, userId);
  const entitlements = await entitlementsFor(store, loaded, now);
  return loaded.map(({ organization }) => ({ organization, entitlement: entitlements.get(organization.id) ?? null }));
}
