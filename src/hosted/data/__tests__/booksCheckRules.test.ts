import { describe, expect, it } from 'vitest';
import type { BooksCheckFinding, BooksCheckSubjects } from '../../api/client';
import { batchBannerOf, countBucket, daysBucket, groupsOf, kindCountsOf, minorStringToDecimal, pageStateOf, rowOf, summaryOf } from '../booksCheckRules';

/** MUT-1062: how the portal groups and words what the server found. Nothing here matches anything. */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const R = (n: number) => id(100 + n);
const E = (n: number) => id(200 + n);

function finding(over: Partial<BooksCheckFinding> & Pick<BooksCheckFinding, 'rule' | 'action'>, n: number): BooksCheckFinding {
  return { id: id(n), confidence: 'EXACT', actionArgs: {}, receiptIds: [], expenseIds: [], candidates: [], subjectOn: '2026-11-05', status: 'OPEN', ...over };
}

const subjects: BooksCheckSubjects = {
  receipts: {
    [R(1)]: { id: R(1), vendorName: 'AWS', totalMinor: '2999', currency: 'USD', date: '2026-11-05', time: null, documentNumber: 'INV-7', filingStatus: 'TO_REVIEW', expenseId: null, kind: 'invoice', mimeType: 'application/pdf', hasPreview: true },
    [R(2)]: { id: R(2), vendorName: 'AWS', totalMinor: '2999', currency: 'USD', date: '2026-11-05', time: null, documentNumber: 'INV-7', filingStatus: 'TO_REVIEW', expenseId: null, kind: 'receipt', mimeType: 'application/pdf', hasPreview: true },
  },
  expenses: {
    [E(1)]: { id: E(1), vendorName: 'AWS', amountMinor: '11152', currency: 'ILS', occurredOn: '2026-11-06', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
    [E(2)]: { id: E(2), vendorName: 'AWS', amountMinor: '26520', currency: 'ILS', occurredOn: '2026-11-07', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
    [E(3)]: { id: E(3), vendorName: 'Bill', amountMinor: '500', currency: 'ILS', occurredOn: '2026-11-07', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: true },
  },
};

describe('minorStringToDecimal', () => {
  it('writes the currency’s own digits by string arithmetic', () => {
    expect(minorStringToDecimal('15303', 'ILS')).toBe('153.03');
    expect(minorStringToDecimal('5', 'USD')).toBe('0.05');
    expect(minorStringToDecimal('12345678901234567', 'USD')).toBe('123456789012345.67');
    expect(minorStringToDecimal('1234', 'JOD')).toBe('1.234');
    expect(minorStringToDecimal('-250', 'EUR')).toBe('-2.50');
  });
});

describe('a row says what the server said', () => {
  it('R5: the receipt and its expense, the cause from the candidate, one tap to file', () => {
    const f = finding({ rule: 'R5', action: 'FILE_ONTO', actionArgs: { receiptId: R(1), expenseId: E(1) }, receiptIds: [R(1)], expenseIds: [E(1)], candidates: [{ expenseId: E(1), score: 1, amountMatch: 'conversion' }] }, 1);
    const row = rowOf(f, subjects);
    expect(row.kind).toBe('match');
    expect(row.fixAll).toBe(true);
    expect(row.cause).toEqual({ key: 'R5x' });
    expect(row.action).toEqual({ type: 'apply', labelKey: 'act.R5' });
    expect(row.sides.map((s) => s.role)).toEqual(['receipt', 'expense']);
    expect(row.headline).toMatchObject({ vendor: 'AWS', amountMinor: '2999', currency: 'USD' });
  });

  it('R5 by an estimated rate or a typing slip is possible, never in Fix all, and lists its candidates best first', () => {
    const f = finding({ rule: 'R5', confidence: 'SUGGESTED', action: 'FILE_ONTO', actionArgs: { receiptId: R(1), expenseId: E(2) }, receiptIds: [R(1)], candidates: [{ expenseId: E(2), score: 0.9, amountMatch: 'fx' }, { expenseId: E(1), score: 0.5, amountMatch: 'slip' }] }, 2);
    const row = rowOf(f, subjects);
    expect(row.exact).toBe(false);
    expect(row.fixAll).toBe(false);
    expect(row.cause).toEqual({ key: 'R5s' });
    expect(row.candidates.map((c) => c.expenseId)).toEqual([E(2), E(1)]);
  });

  it('R1: the copy goes, the original stays; R6 the extra goes', () => {
    const copy = rowOf(finding({ rule: 'R1', action: 'DELETE_COPY', actionArgs: { keepReceiptId: R(1), deleteReceiptIds: [R(2)] }, receiptIds: [R(1), R(2)] }, 3), subjects);
    expect(copy.sides.map((s) => [s.role, s.id])).toEqual([['copy', R(2)], ['original', R(1)]]);
    expect(copy.cause).toEqual({ key: 'R1' });
    const extra = rowOf(finding({ rule: 'R6', confidence: 'SUGGESTED', action: 'DELETE_EXTRA', actionArgs: { keepExpenseId: E(1), deleteExpenseId: E(2) }, expenseIds: [E(1), E(2)] }, 4), subjects);
    expect(extra.sides.map((s) => s.id)).toEqual([E(2), E(1)]);
    expect(extra.action).toEqual({ type: 'apply', labelKey: 'act.R6' });
    expect(extra.kind).toBe('copy');
  });

  it('R2: the shared number is the cause; without an expense the pair is recorded from review, with one the server files it', () => {
    const none = rowOf(finding({ rule: 'R2', action: 'FILE_TOGETHER', actionArgs: { receiptIds: [R(1), R(2)], expenseId: null }, receiptIds: [R(1), R(2)] }, 5), subjects);
    expect(none.cause).toEqual({ key: 'R2', vars: { no: 'INV-7' } });
    expect(none.sides.map((s) => s.role)).toEqual(['invoice', 'receipt']);
    expect(none.action).toMatchObject({ type: 'review', labelKey: 'act.R2' });
    const target = rowOf(finding({ rule: 'R2', action: 'FILE_TOGETHER', actionArgs: { receiptIds: [R(1), R(2)], expenseId: E(1) }, receiptIds: [R(1), R(2)], expenseIds: [E(1)] }, 6), subjects);
    expect(target.action).toEqual({ type: 'apply', labelKey: 'act.R5' });
    expect(target.sides.at(-1)?.role).toBe('expense');
  });

  it('R3 opens the review; R4 adds a receipt to that expense; R7 says the amount change or opens the expense', () => {
    expect(rowOf(finding({ rule: 'R3', confidence: 'SUGGESTED', action: 'REVIEW', actionArgs: { receiptId: R(1) }, receiptIds: [R(1)] }, 7), subjects).action).toEqual({ type: 'review', labelKey: 'act.R3', receiptId: R(1) });
    expect(rowOf(finding({ rule: 'R4', confidence: 'SUGGESTED', action: 'ADD_RECEIPT', actionArgs: { expenseId: E(1) }, expenseIds: [E(1)] }, 8), subjects).action).toEqual({ type: 'addReceipt', labelKey: 'act.R4', expenseId: E(1) });
    const amount = rowOf(finding({ rule: 'R7', confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: E(1), field: 'amountMinor', value: '11153' }, expenseIds: [E(1)], receiptIds: [R(1)] }, 9), subjects);
    expect(amount.cause).toEqual({ key: 'R7a', vars: { a: '111.52', b: '111.53' } });
    expect(amount.action).toEqual({ type: 'apply', labelKey: 'act.R7a', vars: { b: '111.53' } });
    const category = rowOf(finding({ rule: 'R7', confidence: 'SUGGESTED', action: 'OPEN_EXPENSE', actionArgs: { expenseId: E(1), field: 'categoryId' }, expenseIds: [E(1)] }, 10), subjects);
    expect(category.cause).toEqual({ key: 'R7c' });
    expect(category.action).toEqual({ type: 'expense', labelKey: 'act.R7c', expenseId: E(1) });
    const vat = rowOf(finding({ rule: 'R7', confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: E(1), field: 'vat' }, expenseIds: [E(1)], receiptIds: [R(1)] }, 11), subjects);
    expect(vat.action).toEqual({ type: 'apply', labelKey: 'act.R7vat' });
  });

  it('an expense a bill posted has no button, only Dismiss', () => {
    const row = rowOf(finding({ rule: 'R7', confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: E(3), field: 'vat' }, expenseIds: [E(3)] }, 12), subjects);
    expect(row.postedByBill).toBe(true);
    expect(row.action).toEqual({ type: 'none' });
  });

  it('never throws for a record the server did not name (a row shows what it has)', () => {
    const row = rowOf(finding({ rule: 'R5', action: 'FILE_ONTO', actionArgs: { receiptId: R(9), expenseId: E(9) }, receiptIds: [R(9)] }, 13));
    expect(row.headline?.vendor).toBeNull();
  });
});

