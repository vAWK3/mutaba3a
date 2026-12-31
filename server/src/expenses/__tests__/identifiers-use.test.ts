import { r8Findings } from '../../books-check/rules/r8-cross-profile.js';
import { describe, expect, it } from 'vitest';
import { expense, receipt, snapshot } from '../../books-check/__fixtures__/build.js';
import { runBooksCheck } from '../../books-check/engine.js';
import { readOrderNumber, readPaymentNumber } from '../../receipts/extract/docno.js';
import { receipt as printed } from '../../receipts/extract/__tests__/fixtures.js';
import { orderedRows } from '../../receipts/extract/rows.js';
import { compareNumbers, normalizeDocumentNumber, numbersOf, type DocumentNumber } from '../identifiers.js';
import { compareAll, matchScore } from '../similarity.js';

/** MUT-2764: the numbers a document prints are read by kind, and speak before the amount and the date. */
const paid = (value: string): DocumentNumber => ({ kind: 'PAYMENT', value, sure: true });
const invoice = (value: string): DocumentNumber => ({ kind: 'INVOICE', value, sure: true });
const probe = (over: Partial<Parameters<typeof matchScore>[0]> = {}) => ({ amountMinor: 1200n, currency: 'ILS', occurredOn: '2026-11-03', vendor: 'Ministry of Justice', ...over });
const findings = (expenses: ReturnType<typeof expense>[], receipts: ReturnType<typeof receipt>[] = []) => runBooksCheck(snapshot({ expenses, receipts })).findings.filter((f) => f.rule === 'R6');
const on = (id: string, expenseId: string, numbers: DocumentNumber[], totalMinor: bigint, currency = 'ILS') => receipt({ id, filingStatus: 'FILED', expenseId, totalMinor, currency, numbers });

describe('reading the order and payment numbers', () => {
  const read = (lines: Parameters<typeof printed>[0]) => {
    const rows = orderedRows(printed(lines));
    return { order: readOrderNumber(rows)?.value ?? null, payment: readPaymentNumber(rows)?.value ?? null };
  };
  it.each([
    ['Hebrew', ['משרד המשפטים', 'מספר אסמכתא: 88412031', 'סה"כ ₪12.00'], { order: null, payment: '88412031' }],
    ['Arabic', ['متجر القدس', 'رقم الطلب: 55102', 'رقم العملية: 7734190', 'المجموع 12.00'], { order: '55102', payment: '7734190' }],
    ['English', ['Online Store', 'Order number: AB-10442', 'Confirmation number: 99812770', 'Total 12.00'], { order: 'AB-10442', payment: '99812770' }],
    ['a customer number only', ['Power Co', 'Customer no: 4410021', 'Total 12.00'], { order: null, payment: null }],
  ] as const)('%s', (_name, lines, expected) => {
    expect(read([...lines])).toEqual(expected);
  });
});

describe('comparing', () => {
  it('reads Arabic digits and leading zeros as the same number', () => {
    expect(normalizeDocumentNumber('INV-٠٠٤٧٨٢٠')).toBe(normalizeDocumentNumber('47820'));
  });

  it('an unsure number and a number of unknown kind that differs decide nothing', () => {
    const unsure = numbersOf({ documentNumber: { value: '47820', confidence: 0.6 } }, 'TAX_INVOICE');
    expect(compareNumbers(unsure, [invoice('47820')]).says).toBe('unknown');
    const unkinded = numbersOf({ documentNumber: { value: '11111', confidence: 0.9 } }, null);
    expect(compareNumbers(unkinded, [invoice('22222')]).says).toBe('unknown');
    expect(compareNumbers(unkinded, [invoice('11111')]).says).toBe('same');
  });

  it('two payments of one total with different confirmation numbers are not one purchase', () => {
    expect(matchScore(probe({ numbers: [paid('111111')] }), { ...probe({ numbers: [paid('222222')] }), vendor: 'Ministry of Justice' }).matches).toBe(false);
  });

  it('one invoice in USD and in ILS is one purchase, and only for one vendor', () => {
    const dollars = { ...probe({ currency: 'USD', amountMinor: 2000n, occurredOn: '2026-10-25', numbers: [invoice('47820')] }), vendor: 'Ministry of Justice' };
    expect(matchScore(probe({ numbers: [invoice('47820')] }), dollars)).toMatchObject({ matches: true, sameNumber: { value: '47820' } });
    expect(matchScore(probe({ numbers: [invoice('47820')] }), { ...dollars, vendor: 'Garage' }).matches).toBe(false);
  });
});

