import { describe, expect, it } from 'vitest';
import { expenseViewChips, expenseViewShown, type ExpenseViewFacts } from '../expensesViews';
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
  it('shows Needs receipt\'s count per currency when the facts carry it (MUT-1487)', () => {
    expect(expenseViewChips({ ...base, needs: 4, needsText: '3 ₪ · 1 $' }).at(-1)).toEqual({ value: 'needs', count: '3 ₪ · 1 $' });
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
