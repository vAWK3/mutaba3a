import type { IsoDate } from '../../dates.js';
import type { SnapExpense } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R10 (MUT-1422, epic MUT-1402): an expense on a business profile with no answer to "How was it paid?" (`paidWith` null:
 * the person chose Later, or skipped it), entered on or after `since`, so rows from before MUT-1420 shipped never flood the
 * report. Not one a bill payment posted (it reads its payment's method). `since` null = the rule is off (the release sets
 * BOOKS_CHECK_PAID_WITH_SINCE). One SUGGESTED finding per expense; its fix is the same "How was it paid?" choice, and "Not
 * paid yet" there makes it a bill (`POST /v1/expenses/{id}/make-bill`, MUT-1468): nothing to apply here.
 */
export function r10Findings(expenses: readonly SnapExpense[], business: boolean, since: IsoDate | null): DraftFinding[] {
  if (!business || since === null) return [];
  return expenses
    .filter((e) => e.paidWith === null && !e.billPosted && e.createdAt.slice(0, 10) >= since)
    .map((e) => ({
      rule: 'R10',
      confidence: 'SUGGESTED',
      subjectKey: `R10:e:${e.id}`,
      subjectOn: e.occurredOn,
      refs: { receiptIds: [], expenseIds: [e.id], candidates: [] },
      action: 'ANSWER_PAID_WITH',
      actionArgs: { expenseId: e.id },
    }));
}
