import { describe, expect, it } from 'vitest';
import type { BooksCheckComparison, BooksCheckExpenseSubject, BooksCheckFinding } from '../../api/client';
import { rowOf } from '../booksCheckRules';
import { NOTHING_CHOSEN, canPick, canUntick, comparisonOf, isChanged, isEqual, lockOf, resolveBodyOf, resultOf, togglePicture, type Comparison } from '../comparisonRules';

/** MUT-2819: what the comparison lets the person choose, and the one call it sends. */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const E1 = id(201);
const E2 = id(202);
const R1 = id(101);
const R2 = id(102);
type Side = BooksCheckComparison['sides'][number];

const side = (sideId: string, role: Side['role'], over: Partial<Side> = {}): Side => ({ id: sideId, role, amountMinor: '20000', currency: 'ILS', date: '2026-11-10', supplier: 'Olive', note: null, vatMinor: null, pictureIds: [], ...over });
const picture = (pictureId: string) => ({ id: pictureId, mimeType: 'image/jpeg' as const, hasPreview: true });
const open = { amount: null, date: null, supplier: null };

function comparison(rule: 'R7' | 'R6' | 'R2', compare: Partial<BooksCheckComparison>, expenses: Record<string, BooksCheckExpenseSubject> = {}): Comparison | null {
  const finding: BooksCheckFinding = { id: id(1), subjectKey: 'k', rule, confidence: 'SUGGESTED', action: 'REVIEW', actionArgs: {}, receiptIds: [], expenseIds: [], candidates: [], subjectOn: null, status: 'OPEN', compare: { expenseId: E1, sides: [], pictures: [], locks: open, blocked: null, ...compare } };
  return comparisonOf(rowOf(finding), expenses);
}
/** The recording: the person's share of a bigger bill. */
const bill = (over: Partial<BooksCheckComparison> = {}) =>
  comparison('R7', { sides: [side(E1, 'expense', { note: 'My share', vatMinor: '3051' }), side(R1, 'receipt', { amountMinor: '79800', date: '2026-11-11', supplier: 'Olive Restaurant', vatMinor: '12173', pictureIds: [R1] })], pictures: [picture(R1)], ...over })!;
const twins = (over: Partial<BooksCheckComparison> = {}) =>
  comparison('R6', { sides: [side(E1, 'original', { pictureIds: [R1] }), side(E2, 'copy', { date: '2026-11-11', pictureIds: [R2] })], pictures: [picture(R1), picture(R2)], ...over })!;
const subject = (over: Partial<BooksCheckExpenseSubject> = {}) => ({ id: E1, vendorName: 'Nour', amountMinor: '59000', currency: 'ILS', occurredOn: '2026-11-20', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false, ...over }) as BooksCheckExpenseSubject;
const papers = (over: Partial<BooksCheckComparison> = {}, expenses: Record<string, BooksCheckExpenseSubject> = {}) =>
  comparison('R2', { expenseId: null, sides: [side(R1, 'invoice', { amountMinor: '59000', supplier: null }), side(R2, 'receipt', { amountMinor: '59000', date: '2026-11-18', supplier: 'Nour' })], pictures: [picture(R1), picture(R2)], ...over }, expenses);