describe('Books check', () => {
  const two = (a: bigint, b: bigint) => [
    expense({ id: 'x1', occurredOn: '2026-10-05', amountMinor: a, vendor: 'Ministry of Justice', receiptIds: ['r1'] }),
    expense({ id: 'x2', occurredOn: '2026-11-05', amountMinor: b, vendor: 'Ministry of Justice', receiptIds: ['r2'] }),
  ];

  it('raises two expenses that carry one number, whatever their dates and currencies, and says which', () => {
    const [first, second] = two(2000n, 7400n);
    const [found] = findings([{ ...first!, currency: 'USD' }, second!], [on('r1', 'x1', [invoice('47820')], 2000n, 'USD'), on('r2', 'x2', [invoice('47820')], 7400n)]);
    expect(found!.actionArgs).toMatchObject({ sameNumber: '47820', sameNumberKind: 'INVOICE' });
  });

  it('takes a number printed on bills of different totals as the vendor’s own', () => {
    expect(findings(two(2000n, 7400n), [on('r1', 'x1', [invoice('4600')], 2000n), on('r2', 'x2', [invoice('4600')], 7400n)])).toEqual([]);
  });

  it('does not raise two look-alikes whose confirmation numbers differ', () => {
    const pair = two(1200n, 1200n).map((e) => ({ ...e, occurredOn: '2026-11-05' }));
    expect(findings(pair, [on('r1', 'x1', [paid('111111')], 1200n), on('r2', 'x2', [paid('222222')], 1200n)])).toEqual([]);
    expect(findings(pair, [on('r1', 'x1', [], 1200n), on('r2', 'x2', [], 1200n)])).toHaveLength(1);
  });

  it('does not raise a monthly subscription that prints one order number and a new invoice number each time', () => {
    const order: DocumentNumber = { kind: 'ORDER', value: '55001', sure: true };
    const monthly = two(4900n, 4900n);
    const receipts = [on('r1', 'x1', [invoice('47820'), order], 4900n), on('r2', 'x2', [invoice('47911'), order], 4900n)];
    expect(findings(monthly, receipts)).toEqual([]);
    expect(findings(monthly.map((e) => ({ ...e, occurredOn: '2026-11-05' })), receipts)).toEqual([]);
  });
});

/** Upload review and email intake: every receipt that arrives is To review, and R2 is what says it is already recorded. */
describe('a receipt that arrives', () => {
  const vendor = 'Ministry of Justice';
  const filedExpense = expense({ id: 'x1', occurredOn: '2026-10-05', amountMinor: 7400n, vendor });
  const filed = (numbers: DocumentNumber[], over: Partial<ReturnType<typeof receipt>> = {}) =>
    receipt({ id: 'r1', filingStatus: 'FILED', expenseId: 'x1', vendorName: vendor, date: '2026-10-05', totalMinor: 7400n, currency: 'ILS', numbers, ...over });
  const arriving = (numbers: DocumentNumber[], over: Partial<ReturnType<typeof receipt>> = {}) =>
    receipt({ id: 'r2', vendorName: vendor, date: '2026-11-20', totalMinor: 2000n, currency: 'USD', numbers, ...over });
  const r2 = (receipts: ReturnType<typeof receipt>[]) => runBooksCheck(snapshot({ receipts, expenses: [filedExpense] })).findings.filter((f) => f.rule === 'R2');

  it('is offered onto the expense that carries its invoice number, in another currency and weeks later', () => {
    const [found] = r2([filed([invoice('47820')]), arriving([invoice('47820')])]);
    expect(found).toMatchObject({ confidence: 'SUGGESTED', action: 'FILE_TOGETHER', actionArgs: { expenseId: 'x1', sameNumber: '47820', sameNumberKind: 'INVOICE' } });
  });

  it('is not offered for the same number from another vendor, or one read without confidence', () => {
    expect(r2([filed([invoice('47820')]), arriving([invoice('47820')], { vendorName: 'Garage' })])).toEqual([]);
    expect(r2([filed([invoice('47820')]), arriving([{ ...invoice('47820'), sure: false }])])).toEqual([]);
  });

  it('is not offered for a number the vendor prints on bills of different totals', () => {
    const older = filed([invoice('4600')], { id: 'r0', expenseId: null, filingStatus: 'FILED', totalMinor: 900n });
    expect(r2([older, filed([invoice('4600')]), arriving([invoice('4600')], { currency: 'ILS' })])).toEqual([]);
  });

  it('of a second ₪12 payment with its own confirmation number is not the first one again', () => {
    const same = { date: '2026-10-05', totalMinor: 1200n, currency: 'ILS' };
    expect(r2([filed([paid('111111')], same), arriving([paid('222222')], same)])).toEqual([]);
  });

  it('of the payment for an invoice is one purchase with it, told apart from a duplicate', () => {
    const order: DocumentNumber = { kind: 'ORDER', value: '55001', sure: true };
    const [found] = r2([filed([invoice('47820'), order]), arriving([{ kind: 'RECEIPT', value: '1200', sure: true }, order])]);
    expect(found).toMatchObject({ actionArgs: { expenseId: 'x1', relation: 'invoice_receipt' } });
  });

  it('of a credit note is never filed as a second paper of the purchase it cancels', () => {
    const same = { date: '2026-10-05', totalMinor: 7400n, currency: 'ILS', documentKind: 'CREDIT_NOTE' as const };
    expect(r2([filed([invoice('47820')]), arriving([{ kind: 'CREDIT_NOTE', value: '77', sure: true }, { ...invoice('47820'), refersTo: true }], same)])).toEqual([]);
    expect(r2([filed([]), arriving([], same)])).toEqual([]);
  });
});

