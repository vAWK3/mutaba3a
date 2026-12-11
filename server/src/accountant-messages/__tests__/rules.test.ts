import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS } from '../../billing/plans.js';
import { hardCapOf } from '../../usage/caps.js';
import { cadenceExclusion, dayWindow, isSchedulable, localInstant, monthWindow, nextSendableAt, weekWindow } from '../rules.js';

/** MUT-981 (epic MUT-977): the sending rules' time maths, in Asia/Jerusalem (UTC+2 in winter, UTC+3 in summer). */
const at = (iso: string) => new Date(iso);

describe('quiet hours: push and email wait until 08:30', () => {
  it('a daytime instant goes at once', () => {
    expect(nextSendableAt(at('2026-12-03T10:00:00Z'))).toEqual(at('2026-12-03T10:00:00Z'));
    // 20:59 local is still day (21:00 starts the quiet).
    expect(nextSendableAt(at('2026-12-03T18:59:00Z'))).toEqual(at('2026-12-03T18:59:00Z'));
  });

  it('21:00 to midnight waits for the next morning; after midnight, the same morning', () => {
    expect(nextSendableAt(at('2026-12-03T19:00:00Z')).toISOString()).toBe('2026-12-04T06:30:00.000Z');
    expect(nextSendableAt(at('2026-12-03T21:59:00Z')).toISOString()).toBe('2026-12-04T06:30:00.000Z');
    expect(nextSendableAt(at('2026-12-04T02:00:00Z')).toISOString()).toBe('2026-12-04T06:30:00.000Z');
    // 08:30 itself is day.
    expect(nextSendableAt(at('2026-12-04T06:30:00Z')).toISOString()).toBe('2026-12-04T06:30:00.000Z');
  });

  it('keeps 08:30 local across daylight saving (summer is UTC+3)', () => {
    expect(nextSendableAt(at('2026-07-01T20:00:00Z')).toISOString()).toBe('2026-07-02T05:30:00.000Z');
    // The night the clocks go forward (27 March 2026, 02:00 -> 03:00): 08:30 is 05:30 UTC.
    expect(nextSendableAt(at('2026-03-26T22:00:00Z')).toISOString()).toBe('2026-03-27T05:30:00.000Z');
    expect(localInstant('Asia/Jerusalem', '2026-10-25', 8 * 60 + 30).toISOString()).toBe('2026-10-25T06:30:00.000Z');
  });
});

describe('scheduling is offered 08:30 to 20:30', () => {
  it('both ends included, nothing outside', () => {
    expect(isSchedulable(at('2026-12-03T06:30:00Z'))).toBe(true);
    expect(isSchedulable(at('2026-12-03T18:30:00Z'))).toBe(true);
    expect(isSchedulable(at('2026-12-03T06:29:00Z'))).toBe(false);
    expect(isSchedulable(at('2026-12-03T18:31:00Z'))).toBe(false);
    expect(isSchedulable(at('2026-12-03T23:00:00Z'))).toBe(false);
  });
});

describe('cadence windows (Jerusalem days; weeks Sunday to Saturday)', () => {
  it('a day runs from local midnight to local midnight', () => {
    const late = dayWindow(at('2026-12-03T21:59:00Z'));
    expect(late.from.toISOString()).toBe('2026-12-02T22:00:00.000Z');
    expect(late.to.toISOString()).toBe('2026-12-03T22:00:00.000Z');
    // One minute past local midnight is the next day.
    expect(dayWindow(at('2026-12-03T22:01:00Z')).from.toISOString()).toBe('2026-12-03T22:00:00.000Z');
  });

  it('a week starts on Sunday', () => {
    // Thursday 3 December 2026.
    const w = weekWindow(at('2026-12-03T10:00:00Z'));
    expect(w.from.toISOString()).toBe('2026-11-28T22:00:00.000Z');
    expect(w.to.toISOString()).toBe('2026-12-05T22:00:00.000Z');
    // Saturday 23:30 local is still that week; Sunday 00:30 local is the next.
    expect(weekWindow(at('2026-12-05T21:30:00Z')).from.toISOString()).toBe('2026-11-28T22:00:00.000Z');
    expect(weekWindow(at('2026-12-05T22:30:00Z')).from.toISOString()).toBe('2026-12-05T22:00:00.000Z');
  });

  it('a month is the usage month', () => {
    const m = monthWindow(at('2026-11-30T22:30:00Z'));
    expect(m.month).toBe('2026-12');
    expect(m.from.toISOString()).toBe('2026-11-30T22:00:00.000Z');
    expect(m.to.toISOString()).toBe('2026-12-31T22:00:00.000Z');
  });

  it('one a day, three a week', () => {
    expect(cadenceExclusion(undefined)).toBeNull();
    expect(cadenceExclusion({ day: 0, week: 2 })).toBeNull();
    expect(cadenceExclusion({ day: 1, week: 1 })).toBe('CADENCE_DAY');
    expect(cadenceExclusion({ day: 0, week: 3 })).toBe('CADENCE_WEEK');
  });
});

describe('the monthly cap (plan data, pending Basel)', () => {
  it('Starter 100, Solo 300, Business 1,000, Firm 3,000, a hard cap whatever the paid rule or the gift says', () => {
    expect([PLAN_LIMITS.starter, PLAN_LIMITS.solo, PLAN_LIMITS.business, PLAN_LIMITS.firm].map((p) => p.accountantMessagesPerMonth)).toEqual([100, 300, 1000, 3000]);
    for (const plan of ['starter', 'solo', 'business', 'firm'] as const) expect(hardCapOf(plan, 'ACCT_MESSAGES')).toBe(PLAN_LIMITS[plan].accountantMessagesPerMonth);
    expect(hardCapOf('solo', 'ACCT_MESSAGES', { paidHardCaps: false, giftMeter: 'DOCUMENTS', giftAvailable: true })).toBe(300);
    expect(hardCapOf('malafat', 'ACCT_MESSAGES')).toBe(PLAN_LIMITS.firm.accountantMessagesPerMonth); // MUT-1722: Firm's row
    expect(hardCapOf('none', 'ACCT_MESSAGES')).toBeNull();
  });
});
