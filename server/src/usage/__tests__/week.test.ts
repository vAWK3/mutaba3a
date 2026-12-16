import { describe, expect, it } from 'vitest';
import { usageWeekOf, weekResetsOn } from '../week.js';

/** MUT-1647 (Basel 2026-12-14): the weekly window is a calendar week from Sunday 00:00 Asia/Jerusalem. */
describe('usageWeekOf: the Sunday that starts the Asia/Jerusalem week', () => {
  it('Saturday 23:59 Jerusalem is still the week of the Sunday before', () => {
    // 2026-12-19 is a Saturday; 23:59 at UTC+2 is 21:59Z.
    expect(usageWeekOf(new Date('2026-12-19T21:59:00Z'))).toBe('2026-12-13');
  });

  it('Sunday 00:00 Jerusalem opens the new week (winter UTC+2, summer UTC+3)', () => {
    expect(usageWeekOf(new Date('2026-12-19T22:00:00Z'))).toBe('2026-12-20');
    expect(usageWeekOf(new Date('2026-07-18T20:59:59Z'))).toBe('2026-07-12');
    expect(usageWeekOf(new Date('2026-07-18T21:00:00Z'))).toBe('2026-07-19');
  });

  it('a Sunday is its own week key and a Wednesday maps back to it', () => {
    expect(usageWeekOf(new Date('2026-12-13T09:00:00Z'))).toBe('2026-12-13');
    expect(usageWeekOf(new Date('2026-12-16T09:00:00Z'))).toBe('2026-12-13');
  });

  it('keeps local midnight on the DST change weekends', () => {
    // Israel moves its clocks on Friday 2027-03-26 02:00 (UTC+2 -> UTC+3): Sunday 28 March 00:00 is 21:00Z on the 27th.
    expect(usageWeekOf(new Date('2027-03-27T20:59:00Z'))).toBe('2027-03-21');
    expect(usageWeekOf(new Date('2027-03-27T21:00:00Z'))).toBe('2027-03-28');
    // Autumn: the clocks go back on Sunday 2026-10-25 at 02:00; Sunday 00:00 is still UTC+3 (21:00Z on the 24th).
    expect(usageWeekOf(new Date('2026-10-24T20:59:00Z'))).toBe('2026-10-18');
    expect(usageWeekOf(new Date('2026-10-24T21:00:00Z'))).toBe('2026-10-25');
  });

  it('one week key across a month and a year end, and does not depend on the server timezone', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      expect(usageWeekOf(new Date('2026-12-27T10:00:00Z'))).toBe('2026-12-27');
      expect(usageWeekOf(new Date('2027-01-02T10:00:00Z'))).toBe('2026-12-27');
      expect(usageWeekOf(new Date('2027-01-02T22:00:00Z'))).toBe('2027-01-03');
    } finally {
      process.env.TZ = before;
    }
  });
});

describe('weekResetsOn', () => {
  it('is the next Sunday', () => {
    expect(weekResetsOn('2026-12-13')).toBe('2026-12-20');
    expect(weekResetsOn('2026-12-27')).toBe('2027-01-03');
    expect(weekResetsOn('2027-03-21')).toBe('2027-03-28');
  });
});
