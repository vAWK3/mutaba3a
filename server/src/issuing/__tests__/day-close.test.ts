import { describe, expect, it } from 'vitest';
import { dayCloseFigures, dayCloseWindow, type DayCloseDocument, type DayCloseRanges } from '../day-close.js';

const doc = (docType: DayCloseDocument['docType'], number: number, over: Partial<DayCloseDocument> = {}): DayCloseDocument => ({
  docType, number, currency: 'ILS', grossMinor: 11_800n, netMinor: 10_000n, vatMinor: 1_800n, payments: docType === 'CREDIT_NOTE' ? [] : [{ method: 'CASH', amountMinor: 11_800n }], refund: null, ...over,
});
const cash = { currency: 'ILS', openingFloatMinor: 5_000n };

describe('day close figures (MUT-1274)', () => {
  it('totals per currency, money in by method, credit notes and their refunds, and the cash expected', () => {
    const f = dayCloseFigures(null, [
      doc('TAX_INVOICE_RECEIPT', 1),
      doc('TAX_INVOICE_RECEIPT', 2, { payments: [{ method: 'CARD', amountMinor: 11_800n }] }),
      doc('RECEIPT', 7, { currency: 'USD', payments: [{ method: 'BANK', amountMinor: 11_800n }] }),
      doc('CREDIT_NOTE', 3, { grossMinor: 2_000n, refund: { method: 'CASH', amountMinor: 2_000n } }),
    ], cash);
    expect(f.totals.map((t) => t.currency)).toEqual(['ILS', 'USD']);
    expect(f.totals[0]).toMatchObject({ count: 2, grossMinor: 23_600n, vatMinor: 3_600n, byMethod: { CASH: 11_800n, CARD: 11_800n, BANK: 0n }, creditNotes: { count: 1, grossMinor: 2_000n }, refunds: { CASH: 2_000n } });
    expect(f.expectedCashMinor).toBe(5_000n + 11_800n - 2_000n);
    expect(f.ranges.TAX_INVOICE_RECEIPT).toEqual({ from: 1, to: 2, count: 2 });
  });

  it('an empty day keeps where the next close starts', () => {
    const previous: DayCloseRanges = { TAX_INVOICE_RECEIPT: { from: 1, to: 4, count: 4 }, RECEIPT: { from: null, to: null, count: 0 }, CREDIT_NOTE: { from: null, to: 2, count: 0 } };
    const f = dayCloseFigures(previous, [], { currency: 'ILS', openingFloatMinor: null });
    expect(f.ranges.TAX_INVOICE_RECEIPT).toEqual({ from: null, to: 4, count: 0 });
    expect(f.ranges.CREDIT_NOTE).toEqual({ from: null, to: 2, count: 0 });
    expect([f.totals, f.expectedCashMinor]).toEqual([[], 0n]);
    expect(dayCloseWindow(f.ranges, { TAX_INVOICE_RECEIPT: 9 })[0]).toEqual({ docType: 'TAX_INVOICE_RECEIPT', after: 4, before: 9 });
  });
});
