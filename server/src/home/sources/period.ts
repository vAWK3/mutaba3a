import { addDays } from '../../dates.js';
import type { HomeContext } from '../context.js';
import { DUE_SOON_DAYS, calendarDaysBetween, pickHomePeriod } from '../rules.js';
import type { HomeCandidate, HomeUrgency } from '../types.js';

/**
 * MUT-2043 (ADR-630): the cards the reporting period drives. `vat_period_due` and `accountant_request` are the owners'
 * (the VAT period is theirs, as on period-status); `needs_receipt` is everyone's who may attach a receipt.
 */

/** Overdue past the day, due within DUE_SOON_DAYS of it, else open; open with no day (a yearly period). */
export function urgencyFor(dueOn: string | null, today: string): HomeUrgency {
  if (!dueOn) return 'open';
  const days = calendarDaysBetween(today, dueOn);
  return days < 0 ? 'overdue' : days <= DUE_SOON_DAYS ? 'due' : 'open';
}

/** The period Home shows needs the owner: not yet sent to the accountant or confirmed, and not an accountant's ask. */
export async function vatPeriodCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!ctx.owner) return [];
  const { block } = await ctx.shared.periods();
  const picked = block ? pickHomePeriod(block.previous, block.current, ctx.today) : null;
  if (!picked) return [];
  const { period, closing } = picked;
  if (period.state === 'CLIENT_DONE' || period.state === 'CONFIRMED' || period.state === 'MORE_NEEDED') return [];
  // A period still closing is due on its last day; an ended one on the owner's records day.
  const dueOn = closing ? period.end : period.dueDate;
  return [
    {
      id: `vat_period_due:${period.key}`,
      type: 'vat_period_due',
      urgency: closing ? 'due' : urgencyFor(dueOn, ctx.today),
      ...(dueOn ? { dueOn } : {}),
      subject: { kind: 'period', id: period.key },
      count: period.counts.toFile,
      target: { route: 'vat_period', params: { periodKey: period.key } },
    },
  ];
}

/** The accountant asked for more on a period (MORE_NEEDED): how many items they asked for, and who asked. */
export async function accountantRequestCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!ctx.owner) return [];
  const { block } = await ctx.shared.periods();
  const asked = [block?.previous, block?.current].filter((p): p is NonNullable<typeof p> => !!p && p.state === 'MORE_NEEDED');
  if (asked.length === 0) return [];
  const grants = await ctx.store.accountantGrants.listByOrganization(ctx.organization.id);
  const active = grants.find((g) => g.status === 'ACTIVE' && g.accountantUserId);
  const accountant = active?.accountantUserId ? await ctx.store.users.getById(active.accountantUserId) : null;
  return asked.map((p) => ({
    id: `accountant_request:${p.key}`,
    type: 'accountant_request' as const,
    urgency: 'open' as const,
    subject: { kind: 'period' as const, id: p.key, ...(accountant ? { name: accountant.displayName } : {}) },
    count: p.askedCount,
    target: { route: 'period_request' as const, params: { periodKey: p.key } },
  }));
}

/** Expenses still missing a receipt (MUT-1448's rule): due when the current period closes within DUE_SOON_DAYS. */
export async function needsReceiptCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  const counts = await ctx.store.expenses.needsReceiptCounts(ctx.organization.id);
  const count = counts.reduce((n, c) => n + c.count, 0);
  if (count === 0) return [];
  const { block } = await ctx.shared.periods();
  const end = block?.current?.end ?? null;
  const closing = end !== null && end <= addDays(ctx.today, DUE_SOON_DAYS);
  return [
    {
      id: 'needs_receipt',
      type: 'needs_receipt',
      urgency: closing ? 'due' : 'open',
      ...(closing && end ? { dueOn: end } : {}),
      subject: { kind: 'expense' },
      count,
      target: { route: 'needs_receipt', params: {} },
    },
  ];
}
