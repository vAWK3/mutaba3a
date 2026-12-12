import { describe, expect, it } from 'vitest';
import { classifyDocumentKind } from '../document-kind.js';
import { readDocumentNumber } from '../docno.js';
import { orderedRows } from '../rows.js';
import { receipt } from './fixtures.js';

/**
 * MUT-1792 AC1: the document number and kind on both Cellopark layouts. Hand-built from the ticket's layout facts (the
 * PDFs are not in the repo); name, card tail and numbers are made up. A text layer comes right-to-left with bidi marks.
 */
type Lines = Parameters<typeof receipt>[0];
const numberOf = (lines: Lines) => readDocumentNumber(orderedRows(receipt(lines)))?.value ?? null;
const kindOf = (lines: Lines) => classifyDocumentKind(orderedRows(receipt(lines)))?.value ?? null;

describe('the document number beside a registration number (MUT-1792 AC1)', () => {
  it('old layout: the title row carries the number after its label', () => {
    expect(numberOf(['סלופארק טכנולוגיות בע"מ ח.פ 513513366', 'חשבונית מס מספר 260100123', '25/01/2026 לכבוד: לקוח לדוגמה'])).toBe('260100123');
  });

  it('a header row that also carries the registration still gives its number', () => {
    expect(numberOf(['סלופארק טכנולוגיות בע"מ ח.פ 513513366 חשבונית מס מספר 260100123', '25/01/2026 לכבוד: לקוח לדוגמה'])).toBe('260100123');
  });

  it('a title row that also carries the allocation number still gives its number', () => {
    expect(numberOf(['חשבונית מס מספר 260100123 מספר הקצאה 304512876', '25/01/2026'])).toBe('260100123');
  });

  it('right-to-left text layer: the number before its label', () => {
    expect(numberOf(['סלופארק טכנולוגיות בע"מ', '260100123 חשבונית מס מספר', '25/01/2026 לכבוד: לקוח לדוגמה'])).toBe('260100123');
  });

  it('right-to-left text layer: the number before the label, on the registration row', () => {
    expect(numberOf(['513513366 ח.פ סלופארק טכנולוגיות בע"מ', '260100123 :מספר חשבונית מס', '25/01/2026'])).toBe('260100123');
  });

  it('a bidi-marked row reads the same', () => {
    expect(numberOf(['‫חשבונית מס מספר‬ ‪260100123‬', 'תאריך: 26/11/2026'])).toBe('260100123');
  });

  it('new layout: «חשבונית מס/קבלה מספר N»', () => {
    expect(numberOf(['סלופארק טכנולוגיות בע"מ ח.פ 513513366', 'חשבונית מס/קבלה מספר 261100456', 'תאריך: 26/11/2026'])).toBe('261100456');
  });

  it('«קבלה מספר N»', () => {
    expect(numberOf(['סלופארק טכנולוגיות בע"מ ח.פ 513513366', 'קבלה מספר 261100457', 'תאריך: 26/11/2026'])).toBe('261100457');
  });

  it('a customer-number row stays out whole: its columns come jumbled', () => {
    expect(numberOf(['סלפי בע"מ ע.מ./ח.פ. 515701844', 'חשבונית מס\\קבלה העתק 01-175674', 'לכבוד: איש קשר: לקוח מספר לקוח: תאריך חשבונית: 141263 16:58 30/03/2026'])).not.toBe('141263');
  });

  it('the registration number is never the document number', () => {
    expect(numberOf(['סלופארק טכנולוגיות בע"מ ח.פ 513513366', 'חשבונית מס', 'תאריך: 26/11/2026'])).toBeNull();
  });
});

describe('the document kind on the old layout (MUT-1792 AC1)', () => {
  it('tax invoice with a number, registration on the row above', () => {
    expect(kindOf(['סלופארק טכנולוגיות בע"מ ח.פ 513513366', 'חשבונית מס מספר 260100123', '25/01/2026 לכבוד: לקוח לדוגמה'])).toBe('TAX_INVOICE');
  });

  it('tax invoice sharing the row with the registration', () => {
    expect(kindOf(['סלופארק טכנולוגיות בע"מ ח.פ 513513366 חשבונית מס מספר 260100123', '25/01/2026'])).toBe('TAX_INVOICE');
  });

  it('tax invoice / receipt', () => {
    expect(kindOf(['חשבונית מס/קבלה מספר 261100456', 'תאריך: 26/11/2026'])).toBe('TAX_INVOICE_RECEIPT');
  });
});
