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
import { receiptAiAskClosed, receiptAiAskOf, type ReceiptAiApproach } from '../../prompts/receipt-ai-ask.js';
import type { ReceiptSuggestion } from '../../repositories/ports.js';
import { RECEIPT_AI_CONSENT_VERSION, receiptAiOn, type ReceiptAiState } from './consent.js';
import { RECEIPT_AI_PLANS } from './gate.js';

/**
 * MUT-1013 (epic MUT-1006): what `GET /v1/me` (and the switch's own routes) say about AI receipt reading:
 *
 *   on         the person agreed under the current consent version
 *   available  RECEIPT_AI is on here and one of the person's profiles is covered by Starter, Solo, Business or Firm (else the
 *              clients show no switch and no offer)
 *   ask        MUT-1647: the AI reading ask due now (`prompts/receipt-ai-ask.ts`): start, review or home; null while on,
 *              unavailable, spent for the 12 months or quiet after Settings
 *   offer      the review may show the one-line offer: since MUT-1647 exactly when `ask` is `review` (old clients read it)
 *   missedCount MUT-1647: the person's own receipts of the last 30 days the reader left a date, total or vendor out of;
 *              counted only while `ask` is `home` (the only place it shows), 0 otherwise
 *   cap        the person's own AI reads against their own plan's cap; null without a plan of their own. MUT-1647: `window` is
 *              the one with less room left now (`week` for a Starter person, `month` on a tie), and used, limit, level
 *              and resetsOn are that window's
 */
export interface ReceiptAiView {
  on: boolean;
  available: boolean;
  offer: boolean;
  ask: ReceiptAiApproach | null;
  missedCount: number;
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
  /** MUT-1647: the person's `users.prompts` as stored (the ask's state) and the time it is judged at. */
  prompts?: unknown;
  now?: Date;
  /** MUT-1647: the Home ask's count, when it was read. */
  missedCount?: number;
}): ReceiptAiView {
  const version = input.consentVersion ?? RECEIPT_AI_CONSENT_VERSION;
  const available = input.flagOn && input.available;
  const on = receiptAiOn(input.state, version);
  const cap = available && input.ownPlan !== null && RECEIPT_AI_PLANS.has(input.ownPlan) && input.limit !== null ? capOfView(input, input.limit) : null;
  const ask = input.now ? receiptAiAskOf(input.prompts ?? null, { askable: available && !on, reviewRoom: cap?.level !== 'at_cap' }, input.now) : null;
  return { on, available, offer: ask === 'review', ask, missedCount: ask === 'home' ? (input.missedCount ?? 0) : 0, cap };
}

/** MUT-1647: the Home ask's count looks back this far. */
export const MISSED_DAYS = 30;
/** And reads at most this many receipts (the line says a number, not a report). */
const MISSED_READ_LIMIT = 200;

/** The reader's AI trigger: date, total or vendor still missing (the opt-in's `missesAiField`, kept here to avoid a cycle). */
const missesField = (suggested: ReceiptSuggestion | null): boolean => !suggested?.transferNotSpent && (!suggested?.date || !suggested.totalMinor || !suggested.vendorName);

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
  store: Pick<LedgerStore, 'users' | 'usage' | 'planLimits' | 'memberships' | 'organizations' | 'integrations' | 'billing' | 'reminders' | 'expenseReceipts'>,
  userId: string,
  now: Date,
  flagOn: boolean,
  profiles?: readonly ProfileEntitlement[],
): Promise<ReceiptAiView> {
  const month = usageMonthOf(now);
  if (!flagOn) return receiptAiView({ flagOn, state: null, available: false, ownPlan: null, used: 0, limit: null, month, now });
  const withEntitlements = profiles ?? (await loadProfileEntitlements(store, userId, now));
  const own = withEntitlements.filter((p) => profileOwnerOf(p.organization) === userId).flatMap((p) => (p.entitlement ? [p.entitlement] : []));
  const ownPlan = currentPlanOf(own.map((e) => ({ state: e.state, tier: e.tier })));
  const week = usageWeekOf(now);
  const [state, counters, limits, weekUsed, prompts] = await Promise.all([
    store.users.receiptAiOf(userId),
    store.usage.countersFor(userSubjectKey(userId), [month]),
    limitsOf(store, now),
    store.usage.weekCountOf(userSubjectKey(userId), week, 'AI_READS'),
    store.reminders.userPromptsOf(userId),
  ]);
  const used = counters.find((c) => c.meter === 'AI_READS')?.count ?? 0;
  const view = receiptAiView({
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
    prompts,
    now,
  });
  if (view.ask !== 'home') return view;
  const since = new Date(now.getTime() - MISSED_DAYS * 24 * 60 * 60 * 1000);
  const suggestions = await store.expenseReceipts.uploadedSuggestionsSince(userId, since, MISSED_READ_LIMIT);
  return { ...view, missedCount: suggestions.filter(missesField).length };
}

/** MUT-1647: the AI reading ask due now for the person (the answer routes check an answer against it). */
export async function receiptAiAskFor(store: Parameters<typeof receiptAiViewFor>[0], userId: string, now: Date, flagOn: boolean): Promise<ReceiptAiApproach | null> {
  if (!flagOn || receiptAiAskClosed(await store.reminders.userPromptsOf(userId), now)) return null;
  return (await receiptAiViewFor(store, userId, now, flagOn)).ask;
}

/** One billing read over the person's member profiles (billing/coverage.ts). */
export async function loadProfileEntitlements(store: Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations' | 'billing'>, userId: string, now: Date): Promise<ProfileEntitlement[]> {
  const loaded = await memberProfilesForBilling(store, userId);
  const entitlements = await entitlementsFor(store, loaded, now);
  return loaded.map(({ organization }) => ({ organization, entitlement: entitlements.get(organization.id) ?? null }));
}
