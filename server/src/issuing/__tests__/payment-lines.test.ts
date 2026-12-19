import { describe, expect, it } from 'vitest';
import type { IssuedPaymentLine } from '../../repositories/ports.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { cashLimitWarning, changeMinorOf, legacyPaymentLines, lineInputsOf, linesOfDocument, mirrorOf, paymentIdsOf, paymentLineRows, paymentLinesBucket } from '../payment-lines.js';

/** MUT-1481 (ADR-534): what a payment line means, the same for both stores, the route, the uniform file and the PDF. */
const composed = { grossMinor: 11_800n } as never;
const line = (over: Partial<IssuedPaymentLine> = {}) => ({ method: 'CASH' as const, amountMinor: 11_800n, receivedOn: '2026-12-12', reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, ...over });

describe('payment lines', () => {
  it('an issue with the single `payment` is one line for the gross; `paymentLines` are taken as they are', () => {
    expect(lineInputsOf({ payment: { method: 'BANK', reference: 'R', receivedOn: '2026-12-12' }, composed })).toEqual([line({ method: 'BANK', reference: 'R' })]);
    expect(lineInputsOf({ payment: null, composed })).toEqual([]);
    const two = [line({ amountMinor: 800n }), line({ method: 'CARD', amountMinor: 11_000n })];
    expect(lineInputsOf({ payment: null, paymentLines: two, composed })).toBe(two);
  });

  it('MUT-1322: with withholding, the single `payment` is one line for the money (gross − withheld)', () => {
    expect(lineInputsOf({ payment: { method: 'BANK', reference: null, receivedOn: '2026-12-12' }, composed, withheldMinor: 800n })).toEqual([line({ method: 'BANK', amountMinor: 11_000n })]);
  });

  it('rows are numbered from 0 and carry the Payment and cheque each line stands on', () => {
    const rows = paymentLineRows([line(), line({ method: 'CARD' })], [{ paymentId: 'p1', chequeId: null }, { paymentId: 'p2', chequeId: null }]);
    expect(rows.map((r) => [r.index, r.paymentId])).toEqual([[0, 'p1'], [1, 'p2']]);
    expect(paymentIdsOf({ paymentId: 'p1', paymentLines: rows })).toEqual(['p1', 'p2']);
  });

  it('a document from before reads one line from paymentDetails, for its gross (the backfill\'s row)', () => {
    const cheque = { number: '1', bankCode: '12', branch: '600', account: '9', maturityOn: '2026-12-20' };
    const doc = { paymentDetails: { method: 'CHEQUE' as const, reference: '', receivedOn: '2026-12-01', cheque }, grossMinor: 5_000n, paymentId: 'p9', paymentLines: [] };
    expect(legacyPaymentLines(doc)).toEqual([{ index: 0, method: 'CHEQUE', amountMinor: 5_000n, receivedOn: '2026-12-01', reference: null, cheque, cardLast4: null, cardIssuer: null, tenderedMinor: null, paymentId: 'p9', chequeId: null }]);
    expect(linesOfDocument(doc)).toHaveLength(1);
    expect(legacyPaymentLines({ paymentDetails: null, grossMinor: 5_000n, paymentId: null })).toEqual([]);
  });

  it('line 0 is the paymentDetails mirror', () => {
    expect(mirrorOf(line({ method: 'CARD', reference: 'x', cardLast4: '1234' }))).toEqual({ method: 'CARD', reference: 'x', receivedOn: '2026-12-12' });
    expect(mirrorOf(undefined)).toBeNull();
  });

  it('change is tendered − amount on a cash line only, and never otherwise', () => {
    expect(changeMinorOf(line({ amountMinor: 700n, tenderedMinor: 1_000n }))).toBe(300n);
    expect(changeMinorOf(line({ tenderedMinor: null }))).toBe(0n);
    expect(changeMinorOf(line({ method: 'CARD', tenderedMinor: 99_999n }))).toBe(0n);
  });

  it('buckets the line count for document_issued', () => {
    expect([1, 2, 3, 4, 24].map(paymentLinesBucket)).toEqual(['one', 'two_to_three', 'two_to_three', 'four_plus', 'four_plus']);
  });

  describe('the cash-limit warning (L5)', () => {
    const limits = IL_PACK.cashLimits;
    it('Israel: on both sides of 6,000 ₪, for a business, a person and a walk-in; only cash counts', () => {
      expect(cashLimitWarning(limits, [line({ amountMinor: 600_000n })], 'BUSINESS', 'ILS')).toBeNull();
      expect(cashLimitWarning(limits, [line({ amountMinor: 600_001n })], 'BUSINESS', 'ILS')).toEqual({ code: 'CASH_OVER_LIMIT', limitMinor: 600_000n, currency: 'ILS' });
      expect(cashLimitWarning(limits, [line({ amountMinor: 400_000n }), line({ amountMinor: 300_000n })], 'PERSON', 'ILS')?.code).toBe('CASH_OVER_LIMIT');
      expect(cashLimitWarning(limits, [line({ amountMinor: 700_000n })], null, 'ILS')?.code).toBe('CASH_OVER_LIMIT');
      expect(cashLimitWarning(limits, [line({ amountMinor: 100_000n }), line({ method: 'CARD', amountMinor: 900_000n })], null, 'ILS')).toBeNull();
    });
    it('a pack with no cash limits never warns, nor does another currency', () => {
      expect(cashLimitWarning(undefined, [line({ amountMinor: 99_999_999n })], null, 'ILS')).toBeNull();
      expect(cashLimitWarning(limits, [line({ amountMinor: 99_999_999n })], null, 'USD')).toBeNull();
    });
    it('the figures stay marked unverified until confirmed', () => {
      expect(limits).toMatchObject({ verified: false });
      expect(limits!.source).toContain('[verify on official source]');
    });
  });
});
