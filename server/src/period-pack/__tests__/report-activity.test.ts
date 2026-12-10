import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { Organization } from '../../repositories/ports.js';
import { buildReport } from '../report.js';
import type { PeriodRows } from '../rows.js';

/** MUT-1416 (epic MUT-1401): the Summary names a business's line of business in the downloader's language, and only when it is known. */
const rows = (over: Partial<PeriodRows>): PeriodRows => ({
  organization: { id: 'o', name: 'Studio', timezone: 'Asia/Jerusalem' } as Organization,
  range: { from: '2026-11-01', to: '2026-11-30' } as PeriodRows['range'],
  asOf: new Date('2026-12-01T10:00:00Z'),
  lang: 'en',
  forLink: false,
  expenses: [],
  income: [],
  ...over,
});
const text = (bytes: Uint8Array): string =>
  Object.values(unzipSync(bytes))
    .map((b) => strFromU8(b))
    .join('\n');

describe('the Summary sheet', () => {
  it('carries the line of business in English, Arabic and Hebrew', () => {
    expect(text(buildReport(rows({ activity: 'LIBERAL_PROFESSION' })))).toContain('Liberal profession');
    expect(text(buildReport(rows({ activity: 'SERVICES', lang: 'ar' })))).toContain('مجال العمل');
    expect(text(buildReport(rows({ activity: 'SERVICES', lang: 'he' })))).toContain('מתן שירותים');
  });

  it('has no such line when the line of business is unknown', () => {
    const out = text(buildReport(rows({})));
    expect(out).not.toContain('Line of business');
    expect(out).not.toContain('Liberal profession');
  });
});
