import { addMonths, endOfMonth, type IsoDate, type IsoMonth } from '../dates.js';
import { COUNTED } from '../expenses/approval.js';
import { listAll } from '../repositories/list-all.js';
import type { ExpenseCursor, ExpenseRecord, LedgerStore } from '../repositories/ports.js';
import { effectiveEndMonth, termsFor, termsTimeline } from '../retainers/terms.js';
import { spendCreditsBetween, withSpendCredits } from '../summaries/spend-credits.js';
import type { AgreedIncome, DatedReceived, DatedSpent } from './suggest.js';

/**
 * MUT-1517: what was spent and received between two days, from the same reads as the expense summary and Reports: approved
 * expenses (a bill posts one per payment, so it counts once), supplier credits off spend on their date, POSTED payments
 * received, and refunds off income on theirs. Never Owed.
 */
export async function readMoney(store: LedgerStore, organizationId: string, from: IsoDate, to: IsoDate): Promise<{ spent: DatedSpent[]; received: DatedReceived[] }> {
  const [expenses, credits, payments, refunds] = await Promise.all([
    listAll<ExpenseRecord, ExpenseCursor>((cursor) => store.expenses.list(organizationId, { from, to, ...COUNTED }, { limit: 200, cursor })),
    spendCreditsBetween(store, organizationId, from, to),
    listAll((cursor) => store.payments.list(organizationId, { status: 'POSTED', receivedAfter: from, receivedBefore: to }, { limit: 200, cursor })),
    store.refunds.list(organizationId, { from, to }),
  ]);
  return {
    spent: withSpendCredits(expenses, credits).map((r) => ({ ...('credit' in r ? {} : { id: r.id }), currency: r.currency, amountMinor: r.amountMinor, occurredOn: r.occurredOn, categoryId: r.categoryId, projectId: r.projectId, vendorId: r.vendorId, credit: 'credit' in r })),
    received: [
      ...payments.map((p) => ({ id: p.id, currency: p.currency, amountMinor: p.amountMinor, receivedOn: p.receivedOn, customerId: p.customerId, projectId: p.projectId })),
      ...refunds.map((r) => ({ currency: r.currency, amountMinor: -r.amountMinor, receivedOn: r.refundedOn, customerId: r.customerId, projectId: null, refund: true })),
    ],
  };
}

export const monthRange = (month: IsoMonth): { from: IsoDate; to: IsoDate } => ({ from: `${month}-01`, to: endOfMonth(`${month}-01`) });

/** MUT-1516: what live retainers charge each customer in the budget's months, gross, per currency. */
export async function readAgreedIncome(store: LedgerStore, organizationId: string, months: readonly IsoMonth[]): Promise<AgreedIncome[]> {
  const agreements = await listAll((cursor) => store.agreements.list(organizationId, {}, { limit: 200, cursor }));
  const byCustomer = new Map<string, { customerId: string; currency: string; amounts: Record<IsoMonth, bigint> }>();
  for (const a of agreements.filter((x) => x.type === 'RECURRING' && x.status === 'ACTIVE' && x.startMonth !== null)) {
    const timeline = termsTimeline(a, await store.agreements.listVersions(organizationId, a.id));
    const end = effectiveEndMonth(timeline);
    const key = `${a.customerId}|${a.currency}`;
    const entry = byCustomer.get(key) ?? { customerId: a.customerId, currency: a.currency, amounts: {} };
    for (const month of months) {
      if (month < a.startMonth! || (end !== null && month > end) || (a.cancelEffectiveMonth !== null && month > a.cancelEffectiveMonth) || !chargedIn(a.startMonth!, a.intervalMonths, month)) continue;
      entry.amounts[month] = (entry.amounts[month] ?? 0n) + termsFor(timeline, month).grossMinor;
    }
    byCustomer.set(key, entry);
  }
  return [...byCustomer.values()];
}

function chargedIn(start: IsoMonth, interval: number, month: IsoMonth): boolean {
  const months = (Number(month.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(month.slice(5, 7)) - Number(start.slice(5, 7));
  return months % interval === 0;
}

/** The first day suggestions read from: `months` full months before this one. */
export const lookbackStart = (currentMonth: IsoMonth, months: number): IsoDate => `${addMonths(currentMonth, -months)}-01`;
