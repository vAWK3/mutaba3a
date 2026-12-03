import { describe, expect, it } from 'vitest';
import { ReceiptSuggestionSchema } from '../../../schemas.js';
import { readDate } from '../dates.js';
import { readDocumentNumber } from '../docno.js';
import { extractReceipt } from '../extract.js';
import { fillAbsent, isCompleteSuggestion } from '../merge.js';
import { orderedRows } from '../rows.js';
import { readTime } from '../time.js';
import { receipt } from './fixtures.js';

/**
 * MUT-1059: the printed time and the document number, on hand-built Hebrew, Arabic and English receipts. A time is only
 * a clock token on the date's row or the one under it; a number only beside its label.
 */
type Lines = Parameters<typeof receipt>[0];
const read = (lines: Lines) => {
  const rows = orderedRows(receipt(lines));
  const date = readDate(rows);
  return { time: date ? (readTime(rows, date.iso)?.value ?? null) : null, number: readDocumentNumber(rows)?.value ?? null };
};

describe('printed time', () => {
  const cases: Array<[string, Lines, string | null]> = [
    ['Hebrew, 24h on the date row', ['שופרסל בע"מ', 'תאריך: 28/10/2026 14:32', 'סה"כ ₪15.40'], '14:32'],
    ['Hebrew, labelled time on the row under the date', ['קפה גרג', 'תאריך 28/10/2026', 'שעה 09:05', 'סה"כ 20.00'], '09:05'],
    ['Hebrew, seconds dropped', ['פיצה רומא', '05/11/2026 17:48:21', 'סה"כ 64.00'], '17:48'],
    ['Arabic, Arabic-Indic digits', ['مخبز القدس', 'التاريخ: ٢٨/١٠/٢٠٢٦ ١٤:٣٢', 'المجموع ١٢٫٥٠ شيكل'], '14:32'],
    ['Arabic, evening marker م', ['مقهى', 'التاريخ 28/10/2026 02:32 م'], '14:32'],
    ['Arabic, morning marker ص', ['مقهى', '28/10/2026 09:05 ص'], '09:05'],
    ['English, 2:32 PM', ['Cafe Roma', 'Date: 03/11/2026 2:32 PM', 'Total 15.00'], '14:32'],
    ['English, 12:05 AM is just after midnight', ['Night Shop', '04/11/2026 12:05 AM'], '00:05'],
    ['English, 12:05 PM is just after noon', ['Noon Deli', '04/11/2026 12:05 PM'], '12:05'],
    ['English, ISO date with seconds', ['Gas Station', '2026-11-04 18:41:07'], '18:41'],
    ['a receipt with only a date stays date-only', ['מאפיית אורן', '28.10.26', 'סה"כ 32.00'], null],
    ['an hour that does not fit its marker is no time', ['Odd Shop', '04/11/2026 14:32 AM'], null],
    ['opening hours on the date row are not a time', ['חנות', 'שעות פעילות 08:00-22:00 תאריך 28/10/2026', 'סה"כ 12.00'], null],
    ['opening hours under the date are not a time', ['חנות', 'תאריך 28/10/2026', 'שעות פתיחה 09:00-17:00'], null],
    ['Arabic opening hours', ['صيدلية', 'التاريخ 28/10/2026', 'ساعات العمل 09:00 - 21:00'], null],
    ['a parking duration is not a time', ['חניון', 'תאריך 28/10/2026', 'משך חניה 02:15'], null],
    ['a phone row is not a time', ['חנות', 'תאריך 28/10/2026', 'טל 03:1234567'], null],
    ['a validity time is not a time', ['Shop', 'Date 03/11/2026', 'Valid until 23:59'], null],
    ['a time on another date line is not this date\'s', ['Shop', 'Date 03/11/2026', 'Order 05/11/2026 10:00'], null],
    ['two different times on the date rows read none', ['Shop', 'Date 03/11/2026 10:00 printed 10:05'], null],
    ['a time further down the receipt is not read', ['Shop', 'Date 03/11/2026', 'Item A 4.00', 'Item B 5.00', 'Total 9.00', 'Thank you 21:15'], null],
  ];
  it.each(cases)('%s', (_name, lines, expected) => {
    expect(read(lines).time).toBe(expected);
  });
});

