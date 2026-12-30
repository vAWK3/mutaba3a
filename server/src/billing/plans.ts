/**
 * MUT-702 Part A (ADR-275): the one source of truth for the profile plans. Pure, and provider-neutral: no payment
 * provider, price or lookup key is named here (that is Part B, held for MUT-700's seller decision).
 *
 *   solo      SOLO        rank 1   one business, one person
 *   business  BUSINESS    rank 2   a few businesses, with partners; what a running trial gets
 *   firm      FIRM        rank 3   a firm's books
 *   freelancer FREELANCER rank 1   legacy: the ₪29 payers and ₪21 founders, never sold again (MUT-707 moves them)
 *
 * ACCOUNTANT (ADR-251) was a person's plan for client books only. MUT-1724 (ADR-512 §13.2) lets it reach the person's
 * own Business profiles with the `accountant` limits row, ranked at or above Firm (rank 4: nothing on sale is above it).
 */

/**
 * MUT-731 (ADR-284): Starter «البداية» is rank 0, the free plan everyone with nothing else falls back to (with
 * STARTER_PLAN on). Never sold: it isn't in PLAN_NAMES, so Checkout, the catalog and the offers never see it.
 */

/** Every paid plan the code knows, cheapest first. Which of them a person can still buy: PLANS_ON_SALE. */
export const PLAN_NAMES = ['solo', 'business', 'firm'] as const;
export type PlanName = (typeof PLAN_NAMES)[number];
/**
 * MUT-2630 (Basel, 2026-12-25/29): one paid plan, per business («احترافي» / Pro, key `solo`). Business and Firm are
 * closed: an old plan keeps its name on its holder's own bill, and nothing offers them.
 */
export const PLANS_ON_SALE: readonly PlanName[] = ['solo'];
/** Not sold: the plan of the ₪29 payers and the ₪21 founders until MUT-707 moves them. */
export type LegacyPlanName = 'freelancer';
/**
 * MUT-736 (ADR-282) named it; MUT-731 (ADR-284) makes it a tier: rank 0, its limits, the hard caps.
 */
export const FREE_PLAN = 'starter' as const;
export type FreePlanName = typeof FREE_PLAN;
export type AnyPlanName = PlanName | LegacyPlanName | FreePlanName | AccountantLimitsPlan;

/**
 * The tiers a profile can be entitled by (Prisma `BillingTier`, plus STARTER). STARTER is never stored as a
 * subscription's or a grant's tier: it is the resolver's fallback (billing/entitlement.ts), so Prisma has no value.
 * MUT-1724: ACCOUNTANT joins, for the subscriber's own Business profiles only (entitlement.ts `accountantCovers`).
 */
export type ProfilePlanTier = 'STARTER' | 'SOLO' | 'BUSINESS' | 'FIRM' | 'FREELANCER' | 'ACCOUNTANT';

export const TIER_OF: Readonly<Record<AnyPlanName, ProfilePlanTier>> = { starter: 'STARTER', solo: 'SOLO', business: 'BUSINESS', firm: 'FIRM', freelancer: 'FREELANCER', accountant: 'ACCOUNTANT' };

const PLAN_OF: Readonly<Record<ProfilePlanTier, AnyPlanName>> = { STARTER: 'starter', SOLO: 'solo', BUSINESS: 'business', FIRM: 'firm', FREELANCER: 'freelancer', ACCOUNTANT: 'accountant' };

export function planOfTier(tier: ProfilePlanTier): AnyPlanName {
  return PLAN_OF[tier];
}

/**
 * Higher covers more. Solo and legacy Freelancer share a rank: moving between them is never an upgrade. Starter is 0.
 * MUT-1724 (ADR-512 §13.2): Accountant ≥ Firm, so no upgrade prompt or offer ever names a plan above it.
 */
export const RANK: Readonly<Record<ProfilePlanTier, number>> = { STARTER: 0, SOLO: 1, FREELANCER: 1, BUSINESS: 2, FIRM: 3, ACCOUNTANT: 4 };

export type PlanChangeTiming = 'now' | 'period_end' | 'same';

/** Up a rank takes effect now; the same or a lower rank (a different plan) waits for the paid period to end. */
export function changeTimingOf(current: ProfilePlanTier, target: PlanName): PlanChangeTiming {
  const targetTier = TIER_OF[target];
  if (targetTier === current) return 'same';
  return RANK[targetTier] > RANK[current] ? 'now' : 'period_end';
}

