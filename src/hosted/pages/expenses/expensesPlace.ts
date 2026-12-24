import type { Currency } from '../../api/client';
import type { ExpenseDocState, ExpensesViewSearch } from '../../data/filters';
import type { MoneyTotalsLine } from '../../components/MoneyTotals';
import { minorToDecimal } from '../../format/currencies';
import { legacyDocumentState } from './expensesViews';

/**
 * MUT-2539 (epic MUT-2445, ADR-763): Expenses of the new navigation: what an address (its own, or an old Bills, Receipts,
 * budget or project link) asks for, and which reads answer it. Pure, so each old link is a unit test.
 */
export interface ExpensesFilters {
  state: ExpenseDocState;
  q?: string | undefined;
  vendorId?: string | undefined;
  categoryId?: string | undefined;
  currency?: Currency | undefined;
  from?: string | undefined;
  to?: string | undefined;
  projectId?: string | undefined;
  customerId?: string | undefined;
}

export function expensesFiltersOf(search: ExpensesViewSearch): ExpensesFilters {
  // A record's drawer link is not a choice of state: the list under it is All.
  const { q, vendorId, categoryId, currency, from, to, projectId, customerId } = search;
  return { state: legacyDocumentState(search.view, search.state), q, vendorId, categoryId, currency, from, to, projectId, customerId };
}

/** The page's own address for a set of filters, whatever link brought the person in. */
export function expensesSearchOf({ state, ...filters }: ExpensesFilters): ExpensesViewSearch {
  return Object.fromEntries(Object.entries({ view: 'documents', state: state === 'all' ? undefined : state, ...filters }).filter(([, v]) => v !== undefined)) as ExpensesViewSearch;
}

export const expensesNarrowed = ({ state: _state, ...rest }: ExpensesFilters): boolean => Object.values(rest).some((v) => v !== undefined); // eslint-disable-line @typescript-eslint/no-unused-vars

/** A bill has no project and no customer, so a list narrowed to one is its expenses; Paid has no open bills. */
export function expensesReads({ state, projectId, customerId }: ExpensesFilters): { bills: boolean; expenses: boolean } {
  const ofProject = projectId !== undefined || customerId !== undefined;
  return { bills: state !== 'paid' && !ofProject, expenses: state !== 'to-pay' };
}

interface Words {
  toPay: string;
  spent: string;
}

/** One line per currency: to pay (open bills), then spent this month. A part with no read behind it is left out. */
export function expensesTotals(payables: readonly { currency: Currency; outstanding: string }[] | null, spent: readonly { currency: Currency; total: string }[], currency: Currency | undefined, words: Words): MoneyTotalsLine[] {
  const currencies = [...new Set([...(payables ?? []), ...spent].map((c) => c.currency))].filter((c) => !currency || c === currency);
  return currencies.map((code) => {
    const zero = minorToDecimal(0, code);
    return {
      currency: code,
      parts: [
        ...(payables ? [{ key: 'to-pay', amount: payables.find((p) => p.currency === code)?.outstanding ?? zero, word: words.toPay }] : []),
        { key: 'spent', amount: spent.find((s) => s.currency === code)?.total ?? zero, word: words.spent },
      ],
    };
  });
}
