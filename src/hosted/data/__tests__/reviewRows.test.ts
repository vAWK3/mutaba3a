import { describe, expect, it } from 'vitest';
import { reviewItem } from '../../pages/__tests__/reviewFixtures';
import { actionOf, afterConfirm, chipOf, directionOfView, groupCounts, groupReview, kindOfView, isConfirmable, orderReview, placeInWalk, reviewPathOf, walkTo } from '../reviewRows';

/** MUT-1491: the To review row model. */
describe('To review rows', () => {
  it('a clean receipt or invoice copy confirms; nothing else does', () => {
    expect(actionOf(reviewItem())).toBe('confirm');
    expect(isConfirmable(reviewItem({ kind: 'INVOICE_COPY', opens: { kind: 'INVOICE_COPY', id: 'x' } }))).toBe(true);
    expect(actionOf(reviewItem({ kind: 'STATEMENT', opens: { kind: 'STATEMENT', id: 'x' } }))).toBe('open');
    expect(actionOf(reviewItem({ missing: ['AMOUNT'] }))).toBe('open');
  });

  it('a credit note opens and never confirms, alone or in bulk (MUT-1799)', () => {
    const note = reviewItem({ kind: 'CREDIT_NOTE', documentKind: 'CREDIT_NOTE' });
    expect(actionOf(note)).toBe('open');
    expect(isConfirmable(note)).toBe(false);
    // the person's pick of Receipt makes it confirmable again
    expect(actionOf(reviewItem({ kind: 'RECEIPT', documentKind: 'RECEIPT' }))).toBe('confirm');
  });

  it('the first missing code is the one chip; reading and failed come before a gap', () => {
    expect(chipOf(reviewItem({ missing: ['AMOUNT', 'PARTY'] }))).toBe('AMOUNT');
    expect(chipOf(reviewItem({ readState: 'READING' }))).toBe('reading');
    expect(chipOf(reviewItem({ readState: 'FAILED', missing: [] }))).toBe('failed');
    expect(chipOf(reviewItem())).toBeNull();
  });

  it('a row with no direction asks in place; a typed entry files here; a row being read waits', () => {
    expect(actionOf(reviewItem({ direction: 'UNKNOWN', missing: ['DIRECTION'] }))).toBe('direction');
    expect(actionOf(reviewItem({ kind: 'ENTRY', missing: ['PROFILE'], opens: { kind: 'INBOX_ENTRY', id: 'x' } }))).toBe('file');
    expect(actionOf(reviewItem({ readState: 'READING' }))).toBe('wait');
  });

  it('the direction question comes first, the rest keep the server\'s order', () => {
    const a = reviewItem({ id: 'receipt:a' });
    const q = reviewItem({ id: 'invoice:q', direction: 'UNKNOWN', missing: ['DIRECTION'] });
    const b = reviewItem({ id: 'receipt:b' });
    const { question, rest } = groupReview([a, q, b]);
    expect(question.map((i) => i.id)).toEqual(['invoice:q']);
    expect(rest.map((i) => i.id)).toEqual(['receipt:a', 'receipt:b']);
  });

  it('opens the page that already reviews its kind; an entry has none', () => {
    expect(reviewPathOf('p1', reviewItem({ opens: { kind: 'RECEIPT', id: 'r1' } }))).toEqual({ to: '/p/p1/expenses/receipts/r1' });
    expect(reviewPathOf('p1', reviewItem({ opens: { kind: 'INVOICE_COPY', id: 'i1' } }))).toEqual({ to: '/p/p1/owed/invoices', search: { invoice: 'i1' } });
    expect(reviewPathOf('p1', reviewItem({ opens: { kind: 'STATEMENT', id: 's1' } }))).toEqual({ to: '/p/p1/expenses/statements/s1' });
    expect(reviewPathOf('p1', reviewItem({ opens: { kind: 'INBOX_ENTRY', id: 'e1' } }))).toBeNull();
  });

  it('a view sends its direction to the server; All sends none', () => {
    expect(directionOfView('income')).toBe('IN');
    expect(directionOfView('expenses')).toBe('OUT');
    expect(directionOfView('all')).toBeUndefined();
  });

  it('MUT-2135: Income or expense? asks for UNKNOWN; Statements asks for the STATEMENT kind and no direction', () => {
    expect(directionOfView('unknown')).toBe('UNKNOWN');
    expect(directionOfView('statements')).toBeUndefined();
    expect(kindOfView('statements')).toBe('STATEMENT');
    expect(kindOfView('unknown')).toBeUndefined();
    expect(kindOfView('all')).toBeUndefined();
  });

  it('MUT-2135: the four groups, statements being what the other three leave of the total', () => {
    expect(groupCounts({ total: 10, unknownDirection: 2, byDirection: { IN: 3, OUT: 4 } })).toEqual({ expenses: 4, income: 3, unknown: 2, statements: 1 });
    expect(groupCounts({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } })).toEqual({ expenses: 0, income: 0, unknown: 0, statements: 0 });
    // a count that lags the others never shows a negative group
    expect(groupCounts({ total: 3, unknownDirection: 1, byDirection: { IN: 2, OUT: 2 } }).statements).toBe(0);
  });
});

/** MUT-1630: the review drawer walks the list in the order the page shows it. */
describe('The review drawer walk', () => {
  const a = reviewItem({ id: 'receipt:a' });
  const q = reviewItem({ id: 'invoice:q', direction: 'UNKNOWN', missing: ['DIRECTION'] });
  const b = reviewItem({ id: 'receipt:b' });
  const list = [a, q, b];

  it('walks in the list\'s order, the question first', () => {
    expect(orderReview(list).map((i) => i.id)).toEqual(['invoice:q', 'receipt:a', 'receipt:b']);
    expect(walkTo(list, 'invoice:q', 1)?.id).toBe('receipt:a');
    expect(walkTo(list, 'receipt:b', -1)?.id).toBe('receipt:a');
  });

  it('stops at both ends and for an item that is not in the list', () => {
    expect(walkTo(list, 'invoice:q', -1)).toBeNull();
    expect(walkTo(list, 'receipt:b', 1)).toBeNull();
    expect(walkTo(list, 'receipt:gone', 1)).toBeNull();
  });

  it('says "i of n"', () => {
    expect(placeInWalk(list, 'receipt:a')).toEqual({ index: 2, total: 3 });
    expect(placeInWalk(list, 'receipt:gone')).toBeNull();
  });

  it('after Confirm moves to the next item, the previous one at the end, and nothing when it was the only one', () => {
    expect(afterConfirm(list, 'receipt:a')?.id).toBe('receipt:b');
    expect(afterConfirm(list, 'receipt:b')?.id).toBe('receipt:a');
    expect(afterConfirm([a], 'receipt:a')).toBeNull();
  });
});
