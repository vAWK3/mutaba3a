import type { Currency, Entry, Schemas } from '../../api/client';
import type { MoneyKind } from '../../data/moneyIn';

/** MUT-2622: the rows of Money in: what was received, and what the person paid themselves. Pure. */
export interface MoneyRow {
  id: string;
  source: 'payment' | 'withdrawal';
  date: string;
  kind: MoneyKind | null;
  from: string | null;
  amount: string;
  currency: Currency;
  onStatement: boolean;
}

/** MUT-2782: a received payment as `/v1/profile-entries` lists it, newest money date first. */
export type ReceivedEntry = Extract<Entry, { kind: 'received' }>;

export function moneyRows(received: readonly ReceivedEntry[], withdrawals: readonly Schemas['OwnWithdrawal'][], customerName: (id: string) => string | undefined, more: boolean): MoneyRow[] {
  const paid: MoneyRow[] = received
    .filter(({ income }) => income.status !== 'reversed')
    .map(({ income }) => ({
      id: income.id,
      source: 'payment',
      date: income.occurredOn,
      kind: income.moneyKind ?? null,
      from: income.payer ?? (income.customerId ? (customerName(income.customerId) ?? null) : null),
      amount: income.amount,
      currency: income.currency,
      onStatement: income.onStatement === true,
    }));
  // While older payments are still to load, an older withdrawal waits with them.
  const oldest = more ? received.reduce<string | null>((at, { income }) => (at === null || income.occurredOn < at ? income.occurredOn : at), null) : null;
  const own: MoneyRow[] = withdrawals
    .filter((w) => oldest === null || w.occurredOn >= oldest)
    .map((w) => ({ id: w.id, source: 'withdrawal', date: w.occurredOn, kind: 'FROM_BUSINESS', from: w.business.name, amount: w.amount, currency: w.currency, onStatement: false }));
  return [...paid, ...own].sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
}

export type KindFilter = 'all' | 'none' | MoneyKind;

export const rowsOfKind = (rows: readonly MoneyRow[], filter: KindFilter): MoneyRow[] => rows.filter((r) => filter === 'all' || (filter === 'none' ? r.kind === null : r.kind === filter));
