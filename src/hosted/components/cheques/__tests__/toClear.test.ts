import { describe, expect, it } from 'vitest';
import type { ChequeRow } from '../../../api/client';
import { accountTail, dueStanding, groupToClear, rowActions, sumsByCurrency, undoOf } from '../toClear';

/** MUT-1415 (AC6): the To clear list's rules. */

const row = (over: Partial<ChequeRow>): ChequeRow =>
  ({ id: 'r', direction: 'RECEIVED', state: 'IN_HAND', maturityOn: '2026-12-20', amount: '100.00', currency: 'ILS', account: '1655521', version: 1, counterparty: null, opens: null, ...over }) as ChequeRow;

describe('groupToClear', () => {
  it('puts what is due today or past first, then later, keeping each group’s order', () => {
    const rows = [row({ id: 'a', maturityOn: '2026-12-01' }), row({ id: 'b', maturityOn: '2026-12-08' }), row({ id: 'c', maturityOn: '2027-01-01' })];
    const groups = groupToClear(rows, '2026-12-08');
    expect(groups.map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([['due', ['a', 'b']], ['later', ['c']]]);
  });
  it('leaves out an empty group', () => {
    expect(groupToClear([row({ maturityOn: '2027-01-01' })], '2026-12-08').map((g) => g.key)).toEqual(['later']);
    expect(groupToClear([], '2026-12-08')).toEqual([]);
  });
});

describe('sumsByCurrency', () => {
  it('sums per currency and never across them', () => {
    const sums = sumsByCurrency([row({ amount: '100.50' }), row({ amount: '20.25' }), row({ amount: '5', currency: 'USD' })]);
    expect(sums).toEqual([{ currency: 'ILS', amount: '120.75' }, { currency: 'USD', amount: '5.00' }]);
  });
});

describe('rowActions', () => {
  it('received in hand: Deposited and Bounced, whatever the date', () => {
    expect(rowActions(row({ state: 'IN_HAND' }), '2026-12-08').map((a) => a.key)).toEqual(['deposit', 'bounce']);
    expect(rowActions(row({ state: 'IN_HAND', maturityOn: '2026-12-01' }), '2026-12-08').map((a) => a.key)).toEqual(['deposit', 'bounce']);
  });
  it('received deposited: Cleared? only once the due date has come, Bounced always', () => {
    expect(rowActions(row({ state: 'DEPOSITED', maturityOn: '2026-12-20' }), '2026-12-08').map((a) => a.key)).toEqual(['bounce']);
    expect(rowActions(row({ state: 'DEPOSITED', maturityOn: '2026-12-08' }), '2026-12-08').map((a) => a.key)).toEqual(['clearAsk', 'bounce']);
  });
  it('issued: Cleared (Cleared? after the due date) and Returned', () => {
    expect(rowActions(row({ direction: 'ISSUED', state: 'ISSUED' }), '2026-12-08').map((a) => a.key)).toEqual(['clear', 'return']);
    expect(rowActions(row({ direction: 'ISSUED', state: 'ISSUED', maturityOn: '2026-12-01' }), '2026-12-08').map((a) => a.key)).toEqual(['clearAsk', 'return']);
  });
  it('a settled cheque has no actions', () => {
    expect(rowActions(row({ state: 'CLEARED' }), '2026-12-08')).toEqual([]);
    expect(rowActions(row({ direction: 'ISSUED', state: 'RETURNED' }), '2026-12-08')).toEqual([]);
  });
});

describe('small helpers', () => {
  it('says where the due date stands', () => {
    expect(dueStanding({ maturityOn: '2026-12-07' }, '2026-12-08')).toBe('past');
    expect(dueStanding({ maturityOn: '2026-12-08' }, '2026-12-08')).toBe('today');
    expect(dueStanding({ maturityOn: '2026-12-09' }, '2026-12-08')).toBe('later');
  });
  it('shows only the last four digits of the account', () => {
    expect(accountTail('1655521')).toBe('5521');
    expect(accountTail('12')).toBe('12');
  });
  it('every action has its undo', () => {
    expect(undoOf('bounce')).toBe('undo-bounce');
    expect(undoOf('return')).toBe('undo-return');
    expect(undoOf('clear')).toBe('undo-clear');
    expect(undoOf('deposit')).toBe('undo-deposit');
  });
});
