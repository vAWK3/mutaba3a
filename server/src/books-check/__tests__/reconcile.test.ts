import { describe, expect, it } from 'vitest';
import { countsOf, runBooksCheck } from '../engine.js';
import { expense, snapshot } from '../__fixtures__/build.js';
import { chequeWindow, reconcile } from '../reconcile.js';
import type { SnapCheque, SnapCoverage, SnapExpense, SnapStatementRow, Snapshot } from '../types.js';

/**
 * MUT-1804 (ADR-636): statements against expenses and cheques. Brief `.claude/designs/statement-books-reconciliation.md`
 * §2 AC1–AC8, rules renumbered R18–R21 (R13 revised), with Basel's D2 answers (`reconcile-config.ts`).
 */

const CARD = 'acct-card';
const BANK = 'acct-bank';

const row = (over: Partial<SnapStatementRow> & { rowKey: string; date: string; amountMinor: bigint }): SnapStatementRow => ({
  id: `read-1:${over.rowKey}`,
  readId: 'read-1',
  accountId: CARD,
  kind: 'CARD',
  currency: 'ILS',
  original: null,
  direction: 'OUT',
  entryKind: 'expense',
  confirmId: 'confirm-1',
  expected: true,
  vendor: null,
  ...over,
});

const cheque = (over: Partial<SnapCheque> & { id: string }): SnapCheque => ({ version: 1, direction: 'ISSUED', amountMinor: 50000n, currency: 'ILS', state: 'CLEARED', maturityOn: '2026-03-10', handedOn: '2026-03-01', hasImage: true, ...over });

const cardMonths = (...months: string[]): SnapCoverage => ({ accountId: CARD, kind: 'CARD', months });
const bankMonths = (...months: string[]): SnapCoverage => ({ accountId: BANK, kind: 'BANK', months });

function snap(parts: { expenses?: SnapExpense[]; rows?: SnapStatementRow[]; coverage?: SnapCoverage[]; cheques?: SnapCheque[]; reconcile?: boolean; dismissals?: Map<string, string>; today?: string }): Snapshot {
  return { ...snapshot({ expenses: parts.expenses ?? [], today: parts.today ?? '2026-06-01', ...(parts.dismissals ? { dismissals: parts.dismissals } : {}) }), reconcile: parts.reconcile ?? true, statementRows: parts.rows ?? [], coverage: parts.coverage ?? [], cheques: parts.cheques ?? [] };
}
const of = (s: Snapshot, rule: string) => runBooksCheck(s).findings.filter((f) => f.rule === rule);

describe('matching (D2: one row per cheque, one expense per charge, ±3 days bank, card month or next)', () => {
  it('pairs the expense the row\'s own Confirm made first, then the best other match; each side once', () => {
    const made = expense({ id: 'made', occurredOn: '2026-03-14', amountMinor: 12000n, paymentAccountId: CARD, statementConfirmIds: ['confirm-1'] });
    const other = expense({ id: 'other', occurredOn: '2026-03-14', amountMinor: 12000n, paymentAccountId: CARD });
    const rec = reconcile([row({ rowKey: 'a', date: '2026-03-14', amountMinor: 12000n })], [other, made], []);
    expect(rec.rowExpense.get('read-1:a')).toBe('made');
    expect(rec.expenseRow.has('other')).toBe(false);
  });

  it('bank rows match within ±3 days; card rows may post in the next month', () => {
    const e = expense({ id: 'e', occurredOn: '2026-03-28', amountMinor: 5000n });
    expect(reconcile([row({ rowKey: 'b', kind: 'BANK', date: '2026-03-31', amountMinor: 5000n })], [e], []).rowExpense.size).toBe(1);
    expect(reconcile([row({ rowKey: 'b', kind: 'BANK', date: '2026-04-05', amountMinor: 5000n })], [e], []).rowExpense.size).toBe(0);
    expect(reconcile([row({ rowKey: 'c', date: '2026-04-20', amountMinor: 5000n })], [e], []).rowExpense.size).toBe(1);
    expect(reconcile([row({ rowKey: 'c', date: '2026-05-02', amountMinor: 5000n })], [e], []).rowExpense.size).toBe(0);
  });

  it('a foreign card purchase matches on its own amount when the expense records it in that currency', () => {
    const e = expense({ id: 'usd', occurredOn: '2026-03-10', amountMinor: 2000n, currency: 'USD' });
    expect(reconcile([row({ rowKey: 'f', date: '2026-03-11', amountMinor: 7400n, original: { amountMinor: 2000n, currency: 'USD' } })], [e], []).rowExpense.get('read-1:f')).toBe('usd');
  });

  it('a cheque matches one bank row only, inside its window; deposit days are not summed', () => {
    const c = cheque({ id: 'chq' });
    const rows = [row({ rowKey: 'x', kind: 'BANK', accountId: BANK, date: '2026-03-12', amountMinor: 50000n, entryKind: 'skip' }), row({ rowKey: 'y', kind: 'BANK', accountId: BANK, date: '2026-03-13', amountMinor: 50000n, entryKind: 'skip' })];
    const rec = reconcile(rows, [], [c]);
    expect(rec.rowCheque.size).toBe(1);
    expect(rec.chequeRow.get('chq')!.rowKey).toBe('x');
    expect(chequeWindow(c)).toEqual({ from: '2026-03-07', to: '2026-04-09' });
    expect(chequeWindow(cheque({ id: 'r', direction: 'RECEIVED', handedOn: '2026-03-01', maturityOn: '2026-03-20' }))).toEqual({ from: '2026-03-17', to: '2026-03-30' });
  });
});

