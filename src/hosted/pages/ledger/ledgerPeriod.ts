import type { IncomeDrawerSearch } from '../../data/filters';
import { addMonths, monthsBetween, MAX_PERIOD_MONTHS, type Month, type Period } from '../client-books/clientBooksRules';

/** The period the books open on when none was chosen: the last ended VAT period, else the month before this one. */
export function ledgerPeriod(vat: { from: Month; to: Month } | null, current: Month): Period {
  const last = addMonths(current, -1);
  if (vat && vat.to <= last && monthsBetween(vat.from, vat.to) <= MAX_PERIOD_MONTHS) return { preset: 'custom', from: vat.from, to: vat.to };
  return { preset: 'custom', from: last, to: last };
}

/** The drawer a record opens in; null for the kinds that have none here (a plain name, never a dead link). */
export function sourceOpener(type: string, id: string, openExpense: (id: string) => void, openIncome: (drawer: IncomeDrawerSearch) => void): (() => void) | null {
  if (type === 'expense') return () => openExpense(id);
  if (type === 'payment') return () => openIncome({ payment: id });
  if (type === 'receivable') return () => openIncome({ income: id });
  return null;
}
