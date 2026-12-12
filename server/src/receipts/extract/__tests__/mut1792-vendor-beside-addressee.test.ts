import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { receipt } from './fixtures.js';

/**
 * MUT-1792 item 5: the vendor's name on the same line as «לכבוד» (the addressee marker): the part that is not the
 * addressee is the vendor. Hand-built from the ticket's layout facts (no PDFs in the repo); the customer is made up.
 */
type Lines = Parameters<typeof receipt>[0];
const vendorOf = (lines: Lines, pdf = false) => {
  const s = extractReceipt({ lines: receipt(lines), pdfText: pdf ? 'text layer' : null }, { readerVersion: 'test' });
  return s.vendorName?.value;
};
const VENDOR = 'סלופארק טכנולוגיות בע"מ';

describe('the vendor beside «לכבוד» (MUT-1792)', () => {
  it('placed boxes: the vendor box on the right, the addressee box on the left', () => {
    expect(vendorOf([[{ text: VENDOR, x: 230 }, { text: 'לכבוד: לקוח לדוגמה', x: 10 }], 'תאריך: 26/11/2026', 'סה"כ לתשלום 95.00 ₪'])).toBe(VENDOR);
  });

  it('placed boxes: the marker box alone, its addressee box next, the vendor box last', () => {
    expect(vendorOf([[{ text: 'לכבוד:', x: 330 }, { text: 'לקוח לדוגמה', x: 230 }, { text: VENDOR, x: 10 }], 'סה"כ לתשלום 95.00 ₪'])).toBe(VENDOR);
  });

  it('one text line: the name before the marker', () => {
    expect(vendorOf([`${VENDOR} לכבוד: לקוח לדוגמה`, 'תאריך: 26/11/2026', 'סה"כ לתשלום 95.00 ₪'], true)).toBe(VENDOR);
  });

  it('the old layout: no vendor on the marker line, so none is invented from the date or the addressee', () => {
    expect(vendorOf([[{ text: 'לכבוד: לקוח לדוגמה', x: 230 }, { text: '25/01/2026', x: 10 }], 'לתקופה מ: 25/12/25 עד: 24/01/26', 'סה"כ לתשלום 95.00 ₪'])).toBeUndefined();
  });

  it('a marker line with only the addressee still reads no vendor', () => {
    expect(vendorOf(['לכבוד: לקוח לדוגמה', 'סה"כ 10.00'])).toBeUndefined();
    expect(vendorOf(['לכבוד', 'חברת אלפא בע"מ', 'תאריך 01/11/2026', 'סה"כ 10.00'])).toBeUndefined();
    expect(vendorOf(['Bill to: Beta Corp', 'Item 10.00'])).toBeUndefined();
  });

  it('a title or footer beside the marker is not a vendor (no company form)', () => {
    expect(vendorOf([[{ text: 'לכבוד :', x: 330 }, { text: 'חשבונית מס 47820 מקור', x: 230 }, { text: 'הופק ע"י חשבשבת ERP', x: 10 }], 'תאריך : 31/12/2025', 'סה"כ 10.00'])).toBeUndefined();
  });

  it('a name without a company form beside the marker is left unread', () => {
    expect(vendorOf([[{ text: 'מאפיית אורן', x: 230 }, { text: 'לכבוד: לקוח לדוגמה', x: 10 }], 'סה"כ 10.00'])).toBeUndefined();
  });

  it('a vendor row above the marker line still wins', () => {
    expect(vendorOf([VENDOR, 'לכבוד: לקוח לדוגמה', 'סה"כ 10.00'])).toBe(VENDOR);
  });
});
