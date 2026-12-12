import type { ChequeAction, ChequeRow, Currency } from '../../api/client';
import { minorToDecimal } from '../../format/currencies';
import { parseIncomeAmount } from '../incomeForm';

/**
 * MUT-1415 (epic MUT-1401, ADR-493; cheques.md C2, ux.md §13): the "To clear" list's rules, pure and shared by both
 * directions (cheques received here, cheques paid with in MUT-1424). The server sorts by maturity date; this groups
 * the rows (due today or past, then later) and says what each row may do next. "Cleared?" is asked only once the due
 * date has come and is never taken for the person.
 */

export type ToClearGroupKey = 'due' | 'later';
export interface ToClearGroup {
  key: ToClearGroupKey;
  rows: ChequeRow[];
}

/** Due today or earlier first, then later; each group keeps the server's order (by due date). */
export function groupToClear(rows: readonly ChequeRow[], today: string): ToClearGroup[] {
  const due = rows.filter((r) => r.maturityOn <= today);
  const later = rows.filter((r) => r.maturityOn > today);
  return [...(due.length > 0 ? [{ key: 'due' as const, rows: due }] : []), ...(later.length > 0 ? [{ key: 'later' as const, rows: later }] : [])];
}

/** What is still to clear, per currency (a quiet line under the list: money is never summed across currencies, ADR-004). */
export function sumsByCurrency(rows: readonly ChequeRow[]): { currency: Currency; amount: string }[] {
  const minor = new Map<Currency, number>();
  for (const row of rows) {
    const parsed = parseIncomeAmount(row.amount, row.currency);
    if (parsed.kind === 'ok') minor.set(row.currency, (minor.get(row.currency) ?? 0) + parsed.minor);
  }
  return [...minor].map(([currency, total]) => ({ currency, amount: minorToDecimal(total, currency) }));
}

export type RowActionKey = 'deposit' | 'clear' | 'clearAsk' | 'bounce' | 'return';
export interface RowAction {
  key: RowActionKey;
  action: Extract<ChequeAction, 'deposit' | 'clear' | 'bounce' | 'return'>;
}

/**
 * The next steps of one row. Received: Deposited (while in hand), then "Cleared?" only after the due date, and Bounced
 * any time. Issued: Cleared (Cleared? after the due date) and Returned.
 */
export function rowActions(row: Pick<ChequeRow, 'direction' | 'state' | 'maturityOn'>, today: string): RowAction[] {
  const pastDue = row.maturityOn <= today;
  if (row.direction === 'RECEIVED') {
    if (row.state === 'IN_HAND') return [{ key: 'deposit', action: 'deposit' }, { key: 'bounce', action: 'bounce' }];
    if (row.state === 'DEPOSITED') return [...(pastDue ? [{ key: 'clearAsk' as const, action: 'clear' as const }] : []), { key: 'bounce', action: 'bounce' }];
    return [];
  }
  if (row.state === 'ISSUED') return [{ key: pastDue ? 'clearAsk' : 'clear', action: 'clear' }, { key: 'return', action: 'return' }];
  return [];
}

/** How a row's due date stands today: past due, due today, or neither (nothing is shown for a later one). */
export const dueStanding = (row: Pick<ChequeRow, 'maturityOn'>, today: string): 'past' | 'today' | 'later' => (row.maturityOn < today ? 'past' : row.maturityOn === today ? 'today' : 'later');

/** The last four digits of the account: the whole number is customer data and never shown on a list. */
export const accountTail = (account: string): string => account.replace(/\D/g, '').slice(-4);

/** The action's undo (MUT-1825: every action has one; a bounce or a return only the same day, the server says). */
export const undoOf = (action: RowAction['action']): ChequeAction =>
  action === 'bounce' ? 'undo-bounce' : action === 'return' ? 'undo-return' : action === 'deposit' ? 'undo-deposit' : 'undo-clear';
