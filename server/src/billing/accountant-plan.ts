import { bestSubscription, coveringState, grantIsLive, NEVER_PAID_STATUSES, pausedNow, periodOver, type GrantFact, type SubscriptionFact } from './entitlement.js';

/**
 * MUT-565 (ADR-251): the Accountant plan, a person's plan (a Stripe subscription on a product tagged `tier: accountant`,
 * or an operator grant on the person). Pure: the routes gather the facts (one `billing.factsFor`), this decides. Same
 * rule order as a profile's: a live grant, then a covering subscription (period + 7 days, not paused), then a once-paid
 * one (LAPSED).
 *
 * MUT-1724 (ADR-512 §13.2–13.3, retires ADR-251 d3/d4): client books are never capped. ACCOUNTANT_PLAN, the free
 * three and the paid ceiling are gone: `clientCapOf` is null for everyone and every client book is readable. The plan
 * is subscribed at 0 and covers the subscriber's own Business profiles (entitlement.ts); MUT-747 sets its price.
 */

export type AccountantPlanState = 'NONE' | 'ACTIVE' | 'GRACE' | 'LAPSED';
export type AccountantPlanSource = 'OPERATOR' | 'STRIPE';

export interface AccountantPlan {
  state: AccountantPlanState;
  source: AccountantPlanSource | null;
  /** A grant's expiry or the paid period's end; null with no end known (or nothing). */
  until: Date | null;
  /** The subscription ends at its period end (Customer Portal cancel). False for a grant. */
  cancelAtPeriodEnd: boolean;
}

/**
 * MUT-1724: no reader limits anything by it any more (the ACCOUNTANT_PLAN env is retired); still threaded through the
 * routes until the plumbing is removed (tech debt MUT-1742). `freeClients` stays on the wire (`clientBooks.freeLimit`,
 * required since 1.108.0-mut565) so phones in the field keep parsing.
 * @deprecated MUT-1724
 */
export interface AccountantPlanConfig {
  on: boolean;
  freeClients: number;
  maxClients: number;
}

export const ACCOUNTANT_FREE_CLIENTS_DEFAULT = 3;
export const ACCOUNTANT_PLAN_MAX_CLIENTS_DEFAULT = 100;
/** @deprecated MUT-1724: the only config there is now. */
export const ACCOUNTANT_PLAN_OFF: AccountantPlanConfig = { on: false, freeClients: ACCOUNTANT_FREE_CLIENTS_DEFAULT, maxClients: ACCOUNTANT_PLAN_MAX_CLIENTS_DEFAULT };

export interface AccountantPlanFacts {
  subscriptions: readonly (SubscriptionFact & { cancelAtPeriodEnd?: boolean })[];
  grants: readonly GrantFact[];
}

const NO_PLAN: AccountantPlan = { state: 'NONE', source: null, until: null, cancelAtPeriodEnd: false };

export function resolveAccountantPlan(userId: string, facts: AccountantPlanFacts, now: Date): AccountantPlan {
  const grants = facts.grants.filter((g) => g.tier === 'ACCOUNTANT' && g.organizationId === null && g.userId === userId && grantIsLive(g, now));
  if (grants.length > 0) {
    const lasts = (g: GrantFact) => g.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const best = [...grants].sort((a, b) => lasts(b) - lasts(a))[0]!;
    return { state: 'ACTIVE', source: 'OPERATOR', until: best.expiresAt, cancelAtPeriodEnd: false };
  }
  const subscriptions = accountantPlanSubscriptions(facts.subscriptions).filter((s) => s.userId === userId);
  const covering = bestSubscription(subscriptions.filter((s) => coveringState(s) !== undefined && !periodOver(s, now) && !pausedNow(s, now)));
  if (covering) return { state: coveringState(covering)!, source: 'STRIPE', until: covering.currentPeriodEnd, cancelAtPeriodEnd: covering.cancelAtPeriodEnd ?? false };
  if (subscriptions.some((s) => !NEVER_PAID_STATUSES.has(s.status))) return { state: 'LAPSED', source: 'STRIPE', until: null, cancelAtPeriodEnd: false };
  return NO_PLAN;
}

/** The ACCOUNTANT subscriptions of a list (the complement of `profilePlanSubscriptions`). */
export function accountantPlanSubscriptions<T extends { tier?: string | null }>(subscriptions: readonly T[]): T[] {
  return subscriptions.filter((s) => s.tier === 'ACCOUNTANT');
}

/** The plan pays now: ACTIVE, or GRACE while Stripe retries a failed card. */
export function planCovers(plan: Pick<AccountantPlan, 'state'>): boolean {
  return plan.state === 'ACTIVE' || plan.state === 'GRACE';
}

/**
 * MUT-1724: how many client books the person may hold: no cap, whatever the plan or the (retired) config, so
 * `/v1/me.clientBooks.cap` is null and every accept and read goes through.
 */
export const clientCapOf: (plan?: Pick<AccountantPlan, 'state'>, config?: AccountantPlanConfig) => null = () => null;

/**
 * The ACTIVE grants the person may read: the `cap` oldest by accept, ties by id. MUT-1724: the cap is always null, so
 * every one; kept until the plumbing goes (MUT-1742).
 */
export function readableClientIds<G extends { id: string; acceptedAt: Date | null }>(activeGrants: readonly G[], cap: number | null): Set<string> {
  const ordered = [...activeGrants].sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return new Set((cap === null ? ordered : ordered.slice(0, cap)).map((g) => g.id));
}

/** The wire shape of a plan (ISO timestamps). */
export function serializeAccountantPlan(plan: AccountantPlan) {
  return { state: plan.state, source: plan.source, until: plan.until?.toISOString() ?? null, cancelAtPeriodEnd: plan.cancelAtPeriodEnd };
}

/** `/v1/me.clientBooks`: ACTIVE grants, all readable (MUT-1724: no cap), and the plan. No price. */
export function clientBooksSummaryOf(activeCount: number, plan: AccountantPlan, config: AccountantPlanConfig = ACCOUNTANT_PLAN_OFF) {
  return { count: activeCount, freeLimit: config.freeClients, cap: clientCapOf(plan, config), readable: activeCount, plan: serializeAccountantPlan(plan) };
}
