import { describe, expect, it } from 'vitest';
import { checkinVariant, dueCheckinDay, mergeDailyCheckin, resolveDailyCheckin } from '../daily-checkin.js';
import { localDayBounds } from '../local-time.js';

/** MUT-1002 (ADR-385): the check-in's settings and when its slot is due. Asia/Jerusalem is UTC+2 in winter, +3 in summer. */
const JLM = { time: '19:30' as const, days: ['sun', 'mon', 'tue', 'wed', 'thu'] as Array<'sun' | 'mon' | 'tue' | 'wed' | 'thu'>, timezone: 'Asia/Jerusalem' };

describe('settings', () => {
  it('defaults: both channels off, 19:30, Sunday to Thursday, the fallback zone', () => {
    expect(resolveDailyCheckin(null, 'Asia/Jerusalem')).toEqual({ push: false, email: false, time: '19:30', days: ['sun', 'mon', 'tue', 'wed', 'thu'], timezone: 'Asia/Jerusalem' });
  });

  it('a change keeps the other check-in fields and every other reminder preference', () => {
    const stored = mergeDailyCheckin({ kinds: { owed: false }, bestTime: 'evening' }, { push: true, time: '18:00' }, 'Asia/Jerusalem');
    expect(stored).toMatchObject({ kinds: { owed: false }, bestTime: 'evening', dailyCheckin: { push: true, email: false, time: '18:00' } });
    expect(resolveDailyCheckin(mergeDailyCheckin(stored, { days: ['fri', 'sun'] }, 'UTC'), 'UTC')).toMatchObject({ push: true, time: '18:00', days: ['sun', 'fri'], timezone: 'Asia/Jerusalem' });
  });

  it('reads anything malformed as the default', () => {
    expect(resolveDailyCheckin({ dailyCheckin: { push: 'yes', time: '23:00', days: 'all', timezone: 'Mars/Base' } }, 'Europe/London')).toEqual({ push: false, email: false, time: '19:30', days: ['sun', 'mon', 'tue', 'wed', 'thu'], timezone: 'Europe/London' });
  });
});

describe('dueCheckinDay: the slot in (now - 15 min, now] of the person’s zone, on their days', () => {
  it('Thursday 3 Dec 2026, 19:30 Jerusalem = 17:30 UTC: due from 17:30 up to 17:44:59', () => {
    expect(dueCheckinDay(JLM, new Date('2026-12-03T17:29:59Z'))).toBeNull();
    expect(dueCheckinDay(JLM, new Date('2026-12-03T17:30:00Z'))).toBe('2026-12-03');
    expect(dueCheckinDay(JLM, new Date('2026-12-03T17:44:59Z'))).toBe('2026-12-03');
  });

  it('a missed slot is not sent late', () => {
    expect(dueCheckinDay(JLM, new Date('2026-12-03T17:45:00Z'))).toBeNull();
    expect(dueCheckinDay(JLM, new Date('2026-12-03T20:00:00Z'))).toBeNull();
  });

  it('not on a day off (Friday 4 Dec)', () => {
    expect(dueCheckinDay(JLM, new Date('2026-12-04T17:35:00Z'))).toBeNull();
  });

  it('follows daylight saving: summer 19:30 Jerusalem is 16:30 UTC', () => {
    expect(dueCheckinDay(JLM, new Date('2026-07-01T16:31:00Z'))).toBe('2026-07-01');
    expect(dueCheckinDay(JLM, new Date('2026-07-01T17:31:00Z'))).toBeNull();
  });

  it('another zone: 17:00 in New York on its own Thursday', () => {
    const ny = { time: '17:00' as const, days: ['thu' as const], timezone: 'America/New_York' };
    expect(dueCheckinDay(ny, new Date('2026-12-03T22:05:00Z'))).toBe('2026-12-03');
  });
});

describe('local day bounds and wording', () => {
  it('the Jerusalem day is [22:00 UTC the day before, 22:00 UTC) in winter, and the DST day is 23 hours', () => {
    expect(localDayBounds('Asia/Jerusalem', '2026-12-03')).toEqual({ from: new Date('2026-12-02T22:00:00Z'), to: new Date('2026-12-03T22:00:00Z') });
    const dst = localDayBounds('Asia/Jerusalem', '2027-03-26');
    expect(dst.to.getTime() - dst.from.getTime()).toBe(23 * 3_600_000);
  });

  it('the three wordings take turns, one a day', () => {
    expect(new Set(['2026-12-01', '2026-12-02', '2026-12-03'].map(checkinVariant))).toEqual(new Set([1, 2, 3]));
    expect(checkinVariant('2026-12-04')).toBe(checkinVariant('2026-12-01'));
  });
});
