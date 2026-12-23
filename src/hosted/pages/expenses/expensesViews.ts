import type { ExpenseDocState, ExpenseView } from '../../data/filters';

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
  /** MUT-1424: the cheques the business paid with that are still to clear; null where CHEQUES is off. The chip hides at 0. */
  toClear?: number | null;
  /** MUT-2070 (layout C): a business profile with `business_terms` that reads bills. Documents then replaces Bills and Receipts. */
  documents?: boolean;
  /** MUT-1519 (ADR-743, G1): the profile has an approved budget for this month, so spending by category has something to be read against. */
  budget?: boolean;
}

export interface ExpenseViewChip {
  value: ExpenseView;
  count?: number | string;
}

export function expenseViewChips(facts: ExpenseViewFacts, active?: ExpenseView | null): ExpenseViewChip[] {
  const toClear = facts.toClear ?? null;
  if (facts.documents) {
    return [
      ...(facts.library ? [{ value: 'review' as const, ...(facts.toReview > 0 ? { count: facts.toReview } : {}) }] : []),
      { value: 'documents' as const },
      ...(facts.budget ? [{ value: 'categories' as const }] : []),
      ...(facts.needs !== null && facts.needs > 0 ? [{ value: 'needs' as const, count: facts.needs }] : []),
      ...(toClear !== null && (toClear > 0 || active === 'clear') ? [{ value: 'clear' as const, ...(toClear > 0 ? { count: toClear } : {}) }] : []),
    ];
  }
  return [
    ...(facts.library ? [{ value: 'review' as const, ...(facts.toReview > 0 ? { count: facts.toReview } : {}) }] : []),
    ...(facts.bills ? [{ value: 'bills' as const }] : []),
    { value: 'receipts' as const },
    ...(facts.budget ? [{ value: 'categories' as const }] : []),
    ...(facts.needs !== null && facts.needs > 0 ? [{ value: 'needs' as const, count: facts.needs }] : []),
    // Hidden at 0; it stays while it is the open view, so the last cheque leaving shows "Nothing to clear." rather than a vanished page.
    ...(toClear !== null && (toClear > 0 || active === 'clear') ? [{ value: 'clear' as const, ...(toClear > 0 ? { count: toClear } : {}) }] : []),
  ];
}

/** The view a bare `/expenses` opens: To review while receipts wait, else Receipts. A view the profile lacks falls back the same way. */
export function expenseViewShown(requested: ExpenseView | undefined, facts: ExpenseViewFacts): ExpenseView {
  // MUT-2070: on layout C a bare /expenses opens Documents, and an old Bills or Receipts link opens it too (`legacyDocumentState`).
  if (facts.documents) {
    const asked = requested === 'bills' || requested === 'receipts' ? 'documents' : requested;
    return asked && expenseViewChips(facts, asked).some((c) => c.value === asked) ? asked : 'documents';
  }
  const offered = expenseViewChips(facts, requested).map((c) => c.value);
  if (requested && offered.includes(requested)) return requested;
  return facts.library && facts.toReview > 0 && !requested ? 'review' : 'receipts';
}

/** Old Expenses addresses and the view each one is now (ADR-192 E1). */
export const LEGACY_EXPENSE_PATHS: Record<string, { view: ExpenseView; layout?: 'grid' }> = {
  'expenses/receipts': { view: 'receipts', layout: 'grid' },
  'expenses/bills': { view: 'bills' },
  'expenses/needs-receipt': { view: 'needs' },
};

/** MUT-2070: the segment an old Bills (`?view=bills`) or Receipts (`?view=receipts`) link opens on Documents. */
export function legacyDocumentState(requested: ExpenseView | undefined, state: ExpenseDocState | undefined): ExpenseDocState {
  if (state) return state;
  return requested === 'bills' ? 'to-pay' : requested === 'receipts' ? 'paid' : 'all';
}
