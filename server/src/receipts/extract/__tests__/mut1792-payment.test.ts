import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { receipt } from './fixtures.js';

/**
 * MUT-1792 AC2: the payments table («פרטי תשלומים») gives the charge date, the method and the card's last four digits.
 * Hand-built from the ticket's layout facts (no PDFs in the repo); every number is made up.
 */
type Lines = Parameters<typeof receipt>[0];
const read = (lines: Lines, pdf = true) => extractReceipt({ lines: receipt(lines), pdfText: pdf ? 'text layer' : null }, { readerVersion: 'test' });

const OLD = ['סלופארק טכנולוגיות בע"מ ח.פ 513513366', 'חשבונית מס מספר 260100123', '25/01/2026 לכבוד: לקוח לדוגמה', 'לתקופה מ: 25/12/25 עד: 24/01/26', 'לא חייב מע"מ סעיף 17', 'סה"כ לתשלום 120.00 ₪', 'פרטי תשלומים', '27/01/2026 ********4132 כרטיס אשראי'];
const NEW = ['סלופארק טכנולוגיות בע"מ', 'תאריך: 26/11/2026', 'סה"כ לתשלום 95.00 ₪', 'פרטי תשלומים', '28/11/2026 ************4132 כרטיס אשראי'];

describe('the payments table (MUT-1792 AC2)', () => {
  it('old layout: card, tail 4132, charge date 27/01/2026, beside the document date', () => {
    const s = read(OLD);
    expect(s.paidWith).toMatchObject({ value: 'CARD', source: 'pdf-text' });
    expect(s.cardTail).toMatchObject({ value: '4132', source: 'pdf-text' });
    expect(s.paymentDate).toMatchObject({ value: '2026-01-27', source: 'pdf-text' });
    expect(s.date?.value).toBe('2026-01-25');
  });

  it('new layout: more asterisks, same tail', () => {
    const s = read(NEW);
    expect(s.paidWith?.value).toBe('CARD');
    expect(s.cardTail?.value).toBe('4132');
    expect(s.paymentDate?.value).toBe('2026-11-28');
    expect(s.date?.value).toBe('2026-11-26');
  });

  it('OCR lines carry the ocr source', () => {
    expect(read(NEW, false).cardTail).toMatchObject({ value: '4132', source: 'ocr' });
  });

  it('a right-to-left text layer: the tail before the asterisks', () => {
    expect(read(['חנות', 'פרטי תשלומים', 'כרטיס אשראי 4132******** 28/11/2026']).cardTail?.value).toBe('4132');
  });

  it('a card slip row with no header: method and tail, from a masked number', () => {
    const s = read(['קפה גרג', 'סה"כ 20.00', 'ויזה ****1234']);
    expect(s.paidWith?.value).toBe('CARD');
    expect(s.cardTail?.value).toBe('1234');
  });

  it('a slip line «שולם בכרטיס: 1234****» names a card and its tail', () => {
    const s = read(['חנות', 'סה"כ 50.00', 'שולם בכרטיס: 1234****']);
    expect(s.paidWith?.value).toBe('CARD');
    expect(s.cardTail?.value).toBe('1234');
  });

  it('cash, a transfer and a cheque name only a method', () => {
    expect(read(['חנות', 'פרטי תשלומים', '28/11/2026 מזומן 50.00']).paidWith?.value).toBe('CASH');
    expect(read(['חנות', 'פרטי תשלומים', '28/11/2026 העברה בנקאית']).paidWith?.value).toBe('BANK');
    expect(read(['חנות', 'פרטי תשלומים', "28/11/2026 שיק 1234"]).paidWith?.value).toBe('CHEQUE');
    expect(read(['חנות', 'פרטי תשלומים', '28/11/2026 מזומן']).cardTail).toBeUndefined();
  });

  it('two payments by different cards: no tail, method still CARD', () => {
    const s = read(['חנות', 'פרטי תשלומים', '28/11/2026 ****1111 כרטיס אשראי', '29/11/2026 ****2222 כרטיס אשראי']);
    expect(s.paidWith?.value).toBe('CARD');
    expect(s.cardTail).toBeUndefined();
    expect(s.paymentDate).toBeUndefined();
  });

  it('a payment by card and one by cash: no single method', () => {
    expect(read(['חנות', 'פרטי תשלומים', '28/11/2026 ****1111 כרטיס אשראי', '28/11/2026 מזומן']).paidWith).toBeUndefined();
  });

  it('a receipt with no payments table says nothing about payment', () => {
    const s = read(['חנות', 'תאריך: 28/11/2026', 'סה"כ 50.00 ₪', 'תודה שקניתם אצלנו']);
    expect(s.paidWith).toBeUndefined();
    expect(s.cardTail).toBeUndefined();
    expect(s.paymentDate).toBeUndefined();
  });

  it('a credit word that is no payment row is not a method', () => {
    expect(read(['חנות', 'חשבונית זיכוי אשראי', 'סה"כ 50.00 ₪']).paidWith).toBeUndefined();
  });

  it('the registration number and a phone are no card tail', () => {
    const s = read(['חנות ח.פ 513513366', 'טל 03-1234567', 'פרטי תשלומים', '28/11/2026 כרטיס אשראי']);
    expect(s.cardTail).toBeUndefined();
  });
});