describe('the same purchase saved in two profiles (R8)', () => {
  const mine = expense({ id: 'x1', vendor: 'Static Sites', amountMinor: 7400n, occurredOn: '2026-09-01' });
  const theirs = (over: Partial<Parameters<typeof expense>[0]> = {}) => expense({ id: 'y1', vendor: 'Static Sites', amountMinor: 2000n, currency: 'USD', occurredOn: '2026-10-01', ...over });
  const run = (other: ReturnType<typeof theirs>, a: DocumentNumber[], b: DocumentNumber[]) =>
    r8Findings([], [mine], new Set(), [{ profileId: 'p2', receipts: [], expenses: [other], papers: [{ expenseId: other.id, numbers: b }] }], new Map([[mine.id, a]]));
  const num = (value: string, more: Partial<DocumentNumber> = {}): DocumentNumber => ({ kind: 'INVOICE', value, sure: true, ...more });

  it('raises one number across profiles, whatever the amount and date, and says which', () => {
    expect(run(theirs(), [num('47820')], [num('INV-47820')])).toEqual([expect.objectContaining({ confidence: 'SUGGESTED', actionArgs: { otherProfileId: 'p2', thisExpenseId: 'x1', otherExpenseId: 'y1', sameNumber: '47820', sameNumberKind: 'INVOICE' } })]);
  });
  it('does not raise two numbers that differ, however alike the rest', () => {
    const twin = theirs({ amountMinor: 7400n, currency: mine.currency, occurredOn: mine.occurredOn });
    expect(run(twin, [num('47820')], [num('47821')])).toEqual([]);
    expect(run(twin, [num('47820', { sure: false })], [num('47821')])).toHaveLength(1);
    expect(run(twin, [], [])).toHaveLength(1);
  });
});

describe('what two documents of one purchase are called (MUT-2764)', () => {
  const probeOf = (numbers: DocumentNumber[]) => ({ amountMinor: 7400n, currency: 'ILS', occurredOn: '2026-10-01' as const, vendor: 'Static Sites', numbers });
  const inv: DocumentNumber = { kind: 'INVOICE', value: '47820', sure: true };
  const order: DocumentNumber = { kind: 'ORDER', value: 'A-991', sure: true };

  it('an invoice and the receipt that pays it: one purchase, offered as such', () => {
    const match = matchScore(probeOf([inv, order]), probeOf([{ kind: 'RECEIPT', value: '2211', sure: true }, order]));
    expect(match).toMatchObject({ matches: true, relation: 'invoice_receipt', sameNumber: { value: 'A-991' } });
  });
  it('a partial credit note does not make the invoice’s number the vendor’s own, whatever kind the invoice’s was read as', () => {
    const [found] = compareAll(probeOf([{ kind: 'CREDIT_NOTE', value: '31', sure: true }, { ...inv, refersTo: true }]), [{ ...probeOf([{ kind: 'DOCUMENT', value: '47820', sure: true }]), amountMinor: 9900n }]);
    expect(found!.match).toMatchObject({ matches: false, relation: 'credit_note' });
  });
  it('a credit note and its invoice: linked, never a match', () => {
    const match = matchScore(probeOf([{ kind: 'CREDIT_NOTE', value: '31', sure: true }, { ...inv, refersTo: true }]), probeOf([inv]));
    expect(match).toMatchObject({ matches: false, relation: 'credit_note', linked: { value: '47820' } });
  });
});
