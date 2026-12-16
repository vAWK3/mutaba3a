import { DEFAULT_BOOKS_CHECK_WINDOW, filterByWindow } from '../../books-check/window.js';
import { addDays } from '../../dates.js';
import type { HomeContext } from '../context.js';
import { DUE_SOON_DAYS } from '../rules.js';
import type { HomeCandidate } from '../types.js';

/** At most this many bills or cheques are read for Home: it shows three of a type and counts the rest. */
const READ = 50;

/** MUT-2043 (ADR-630): open bills due within DUE_SOON_DAYS or already late, one card each (bills exist on every business profile, MUT-1423). */
export async function billCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  const { items } = await ctx.store.bills.list(ctx.organization.id, { status: 'OPEN', dueOnOrBefore: addDays(ctx.today, DUE_SOON_DAYS) }, { limit: READ, cursor: null });
  return items
    .filter((b) => b.status === 'OPEN')
    .map((b) => ({
      id: `bill_due:${b.id}`,
      type: 'bill_due' as const,
      urgency: b.dueDate < ctx.today ? ('overdue' as const) : ('due' as const),
      dueOn: b.dueDate,
      subject: { kind: 'bill' as const, id: b.id, name: b.vendor, ...(b.reference ? { number: b.reference } : {}) },
      target: { route: 'bill' as const, params: { billId: b.id } },
    }));
}

/**
 * MUT-2043: cheques still to clear (cheques/states.ts `isToClear`) whose day is within DUE_SOON_DAYS or past, one card
 * each: `cheque_to_clear` for one issued to a supplier, `cheque_received_to_clear` for one received from a customer
 * and still in hand or deposited (Basel, /epic-builder 2026-12-16). Never an amount. CHEQUES only.
 */
export async function chequeCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!ctx.flags.cheques) return [];
  const { items } = await ctx.store.cheques.list(ctx.organization.id, { toClear: true, maturityBefore: addDays(ctx.today, DUE_SOON_DAYS) }, { limit: READ, cursor: null });
  return items.map((c) => {
    const type = c.direction === 'RECEIVED' ? ('cheque_received_to_clear' as const) : ('cheque_to_clear' as const);
    return {
      id: `${type}:${c.id}`,
      type,
      urgency: c.maturityOn < ctx.today ? ('overdue' as const) : ('due' as const),
      dueOn: c.maturityOn,
      subject: { kind: 'cheque' as const, id: c.id, direction: c.direction === 'RECEIVED' ? ('received' as const) : ('issued' as const), ...(c.counterparty?.name ? { name: c.counterparty.name } : {}), number: c.number },
      target: { route: 'cheque' as const, params: { chequeId: c.id } },
    };
  });
}

/**
 * MUT-2043: the latest Books check's findings in Home's window (M3, the portal Home's count, filtered by each
 * finding's own day as GET /v1/books-check/latest does). BOOKS_CHECK only.
 */
export async function booksCheckCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!ctx.flags.booksCheck) return [];
  const latest = await ctx.store.booksCheck.latest(ctx.organization.id);
  const count = latest ? filterByWindow(latest.findings, ctx.today, DEFAULT_BOOKS_CHECK_WINDOW).length : 0;
  if (count === 0) return [];
  return [{ id: 'books_check', type: 'books_check', urgency: 'open', count, target: { route: 'books_check', params: {} } }];
}
