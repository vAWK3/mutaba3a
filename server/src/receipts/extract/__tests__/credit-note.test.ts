import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { receipt } from './fixtures.js';

/** MUT-1799: a supplier's credit note read end to end: its kind, its number, the invoice it corrects, a positive total. */
const options = { readerVersion: 'test', receivedOn: '2026-12-01' } as unknown as Parameters<typeof extractReceipt>[1];
const read = (lines: Parameters<typeof receipt>[0]) => extractReceipt({ lines: receipt(lines) }, options);

describe('credit note reading', () => {
  it('Hebrew: kind, own number, the invoice it corrects, total', () => {
    const s = read(['נגריית אלפא בע"מ', 'חשבונית מס זיכוי מספר 1043', "בגין חשבונית מס' 4471", 'תאריך: 03/12/2026', 'סה"כ 234.00']);
    expect(s.documentKind?.value).toBe('CREDIT_NOTE');
    expect(s.documentNumber?.value).toBe('1043');
    expect(s.referencedNumber?.value).toBe('4471');
    expect(s.totalMinor?.value).toBe('23400');
  });

  it('the referenced number is never the note\'s own number, also on the title row', () => {
    const s = read(['נגריית אלפא בע"מ', 'חשבונית זיכוי 1043 בגין חשבונית 4471', 'סה"כ 234.00']);
    expect(s.documentNumber?.value).toBe('1043');
    expect(s.referencedNumber?.value).toBe('4471');
  });

  it('Arabic', () => {
    const s = read(['مطبعة الأمل', 'إشعار دائن رقم 1043', 'على الفاتورة رقم 4471', 'المجموع 234.00']);
    expect(s.documentKind?.value).toBe('CREDIT_NOTE');
    expect(s.documentNumber?.value).toBe('1043');
    expect(s.referencedNumber?.value).toBe('4471');
  });

  it('English', () => {
    const s = read(['Alpha Print', 'Credit Note No. CN-1043', 'Against invoice INV-4471', 'Total 234.00']);
    expect(s.documentKind?.value).toBe('CREDIT_NOTE');
    expect(s.documentNumber?.value).toBe('CN-1043');
    expect(s.referencedNumber?.value).toBe('INV-4471');
  });

  it('a total printed negative is read as its absolute value', () => {
    const s = read(['Alpha Print', 'Credit Note 1043', 'Total -234.00']);
    expect(s.totalMinor?.value).toBe('23400');
  });

  it('a credit note total labelled «סה"כ זיכוי» is the total', () => {
    const s = read(['נגריית אלפא בע"מ', 'חשבונית מס זיכוי 1043', 'סה"כ זיכוי 234.00']);
    expect(s.totalMinor?.value).toBe('23400');
  });

  it('no reference printed: none read', () => {
    expect(read(['Alpha Print', 'Credit Note 1043', 'Total 234.00']).referencedNumber).toBeUndefined();
  });

  it('two different referenced numbers: none read', () => {
    expect(read(['Alpha Print', 'Credit Note 1043', 'Against invoice 4471', 'Against invoice 4472', 'Total 234.00']).referencedNumber).toBeUndefined();
  });

  it('a tax invoice that says «בגין» keeps its own number', () => {
    const s = read(['נגריית אלפא בע"מ', 'חשבונית מס מספר 3381', 'בגין הזמנה 7731', 'סה"כ 1180.00']);
    expect(s.documentKind?.value).toBe('TAX_INVOICE');
    expect(s.documentNumber?.value).toBe('3381');
    expect(s.referencedNumber).toBeUndefined();
  });
});
