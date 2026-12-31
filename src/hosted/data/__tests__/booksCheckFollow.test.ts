import { describe, expect, it } from 'vitest';
import type { BooksCheckFinding } from '../../api/client';
import { booksCheckFollow, booksCheckNext } from '../booksCheckFollow';

/** MUT-2818: every check gives each finding a new id; the open one is followed by what it is about. */
const finding = (id: string, over: Partial<BooksCheckFinding> = {}): BooksCheckFinding => ({
  id, rule: 'R5', confidence: 'EXACT', action: 'FILE_ONTO', actionArgs: {}, receiptIds: [], expenseIds: [], candidates: [], subjectOn: '2026-11-05', status: 'OPEN', ...over,
});
const followed = (before: BooksCheckFinding[], after: BooksCheckFinding[]) => Object.fromEntries(booksCheckFollow(before, after));

describe('booksCheckFollow', () => {
  it('matches by rule and records, in any order', () => {
    const a = finding('a', { receiptIds: ['r1'], expenseIds: ['e1'] });
    const b = finding('b', { receiptIds: ['r2'] });
    expect(followed([a, b], [{ ...b, id: 'b2' }, { ...a, id: 'a2' }])).toEqual({ a: 'a2', b: 'b2' });
  });

  it('keeps a group that lost a record, but not another rule on the same record', () => {
    const group = finding('g', { rule: 'R2', receiptIds: ['r1', 'r2', 'r3'] });
    expect(followed([group], [finding('g2', { rule: 'R2', receiptIds: ['r1', 'r2'] })])).toEqual({ g: 'g2' });
    expect(followed([group], [finding('x', { rule: 'R1', receiptIds: ['r1'] })])).toEqual({});
  });

  it('tells two R7 fields of one expense apart', () => {
    const vat = finding('v', { rule: 'R7', expenseIds: ['e1'], actionArgs: { field: 'vat' } });
    const date = finding('d', { rule: 'R7', expenseIds: ['e1'], actionArgs: { field: 'date' } });
    expect(followed([vat, date], [{ ...date, id: 'd2' }])).toEqual({ d: 'd2' });
  });

  it('matches a finding with no receipt or expense by its subject', () => {
    const a = finding('a', { rule: 'R9', actionArgs: { billId: 'b1' } });
    const b = finding('b', { rule: 'R9', actionArgs: { billId: 'b2' } });
    expect(followed([a, b], [{ ...b, id: 'b2' }])).toEqual({ b: 'b2' });
  });

  it('gives the same item, else the next one still open, wrapping round', () => {
    const [a, b, c] = ['r1', 'r2', 'r3'].map((r, i) => finding(`f${i}`, { receiptIds: [r] })) as [BooksCheckFinding, BooksCheckFinding, BooksCheckFinding];
    const again = (f: BooksCheckFinding) => ({ ...f, id: `${f.id}-2` });
    expect(booksCheckNext([a, b, c], 'f1', [again(a), again(b), again(c)])).toBe('f1-2');
    expect(booksCheckNext([a, b, c], 'f1', [again(a), again(c)])).toBe('f2-2');
    expect(booksCheckNext([a, b, c], 'f2', [again(a), again(b)])).toBe('f0-2');
    expect(booksCheckNext([a, b, c], 'f0', [])).toBeNull();
  });
});
