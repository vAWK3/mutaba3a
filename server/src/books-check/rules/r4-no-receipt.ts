import { type IsoDate } from '../../dates.js';
import type { SnapExpense } from '../types.js';
import type { DraftFinding } from './draft.js';

/** R4 looks at the last three full months and this one. */
export const R4_FULL_MONTHS = 3;

/** The first day of the month `months` before `today`'s. */
export function monthsBack(today: IsoDate, months: number): IsoDate {
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const index = y * 12 + (m - 1) - months;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

/**
 * R4 (plan D4): an expense with no receipt, on a business profile, from the last three full months and this one. Not
 * one a bill payment posted, not one marked "No receipt" (MUT-1135), and not one a receipt may already belong to (any
 * R5 or R2 candidate). One finding per expense; the views group them.
 */
export function r4Findings(expenses: readonly SnapExpense[], today: IsoDate, candidateIds: ReadonlySet<string>): DraftFinding[] {
  const from = monthsBack(today, R4_FULL_MONTHS);
  return expenses
    .filter((e) => e.receiptIds.length === 0 && !e.billPosted && !e.receiptWaived && e.occurredOn >= from && e.occurredOn <= today && !candidateIds.has(e.id))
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
