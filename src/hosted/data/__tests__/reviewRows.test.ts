import { describe, expect, it } from 'vitest';
import { reviewItem } from '../../pages/__tests__/reviewFixtures';
import { actionOf, chipOf, directionOfView, groupReview, isConfirmable, reviewPathOf } from '../reviewRows';

/** MUT-1491: the To review row model. */
describe('To review rows', () => {
  it('a clean receipt or invoice copy confirms; nothing else does', () => {
    expect(actionOf(reviewItem())).toBe('confirm');
    expect(isConfirmable(reviewItem({ kind: 'INVOICE_COPY', opens: { kind: 'INVOICE_COPY', id: 'x' } }))).toBe(true);
    expect(actionOf(reviewItem({ kind: 'STATEMENT', opens: { kind: 'STATEMENT', id: 'x' } }))).toBe('open');
    expect(actionOf(reviewItem({ missing: ['AMOUNT'] }))).toBe('open');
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
});
