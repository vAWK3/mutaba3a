import { describe, expect, it } from 'vitest';
import { mergeAiRead } from '../../ai/recheck.js';
import { extractReceipt } from '../extract.js';
import { receipt } from './fixtures.js';

/**
 * MUT-2797: a toll invoice whose messages section names the previous invoice. The date and the number are the
 * document's own, never the other invoice's or a billing period's. Invented rows only, laid out as
 * `server/ocr/bench/road6`.
 */

const read = (rows: Parameters<typeof receipt>[0]) => extractReceipt({ lines: receipt(rows) }, { readerVersion: 't', receivedOn: '2026-12-31' });

const TITLE = 'חשבונית מס מספר 2260-991720';
const ISSUED = 'תאריך הפקת החשבונית 21/12/2026';
const PERIOD = 'תקופת החשבונית 20/11/26-19/12/26';
const TOTAL = 'סה"כ לתשלום 33.46 ₪';
const MESSAGES = ['הודעות', 'חשבונית מס מספר 2260392172 שולמה בכרטיס אשראי', 'המסתיים בספרות 0000 בתאריך 20/11/2026'];

describe('MUT-2797: another invoice named on the page', () => {
  it('reads this invoice’s own issue date and number', () => {
    const s = read([TITLE, ISSUED, PERIOD, TOTAL, ...MESSAGES]);
    expect(s.date?.value).toBe('2026-12-21');
    expect(s.documentNumber?.value).toBe('2260-991720');
  });

  it('still reads the previous invoice, of the same layout, as its own', () => {
    const s = read([
      'חשבונית מס מספר 2260392172',
      'תאריך הפקת החשבונית 20/11/2026',
      'תקופת החשבונית 20/10/26-19/11/26',
      TOTAL,
      'הודעות',
      'חשבונית מס מספר 2260118305 שולמה בכרטיס אשראי',
      'המסתיים בספרות 0000 בתאריך 21/10/2026',
    ]);
    expect(s.date?.value).toBe('2026-11-20');
    expect(s.documentNumber?.value).toBe('2260392172');
  });

  it('leaves both empty when the header’s own were not read', () => {
    const s = read(['כביש 6', PERIOD, TOTAL, ...MESSAGES]);
    expect(s.date).toBeUndefined();
    expect(s.documentNumber).toBeUndefined();
  });

  it.each([
    ['he, the sentence on one row, no heading', 'החשבונית הקודמת 2260392172 מתאריך 20/11/2026'],
    ['he, paid, no heading', 'חשבונית 2260392172 שולמה ביום 20/11/2026'],
    ['he, a last payment under the messages heading', 'התשלום האחרון בתאריך 20/11/2026 בכרטיס אשראי'],
    ['en', 'Your previous invoice no. 2260392172 was paid on 20/11/2026'],
    ['ar', 'الفاتورة السابقة رقم 2260392172 بتاريخ 20/11/2026'],
    ['a reference to it', 'בגין חשבונית 2260392172 מתאריך 20/11/2026'],
  ])('%s: neither its date nor its number is taken', (_name, sentence) => {
    const s = read(['כביש 6', TOTAL, 'הודעות', sentence]);
    expect(s.date).toBeUndefined();
    expect(s.documentNumber).toBeUndefined();
  });

  it('the sentence’s date no longer disagrees with a bare header date', () => {
    expect(read(['קפה הדוגמה', '21/12/2026', TOTAL, 'חשבונית קודמת מתאריך 20/11/2026']).date?.value).toBe('2026-12-21');
  });

  it.each(['תאריך הפקת החשבונית', 'תאריך הפקת חשבונית', 'תאריך הפקת החשבון'])('«%s» is the issue date’s label', (label) => {
    expect(read([`${label} 21/12/2026`, 'תאריך 03/12/2026', TOTAL]).date?.value).toBe('2026-12-21');
  });

  it.each([
    ['a footer date under a messages section', ['קפה הדוגמה', TOTAL, 'הודעות', 'תודה ולהתראות', '21/12/2026 14:05']],
    ['a document that says it was itself paid', ['חשבונית זו שולמה בתאריך 21/12/2026', TOTAL]],
  ])('%s is still read', (_name, rows) => {
    expect(read(rows).date?.value).toBe('2026-12-21');
  });

  it('the text reading outweighs the AI’s guess of the period’s start', () => {
    const ocr = read([TITLE, ISSUED, PERIOD, TOTAL, ...MESSAGES]);
    const { merged } = mergeAiRead(ocr, { readerVersion: 'ai', date: { value: '2026-11-20', source: 'ai', confidence: 0.6 }, documentNumber: { value: '2260392172', source: 'ai', confidence: 0.9 } });
    expect(merged.date).toEqual(ocr.date);
    expect(merged.documentNumber?.value).toBe('2260-991720');
  });
});
