import { createHash } from 'node:crypto';
import type { Entitlement } from '../../billing/entitlement.js';
import { grantSource, wireSource } from '../../billing/entitlement.js';
import type { LimitsTable, LimitedPlan } from '../../billing/plan-limits.js';
import { PLAN_FEATURES } from '../../billing/plans.js';
import type { IntegrationProvider } from '../../repositories/ports.js';
import type { UsagePlan } from '../../usage/kinds.js';
import { CATALOG, CATALOG_KEYS, GRANT_KEYS, PLAN_FEATURE_KEYS, PLAN_LIMIT_KEYS } from './catalog.js';

/**
 * MUT-1751 (ADR-519): what one profile has, from today's facts and the stored entitlements. Pure; it decides nothing
 * about a plan or a grant itself, it reads the answers the product's own gates use (service.ts gathers them).
 */

/** Where a stored entitlement came from. */
export type StoredSource = 'OPERATOR' | 'PARTNER' | 'STRIPE' | 'TRIAL';
/** Why an item is on: a stored source; the plan that covers the profile (Malafat's add-on, an operator grant, Stripe, the trial, Starter); or everyone has it. */
export const ITEM_SOURCES = ['OPERATOR', 'PARTNER', 'STRIPE', 'TRIAL', 'MALAFAT', 'STARTER', 'EVERYONE'] as const;
export type ItemSource = (typeof ITEM_SOURCES)[number];

export type ItemLimits = Readonly<Record<string, number | null>>;

export interface ProfileEntitlementRecord {
  id: string;
  organizationId: string;
  key: string;
  limits: ItemLimits | null;
  source: StoredSource;
  /** The app that switched it on (PARTNER only). */
  sourceProvider: IntegrationProvider | null;
  /** That app's own order or add-on id. */
  sourceRef: string | null;
  startsAt: Date;
  endsAt: Date | null;
  revokedAt: Date | null;
  grantedBy: string;
  createdAt: Date;
}

export interface EntitlementFacts {
  /** The profile's own entitlement (billing/coverage.ts), which says whether it is covered now and until when. */
  entitlement: Entitlement;
  /** The payer's plan, as every metered action asks it (usage/plan-of.ts `payerPlanOf`). */
  plan: UsagePlan;
  /** The same with a running trial read as no plan: the books check's own question (books-check/access.ts). */
  paidPlan: UsagePlan;
  /** The plan limits in force. */
  limits: LimitsTable;
  /** The next announced change to them. */
  limitsChangeAt: Date | null;
  /** Per grant key: null = not on; else whether everyone has it or the owner's grant opens it. */
  grants: Readonly<Record<keyof typeof GRANT_KEYS, 'EVERYONE' | 'OPERATOR' | null>>;
  /** Whether the payer's plan includes the Tax Authority connection (issuing/tax-authority-plan.ts). */
  taxAuthority: boolean;
}

export interface EntitlementItem {
  key: string;
  on: boolean;
  /** null as a value: no limit. Empty while off, or where the item has none. */
  limits: ItemLimits;
  sources: Array<{ source: ItemSource; provider?: IntegrationProvider; until: string | null }>;
}

export interface ResolvedEntitlements {
  /** Every catalog item, in catalog order. */
  items: EntitlementItem[];
  /** When an answer changes by itself next: a trial or period end, a stored row starting or ending, a limit change. */
  nextChangeAt: Date | null;
}

const isLive = (row: ProfileEntitlementRecord, now: Date) => row.revokedAt === null && row.startsAt <= now && (row.endsAt === null || row.endsAt > now);

/** The higher of two limits; null is no limit. */
const higher = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(a, b));

function planSource(entitlement: Entitlement): ItemSource {
  if (grantSource(entitlement.source)) return 'OPERATOR';
  const source = wireSource(entitlement.source);
  return source === 'NONE' ? 'STARTER' : source;
}

