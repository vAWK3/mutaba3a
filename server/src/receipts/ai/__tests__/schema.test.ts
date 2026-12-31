import { describe, expect, it } from 'vitest';
import { parsePickCategory, parseRecordReceipt, type AiParseContext } from '../schema.js';

/** MUT-1009: the record_receipt tool's input, read field by field; anything invalid is dropped on its own. */
const CATEGORY = '5b3f6c1e-2a4d-4e8f-9a1b-0c2d3e4f5a6b';
const ctx: AiParseContext = { readerVersion: 'ai-haiku55-1', receivedOn: '2026-12-01', fallbackCurrency: null, categoryIds: new Set([CATEGORY]) };
const sure = { date: 0.9, total: 0.9, currency: 0.9, vat: 0.9, vatRateBasisPoints: 0.9, vendorName: 0.9, categoryId: 0.9 };
const ai = <T>(value: T, confidence = 0.9) => ({ value, source: 'ai', confidence });

describe('parseRecordReceipt', () => {
  it('a full, valid answer becomes ai-sourced suggestion fields in minor units', () => {
    const read = parseRecordReceipt({ date: '2026-11-30', total: '184.90', currency: 'ils', vat: '28.20', vatRateBasisPoints: 1800, vendorName: '  Cafe Yafa ', categoryId: CATEGORY, confidence: sure }, ctx);
    expect(read).toEqual({
      suggestion: {
        readerVersion: 'ai-haiku55-1',
        date: ai('2026-11-30'),
        totalMinor: ai('18490'),
        currency: ai('ILS'),
        vatMinor: ai('2820'),
        vatRateBasisPoints: ai(1800),
        vendorName: ai('Cafe Yafa'),
      },
      categoryId: ai(CATEGORY),
    });
  });

  it('invalid fields are dropped one by one; the valid ones stay', () => {
    const read = parseRecordReceipt(
      { date: '30/11/2026', total: '184.90', currency: 'ILS', vat: 'lots', vatRateBasisPoints: 18.5, vendorName: '', categoryId: 'not-a-uuid', confidence: sure },
      ctx,
    );
    expect(read?.suggestion).toEqual({ readerVersion: 'ai-haiku55-1', totalMinor: ai('18490'), currency: ai('ILS') });
    expect(read?.categoryId).toBeUndefined();
  });

  it('a field without a confidence, or under the 0.6 floor, is dropped', () => {
    const read = parseRecordReceipt({ date: '2026-11-30', total: '10.00', vendorName: 'Shop', confidence: { date: 0.59, vendorName: 'high' } }, ctx);
    expect(read?.suggestion).toEqual({ readerVersion: 'ai-haiku55-1' });
  });

  it('a date outside the receipt window (two years back, a day ahead of the upload) is dropped', () => {
    expect(parseRecordReceipt({ date: '2026-12-03', confidence: sure }, ctx)?.suggestion.date).toBeUndefined();
    expect(parseRecordReceipt({ date: '2024-11-01', confidence: sure }, ctx)?.suggestion.date).toBeUndefined();
    expect(parseRecordReceipt({ date: '2026-02-30', confidence: sure }, ctx)?.suggestion.date).toBeUndefined();
    expect(parseRecordReceipt({ date: '2026-12-02', confidence: sure }, ctx)?.suggestion.date).toEqual(ai('2026-12-02'));
  });

  it('JOD totals are in fils (three decimals); a total without a currency takes the stored one\'s scale', () => {
    expect(parseRecordReceipt({ total: '12.345', currency: 'JOD', confidence: sure }, ctx)?.suggestion.totalMinor).toEqual(ai('12345'));
    expect(parseRecordReceipt({ total: '12.345', confidence: sure }, { ...ctx, fallbackCurrency: 'JOD' })?.suggestion.totalMinor).toEqual(ai('12345'));
    // No currency anywhere: two decimals, and three are refused rather than guessed (as OCR).
    expect(parseRecordReceipt({ total: '12.345', confidence: sure }, ctx)?.suggestion.totalMinor).toBeUndefined();
    expect(parseRecordReceipt({ total: 42.5, confidence: sure }, ctx)?.suggestion.totalMinor).toEqual(ai('4250'));
  });

  it('a currency MTB3A doesn\'t take is said as unsupported, never as the currency', () => {
    const read = parseRecordReceipt({ total: '10.00', currency: 'GBP', confidence: sure }, ctx);
    expect(read?.suggestion).toEqual({ readerVersion: 'ai-haiku55-1', unsupportedCurrency: ai('GBP'), totalMinor: ai('1000') });
  });

  it('an unsure currency other than the stored one leaves the amounts out (their scale is unknown)', () => {
    const read = parseRecordReceipt({ total: '10.000', currency: 'JOD', confidence: { ...sure, currency: 0.3 } }, { ...ctx, fallbackCurrency: 'ILS' });
    expect(read?.suggestion.totalMinor).toBeUndefined();
    expect(read?.suggestion.currency).toBeUndefined();
  });

  it('a VAT not below the total is dropped; zero totals are dropped', () => {
    expect(parseRecordReceipt({ total: '10.00', vat: '10.00', currency: 'ILS', confidence: sure }, ctx)?.suggestion.vatMinor).toBeUndefined();
    expect(parseRecordReceipt({ total: '0.00', currency: 'ILS', confidence: sure }, ctx)?.suggestion.totalMinor).toBeUndefined();
  });

  it('a category id not in the profile\'s list is dropped', () => {
    expect(parseRecordReceipt({ categoryId: '00000000-0000-4000-8000-000000000000', confidence: sure }, ctx)?.categoryId).toBeUndefined();
  });

  it('reads the order and payment numbers of a hand-made answer, each dropped on its own when unsure or malformed (MUT-2764)', () => {
    const read = parseRecordReceipt({ orderNumber: 'A-99120', paymentNumber: '552310', confidence: { orderNumber: 0.9, paymentNumber: 0.9 } }, ctx);
    expect(read?.suggestion).toMatchObject({ orderNumber: ai('A-99120', 0.9), paymentNumber: ai('552310', 0.9) });
    const unsure = parseRecordReceipt({ orderNumber: 'A-99120', paymentNumber: 'no number', confidence: { orderNumber: 0.3, paymentNumber: 0.9 } }, ctx);
    expect(unsure?.suggestion.orderNumber).toBeUndefined();
    expect(unsure?.suggestion.paymentNumber).toBeUndefined();
  });

  it('anything but an object is no answer (the caller\'s `invalid`)', () => {
    for (const raw of [null, 'text', 42, ['a']]) expect(parseRecordReceipt(raw, ctx)).toBeNull();
  });
});

describe('parsePickCategory (MUT-1010)', () => {
  const ids = new Set([CATEGORY]);
  it('a listed id with a confident answer becomes an ai-sourced field', () => {
    expect(parsePickCategory({ categoryId: CATEGORY, confidence: 0.876 }, ids)).toEqual(ai(CATEGORY, 0.88));
  });

  it('an unlisted, malformed or unsure pick, or no answer, is no category', () => {
    expect(parsePickCategory({ categoryId: '00000000-0000-4000-8000-000000000000', confidence: 0.9 }, ids)).toBeNull();
    expect(parsePickCategory({ categoryId: 'food', confidence: 0.9 }, ids)).toBeNull();
    expect(parsePickCategory({ categoryId: CATEGORY, confidence: 0.2 }, ids)).toBeNull();
    expect(parsePickCategory({ categoryId: CATEGORY }, ids)).toBeNull();
    expect(parsePickCategory({}, ids)).toBeNull();
    for (const raw of [null, 'text', ['a']]) expect(parsePickCategory(raw, ids)).toBeNull();
  });
});
