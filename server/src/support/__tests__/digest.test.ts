import { describe, expect, it } from 'vitest';
import { digestDayOf } from '../digest.js';
import { defaultSupportSettings } from '../settings.js';

/** Defaults: Monday to Friday, 09:00-17:00 Asia/Jerusalem (UTC+2 in winter, UTC+3 in summer). The digest window is 09:00-10:00 local. */
const S = defaultSupportSettings();
const at = (iso: string) => new Date(iso);

describe('digestDayOf', () => {
  it('is the local day inside the first hour of a working day', () => {
    expect(digestDayOf(at('2026-12-09T07:00:00Z'), S)).toBe('2026-12-09'); // Wednesday 09:00 local
    expect(digestDayOf(at('2026-12-09T07:59:00Z'), S)).toBe('2026-12-09'); // 09:59
  });

  it('is null before it, from 10:00, and late in the day', () => {
    expect(digestDayOf(at('2026-12-09T06:59:00Z'), S)).toBeNull(); // 08:59
    expect(digestDayOf(at('2026-12-09T08:00:00Z'), S)).toBeNull(); // 10:00
    expect(digestDayOf(at('2026-12-09T13:00:00Z'), S)).toBeNull();
  });

  it('follows the wall clock across daylight saving', () => {
    expect(digestDayOf(at('2026-07-08T06:30:00Z'), S)).toBe('2026-07-08'); // 09:30 in summer time
    expect(digestDayOf(at('2026-07-08T07:30:00Z'), S)).toBeNull(); // 10:30
  });

  it('is null on a day off and on a holiday', () => {
    expect(digestDayOf(at('2026-12-12T07:05:00Z'), S)).toBeNull(); // Saturday
    expect(digestDayOf(at('2026-12-09T07:05:00Z'), { ...S, holidays: ['2026-12-09'] })).toBeNull();
  });

  it('follows a changed start hour', () => {
    const late = { ...S, startMinute: 11 * 60 };
    expect(digestDayOf(at('2026-12-09T07:05:00Z'), late)).toBeNull();
    expect(digestDayOf(at('2026-12-09T09:05:00Z'), late)).toBe('2026-12-09');
  });
});
