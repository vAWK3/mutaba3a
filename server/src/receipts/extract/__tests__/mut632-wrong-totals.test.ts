import { describe, expect, it } from 'vitest';
import type { ReceiptSuggestion } from '../../../repositories/ports.js';
import { extractReceipt } from '../extract.js';
import { receipt } from './fixtures.js';

/** MUT-632 (the allocation invoices of the real bench): a pre-VAT total printed first and a coincidental vote are not the total. Synthetic text only. */

const read = (rows: Parameters<typeof receipt>[0]): ReceiptSuggestion => extractReceipt({ lines: receipt(rows) }, { readerVersion: 'server-ocr-test-1' });
const value = <K extends keyof ReceiptSuggestion>(s: ReceiptSuggestion, key: K) => (s[key] as { value: unknown } | undefined)?.value;

describe('MUT-632: the amount before VAT, labelled as a total, beside the total with VAT', () => {
  it('reads סה"כ לתשלום when its VAT row lost the amount to OCR', () => {
    const s = read(['חשבונית מס קבלה', 'תאריך: 07/09/2026', 'עבור שירות 32,269.83 32,269.83', { text: 'סה"כ 32,269.83', conf: 0.865 }, 'מע"מ 18% ₪', { text: 'סה"כ לתשלום 38,078.40', conf: 0.863 }, { text: '| סה"כ 38,078.40', conf: 0.77 }]);
    expect(value(s, 'totalMinor')).toBe('3807840');
  });

  it('keeps a lone labelled total that no other labelled amount is the VAT-inclusive form of', () => {
    expect(value(read(['חשבונית מס', 'סה"כ 32,269.83', 'מע"מ 18% ₪']), 'totalMinor')).toBe('3226983');
  });
});

describe('MUT-632: a voted total smaller than a printed amount', () => {
  it('suggests no total when only item amounts coincide, and a larger amount is printed', () => {
    const s = read(['פריט א 100.00', 'פריט ב 119.49', 'פריט ג 200.00', 'פריט ד 219.49', 'פריט ה 19.49', 'פריט ו 1,000.00']);
    expect(value(s, 'totalMinor')).toBeUndefined();
  });

  it('still reads a total below an item amount when the receipt prints a discount', () => {
    const s = read(['Center', 'Item 450.00', 'Discount 11.25', 'Items 3', 'Net 438.75', 'Paid in advance 395.00', 'Left 43.75']);
    expect(value(s, 'totalMinor')).toBe('43875');
  });
});
