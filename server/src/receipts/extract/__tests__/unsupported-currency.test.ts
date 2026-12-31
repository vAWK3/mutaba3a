import { describe, expect, it } from 'vitest';
import type { ReceiptSuggestion } from '../../../repositories/ports.js';
import { ReceiptSuggestionSchema } from '../../../schemas.js';
import { extractReceipt } from '../extract.js';
import { fillAbsent } from '../merge.js';
import { receipt } from './fixtures.js';

/** MUT-633: a receipt in a currency MTB3A doesn't take says so, instead of leaving the currency to a silent fallback. */

const read = (rows: Parameters<typeof receipt>[0]): ReceiptSuggestion => extractReceipt({ lines: receipt(rows) }, { readerVersion: 'server-ocr-test-1' });
const value = <K extends keyof ReceiptSuggestion>(s: ReceiptSuggestion, key: K) => (s[key] as { value: unknown } | undefined)?.value;

describe('MUT-633: unsupportedCurrency', () => {
  it('names SAR on a Wise screenshot and leaves currency out', () => {
    const s = read(['Wise', 'Received from Google', '+ 0.18 SAR', '9 November 2026']);
    expect(value(s, 'unsupportedCurrency')).toBe('SAR');
    expect(s.currency).toBeUndefined();
  });

  it.each([
    ['Total 120.00 SAR', 'SAR'],
    ['Total 45.00 AED', 'AED'],
    ['Total 300.00 QAR', 'QAR'],
    ['Total 12.000 BHD', 'BHD'],
    ['المجموع 80.00 ر.س', 'SAR'],
  ])('names the code on %s', (total, code) => {
    const s = read(['Some shop', total]);
    expect(value(s, 'unsupportedCurrency')).toBe(code);
    expect(s.currency).toBeUndefined();
  });

  it('is absent on a shekel receipt, a dollar receipt and a receipt naming no currency', () => {
    expect(read(['שופרסל', 'סה"כ ₪15.40']).unsupportedCurrency).toBeUndefined();
    expect(read(['Shop', 'Total $20.00']).unsupportedCurrency).toBeUndefined();
    expect(read(['Shop', 'Total 20.00']).unsupportedCurrency).toBeUndefined();
  });

  it('stays absent when a word names a currency without saying which (a riyal could be several)', () => {
    expect(read(['متجر', 'المجموع 50.00 ريال']).unsupportedCurrency).toBeUndefined();
  });

  it('is part of the API shape and survives the fill-absent merge', () => {
    const incoming = { readerVersion: 'r1', unsupportedCurrency: { value: 'SAR', source: 'ocr', confidence: 0.9 } } as ReceiptSuggestion;
    expect(ReceiptSuggestionSchema.safeParse(incoming).success).toBe(true);
    const { merged, added } = fillAbsent(null, incoming);
    expect(merged.unsupportedCurrency?.value).toBe('SAR');
    expect(added).toContain('unsupportedCurrency');
  });
});