describe('groups: severity order, needs-you first, exact folded after three', () => {
  const exact = (n: number) => finding({ rule: 'R5', action: 'FILE_ONTO', actionArgs: { receiptId: R(1), expenseId: E(1) }, receiptIds: [R(1)], expenseIds: [E(1)], candidates: [{ expenseId: E(1), score: 1, amountMatch: 'exact' }] }, 20 + n);
  const possible = finding({ rule: 'R5', confidence: 'SUGGESTED', action: 'FILE_ONTO', actionArgs: { receiptId: R(1), expenseId: E(2) }, receiptIds: [R(1)], candidates: [{ expenseId: E(2), score: 1, amountMatch: 'fx' }] }, 40);
  const copy = finding({ rule: 'R1', action: 'DELETE_COPY', actionArgs: { keepReceiptId: R(1), deleteReceiptIds: [R(2)] }, receiptIds: [R(1), R(2)] }, 41);
  const detail = finding({ rule: 'R7', confidence: 'SUGGESTED', action: 'OPEN_EXPENSE', actionArgs: { expenseId: E(1), field: 'categoryId' }, expenseIds: [E(1)] }, 42);
  const noreceipt = finding({ rule: 'R4', confidence: 'SUGGESTED', action: 'ADD_RECEIPT', actionArgs: { expenseId: E(1) }, expenseIds: [E(1)] }, 43);
  const all = [detail, noreceipt, ...[1, 2, 3, 4, 5].map(exact), possible, copy];

  it('copies, matches, unfiled, no receipt, details; empty groups are not drawn', () => {
    expect(groupsOf(all, subjects).map((g) => g.kind)).toEqual(['copy', 'match', 'noreceipt', 'detail']);
  });

  it('the possible row comes before the five exact ones, and the exact ones fold after three', () => {
    const match = groupsOf(all, subjects).find((g) => g.kind === 'match')!;
    expect(match.rows[0]!.exact).toBe(false);
    expect(match.shown).toHaveLength(1 + 3);
    expect(match.hidden).toBe(2);
    expect(groupsOf(all, subjects, new Set(['match'])).find((g) => g.kind === 'match')!.hidden).toBe(0);
  });

  it('counts: Fix all takes the sure copies, pairs and matches; everything else needs the person', () => {
    expect(summaryOf(all)).toEqual({ fixAll: 6, need: 3 });
    expect(summaryOf([possible, detail])).toEqual({ fixAll: 0, need: 2 });
    expect(summaryOf([])).toEqual({ fixAll: 0, need: 0 });
  });
});

