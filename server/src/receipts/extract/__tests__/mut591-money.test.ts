import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { receipt, type Segment } from './fixtures.js';

/** MUT-591: money rows vendor software prints. Invented rows only. */

type Rows = Parameters<typeof receipt>[0];
const read = (rows: Rows) => extractReceipt({ pdfText: 'x', lines: receipt(rows) }, { readerVersion: 't' });
const cells = (...texts: string[]): Segment[] => texts.map((text, i) => ({ text, x: 10 + i * 130 }));

describe('MUT-591: VAT', () => {
  it.each([
    ['he', 'סה"כ לפני מע"מ: 100.00 | מע"מ: 18.00 | סה"כ כולל מע"מ: 118.00 ₪'],
    ['ar', 'المجموع قبل الضريبة 100.00 ضريبة 18.00 المجموع شامل الضريبة 118.00 ₪'],
    ['en', 'Before VAT 100.00 VAT 18.00 Total including VAT 118.00 ₪'],
  ])('%s: a summary line holding the three amounts', (_lang, row) => {
    const out = read([row]);
    expect(out.vatMinor?.value).toBe('1800');
  });

  it.each([
    ['en', ['Total excluding tax 500.00 ILS', 'Total tax 0.00 ILS', 'Amount due 500.00 ILS']],
    ['he', ['סה"כ לפני מע"מ 500.00 ₪', 'סה"כ מע"מ 0.00 ₪', 'סה"כ לתשלום 500.00 ₪']],
    ['ar', ['المجموع قبل الضريبة 500.00 ₪', 'مجموع الضريبة 0.00 ₪', 'المبلغ المستحق 500.00 ₪']],
  ])('%s: a zero VAT total is no VAT', (_lang, rows) => {
    expect(read(rows).vatMinor?.value).toBe('0');
  });

  it('takes the rate from the line that repeats the VAT amount', () => {
    const out = read(['Subtotal 50.00 ILS', 'VAT 10.00 ILS', 'Total 60.00 ILS', cells('20%', '10.00')]);
    expect(out.vatRateBasisPoints?.value).toBe(2000);
  });

  it('two rates beside that amount: no rate', () => {
    const out = read(['Subtotal 50.00 ILS', 'VAT 10.00 ILS', 'Total 60.00 ILS', cells('20%', '10.00'), cells('16.67%', '10.00')]);
    expect(out.vatRateBasisPoints?.value).toBeUndefined();
  });
});

describe('MUT-591: currency and total', () => {
  it('reads a shekel mark a PDF printed backwards', () => {
    expect(read(['אגרה 215.60 ח"ש', 'סה"כ לתשלום 215.60']).currency?.value).toBe('ILS');
  });

  it.each([
    ['he', ['סה"כ לתשלום', 'סכום ששולם', 'אמצעי']],
    ['en', ['Balance due', 'Amount paid', 'Method']],
    ['ar', ['المبلغ المستحق', 'المبلغ المدفوع', 'الطريقة']],
  ])('%s: nothing left to pay, so the total is what the paid column holds', (_lang, header) => {
    const out = read([cells(...header), cells('₪ 0.00', '₪ 250.00', 'online')]);
    expect(out.totalMinor?.value).toBe('25000');
  });

  it('something left to pay: the paid column is not the total', () => {
    const out = read([cells('Balance due', 'Amount paid'), cells('₪ 40.00', '₪ 250.00')]);
    expect(out.totalMinor?.value).not.toBe('25000');
  });
});
