import { memberProfilesForBilling, entitlementsFor } from '../../billing/coverage.js';
import type { Entitlement } from '../../billing/entitlement.js';
import { limitsOf } from '../../billing/plan-limits-store.js';
import { currentPlanOf } from '../../billing/plans.js';
import { profileOwnerOf } from '../../personal-profile.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { capOf, levelOf, weekCapOf, type UsageLevel } from '../../usage/caps.js';
import type { UsagePlan } from '../../usage/kinds.js';
import { resetsOn, usageMonthOf } from '../../usage/month.js';
import { usageWeekOf, weekResetsOn } from '../../usage/week.js';
import { userSubjectKey } from '../../usage/subject.js';
import { RECEIPT_AI_CONSENT_VERSION, receiptAiOfferDismissed, receiptAiOn, type ReceiptAiState } from './consent.js';
import { RECEIPT_AI_PLANS } from './gate.js';

/**
 * MUT-1013 (epic MUT-1006): what `GET /v1/me` (and the switch's own routes) say about AI receipt reading:
 *
 *   on         the person agreed under the current consent version
 *   available  RECEIPT_AI is on here and one of the person's profiles is covered by Starter, Solo, Business or Firm (else the
 *              clients show no switch and no offer)
 *   offer      the review may show the one-line offer: available, off, "Not now" not answered under this consent
 *              version, and the person's own cap not reached
 *   cap        the person's own AI reads against their own plan's cap; null without a plan of their own. MUT-1647: `window` is
 *              the one with less room left now (`week` for a Starter person, `month` on a tie), and used, limit, level
 *              and resetsOn are that window's
 */
export interface ReceiptAiView {
  on: boolean;
  available: boolean;
  offer: boolean;
  cap: { used: number; limit: number; level: UsageLevel; resetsOn: string; window: 'week' | 'month' } | null;
}

const COVERING: ReadonlySet<Entitlement['state']> = new Set(['ACTIVE', 'GRACE']);
const AI_TIERS: ReadonlySet<string> = new Set(['STARTER', 'SOLO', 'BUSINESS', 'FIRM']);

/** A profile the person belongs to is covered by a plan that reads with AI (MUT-1647: Starter too). */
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
  /** MUT-1647: this calendar week's reads and cap (usage/week.ts); absent = no weekly cap. */
  weekUsed?: number;
  weekLimit?: number | null;
  /** The Sunday that starts this week (`usageWeekOf`); needed with `weekLimit` for the reset day. */
  week?: string;
  consentVersion?: string;
}): ReceiptAiView {
  const version = input.consentVersion ?? RECEIPT_AI_CONSENT_VERSION;
  const available = input.flagOn && input.available;
  const on = receiptAiOn(input.state, version);
  const cap = available && input.ownPlan !== null && RECEIPT_AI_PLANS.has(input.ownPlan) && input.limit !== null ? capOfView(input, input.limit) : null;
  const offer = available && !on && !receiptAiOfferDismissed(input.state, version) && cap?.level !== 'at_cap';
  return { on, available, offer, cap };
}

/** The window with less room left now; the month on a tie, so a paid plan whose week equals its month reads `month`. */
function capOfView(input: { used: number; month: string; weekUsed?: number; weekLimit?: number | null; week?: string }, limit: number): NonNullable<ReceiptAiView['cap']> {
  const weekLimit = input.weekLimit ?? null;
  if (weekLimit !== null && input.week && weekLimit - (input.weekUsed ?? 0) < limit - input.used) {
    const weekUsed = input.weekUsed ?? 0;
    return { used: weekUsed, limit: weekLimit, level: levelOf(weekUsed, weekLimit), resetsOn: weekResetsOn(input.week), window: 'week' };
  }
  return { used: input.used, limit, level: levelOf(input.used, limit), resetsOn: resetsOn(input.month), window: 'month' };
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
  const week = usageWeekOf(now);
  const [state, counters, limits, weekUsed] = await Promise.all([store.users.receiptAiOf(userId), store.usage.countersFor(userSubjectKey(userId), [month]), limitsOf(store, now), store.usage.weekCountOf(userSubjectKey(userId), week, 'AI_READS')]);
  const used = counters.find((c) => c.meter === 'AI_READS')?.count ?? 0;
  return receiptAiView({
    flagOn,
    state,
    available: aiAvailableFrom(withEntitlements.flatMap((p) => (p.entitlement ? [p.entitlement] : []))),
    ownPlan,
    used,
    limit: ownPlan ? capOf(ownPlan, 'AI_READS', limits) : null,
    month,
    weekUsed,
    weekLimit: ownPlan ? weekCapOf(ownPlan, 'AI_READS', limits) : null,
    week,
  });
}

/** One billing read over the person's member profiles (billing/coverage.ts). */
export async function loadProfileEntitlements(store: Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations' | 'billing'>, userId: string, now: Date): Promise<ProfileEntitlement[]> {
  const loaded = await memberProfilesForBilling(store, userId);
  const entitlements = await entitlementsFor(store, loaded, now);
  return loaded.map(({ organization }) => ({ organization, entitlement: entitlements.get(organization.id) ?? null }));
}
