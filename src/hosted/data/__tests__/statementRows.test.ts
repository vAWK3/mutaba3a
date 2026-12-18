import { describe, expect, it } from 'vitest';
import { addWeight, dayChoice, isDueNow, statementLine, visibleAccounts } from '../statementRows';

/** MUT-2090 (`ux.md` 4.2): how an account's row reads. The server owns the state, the day and the order. */

const TODAY = '2026-12-18';
const row = (state: 'ADDED' | 'TO_CONFIRM' | 'DUE' | 'LATE', dueOn: string) => ({ state, dueOn });

describe('statementLine', () => {
  it('prints Late only for the server\'s LATE', () => {
    expect(statementLine(row('LATE', '2026-12-10'), TODAY)).toBe('late');
  });
  it('a DUE row whose day has passed prints its date with no mark (days 1 to 5 after)', () => {
    expect(statementLine(row('DUE', '2026-12-13'), TODAY)).toBe('due');
    expect(statementLine(row('DUE', '2026-12-17'), TODAY)).toBe('due');
  });
  it('words today, a later day, a statement waiting and a statement added', () => {
    expect(statementLine(row('DUE', TODAY), TODAY)).toBe('dueToday');
    expect(statementLine(row('DUE', '2027-01-01'), TODAY)).toBe('next');
    expect(statementLine(row('TO_CONFIRM', '2026-12-10'), TODAY)).toBe('toReview');
    expect(statementLine(row('ADDED', '2027-01-03'), TODAY)).toBe('added');
  });
});

describe('addWeight', () => {
  it('is tonal while a statement is needed, outlined for the next one, none when nothing is left to add', () => {
    expect(addWeight('late')).toBe('tonal');
    expect(addWeight('due')).toBe('tonal');
    expect(addWeight('dueToday')).toBe('tonal');
    expect(addWeight('next')).toBe('secondary');
    expect(addWeight('toReview')).toBeNull();
    expect(addWeight('added')).toBeNull();
  });
  it('counts Add on a needed statement as due', () => {
    expect(isDueNow('late')).toBe(true);
    expect(isDueNow('next')).toBe(false);
  });
});

describe('visibleAccounts', () => {
  const of = (...states: Array<'LATE' | 'DUE' | 'ADDED'>) => states.map((state, i) => ({ state, i }));
  it('shows the first three in the server\'s order and counts the rest', () => {
    const { shown, hidden } = visibleAccounts(of('DUE', 'DUE', 'DUE', 'DUE', 'ADDED'));
    expect(shown.map((a) => a.i)).toEqual([0, 1, 2]);
    expect(hidden).toBe(2);
  });
  it('never folds a late account away: every late one shows when more than three are late', () => {
    const { shown, hidden } = visibleAccounts(of('LATE', 'LATE', 'LATE', 'LATE', 'DUE', 'ADDED'));
    expect(shown).toHaveLength(4);
    expect(hidden).toBe(2);
  });
  it('shows everything when there are three or fewer', () => {
    expect(visibleAccounts(of('DUE', 'ADDED')).hidden).toBe(0);
  });
});

describe('dayChoice', () => {
  it('never sends the day itself', () => {
    expect(dayChoice(null)).toBe('auto');
    expect(dayChoice(10)).toBe('day');
  });
});
