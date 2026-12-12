import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { receipt } from './fixtures.js';

/**
 * MUT-1792 AC3: an invoice that says it is exempt from VAT (or prints a 0.00 VAT line) reads as an explicit "no VAT"
 * (vatMinor 0, with the source it was read from), not as nothing read. Hand-built; the Cellopark PDFs are not in the repo.
 */
type Lines = Parameters<typeof receipt>[0];
const read = (lines: Lines, pdf = true) => extractReceipt({ lines: receipt(lines), pdfText: pdf ? 'text layer' : null }, { readerVersion: 'test' });

describe('an exempt invoice reads as no VAT (MUT-1792 AC3)', () => {
  it('Cellopark: «לא חייב מע"מ סעיף 17» on a text layer', () => {
    const s = read(['סלופארק טכנולוגיות בע"מ ח.פ 513513366', 'חשבונית מס מספר 260100123', 'לא חייב מע"מ סעיף 17', 'סה"כ לתשלום 120.00 ₪']);
    expect(s.vatMinor).toMatchObject({ value: '0', source: 'pdf-text' });
    expect(s.totalMinor?.value).toBe('12000');
  });

  it('the same words on OCR lines carry the ocr source', () => {
    expect(read(['חשבונית מס', 'לא חייב מע"מ', 'סה"כ 50.00 ₪'], false).vatMinor).toMatchObject({ value: '0', source: 'ocr' });
  });

  it('«לא חייב במע"מ» and «פטור ממע"מ»', () => {
    expect(read(['חנות', 'סה"כ 50.00 ₪', 'לא חייב במע"מ']).vatMinor?.value).toBe('0');
    expect(read(['חנות', 'סה"כ 50.00 ₪', 'פטור ממע"מ']).vatMinor?.value).toBe('0');
  });

  it('«סעיף 17» beside VAT, on its own row', () => {
    expect(read(['חנות', 'סה"כ 50.00 ₪', 'פטור לפי סעיף 17 לחוק מע"מ']).vatMinor?.value).toBe('0');
  });

  it('an English and an Arabic exemption', () => {
    expect(read(['Parking Ltd', 'Total 50.00 ILS', 'VAT exempt']).vatMinor?.value).toBe('0');
    expect(read(['موقف', 'المجموع 50.00 شيكل', 'معفى من ضريبة القيمة المضافة']).vatMinor?.value).toBe('0');
  });

  it('a printed 0.00 VAT line', () => {
    expect(read(['חנות', 'מע"מ 0.00', 'סה"כ לתשלום 50.00 ₪']).vatMinor).toMatchObject({ value: '0', source: 'pdf-text' });
  });

  it('a VAT that is read wins over an exemption note on another line', () => {
    const s = read(['חנות', 'סכום ביניים 100.00', 'מע"מ 17% 17.00', 'סה"כ לתשלום 117.00 ₪', 'פריט אחד פטור ממע"מ']);
    expect(s.vatMinor?.value).toBe('1700');
  });

  it('«סעיף 17» alone, with no VAT word, says nothing', () => {
    expect(read(['חנות', 'סעיף 17 לחוק', 'סה"כ 50.00 ₪']).vatMinor).toBeUndefined();
  });

  it('an exempt dealer number is not an exemption note', () => {
    expect(read(['חנות', 'עוסק פטור 123456782', 'סה"כ 50.00 ₪']).vatMinor).toBeUndefined();
  });

  it('a receipt that says nothing about VAT reads nothing', () => {
    expect(read(['חנות', 'סה"כ 50.00 ₪']).vatMinor).toBeUndefined();
  });
});
