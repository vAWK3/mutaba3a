import type { ExpenseView } from '../../data/filters';

/**
 * MUT-1418 (ADR-486): Expenses is one page and its views are `?view=`: To review · Bills · Receipts · Needs receipt.
 * Bills only where the profile reads bills (MUT-309, MUT-1448 widens it), To review where the receipts library answers,
 * Needs receipt where statements are on and something needs one. Pure, so the order and the default are unit tests.
 */
export interface ExpenseViewFacts {
  library: boolean;
  toReview: number;
  bills: boolean;
  needs: number | null;
  /** MUT-1487: Needs receipt's count per currency ("3 ₪ · 1 $"); the plain count when absent. */
  needsText?: string;
  /** MUT-1424: the cheques the business paid with that are still to clear; null where CHEQUES is off. The chip hides at 0. */
  toClear?: number | null;
}

export interface ExpenseViewChip {
  value: ExpenseView;
  count?: number | string;
}

export function expenseViewChips(facts: ExpenseViewFacts, active?: ExpenseView | null): ExpenseViewChip[] {
  const toClear = facts.toClear ?? null;
  return [
    ...(facts.library ? [{ value: 'review' as const, ...(facts.toReview > 0 ? { count: facts.toReview } : {}) }] : []),
    ...(facts.bills ? [{ value: 'bills' as const }] : []),
    { value: 'receipts' as const },
    ...(facts.needs !== null && facts.needs > 0 ? [{ value: 'needs' as const, count: facts.needsText || facts.needs }] : []),
    // Hidden at 0; it stays while it is the open view, so the last cheque leaving shows "Nothing to clear." rather than a vanished page.
    ...(toClear !== null && (toClear > 0 || active === 'clear') ? [{ value: 'clear' as const, ...(toClear > 0 ? { count: toClear } : {}) }] : []),
  ];
}

/** The view a bare `/expenses` opens: To review while receipts wait, else Receipts. A view the profile lacks falls back the same way. */
export function expenseViewShown(requested: ExpenseView | undefined, facts: ExpenseViewFacts): ExpenseView {
  const offered = expenseViewChips(facts, requested).map((c) => c.value);
  if (requested && offered.includes(requested)) return requested;
  return facts.library && facts.toReview > 0 && !requested ? 'review' : 'receipts';
}

/** Old Expenses addresses and the view each one is now (ADR-192 E1). */
export const LEGACY_EXPENSE_PATHS: Record<string, { view: ExpenseView; layout?: 'grid' }> = {
  'expenses/receipts': { view: 'review' },
  'expenses/bills': { view: 'bills' },
  'expenses/needs-receipt': { view: 'needs' },
};