describe('document number', () => {
  const cases: Array<[string, Lines, string | null]> = [
    ['Hebrew, tax invoice / receipt with מס׳', ['שופרסל בע"מ', "חשבונית מס/קבלה מס' 20458", 'תאריך: 28/10/2026'], '20458'],
    ['Hebrew, מס׳ קבלה before the number', ['קפה גרג', "מס' קבלה 4411", 'תאריך 28/10/2026'], '4411'],
    ['Hebrew, מספר חשבונית', ['ספק', 'מספר חשבונית 3041', '05/11/2026'], '3041'],
    ['Hebrew, tax invoice receipt without a no-word', ['חשבונית מס קבלה 20458', 'תאריך 01/11/2026'], '20458'],
    ['Hebrew, the number box before the label on a right-to-left row', ['ספק', [{ text: '0042', x: 20 }, { text: "מס' קבלה", x: 300, script: 'hebr' }]], '0042'],
    ['Hebrew, an amount after the word is not a number', ['קבלה 1500 ש"ח', 'תאריך 01/11/2026'], null],
    ['Hebrew, the allocation number is not the document number', ['חשבונית מס', 'מספר הקצאה 304 512 876', 'תאריך 28/10/2026'], null],
    ['Arabic, رقم الفاتورة with Arabic-Indic digits', ['مخبز القدس', 'رقم الفاتورة: ٣٠١٧', 'التاريخ: ٢٨/١٠/٢٠٢٦'], '3017'],
    ['Arabic, رقم الإيصال', ['مقهى', 'رقم الإيصال 88121', 'التاريخ 28/10/2026'], '88121'],
    ['Arabic, فاتورة رقم', ['مقهى', 'فاتورة رقم 5512', '28/10/2026'], '5512'],
    ['Arabic, a customer number is not the document number', ['شركة', 'رقم العميل 99812', 'التاريخ 28/10/2026'], null],
    ['English, Receipt No. with a letter prefix', ['Cafe Roma', 'Receipt No. UESWCH-00020', 'Date: 03/11/2026'], 'UESWCH-00020'],
    ['English, Invoice # with a year inside', ['Night Shop', 'Invoice #INV-2026-0042', '04/11/2026'], 'INV-2026-0042'],
    ['English, Invoice Number keeps leading zeros', ['Gas Station', 'Receipt Number 00231', '2026-11-04'], '00231'],
    ['English, an invoice amount is not a number', ['Shop', 'Invoice 118.00', 'Date 03/11/2026'], null],
    ['English, a bare year is not a number', ['Shop', 'Invoice 2026', 'Date 03/11/2026'], null],
    ['English, a registration number row is not read', ['Shop', 'VAT Reg No 304512876 Invoice', 'Date 03/11/2026'], null],
    ['an invoice number and a receipt number: the title\'s kind wins', ['Netlify Receipt', 'Invoice number ABC-0001', 'Receipt number UESWCH-00020', 'Date 03/11/2026'], 'UESWCH-00020'],
    ['an invoice number and a receipt number, no title: none', ['Acme', 'Invoice number ABC-0001', 'Receipt number UESWCH-00020', 'Date 03/11/2026'], null],
  ];
  it.each(cases)('%s', (_name, lines, expected) => {
    expect(read(lines).number).toBe(expected);
  });
});

describe('extractReceipt carries both fields', () => {
  const options = { readerVersion: 'server-ocr-test-1' };

  it('fills time and documentNumber beside the date, in the shape the API validates', () => {
    const s = extractReceipt({ lines: receipt(['שופרסל בע"מ', "קבלה מס' 4411", 'תאריך: 28/10/2026 14:32', 'סה"כ ₪15.40']) }, options);
    expect(s.time?.value).toBe('14:32');
    expect(s.documentNumber?.value).toBe('4411');
    expect(s.time?.source).toBe('ocr');
    expect(ReceiptSuggestionSchema.safeParse(s).success).toBe(true);
  });

  it('reads no time for a receipt without a date, even with a clock on it', () => {
    const s = extractReceipt({ lines: receipt(['Kiosk', 'Printed 14:32', 'Total 9.00']) }, options);
    expect(s.time).toBeUndefined();
  });

  it('a PDF text layer reads them too', () => {
    const s = extractReceipt({ pdfText: 'Netlify\nReceipt number UESWCH-00020\nDate paid 03/11/2026 14:32\nTotal $19.00' }, options);
    expect(s.documentNumber?.value).toBe('UESWCH-00020');
    expect(s.documentNumber?.source).toBe('pdf-text');
  });

  it('fills absent only: a stored time is never changed, and neither field makes a read incomplete', () => {
    const stored = { readerVersion: 'v1', time: { value: '09:00', source: 'ocr' as const, confidence: 0.9 } };
    const { merged, added } = fillAbsent(stored, { readerVersion: 'v2', time: { value: '10:00', source: 'ocr', confidence: 0.9 }, documentNumber: { value: '77', source: 'ocr', confidence: 0.9 } });
    expect(merged.time?.value).toBe('09:00');
    expect(added).toEqual(['documentNumber']);
    expect(isCompleteSuggestion({ readerVersion: 'v1' })).toBe(false);
    const nine = (value: string) => ({ value, source: 'ocr' as const, confidence: 0.9 });
    const withoutThem = { readerVersion: 'v1', date: nine('2026-10-28'), totalMinor: nine('1540'), currency: nine('ILS'), vatMinor: nine('0'), vatRateBasisPoints: { ...nine('0'), value: 0 }, vendorName: nine('x'), registrationNo: nine('y'), phone: nine('z'), email: nine('a@b.c') };
    expect(isCompleteSuggestion(withoutThem)).toBe(true);
  });

  it('refuses a time that is not HH:MM in the suggestion schema', () => {
    expect(ReceiptSuggestionSchema.safeParse({ readerVersion: 'v1', time: { value: '24:10', source: 'ocr', confidence: 0.9 } }).success).toBe(false);
    expect(ReceiptSuggestionSchema.safeParse({ readerVersion: 'v1', time: { value: '9:05', source: 'ocr', confidence: 0.9 } }).success).toBe(false);
  });
});
