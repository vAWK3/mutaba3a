import { describe, expect, it } from 'vitest';
import { formatAcceptedAt } from '../dates';
import { acceptedWhen } from '../../pages/quote-link/quoteLinkCopy';

// MUT-2214: the accepted line carries the day and a 24-hour time, never am/pm.
const AT = '2026-11-06T21:40:00.000Z';
const local = new Date(AT);
const localDay = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(local);
const hhmm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(local);

describe('accepted time', () => {
  it('the owner line shows the day and 24-hour time', () => {
    const text = formatAcceptedAt({ on: localDay, at: AT, source: 'CUSTOMER' }, 'en');
    expect(text).toContain(hhmm);
    expect(text).not.toMatch(/am|pm/i);
  });
  it('a business-marked day other than the recording day shows only that day', () => {
    const text = formatAcceptedAt({ on: '2026-10-01', at: AT, source: 'OWNER' }, 'en');
    expect(text).not.toContain(':');
  });
  it('the customer page line shows day and 24-hour time in every language', () => {
    for (const language of ['ar', 'he', 'en'] as const) {
      const text = acceptedWhen({ on: localDay, at: AT, source: 'CUSTOMER' }, language);
      expect(text).toContain(hhmm);
      expect(text).not.toMatch(/am|pm|ص|م$/i);
    }
  });
});
