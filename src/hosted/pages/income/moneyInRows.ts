import type { Currency, Payment, Schemas } from '../../api/client';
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

export function moneyRows(payments: readonly Payment[], withdrawals: readonly Schemas['OwnWithdrawal'][], customerName: (id: string) => string | undefined, more: boolean): MoneyRow[] {
  const paid: MoneyRow[] = payments.map((p) => ({
    id: p.id,
    source: 'payment',
    date: p.receivedOn,
    kind: p.moneyKind ?? null,
    from: p.payer ?? (p.customerId ? (customerName(p.customerId) ?? null) : null),
    amount: p.amount,
    currency: p.currency,
    onStatement: p.onStatement === true || p.captureSource === 'statement',
  }));
  // While older payments are still to load, an older withdrawal waits with them.
  const oldest = more ? paid.reduce<string | null>((at, row) => (at === null || row.date < at ? row.date : at), null) : null;
  const own: MoneyRow[] = withdrawals
    .filter((w) => oldest === null || w.occurredOn >= oldest)
    .map((w) => ({ id: w.id, source: 'withdrawal', date: w.occurredOn, kind: 'FROM_BUSINESS', from: w.business.name, amount: w.amount, currency: w.currency, onStatement: false }));
  return [...paid, ...own].sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
}

export type KindFilter = 'all' | 'none' | MoneyKind;

export const rowsOfKind = (rows: readonly MoneyRow[], filter: KindFilter): MoneyRow[] => rows.filter((r) => filter === 'all' || (filter === 'none' ? r.kind === null : r.kind === filter));
