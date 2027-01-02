import type { BillingOverview, Me } from '../api/client';
import { billingViewOf, isSellable, type BillingProfile } from './billingView';
import { changeTargetsOf } from './planChangeQueries';

/**
 * MUT-2607: what the person can do about their plan here, the one rule behind every way into a plan screen. Pure.
 *
 *   change     a live subscription the server offers a move on: Billing's Change plan
 *   subscribe  Billing offers Subscribe and it can open
 *   included   the plan costs them nothing and they have none to pick (an operator grant with no end, or Malafat)
 *   none       nothing to pick now (past due, paused, a change scheduled, a running pilot): Billing's status says which
 */
export type PlanMove = 'change' | 'subscribe' | 'included' | 'none';

/** Review D4: a payment covers the profiles the person created (the server's list), not every profile they co-own. */
export function billingProfilesOf(billing: Pick<BillingOverview, 'coveredProfileIds'>, me: Pick<Me, 'profiles'>): BillingProfile[] {
  const covered = new Set(billing.coveredProfileIds);
  return me.profiles.map((p) => ({ id: p.id, name: p.name, names: p.names, owned: covered.has(p.id), billing: p.billing }));
}

export function planMoveOf(billing: BillingOverview, me: Pick<Me, 'profiles'>, now: Date): PlanMove {
  if (changeTargetsOf(billing).length > 0) return 'change';
  const { panel, action, openSoon } = billingViewOf(billing, billingProfilesOf(billing, me), now);
  if (panel.kind === 'coveredByMalafat' || (panel.kind === 'coveredByGrant' && panel.until === null)) return 'included';
  // Starter has no panel action: its Subscribe is the drawer's See plans.
  const starter = panel.kind === 'starter' || (panel.kind === 'pilotEnded' && panel.onStarter);
  return (action === 'subscribe' && !openSoon) || (starter && isSellable(billing)) ? 'subscribe' : 'none';
}