/** The cheapest plan on sale that ranks above `tier`; null above Firm. */
export function nextPlanAbove(tier: ProfilePlanTier): PlanName | null {
  return PLANS_ON_SALE.find((plan) => RANK[TIER_OF[plan]] > RANK[tier]) ?? null;
}

export interface PlanLimits {
  /** Business profiles the person may own; the personal profile is never counted. */
  businesses: number;
  /** Partners (co-owners) on a business profile. */
  partners: number;
  /** Issued documents a month. */
  documentsPerMonth: number;
  /** Receipt and invoice scans a month. */
  scansPerMonth: number;
  /**
   * MUT-1013 (epic MUT-1006): receipts read by the AI fallback a month (an image read or a totals re-check). Always a
   * hard cap on every plan (usage/caps.ts `hardCapOf`), never lifted by the over-cap gift. MUT-1647 (Basel 2026-12-14):
   * Starter 18 (6 weeks of 3). Provisional = the plan's scans until MUT-1007's spike sets them.
   */
  aiReadsPerMonth: number;
  /**
   * MUT-1647 (Basel 2026-12-14): AI reads per calendar week (Sunday 00:00 Asia/Jerusalem, usage/week.ts), a hard cap
   * checked with the month's in one transaction. Starter 3; a paid plan's equals its monthly value, so it never binds
   * until the operator sets one lower (never above the month's, `ai-week-over-month`).
   */
  aiReadsPerWeek: number;
  /**
   * MUT-306 (Basel, 2026-11-22: "owner + 5 staff" on the Firm plan): staff seats on a firm, bookkeepers and submitters
   * plus their pending invitations. Owners and co-owners never count (they are `partners`).
   */
  members: number;
  /**
   * MUT-1072 (epic MUT-1067, Basel 2026-12-02): receipts filed from forwarded emails a month, separate from scans (an AI
   * read of one still counts on `aiReadsPerMonth`). A hard cap: over it the email waits until the 1st or an upgrade.
   * Starter 0: not on the free plan.
   */
  emailReceiptsPerMonth: number;
  /**
   * MUT-981 (epic MUT-977, values pending Basel: inbox mut-977-1203092751-mac-2): client books an accountant's messages
   * reach a month (40 client books = 40, however many owners each has). A hard cap, counted at dispatch.
   */
  accountantMessagesPerMonth: number;
  /**
   * MUT-1436 (epic MUT-1400; Basel 2026-12-09, answer A): issued documents sent by SMS a month. A hard cap, counted per send;
   * Solo and Starter 0 (no SMS), Business 50, Firm 200. Plan data: the operator edits it like any limit (MUT-949).
   */
  documentSmsPerMonth: number;
  /**
   * MUT-992 (epic MUT-989): active employees on one business profile (no end day, or one not yet passed), read live
   * like `businesses`. Every plan's is LIMIT_MAX for now (open to all); a number here is all it takes to cap it.
   */
  employees: number;
  /** MUT-2007 (epic MUT-2005): saved items per business profile (live count, archived ones free their place). Plan data like every limit (MUT-949); 500 on every plan. */
  savedItemsMax: number;
  /** MUT-1515 (ADR-743): live lines on one budget. Starter's is a taste: a first build suggests 13 or more. */
  budgetLinesMax: number;
  /** MUT-1515: financial years a profile may budget at once: 1 = the current one, 2 = the next one too. */
  budgetYears: number;
}

/**
 * Defined here; Starter's are enforced by MUT-731 (HARD_CAP_PLANS), the paid plans' by MUT-704/733. Legacy Freelancer
 * has no row on purpose: MUT-704 decides whether it keeps today's limits until MUT-707 moves it (plan §Part A 7).
 */
/** MUT-992: the `employees` limit while payroll is open to every plan: plan-limits.ts's LIMIT_MAX, the sanity ceiling. */
const EMPLOYEES_OPEN = 1_000_000;
/** MUT-1515: no cap on a budget's lines (the operator's ceiling on any limit). */
const BUDGET_LINES_OPEN = 1_000_000;

/**
 * MUT-959 (ADR-512, Basel 2026-12-11 B4/B5): the Accountant plan's limits row. A person's plan for client books and the
 * office's own books; never sold through Checkout's plan list, so it isn't a PlanName. Seeded equal to Firm.
 */