describe('an expense and its receipt', () => {
  it('starts on the expense as it is: nothing changed, nothing to send', () => {
    expect(isChanged(bill(), NOTHING_CHOSEN)).toBe(false);
    expect(resolveBodyOf(bill(), NOTHING_CHOSEN)).toEqual({});
    expect(resultOf(bill(), NOTHING_CHOSEN)).toMatchObject({ amountMinor: '20000', date: '2026-11-10', supplier: 'Olive', vatMinor: '3051' });
  });

  it('keeps ₪200 and takes the receipt’s date and supplier in one call', () => {
    const choices = { picked: { date: R1, supplier: R1 }, removed: [] };
    expect(isChanged(bill(), choices)).toBe(true);
    expect(resolveBodyOf(bill(), choices)).toEqual({ dateFrom: R1, supplierFrom: R1 });
    expect(resultOf(bill(), choices)).toMatchObject({ amountMinor: '20000', date: '2026-11-11', supplier: 'Olive Restaurant' });
  });

  it('picking the expense’s own side again is no change', () => {
    expect(isChanged(bill(), { picked: { amount: E1 }, removed: [] })).toBe(false);
  });

  it('says no VAT for a new amount: the server splits it again', () => {
    expect(resultOf(bill(), { picked: { amount: R1 }, removed: [] })).toMatchObject({ amountMinor: '79800', vatMinor: null });
  });

  it('an amount in another currency, or a detail the receipt has none of, cannot be taken', () => {
    const other = bill({ sides: [side(E1, 'expense'), side(R1, 'receipt', { currency: 'USD', date: null })] });
    expect(canPick(other, 'amount', other.sides[1])).toBe(false);
    expect(canPick(other, 'date', other.sides[1])).toBe(false);
    expect(canPick(other, 'supplier', other.sides[1])).toBe(true);
    expect(isEqual(other, 'supplier')).toBe(true);
  });
});

describe('pictures', () => {
  it('one picture has no tick; two have; none on an expense a bill payment posted', () => {
    expect(canUntick(bill())).toBe(false);
    expect(canUntick(twins())).toBe(true);
    expect(canUntick(twins({ locks: { amount: 'POSTED_BY_BILL', date: 'POSTED_BY_BILL', supplier: 'POSTED_BY_BILL' } }))).toBe(false);
  });

  it('an unticked one is sent to be deleted, and one always stays', () => {
    const one = togglePicture(twins(), NOTHING_CHOSEN, R2);
    expect(resolveBodyOf(twins(), one)).toEqual({ removeReceiptIds: [R2] });
    expect(togglePicture(twins(), one, R1).removed).toEqual([R1]);
    expect(togglePicture(twins(), one, R2).removed).toEqual([]);
  });
});

describe('two documents of one payment', () => {
  it('without an expense, a new one names every detail shown, the first side that has it', () => {
    expect(resolveBodyOf(papers()!, NOTHING_CHOSEN)).toEqual({ amountFrom: R1, dateFrom: R1, supplierFrom: R2 });
  });

  it('on an expense already recorded, its own details stay until one is chosen', () => {
    const filed = papers({ expenseId: E1 }, { [E1]: subject() })!;
    expect(resultOf(filed, NOTHING_CHOSEN)).toMatchObject({ amountMinor: '59000', date: '2026-11-20', supplier: 'Nour' });
    expect(resolveBodyOf(filed, NOTHING_CHOSEN)).toEqual({});
    expect(resolveBodyOf(filed, { picked: { date: R2 }, removed: [] })).toEqual({ dateFrom: R2 });
  });

  it('three documents, or two whose amounts differ, keep the plain pane', () => {
    expect(papers({ sides: [side(R1, 'invoice'), side(R2, 'receipt'), side(id(103), 'document')] })).toBeNull();
    expect(papers({ sides: [side(R1, 'invoice'), side(R2, 'receipt', { amountMinor: '1' })] })).toBeNull();
  });
});

describe('locks', () => {
  it('a statement locks the amount only; a closed month locks everything', () => {
    const matched = bill({ locks: { ...open, amount: 'MATCHED_TO_STATEMENT' } });
    expect([lockOf(matched, 'amount'), lockOf(matched, 'date')]).toEqual(['MATCHED_TO_STATEMENT', null]);
    expect(lockOf(bill({ blocked: 'PERIOD_CLOSED' }), 'date')).toBe('PERIOD_CLOSED');
  });

  it('a finding from an older server has no comparison', () => {
    const finding = { id: id(1), rule: 'R6', confidence: 'SUGGESTED', action: 'DELETE_EXTRA', actionArgs: {}, receiptIds: [], expenseIds: [], candidates: [], subjectOn: null, status: 'OPEN' } as unknown as BooksCheckFinding;
    expect(comparisonOf(rowOf(finding))).toBeNull();
  });
});