describe('R18: a statement row with no books record (AC1)', () => {
  it('flags an unmatched money-out row, never a card total or an own transfer, never money in', () => {
    const rows = [
      row({ rowKey: 'skipped', kind: 'BANK', accountId: BANK, date: '2026-03-09', amountMinor: 5500n, entryKind: 'skip' }),
      row({ rowKey: 'card-total', kind: 'BANK', accountId: BANK, date: '2026-03-10', amountMinor: 99000n, entryKind: 'skip', expected: false }),
      row({ rowKey: 'in', kind: 'BANK', accountId: BANK, date: '2026-03-11', amountMinor: 1000n, direction: 'IN', entryKind: 'skip' }),
    ];
    const [f, ...rest] = of(snap({ rows }), 'R18');
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ confidence: 'SUGGESTED', subjectKey: 'R18:s:read-1:skipped', subjectOn: '2026-03-09', action: 'REVIEW_STATEMENT_ROW', actionArgs: { readId: 'read-1', rowKey: 'skipped', kind: 'BANK' } });
  });

  it('a matched row is not flagged', () => {
    const e = expense({ id: 'e', occurredOn: '2026-03-09', amountMinor: 5500n, paidWith: 'BANK', paymentAccountId: BANK });
    expect(of(snap({ expenses: [e], rows: [row({ rowKey: 'r', kind: 'BANK', accountId: BANK, date: '2026-03-09', amountMinor: 5500n })] }), 'R18')).toEqual([]);
  });
});

describe('R19: a card or bank expense not on its statement (AC2, AC5)', () => {
  const missing = expense({ id: 'missing', occurredOn: '2026-03-14', amountMinor: 12000n, paidWith: 'CARD', paymentAccountId: CARD });

  it('flags it when the card\'s statements cover its month and the next', () => {
    expect(of(snap({ expenses: [missing], coverage: [cardMonths('2026-03', '2026-04')] }), 'R19')).toMatchObject([{ subjectKey: 'R19:e:missing', action: 'REVIEW_EXPENSE_STATEMENT', actionArgs: { expenseId: 'missing' }, refs: { expenseIds: ['missing'] } }]);
  });

  it('nothing for a month no confirmed statement covers (the next card month missing counts too)', () => {
    expect(of(snap({ expenses: [missing], coverage: [cardMonths('2026-03')] }), 'R19')).toEqual([]);
    expect(of(snap({ expenses: [missing], coverage: [] }), 'R19')).toEqual([]);
  });

  it('cash, cheque and an expense with no account are never R19', () => {
    const others = [expense({ id: 'cash', occurredOn: '2026-03-14', amountMinor: 1n, paidWith: 'CASH', paymentAccountId: null }), expense({ id: 'noacct', occurredOn: '2026-03-14', amountMinor: 2n, paidWith: 'CARD' })];
    expect(of(snap({ expenses: others, coverage: [cardMonths('2026-03', '2026-04')] }), 'R19')).toEqual([]);
  });
});

describe('R20: method or account disagrees with its statement row (AC3, AC6)', () => {
  it('a cash expense on a card row: SET_FIELD paidWith CARD with the card account', () => {
    const cash = expense({ id: 'cash', occurredOn: '2026-03-14', amountMinor: 30000n, paidWith: 'CASH', paymentAccountId: null });
    expect(of(snap({ expenses: [cash], rows: [row({ rowKey: 'r', date: '2026-03-14', amountMinor: 30000n, entryKind: 'skip' })] }), 'R20')).toMatchObject([
      { subjectKey: 'R20:e:cash', action: 'SET_FIELD', actionArgs: { expenseId: 'cash', field: 'paidWith', value: 'CARD', paymentAccountId: CARD } },
    ]);
  });

  it('the right method on another account: SET_FIELD paymentAccountId', () => {
    const e = expense({ id: 'e', occurredOn: '2026-03-14', amountMinor: 30000n, paidWith: 'CARD', paymentAccountId: 'acct-other' });
    expect(of(snap({ expenses: [e], rows: [row({ rowKey: 'r', date: '2026-03-14', amountMinor: 30000n })] }), 'R20')).toMatchObject([{ actionArgs: { field: 'paymentAccountId', value: CARD } }]);
  });

  it('a cheque paid expense on a bank row, an unanswered method and an agreeing pair raise nothing', () => {
    const exps = [
      expense({ id: 'chq', occurredOn: '2026-03-14', amountMinor: 100n, paidWith: 'CHEQUE' }),
      expense({ id: 'unanswered', occurredOn: '2026-03-14', amountMinor: 200n, paidWith: null }),
      expense({ id: 'ok', occurredOn: '2026-03-14', amountMinor: 300n, paidWith: 'BANK', paymentAccountId: BANK }),
    ];
    const rows = [100n, 200n, 300n].map((a) => row({ rowKey: `r${a}`, kind: 'BANK', accountId: BANK, date: '2026-03-14', amountMinor: a, entryKind: 'skip' }));
    expect(of(snap({ expenses: exps, rows }), 'R20')).toEqual([]);
  });
});