describe('what the page is', () => {
  const run = { id: id(1), trigger: 'ON_DEMAND', status: 'DONE', startedAt: '', finishedAt: '', counts: null } as const;
  it('first, running, report, empty and the teaser', () => {
    expect(pageStateOf({ access: 'full', run: null, running: false, findings: [] })).toBe('first');
    expect(pageStateOf({ access: 'full', run: null, running: true, findings: [] })).toBe('running');
    expect(pageStateOf({ access: 'full', run, running: false, findings: [] })).toBe('empty');
    expect(pageStateOf({ access: 'full', run, running: true, findings: [exactOne()] })).toBe('report');
    expect(pageStateOf({ access: 'counts', run, running: false })).toBe('counts');
    expect(pageStateOf({ access: 'counts', run: null, running: false })).toBe('first');
  });
  const exactOne = () => finding({ rule: 'R1', action: 'DELETE_COPY' }, 99);

  it('counts per kind for a free plan', () => {
    expect(kindCountsOf({ R1: 2, R2: 1, R3: 3, R4: 4, R5: 5, R6: 1, R7: 6, R8: 2 } as Parameters<typeof kindCountsOf>[0])).toEqual({ copy: 3, samepay: 0, profiles: 2, match: 6, unfiled: 3, noreceipt: 4, billproof: 0, billdue: 0, paywith: 0, cheque: 0, writtenoff: 0, recon: 0, books: 0, detail: 6 });
  });

  it('the banner says nothing for a batch still reading, not checked, or with nothing to say', () => {
    expect(batchBannerOf({ state: 'reading', matched: 0, needYou: 0 })).toBeNull();
    expect(batchBannerOf({ state: 'none', matched: 0, needYou: 0 })).toBeNull();
    expect(batchBannerOf({ state: 'done', matched: 0, needYou: 0 })).toBeNull();
    expect(batchBannerOf({ state: 'done', matched: 17, needYou: 11 })).toEqual({ matched: 17, needYou: 11 });
    expect(batchBannerOf(undefined)).toBeNull();
  });

  it('the events’ buckets follow the contract', () => {
    expect([1, 2, 5, 6, 20, 21].map(countBucket)).toEqual(['one', 'two_to_five', 'two_to_five', 'six_to_twenty', 'six_to_twenty', 'over_twenty']);
    expect([0, 7, 8, 30, 31].map(daysBucket)).toEqual(['within_7_days', 'within_7_days', 'within_30_days', 'within_30_days', 'over_30_days']);
  });
});

