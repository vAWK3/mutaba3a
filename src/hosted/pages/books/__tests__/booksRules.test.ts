import { describe, expect, it } from 'vitest';
import { listedMonths, nextStepOf, oldestOpen, stateOf, stepsOf, totalLeft } from '../booksRules';
import { booksMonth } from './booksFixtures';

/** MUT-2817: the month's five steps, which one is next and which months the list shows. */
describe('a month’s steps', () => {
  it('lists the steps the server counts, in step order, with the close last', () => {
    const month = booksMonth('2026-11', { review: 5, statements: 2, needsReceipt: 7, booksCheck: 3 });
    expect(stepsOf(month).map((s) => [s.key, s.count])).toEqual([['review', 5], ['statements', 2], ['needs', 7], ['check', 3], ['close', null]]);
  });
  it('leaves out what a personal profile does not have', () => {
    const month = booksMonth('2026-11', { needsReceipt: null, close: null });
    expect(stepsOf(month).map((s) => s.key)).toEqual(['review', 'statements', 'check']);
  });
  it('has no close in the current month', () => {
    expect(stepsOf(booksMonth('2026-12', { current: true })).map((s) => s.key)).not.toContain('close');
  });
  it('goes to the first step with something left, else to the close when the month may be closed', () => {
    expect(nextStepOf(booksMonth('2026-11', { statements: 2, booksCheck: 3 }))).toBe('statements');
    expect(nextStepOf(booksMonth('2026-11', { closable: true }))).toBe('close');
    expect(nextStepOf(booksMonth('2026-11', { closable: false }))).toBeNull();
  });
  it('is closed, ready, or has a number left', () => {
    expect(stateOf(booksMonth('2026-11', { closed: true, review: 2 }))).toBe('closed');
    expect(stateOf(booksMonth('2026-11'))).toBe('ready');
    expect(stateOf(booksMonth('2026-11', { review: 2 }))).toBe('left');
  });
});

describe('the months listed', () => {
  const last = [booksMonth('2025-10'), booksMonth('2025-11', { review: 1 }), booksMonth('2025-12')];
  const now = [booksMonth('2026-01', { closed: true }), booksMonth('2026-02', { closed: true }), booksMonth('2026-03', { review: 4 }), booksMonth('2026-04', { current: true })];

  it('puts the oldest open month first and the closed ones after, newest first', () => {
    const closed = last.map((m) => ({ ...m, closed: true }));
    expect(listedMonths(now, closed, '2026-02').map((m) => m.month)).toEqual(['2026-03', '2026-04', '2026-02', '2026-01']);
  });
  it('keeps of last year what still has something, and the month that ended last', () => {
    const january = [booksMonth('2027-01', { current: true })];
    expect(listedMonths(january, last, null).map((m) => m.month)).toEqual(['2025-11', '2025-12', '2027-01']);
  });
  it('names the oldest open month with something left, and adds up what is left', () => {
    const listed = listedMonths(now, [], '2026-02');
    expect(oldestOpen(listed)?.month).toBe('2026-03');
    expect(totalLeft(listed)).toBe(4);
  });
});
