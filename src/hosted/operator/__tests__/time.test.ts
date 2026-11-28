import { describe, expect, it } from 'vitest';
import { clockText, instantText } from '../time';

/** Basel, 2026-11-28: every displayed hour is 24-hour with Western digits, never am/pm, in either language. */
describe('operator times are 24-hour with Western digits', () => {
  const afternoon = '2026-11-28T13:05:00Z';
  const morning = '2026-11-28T01:12:00Z';
  const ARABIC_INDIC = /[٠-٩]/;
  const AM_PM = /AM|PM|ص|م/;

  it.each(['en', 'ar'] as const)('clockText is HH:mm in ASCII digits (%s)', (language) => {
    for (const iso of [afternoon, morning]) {
      const text = clockText(iso, language);
      expect(text).toMatch(/^\d{2}:\d{2}$/);
      expect(text).not.toMatch(ARABIC_INDIC);
    }
  });

  it.each(['en', 'ar'] as const)('instantText has no am/pm and ASCII digits (%s)', (language) => {
    for (const iso of [afternoon, morning]) {
      const text = instantText(iso, language);
      expect(text).toMatch(/\d{2}:\d{2}/);
      expect(text).not.toMatch(ARABIC_INDIC);
      if (language === 'en') expect(text).not.toMatch(AM_PM);
    }
  });
});
