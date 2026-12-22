import { addDays } from '../../dates.js';
import { todayIn } from '../../dates.js';
import type { ReceivableRecord } from '../../repositories/ports.js';
import type { HomeContext } from '../context.js';
import { REMINDED_HIDDEN_DAYS } from '../rules.js';
import type { HomeCandidate } from '../types.js';
import { customerNames } from './issuing.js';

/** How many open Owed past their due day are read; more than this is a page for Owed, not Home. */
const OVERDUE_READ = 500;

/**
 * MUT-2043 (ADR-630): one card per customer with an Owed past its due day (Owed's own rule: OPEN, due before today in
 * the profile's zone), dated by their oldest. A customer reminded in the last REMINDED_HIDDEN_DAYS days is left out
 * (Basel, 2026-12-16) and comes back on the next day if still unpaid. MUT-2322: an Owed in a currency with an open
 * collection for that customer is left out (its step card is the to-do).
 */
export async function overdueOwedCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  const { store, organization, today } = ctx;
  const page = await store.receivables.list(organization.id, { status: 'OPEN', dueBefore: today }, { limit: OVERDUE_READ, cursor: null });
  const byCustomer = new Map<string, ReceivableRecord[]>();
  for (const r of page.items) {
    if (r.deletedAt || r.dueDate >= today) continue;
    byCustomer.set(r.customerId, [...(byCustomer.get(r.customerId) ?? []), r]);
  }
  // MUT-2322: a customer being chased in a currency has its step card instead (no double to-do).
  const chased = new Set((await ctx.shared.openCollections()).map((q) => `${q.customerId}|${q.currency}`));
  for (const [customerId, list] of byCustomer) {
    const left = list.filter((r) => !chased.has(`${r.customerId}|${r.currency}`));
    if (left.length === 0) byCustomer.delete(customerId);
    else byCustomer.set(customerId, left);
  }
  if (byCustomer.size === 0) return [];
  const ids = [...byCustomer.keys()];
  const [reminded, names] = await Promise.all([store.customerReminders.lastRemindedOf(organization.id, ids), customerNames(ctx, ids)]);
  const hiddenSince = addDays(today, -(REMINDED_HIDDEN_DAYS - 1));
  return ids.flatMap((customerId) => {
    const at = reminded.get(customerId);
    // Reminded today counts as day 1: hidden today and the next two days, back on the fourth (ux.md §9).
    if (at && todayIn(organization.timezone, at) >= hiddenSince) return [];
    const list = byCustomer.get(customerId)!;
    const oldest = [...list].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))[0]!;
    const name = names.get(customerId);
    return [
      {
        id: `overdue_owed:${customerId}`,
        type: 'overdue_owed' as const,
        urgency: 'overdue' as const,
        dueOn: oldest.dueDate,
        subject: { kind: 'customer' as const, id: customerId, ...(name ? { name } : {}), number: oldest.number },
        count: list.length,
        target: { route: 'remind' as const, params: { customerId } },
      },
    ];
  });
}
