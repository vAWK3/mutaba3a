import { describe, expect, it } from 'vitest';
import { orderedRows } from '../../../receipts/extract/rows.js';
import { receipt } from '../../../receipts/extract/__tests__/fixtures.js';
import { readMarks } from '../marks.js';

/** MUT-2210: a draft title and a «copy true to original» stamp, in Hebrew, Arabic and English. */
const marks = (rows: string[]) => readMarks(orderedRows(receipt(rows)));

describe('readMarks (MUT-2210)', () => {
  it('finds a draft title in three languages', () => {
    expect(marks(['נגריית אלפא', 'טיוטה', 'חשבונית מס 3381']).draft).toBe(true);
    expect(marks(['منجرة ألفا', 'مسودة', 'فاتورة ضريبية 3381']).draft).toBe(true);
    expect(marks(['Alpha Carpentry', 'DRAFT', 'Tax invoice 3381']).draft).toBe(true);
  });
  it('does not take a line item for a draft title', () => {
    expect(marks(['Alpha Carpentry', 'Tax invoice 3381', 'Draft beer 12 units at 30 each for the party']).draft).toBe(false);
    expect(marks(['Alpha Carpentry', 'Tax invoice 3381', 'Total 117.00']).draft).toBe(false);
  });
  it('finds a copy stamp anywhere', () => {
    expect(marks(['נגריית אלפא', 'חשבונית מס 3381', 'העתק נאמן למקור']).copy).toBe(true);
    expect(marks(['Tax invoice 3381', 'نسخة طبق الأصل']).copy).toBe(true);
    expect(marks(['Tax invoice 3381', 'True copy']).copy).toBe(true);
  });
  it('reads neither on an ordinary invoice', () => {
    expect(marks(['Alpha Carpentry', 'Tax invoice 3381', 'Total 117.00'])).toEqual({ draft: false, copy: false });
  });
});
