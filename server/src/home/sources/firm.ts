import { mayApprove } from '../../expenses/approval.js';
import type { HomeContext } from '../context.js';
import { monthNotClosed } from '../rules.js';
import type { HomeCandidate } from '../types.js';

/**
 * MUT-2414 (epic MUT-2343): the two groups only the people who decide and close see, the portal's Home rules
 * (`useWaiting.ts`): an owner or a bookkeeper. Never an amount.
 */

/** The portal's To approve queue is one page this long, and its length is the count. */
export const APPROVAL_QUEUE_LIMIT = 100;

export async function approvalCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!mayApprove(ctx.role)) return [];
  const { items } = await ctx.store.expenses.list(ctx.organization.id, { approval: 'PENDING' }, { limit: APPROVAL_QUEUE_LIMIT, cursor: null });
  if (items.length === 0) return [];
  return [{ id: 'expenses_to_approve', type: 'expenses_to_approve', urgency: 'open', count: items.length, target: { route: 'approvals', params: {} } }];
}

export async function monthNotClosedCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!mayApprove(ctx.role)) return [];
  const month = monthNotClosed(ctx.organization.closedThroughMonth, ctx.today);
  if (!month) return [];
  return [{ id: `month_not_closed:${month}`, type: 'month_not_closed', urgency: 'open', subject: { kind: 'period', id: month }, target: { route: 'month_close', params: { month } } }];
}