describe('R21: a cleared cheque with no bank row (AC4)', () => {
  it('flags a CLEARED cheque whose whole window bank statements cover and no row matches', () => {
    expect(of(snap({ cheques: [cheque({ id: 'c1' })], coverage: [bankMonths('2026-03', '2026-04')] }), 'R21')).toMatchObject([{ subjectKey: 'R21:c:c1', action: 'REVIEW_CHEQUE', actionArgs: { chequeId: 'c1' } }]);
  });

  it('nothing when matched, when the window is not covered, or while ISSUED', () => {
    const rows = [row({ rowKey: 'm', kind: 'BANK', accountId: BANK, date: '2026-03-15', amountMinor: 50000n, entryKind: 'skip' })];
    expect(of(snap({ cheques: [cheque({ id: 'c1' })], rows, coverage: [bankMonths('2026-03', '2026-04')] }), 'R21')).toEqual([]);
    expect(of(snap({ cheques: [cheque({ id: 'c1' })], coverage: [bankMonths('2026-03')] }), 'R21')).toEqual([]);
    expect(of(snap({ cheques: [cheque({ id: 'c1', state: 'ISSUED' })], coverage: [bankMonths('2026-03', '2026-04')] }), 'R21')).toEqual([]);
  });

  it('a RECEIVED cheque DEPOSITED past its window counts too', () => {
    const r = cheque({ id: 'r', direction: 'RECEIVED', state: 'DEPOSITED', handedOn: '2026-03-01', maturityOn: '2026-03-01' });
    expect(of(snap({ cheques: [r], coverage: [bankMonths('2026-02', '2026-03')], today: '2026-03-20' }), 'R21')).toHaveLength(1);
    expect(of(snap({ cheques: [r], coverage: [bankMonths('2026-02', '2026-03')], today: '2026-03-05' }), 'R21')).toEqual([]);
  });
});

describe('R13 (revised): a cheque with no photo', () => {
  it('runs whatever the reconcile flag says; one finding per cheque', () => {
    const cheques = [cheque({ id: 'b', hasImage: false }), cheque({ id: 'a', hasImage: true })];
    expect(of(snap({ cheques, reconcile: false }), 'R13')).toMatchObject([{ subjectKey: 'R13:c:b', action: 'ADD_CHEQUE_IMAGE', actionArgs: { chequeId: 'b' }, subjectOn: '2026-03-01' }]);
  });

  it('a dismissal holds until the cheque changes', () => {
    const c = cheque({ id: 'b', hasImage: false });
    const first = of(snap({ cheques: [c] }), 'R13')[0]!;
    const dismissals = new Map([[first.subjectKey, first.dataFingerprint]]);
    expect(of(snap({ cheques: [c], dismissals }), 'R13')).toEqual([]);
    expect(of(snap({ cheques: [{ ...c, version: 2 }], dismissals }), 'R13')).toHaveLength(1);
  });
});

describe('flag, determinism and privacy (AC5, AC7, AC8)', () => {
  const parts = {
    expenses: [expense({ id: 'cash', occurredOn: '2026-03-14', amountMinor: 30000n, paidWith: 'CASH' }), expense({ id: 'missing', occurredOn: '2026-03-20', amountMinor: 999n, paidWith: 'CARD', paymentAccountId: CARD })],
    rows: [row({ rowKey: 'r1', date: '2026-03-14', amountMinor: 30000n, vendor: 'SUPER-PHARM 1234' }), row({ rowKey: 'r2', date: '2026-03-15', amountMinor: 4400n, vendor: 'CARD 5678 ACME' })],
    coverage: [cardMonths('2026-03', '2026-04')],
    cheques: [cheque({ id: 'c1' })],
  };

  it('off: no R18–R21', () => {
    const counts = countsOf(runBooksCheck(snap({ ...parts, reconcile: false })).findings).byRule;
    expect([counts.R18, counts.R19, counts.R20, counts.R21]).toEqual([0, 0, 0, 0]);
  });

  it('the same findings whatever order the rows come in', () => {
    const a = runBooksCheck(snap(parts)).findings;
    const b = runBooksCheck(snap({ ...parts, rows: [...parts.rows].reverse(), expenses: [...parts.expenses].reverse() })).findings;
    expect(b).toEqual(a);
    expect(a.map((f) => f.rule).filter((r) => ['R18', 'R19', 'R20', 'R21'].includes(r))).toEqual(['R18', 'R19', 'R20']);
  });

  it('no finding carries a row\'s description, an amount or digits of an account', () => {
    const json = JSON.stringify(runBooksCheck(snap(parts)).findings);
    for (const banned of ['SUPER-PHARM', '1234', '5678', 'ACME', '30000', '4400']) expect(json).not.toContain(banned);
  });
});
