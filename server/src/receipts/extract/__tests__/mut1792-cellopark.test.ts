import { describe, expect, it } from 'vitest';
import { readDate } from '../dates.js';
import { orderedRows } from '../rows.js';
import { receipt } from './fixtures.js';

/**
 * MUT-1792: Israeli tax invoices that print the document date bare in the header (Cellopark's Jan-Sep 2026 layout).
 * Hand-built from the text layer's layout facts in the ticket (no PDFs are in the repo); card tail and name masked.
 */
type Lines = Parameters<typeof receipt>[0];
const dateOf = (lines: Lines) => readDate(orderedRows(receipt(lines)))?.iso ?? null;

describe('the document date next to a billing period and a payments table (MUT-1792 AC1)', () => {
  it('the old layout: a bare header date wins over the period and the charge date', () => {
    expect(
      dateOf([
        'סלופארק טכנולוגיות בע"מ ח.פ 513513366',
        'חשבונית מס מספר 260100123',
        '25/01/2026 לכבוד: לקוח לדוגמה',
        'לתקופה מ: 25/12/25 עד: 24/01/26',
        'לא חייב מע"מ סעיף 17',
        'סה"כ לתשלום 120.00 ₪',
        'פרטי תשלומים',
        '27/01/2026 ********4132 כרטיס אשראי',
      ]),
    ).toBe('2026-01-25');
  });

  it('the newer layout: the labelled date still wins over the charge date', () => {
    expect(dateOf(['סלופארק טכנולוגיות בע"מ', 'תאריך: 26/11/2026', 'סה"כ לתשלום 95.00 ₪', 'פרטי תשלומים', '28/11/2026 ************4132 כרטיס אשראי'])).toBe('2026-11-26');
  });

  it('a payments row stays the date when the receipt prints no other', () => {
    expect(dateOf(['קפה גרג', '28/10/2026 ****1234 כרטיס אשראי', 'סה"כ 20.00'])).toBe('2026-10-28');
  });

  it('two different header dates still read none', () => {
    expect(dateOf(['חנות', '25/01/2026', '26/01/2026', 'לתקופה מ: 25/12/25 עד: 24/01/26'])).toBeNull();
  });

  it('a labelled payment date is not set aside', () => {
    expect(dateOf(['חנות', 'תאריך 12/05/2026 תשלום בכרטיס אשראי', '13/05/2026 ****1234 כרטיס אשראי'])).toBe('2026-05-12');
  });
});