export const ACCOUNTANT_LIMITS_PLAN = 'accountant' as const;
export type AccountantLimitsPlan = typeof ACCOUNTANT_LIMITS_PLAN;

/** MUT-959 (B4): members / co-owners are Starter 0/0, Solo 0/0, Business 2/2, Firm 5/3, Accountant 5/3. */
export const PLAN_LIMITS: Readonly<Record<PlanName | FreePlanName | AccountantLimitsPlan, Readonly<PlanLimits>>> = {
  starter: { businesses: 1, partners: 0, documentsPerMonth: 3, scansPerMonth: 12, aiReadsPerMonth: 18, aiReadsPerWeek: 3, emailReceiptsPerMonth: 0, accountantMessagesPerMonth: 100, documentSmsPerMonth: 0, members: 0, employees: EMPLOYEES_OPEN, savedItemsMax: 500, budgetLinesMax: 25, budgetYears: 1 },
  solo: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100, aiReadsPerMonth: 100, aiReadsPerWeek: 100, emailReceiptsPerMonth: 50, accountantMessagesPerMonth: 300, documentSmsPerMonth: 0, members: 0, employees: EMPLOYEES_OPEN, savedItemsMax: 500, budgetLinesMax: 100, budgetYears: 2 },
  business: { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500, aiReadsPerMonth: 500, aiReadsPerWeek: 500, emailReceiptsPerMonth: 200, accountantMessagesPerMonth: 1000, documentSmsPerMonth: 50, members: 2, employees: EMPLOYEES_OPEN, savedItemsMax: 500, budgetLinesMax: BUDGET_LINES_OPEN, budgetYears: 2 },
  firm: { businesses: 6, partners: 3, documentsPerMonth: 1000, scansPerMonth: 2000, aiReadsPerMonth: 2000, aiReadsPerWeek: 2000, emailReceiptsPerMonth: 1000, accountantMessagesPerMonth: 3000, documentSmsPerMonth: 200, members: 5, employees: EMPLOYEES_OPEN, savedItemsMax: 500, budgetLinesMax: BUDGET_LINES_OPEN, budgetYears: 2 },
  accountant: { businesses: 6, partners: 3, documentsPerMonth: 1000, scansPerMonth: 2000, aiReadsPerMonth: 2000, aiReadsPerWeek: 2000, emailReceiptsPerMonth: 1000, accountantMessagesPerMonth: 3000, documentSmsPerMonth: 200, members: 5, employees: EMPLOYEES_OPEN, savedItemsMax: 500, budgetLinesMax: BUDGET_LINES_OPEN, budgetYears: 2 },
};

/** What a plan includes beyond its limits. */
export interface PlanFeatures {
  /** The Tax Authority connection: automatic allocation numbers (MUT-571/572). Without it, numbers are typed by hand (MUT-711). */
  taxAuthority: boolean;
  /** MUT-992 (epic MUT-989): employees, their documents and payslips. On every plan for now (the PAYROLL flag decides). */
  payroll: boolean;
  /** MUT-1060 (epic MUT-1055, D9): the books check's findings and fixes. Without it, counts only (a running trial too). */
  booksCheck: boolean;
}

export const PLAN_FEATURES: Readonly<Record<AnyPlanName, Readonly<PlanFeatures>>> = {
  starter: { taxAuthority: false, payroll: true, booksCheck: false },
  solo: { taxAuthority: true, payroll: true, booksCheck: true },
  business: { taxAuthority: true, payroll: true, booksCheck: true },
  firm: { taxAuthority: true, payroll: true, booksCheck: true },
  freelancer: { taxAuthority: true, payroll: true, booksCheck: true },
  // MUT-1724: the office's own books get what Firm gets.
  accountant: { taxAuthority: true, payroll: true, booksCheck: true },
};

/** The cheapest plan on sale that includes the feature (the upgrade a refusal offers); null when none does. */
export function cheapestPlanWith(feature: keyof PlanFeatures): PlanName | null {
  return PLANS_ON_SALE.find((plan) => PLAN_FEATURES[plan][feature]) ?? null;
}

