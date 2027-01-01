import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { receipt } from './fixtures.js';

/** MUT-591: a bill prints several labelled dates; the invoice's own date wins. Invented rows only. */

const dateOf = (rows: Parameters<typeof receipt>[0]) =>
  extractReceipt({ lines: receipt(rows) }, { readerVersion: 't' }).date?.value;

describe('MUT-591: date labels are ranked', () => {
  it.each([
    ['he: the billing date over the joining and production dates', ['תאריך הצטרפות: 04/03/2025', 'תאריך הפקה: 02/06/2026', 'תאריך חשבון: 13/05/2026']],
    ['he: the account’s edit date over the joining date', ['תאריך הצטרפות: 04/03/2025', 'תאריך עריכת חשבון: 13/05/26']],
    ['ar: the invoice date over the print and joining dates', ['تاريخ الانضمام: 04/03/2025', 'تاريخ الفاتورة: 13/05/2026', 'تاريخ الطباعة: 02/06/2026']],
    ['en: the issue date over the ride date', ['Ride date: 07/05/2026', 'Date of issue: 13/05/2026']],
    ['he: a plain date label over a production date', ['תאריך: 13/05/2026', 'תאריך הפקה: 02/06/2026']],
    ['en: a plain date label over a print date', ['Printed date: 02/06/2026', 'Date: 13/05/2026']],
  ])('%s', (_name, rows) => {
    expect(dateOf(rows)).toBe('2026-05-13');
  });

  it('leaves the date empty when two invoice dates differ', () => {
    expect(dateOf(['Invoice date: 13/05/2026', 'Invoice date: 14/05/2026'])).toBeUndefined();
  });

  it.each([
    ['he', 'הופק ב 22/05/2026 11:25'],
    ['en', 'Printed on 22/05/2026 11:25'],
    ['ar', 'طبعت في 22/05/2026'],
  ])('%s: a print stamp loses to the document’s bare date', (_lang, stamp) => {
    expect(dateOf([stamp, 'Dana Levi 13/05/2026'])).toBe('2026-05-13');
  });

  it('reads a print stamp when it is the only date', () => {
    expect(dateOf(['Printed on 13/05/2026'])).toBe('2026-05-13');
  });

  it('a browser print’s page header is a print stamp', () => {
    expect(dateOf(['11/06/2026, 10:30 Members area', 'Membership fee 13/05/2026', 'https://example.org/area'])).toBe('2026-05-13');
  });

  it('a date and time heading a receipt with no address stays a date', () => {
    expect(dateOf(['13/05/2026, 10:30', 'Bread 8.90'])).toBe('2026-05-13');
  });
});
