import { describe, expect, it } from 'vitest';
import type { ReceiptSuggestion } from '../../../repositories/ports.js';
import { extractReceipt } from '../extract.js';
import { hasEmbeddedLatin } from '../normalize.js';
import { receipt } from './fixtures.js';

/** MUT-632, MUT-636, MUT-637: reading fixes found in the production check. Synthetic text only. */

const read = (rows: Parameters<typeof receipt>[0]): ReceiptSuggestion => extractReceipt({ lines: receipt(rows) }, { readerVersion: 'server-ocr-test-1' });
const value = <K extends keyof ReceiptSuggestion>(s: ReceiptSuggestion, key: K) => (s[key] as { value: unknown } | undefined)?.value;

describe('MUT-632: Hebrew labels printed without their quotes', () => {
  it('reads a fuel total labelled סהכ with בשח for shekels', () => {
    const s = read(['תחנת דלק', 'תאריך: 11/11/2026', 'סהכ בשח 317.19']);
    expect(value(s, 'totalMinor')).toBe('31719');
    expect(value(s, 'currency')).toBe('ILS');
  });

  it('treats an unquoted ללא מעמ row as the pre-VAT amount, not the total', () => {
    const s = read(['תחנת דלק', 'סהכ ללא מעמ 100.00', 'מעמ 18% 18.00', 'סהכ בשח 118.00']);
    expect(value(s, 'totalMinor')).toBe('11800');
    expect(value(s, 'vatMinor')).toBe('1800');
  });

  it('treats an unquoted לפני מעמ row as the pre-VAT amount', () => {
    const s = read(['מוסך', 'סה"כ לפני מעמ 200.00', 'מעמ 36.00', 'סה"כ לתשלום 236.00 ש"ח']);
    expect(value(s, 'totalMinor')).toBe('23600');
    expect(value(s, 'vatMinor')).toBe('3600');
  });

  it('reads a total printed after the quoted form and the shekel word', () => {
    const s = read(['חשבונית מס', 'סה"כ: 10,000.00 ₪', 'מע"מ 1,525.42']);
    expect(value(s, 'totalMinor')).toBe('1000000');
    expect(value(s, 'vatMinor')).toBe('152542');
  });
});

describe('MUT-636: a brand word inside a Hebrew vendor name', () => {
  it.each([
    ['פז yellow רמת גן'],
    ['רשת ACE חולון'],
    ['חברת HOT טלקום'],
    ['חנות H&M תל אביב'],
  ])('keeps %s as the vendor name', (name) => {
    expect(value(read([name, 'סה"כ 50.00']), 'vendorName')).toBe(name);
  });

  it.each([['נפט בעמ MAN אלדור'], ['Aya נפט MAN אלדור'], ["קומפנ' בע\"מ dina בן"], ['בן dina קומפנ\' בע"מ']])('still gives no vendor for the garbled %s', (name) => {
    expect(value(read([name, 'סה"כ 50.00']), 'vendorName')).toBeUndefined();
  });

  it('flags OCR junk but not a brand word', () => {
    expect(hasEmbeddedLatin('פז yellow רמת גן')).toBe(false);
    expect(hasEmbeddedLatin('נפט בעמ MAN אלדור')).toBe(true);
  });
});

describe('MUT-637: a detail section after the total is not the vendor phone', () => {
  it('gives no phone for a billed line below פירוט שיחות', () => {
    expect(value(read(['חברת פרטנר', 'חשבון חודשי', 'סה"כ 59.90', 'פירוט שיחות', 'קו 050-1234567']), 'phone')).toBeUndefined();
  });

  it('gives no phone below other section openers', () => {
    expect(value(read(['חברת סלקום', 'סה"כ 80.00', 'פירוט חשבון', 'קו 052-7654321']), 'phone')).toBeUndefined();
    expect(value(read(['Partner', 'Total 80.00', 'call details', 'line 050-1234567']), 'phone')).toBeUndefined();
  });

  it('still reads a header phone', () => {
    expect(value(read(['פיצה רומא', '03-1234567', 'סה"כ 64.00']), 'phone')).toBe('03-1234567');
  });

  it('still reads a labelled phone in a footer below the section', () => {
    expect(value(read(['חברת פרטנר', 'סה"כ 59.90', 'פירוט שיחות', 'קו 050-1234567', 'טלפון: 03-7654321']), 'phone')).toBe('03-7654321');
  });
});