/** The part of an entitlement `currentPlanOf` reads (structural, so this module imports nothing). */
export interface CoveringFact {
  state: 'ACTIVE' | 'GRACE' | 'READ_ONLY' | 'LOCKED';
  tier: ProfilePlanTier | null;
}

/**
 * The person's plan: the highest-ranked tier that covers (ACTIVE or GRACE) any of their own profiles, from a grant, a
 * subscription or the trial. Null when nothing covers them; Malafat carries no tier, so it never names a plan. On a tie
 * of rank the plan on sale wins over legacy Freelancer.
 */
export function currentPlanOf(entitlements: readonly CoveringFact[]): AnyPlanName | null {
  let best: ProfilePlanTier | null = null;
  for (const { state, tier } of entitlements) {
    if (tier === null || (state !== 'ACTIVE' && state !== 'GRACE')) continue;
    if (best === null || RANK[tier] > RANK[best] || (RANK[tier] === RANK[best] && best === 'FREELANCER')) best = tier;
  }
  return best === null ? null : planOfTier(best);
}

/**
 * MUT-731 (ADR-284): the plans whose limits refuse at the cap (409 PLAN_LIMIT): Starter only. The paid plans join with
 * MUT-733 (a heads-up, the one-time gift, then the cap); until then their monthly meters count and never refuse.
 */
export const HARD_CAP_PLANS: ReadonlySet<string> = new Set<AnyPlanName>([FREE_PLAN]);

/**
 * MUT-733 (ADR-293): the paid plans whose monthly meters refuse at the cap with PAID_HARD_CAPS on (after the one-time
 * gift). Firm stays soft (Basel's default on Q2: the top plan has nowhere to move); legacy Freelancer has no limits.
 */
export const PAID_HARD_CAP_PLANS: ReadonlySet<string> = new Set<AnyPlanName>(['solo', 'business']);

/**
 * MUT-731: the plans whose business count is enforced by making the businesses past the cap read-only (billing/
 * business-cap.ts). Starter only; MUT-704 adds the paid plans.
 */
export const ENFORCED_BUSINESS_CAPS: ReadonlySet<string> = new Set<AnyPlanName>([FREE_PLAN]);

/** MUT-734 (ADR-291): with PAID_BUSINESS_CAPS on, the paid plans' business counts are enforced too (legacy Freelancer never). */
const ENFORCED_WITH_PAID_CAPS: ReadonlySet<string> = new Set<AnyPlanName>([FREE_PLAN, 'solo', 'business', 'firm', 'accountant']);

export function enforcedBusinessCapsOf(paidBusinessCaps: boolean): ReadonlySet<string> {
  return paidBusinessCaps ? ENFORCED_WITH_PAID_CAPS : ENFORCED_BUSINESS_CAPS;
}

/**
 * MUT-702 Part B (ADR-288): each plan's list prices by lookup key, `{plan}_list_{monthly|yearly}_{ils|usd}`. The amounts
 * live in the payment provider's catalog, written only by the catalog script (scripts/stripe-plans.ts).
 */
export type ListInterval = 'month' | 'year';
export type ListCurrency = 'ILS' | 'USD';

export function listLookupKey(plan: PlanName, interval: ListInterval, currency: ListCurrency): string {
  return `${plan}_list_${interval === 'month' ? 'monthly' : 'yearly'}_${currency.toLowerCase()}`;
}

/** MUT-929: the interval every price we sell names in its lookup key (list, founder and Accountant alike; `plans.test.ts` holds them to it). */
export function intervalOfLookupKey(lookupKey: string | null): ListInterval | null {
  if (lookupKey?.includes('_monthly_')) return 'month';
  return lookupKey?.includes('_yearly_') ? 'year' : null;
}

/** Every plan's four list keys, cheapest plan first. */
export const ALL_PLAN_LOOKUP_KEYS: readonly string[] = PLAN_NAMES.flatMap((plan) =>
  (['month', 'year'] as const).flatMap((interval) => (['ILS', 'USD'] as const).map((currency) => listLookupKey(plan, interval, currency))),
);

const PLAN_KEY = /^(solo|business|firm)_list_(monthly|yearly)_(ils|usd)$/;

/** The plan a list key sells; null for legacy (`freelancer_*`), Accountant and anything else. */
export function planOfLookupKey(key: string): PlanName | null {
  return (PLAN_KEY.exec(key)?.[1] as PlanName | undefined) ?? null;
}