export function resolveEntitlements(facts: EntitlementFacts, rows: readonly ProfileEntitlementRecord[], now: Date): ResolvedEntitlements {
  const { entitlement, plan } = facts;
  // A lapsed, paused or locked profile has nothing of MTB3A's: it is read-only until something covers it again.
  const covered = entitlement.state === 'ACTIVE' || entitlement.state === 'GRACE';
  const until = entitlement.until?.toISOString() ?? null;
  const byPlan = (on: boolean): EntitlementItem['sources'] => (covered && on ? [{ source: planSource(entitlement), until }] : []);

  const derived = new Map<string, { limits: ItemLimits; sources: EntitlementItem['sources'] }>();
  derived.set(PLAN_FEATURE_KEYS.taxAuthority, { limits: {}, sources: byPlan(facts.taxAuthority) });
  // Payroll is on every plan; a profile Malafat covers has no plan row and is never capped.
  derived.set(PLAN_FEATURE_KEYS.payroll, { limits: {}, sources: byPlan(plan === 'malafat' || (plan !== 'none' && PLAN_FEATURES[plan].payroll)) });
  derived.set(PLAN_FEATURE_KEYS.booksCheck, { limits: {}, sources: byPlan(facts.paidPlan === 'malafat' || (facts.paidPlan !== 'none' && PLAN_FEATURES[facts.paidPlan].booksCheck)) });
  for (const [field, key] of Object.entries(PLAN_LIMIT_KEYS) as Array<[keyof typeof PLAN_LIMIT_KEYS, string]>) {
    // Malafat's profiles and the legacy Freelancer plan have no limits row: nothing caps them.
    const max = plan === 'malafat' || plan === 'freelancer' ? null : plan === 'none' ? 0 : facts.limits[plan as LimitedPlan][field];
    derived.set(key, { limits: { max }, sources: byPlan(max === null || max > 0) });
  }
  for (const [grant, key] of Object.entries(GRANT_KEYS) as Array<[keyof typeof GRANT_KEYS, string]>) {
    const by = facts.grants[grant];
    derived.set(key, { limits: {}, sources: covered && by ? [{ source: by, until: null }] : [] });
  }

  const items = CATALOG_KEYS.map((key): EntitlementItem => {
    // MTB3A's own items are what its gates answer; a stored row could only contradict them, so none is read for one.
    const own = derived.get(key);
    if (own) return own.sources.length > 0 ? { key, on: true, limits: own.limits, sources: own.sources } : { key, on: false, limits: {}, sources: [] };
    const live = rows.filter((r) => r.key === key && isLive(r, now));
    if (live.length === 0) return { key, on: false, limits: {}, sources: [] };
    // ADR-519 d4: any live source turns it on, with the most generous limit; a source that names none does not limit it.
    const limits = Object.fromEntries(CATALOG[key]!.limits.map((name) => [name, live.map((r) => r.limits?.[name] ?? null).reduce(higher)]));
    return { key, on: true, limits, sources: live.map((r) => ({ source: r.source, ...(r.sourceProvider ? { provider: r.sourceProvider } : {}), until: r.endsAt?.toISOString() ?? null })) };
  });

  const moments = [
    entitlement.until,
    facts.limitsChangeAt,
    ...rows.filter((r) => r.revokedAt === null).flatMap((r) => [r.startsAt, r.endsAt]),
  ].filter((d): d is Date => d !== null && d > now);
  return { items, nextChangeAt: moments.length > 0 ? new Date(Math.min(...moments.map((d) => d.getTime()))) : null };
}

/** What the version counts changes of: everything an app acts on. */
export function digestOf(items: readonly EntitlementItem[]): string {
  return createHash('sha256').update(JSON.stringify(items.filter((i) => i.on))).digest('hex');
}

/** MUT-1782: whether a new row says what the standing one already does (then nothing is written). */
export function sameTerms(standing: ProfileEntitlementRecord, next: ProfileEntitlementRecord): boolean {
  const limits = (r: ProfileEntitlementRecord) => JSON.stringify(Object.entries(r.limits ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  // One that ran out does not stand for the same terms any more: granting them again is a new row.
  const running = standing.endsAt === null || standing.endsAt > next.startsAt;
  return running && limits(standing) === limits(next) && standing.endsAt?.getTime() === next.endsAt?.getTime() && standing.sourceRef === next.sourceRef;
}