describe('MUT-1422: the expense gaps', () => {
  const bill = { billId: id(900), vendor: 'Ramallah Print House', amountMinor: '58500', currency: 'ILS', dueOn: '2026-11-20', paidOn: '2026-11-25' };

  it('R16 (MUT-1575): a Salaries expense with no payslip, grouped with the missing documents, opens the Employees', () => {
    const row = rowOf(finding({ rule: 'R16', confidence: 'SUGGESTED', action: 'ADD_PAYSLIP', actionArgs: { expenseId: E(1), month: '2026-11' }, expenseIds: [E(1)] }, 16), subjects);
    expect(row).toMatchObject({ kind: 'noreceipt', cause: { key: 'R16' }, action: { type: 'addPayslip', expenseId: E(1), month: '2026-11', labelKey: 'act.R16' } });
  });

  it('R10: the expense whose payment was left open opens its drawer, grouped under How was it paid?', () => {
    const row = rowOf(finding({ rule: 'R10', confidence: 'SUGGESTED', action: 'ANSWER_PAID_WITH', actionArgs: { expenseId: E(1) }, expenseIds: [E(1)] }, 10), subjects);
    expect(row).toMatchObject({ kind: 'paywith', cause: { key: 'R10' }, action: { type: 'expense', expenseId: E(1), labelKey: 'act.R10' } });
    expect(row.headline).toMatchObject({ of: 'expense', id: E(1) });
  });

  it('R11: a bill past due draws from the finding itself and opens Pay bill', () => {
    const row = rowOf(finding({ rule: 'R11', confidence: 'SUGGESTED', action: 'PAY_BILL', actionArgs: bill }, 11));
    expect(row).toMatchObject({ kind: 'billdue', cause: { key: 'R11', vars: { date: '2026-11-20' } }, action: { type: 'bill', billId: id(900), pane: 'pay' } });
    expect(row.headline).toMatchObject({ vendor: 'Ramallah Print House', amountMinor: '58500', currency: 'ILS', date: '2026-11-20' });
  });

  it('R12: a paid bill with no קבלה shows its payment day and opens the bill', () => {
    const row = rowOf(finding({ rule: 'R12', confidence: 'SUGGESTED', action: 'ADD_BILL_RECEIPT', actionArgs: bill }, 12));
    expect(row).toMatchObject({ kind: 'billproof', cause: { key: 'R12', vars: { date: '2026-11-25' } }, action: { type: 'bill', billId: id(900), pane: null } });
  });

  it('MUT-1365: an R8 pair is its own group after the copies, with the other side as a profile only and the Keep in sides from the server', () => {
    const base = { rule: 'R8' as const, confidence: 'EXACT' as const, action: 'KEEP_ONE_OF_PAIR' as const, actionArgs: { otherProfileId: 'p-2', thisReceiptId: 'r-8', otherReceiptId: 'r-9' } };
    const both = rowOf(finding({ ...base, otherProfile: { id: 'p-2', name: 'Personal', keepIn: ['here', 'other'], actionable: true } }, 8));
    expect(both.kind).toBe('profiles');
    expect(both.cause).toEqual({ key: 'R8r' });
    expect(both.action).toEqual({ type: 'none' });
    expect(both.headline?.id).toBe('r-8');
    expect(both.pair).toEqual({ of: 'receipt', other: { id: 'p-2', name: 'Personal' }, keepIn: ['here', 'other'] });
    const owns1 = rowOf(finding({ ...base, otherProfile: { id: 'p-2', name: null, keepIn: [], actionable: false } }, 8));
    expect(owns1.pair).toEqual({ of: 'receipt', other: { id: 'p-2', name: null }, keepIn: [] });
    const expensePair = rowOf(finding({ rule: 'R8', confidence: 'SUGGESTED', action: 'KEEP_ONE_OF_PAIR', actionArgs: { otherProfileId: 'p-2', thisExpenseId: E(1), otherExpenseId: E(2) }, expenseIds: [E(1)] }, 9));
    expect(expensePair.pair?.of).toBe('expense');
    expect(expensePair.cause).toEqual({ key: 'R8e' });
    expect(groupsOf([both.finding, finding({ rule: 'R6', confidence: 'SUGGESTED', action: 'DELETE_EXTRA', actionArgs: {}, expenseIds: [E(1), E(2)] }, 6)], subjects).map((g) => g.kind)).toEqual(['copy', 'profiles']);
    expect(summaryOf([both.finding])).toEqual({ fixAll: 0, need: 1 });
  });

  it('R14: a written-off item with its tax invoice opens the Written off list; never in Fix all', () => {
    const f = finding({ rule: 'R14', confidence: 'SUGGESTED', action: 'OPEN_WRITTEN_OFF', actionArgs: { receivableId: id(300), amountMinor: '250000', currency: 'ILS', writtenOffOn: '2026-12-01', taxInvoiceNumber: 1038, customerName: 'Nadi Design' } }, 14);
    const row = rowOf(f, subjects);
    expect(row.kind).toBe('writtenoff');
    expect(row.cause).toEqual({ key: 'R14', vars: { number: '1038' } });
    expect(row.action).toEqual({ type: 'writtenOff', labelKey: 'act.R14' });
    expect(row.headline).toMatchObject({ vendor: 'Nadi Design', amountMinor: '250000', currency: 'ILS', date: '2026-12-01' });
    expect(summaryOf([f])).toEqual({ fixAll: 0, need: 1 });
  });

  it('MUT-2117: R13 opens the cheques; R18 the statement; R19 the statement from its expense; R21 the cheques; R20 applies and names the account', () => {
    expect(rowOf(finding({ rule: 'R13', confidence: 'SUGGESTED', action: 'ADD_CHEQUE_IMAGE', actionArgs: { chequeId: id(1) } }, 13)).action).toEqual({ type: 'cheque', labelKey: 'act.R13' });
    expect(rowOf(finding({ rule: 'R18', confidence: 'SUGGESTED', action: 'REVIEW_STATEMENT_ROW', actionArgs: { readId: 'read-1', rowKey: 'k' } }, 18)).action).toEqual({ type: 'statement', labelKey: 'act.R18', readId: 'read-1' });
    expect(rowOf(finding({ rule: 'R19', confidence: 'SUGGESTED', action: 'REVIEW_EXPENSE_STATEMENT', actionArgs: { expenseId: E(1) }, expenseIds: [E(1)] }, 19), subjects).action).toEqual({ type: 'statement', labelKey: 'act.R19', readId: null });
    expect(rowOf(finding({ rule: 'R21', confidence: 'SUGGESTED', action: 'REVIEW_CHEQUE', actionArgs: { chequeId: id(1) } }, 21)).action).toEqual({ type: 'cheque', labelKey: 'act.R21' });
    const r20 = rowOf(finding({ rule: 'R20', confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: E(1), field: 'paidWith', value: 'CARD', paymentAccountId: 'acc-1' }, expenseIds: [E(1)] }, 20), subjects);
    expect(r20.action).toEqual({ type: 'apply', labelKey: 'act.R20', vars: { accountId: 'acc-1' } });
    expect(r20.cause).toEqual({ key: 'R20', vars: { accountId: 'acc-1' } });
    expect(r20.kind).toBe('recon');
  });

  it('the new groups come after the receipt groups and before the details, none of them in Fix all', () => {
    const findings = [
      finding({ rule: 'R7', confidence: 'SUGGESTED', action: 'OPEN_EXPENSE', actionArgs: { expenseId: E(1) }, expenseIds: [E(1)] }, 1),
      finding({ rule: 'R10', confidence: 'SUGGESTED', action: 'ANSWER_PAID_WITH', actionArgs: { expenseId: E(1) }, expenseIds: [E(1)] }, 2),
      finding({ rule: 'R11', confidence: 'SUGGESTED', action: 'PAY_BILL', actionArgs: bill }, 3),
      finding({ rule: 'R12', confidence: 'SUGGESTED', action: 'ADD_BILL_RECEIPT', actionArgs: bill }, 4),
      finding({ rule: 'R4', confidence: 'SUGGESTED', action: 'ADD_RECEIPT', actionArgs: { expenseId: E(1) }, expenseIds: [E(1)] }, 5),
    ];
    expect(groupsOf(findings, subjects).map((g) => g.kind)).toEqual(['noreceipt', 'billproof', 'billdue', 'paywith', 'detail']);
    expect(summaryOf(findings)).toEqual({ fixAll: 0, need: 5 });
  });
});

describe('MUT-2089: a record gone since the check', () => {
  it('marks the row gone when a record it names is not in subjects, never when the server named none', () => {
    const r4 = (expenseId: string) => finding({ rule: 'R4', confidence: 'SUGGESTED', action: 'ADD_RECEIPT', actionArgs: { expenseId }, expenseIds: [expenseId] }, 90);
    expect(rowOf(r4(E(1)), subjects).gone).toBe(false);
    expect(rowOf(r4(E(9)), subjects).gone).toBe(true);
    expect(rowOf(r4(E(9))).gone).toBe(false);
  });
});

describe('MUT-2093: a same-number group whose amounts differ', () => {
  it('offers no Record as one expense', () => {
    const differing: BooksCheckSubjects = { ...subjects, receipts: { ...subjects.receipts, [R(2)]: { ...subjects.receipts[R(2)]!, totalMinor: '82' } } };
    const row = rowOf(finding({ rule: 'R2', action: 'FILE_TOGETHER', actionArgs: { receiptIds: [R(1), R(2)], expenseId: null }, receiptIds: [R(1), R(2)] }, 91), differing);
    expect(row.action).toEqual({ type: 'none' });
  });
});
