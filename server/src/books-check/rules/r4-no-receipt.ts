import { type IsoDate } from '../../dates.js';
import type { SnapExpense } from '../types.js';
import type { DraftFinding } from './draft.js';

/** R4 looks at the last three full months and this one, until the period picker (MUT-1654, D11) lets the person choose. */
export const R4_FULL_MONTHS = 3;

/** The first day of the month `months` before `today`'s. */
export function monthsBack(today: IsoDate, months: number): IsoDate {
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const index = y * 12 + (m - 1) - months;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

/**
 * R4 (plan D4, aligned by MUT-1651 / ADR-497 D2): what Needs receipt lists. There is no rule body here: the snapshot
 * carries `needsReceiptIds`, the ids the store's own Needs receipt query (`expenses.needsReceiptIds`, one function with
 * the page, the counts and the month waive) answered for the window. R4 drops the expenses a receipt may already
 * belong to (any R5 or R2 candidate) and those a bill payment posted: R12 is their one reminder (MUT-1650 D13).
 * One finding per expense; the views group them.
 */
export function r4Findings(expenses: readonly SnapExpense[], needsReceiptIds: ReadonlySet<string>, candidateIds: ReadonlySet<string>): DraftFinding[] {
  return expenses
    .filter((e) => needsReceiptIds.has(e.id) && !e.billPosted && !candidateIds.has(e.id))
    .map((e) => ({
      rule: 'R4',
      confidence: 'SUGGESTED',
      subjectKey: `R4:e:${e.id}`,
      subjectOn: e.occurredOn,
      refs: { receiptIds: [], expenseIds: [e.id], candidates: [] },
      action: 'ADD_RECEIPT',
      actionArgs: { expenseId: e.id },
    }));
}
