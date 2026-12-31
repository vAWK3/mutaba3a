import { describe, expect, it } from 'vitest';
import { expense, receipt, snapshot } from '../../books-check/__fixtures__/build.js';
import { runBooksCheck } from '../../books-check/engine.js';
import { readOrderNumber, readPaymentNumber } from '../../receipts/extract/docno.js';
import { receipt as printed } from '../../receipts/extract/__tests__/fixtures.js';
import { orderedRows } from '../../receipts/extract/rows.js';
import { compareNumbers, normalizeDocumentNumber, numbersOf, type DocumentNumber } from '../identifiers.js';
import { matchScore } from '../similarity.js';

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
