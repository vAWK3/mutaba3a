import { describe, expect, it } from 'vitest';
import { expenseViewChips, expenseViewShown, legacyDocumentState, type ExpenseViewFacts } from '../expensesViews';
import { parseExpensesViewPage } from '../../../data/filters';

const base: ExpenseViewFacts = { library: true, toReview: 0, bills: false, needs: null };

/** MUT-1418: Expenses' views, To review · Bills · Receipts · Needs receipt. */
describe('expenseViewChips', () => {
  it('is To review · Receipts where the library answers and nothing else is on', () => {
    expect(expenseViewChips(base).map((c) => c.value)).toEqual(['review', 'receipts']);
  });
  it('carries the counts, and adds Bills and Needs receipt where they apply', () => {
    expect(expenseViewChips({ library: true, toReview: 4, bills: true, needs: 2 })).toEqual([
      { value: 'review', count: 4 },
      { value: 'bills' },
      { value: 'receipts' },
      { value: 'needs', count: 2 },
    ]);
  });
  it('shows Needs receipt as one plain count, never per currency (MUT-2150)', () => {
    expect(expenseViewChips({ ...base, needs: 72 }).at(-1)).toEqual({ value: 'needs', count: 72 });
  });
  it('has no To review without the library, and no Needs receipt while nothing needs one', () => {
    expect(expenseViewChips({ ...base, library: false, needs: 0 }).map((c) => c.value)).toEqual(['receipts']);
  });
});

describe('To clear (MUT-1424)', () => {
  it('has no chip while CHEQUES is off or nothing is to clear', () => {
    expect(expenseViewChips({ ...base, toClear: null }).map((c) => c.value)).not.toContain('clear');
    expect(expenseViewChips({ ...base, toClear: 0 }).map((c) => c.value)).not.toContain('clear');
  });
  it('comes last with its count, and stays while it is the open view at 0', () => {
    expect(expenseViewChips({ ...base, needs: 2, toClear: 3 }).at(-1)).toEqual({ value: 'clear', count: 3 });
    expect(expenseViewChips({ ...base, toClear: 0 }, 'clear').at(-1)).toEqual({ value: 'clear' });
    expect(expenseViewShown('clear', { ...base, toClear: 0 })).toBe('clear');
    expect(expenseViewShown('clear', { ...base, toClear: null })).toBe('receipts');
  });
});

describe('expenseViewShown', () => {
  it('opens To review while receipts wait, else Receipts', () => {
    expect(expenseViewShown(undefined, { ...base, toReview: 3 })).toBe('review');
    expect(expenseViewShown(undefined, base)).toBe('receipts');
  });
  it('keeps a view the profile has and falls back from one it lacks', () => {
    expect(expenseViewShown('receipts', { ...base, toReview: 3 })).toBe('receipts');
    expect(expenseViewShown('bills', base)).toBe('receipts');
    expect(expenseViewShown('needs', { ...base, needs: 2 })).toBe('needs');
  });
});

describe('parseExpensesViewPage', () => {
  it('keeps each view its own search', () => {
    expect(parseExpensesViewPage({ view: 'bills', status: 'all' })).toMatchObject({ view: 'bills' });
    expect(parseExpensesViewPage({ view: 'review', status: 'filed' })).toEqual({ view: 'review', status: 'filed' });
    expect(parseExpensesViewPage({ view: 'receipts', layout: 'grid', status: 'all' })).toEqual({ view: 'receipts', layout: 'grid', status: 'all' });
    expect(parseExpensesViewPage({ newExpense: '1' })).toMatchObject({ newExpense: true });
    expect(parseExpensesViewPage({ view: 'nonsense' })).toEqual({});
  });
});

/** MUT-2070 (layout C): a business profile with business_terms opens on Documents. */
describe('Documents (MUT-2070)', () => {
  const BILL = 'e1111111-1111-4111-8111-111111111111';
  const c: ExpenseViewFacts = { library: true, toReview: 2, bills: true, needs: 3, documents: true };
  it('replaces Bills and Receipts: To review · Documents · Needs receipt', () => {
    expect(expenseViewChips(c).map((x) => x.value)).toEqual(['review', 'documents', 'needs']);
  });
  it('is the view a bare /expenses opens, even while receipts wait', () => {
    expect(expenseViewShown(undefined, c)).toBe('documents');
  });
  it('keeps To review and Needs receipt, and opens old Bills and Receipts links on Documents', () => {
    expect(expenseViewShown('review', c)).toBe('review');
    expect(expenseViewShown('needs', c)).toBe('needs');
    expect(expenseViewShown('bills', c)).toBe('documents');
    expect(expenseViewShown('receipts', c)).toBe('documents');
  });
  it('is unchanged without the flag: a personal profile and a flag-off business profile', () => {
    const off = { ...c, documents: false };
    expect(expenseViewChips(off).map((x) => x.value)).toEqual(['review', 'bills', 'receipts', 'needs']);
    expect(expenseViewShown(undefined, off)).toBe('review');
    expect(expenseViewShown('documents', off)).toBe('receipts');
  });
  it('maps an old link to its segment, an explicit state winning', () => {
    expect(legacyDocumentState('bills', undefined)).toBe('to-pay');
    expect(legacyDocumentState('receipts', undefined)).toBe('paid');
    expect(legacyDocumentState(undefined, undefined)).toBe('all');
    expect(legacyDocumentState('bills', 'all')).toBe('all');
  });
  it('reads ?state= and keeps the bill drawer\'s keys on Documents', () => {
    expect(parseExpensesViewPage({ view: 'documents', state: 'to-pay', bill: BILL })).toEqual({ view: 'documents', state: 'to-pay', bill: BILL });
    expect(parseExpensesViewPage({ state: 'paid', expense: BILL })).toEqual({ state: 'paid', expense: BILL });
    expect(parseExpensesViewPage({ view: 'documents', state: 'nope' })).toEqual({ view: 'documents' });
  });
});

describe('legacy receipts addresses (MUT-2150)', () => {
  it('sends /expenses/receipts to the grid and keeps layout on Documents', async () => {
    const { LEGACY_EXPENSE_PATHS } = await import('../expensesViews');
    expect(LEGACY_EXPENSE_PATHS['expenses/receipts']).toEqual({ view: 'receipts', layout: 'grid' });
    expect(parseExpensesViewPage({ view: 'documents', layout: 'grid' })).toMatchObject({ view: 'documents', layout: 'grid' });
    expect(parseExpensesViewPage({ view: 'receipts', layout: 'grid' })).toMatchObject({ view: 'receipts', layout: 'grid' });
  });
});
