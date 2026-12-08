import { describe, expect, it } from 'vitest';
import { computeSupportMetrics, lastTwoWeeks, medianOf, monthShares, rangeInstants, STAFF_MINUTES_PER_REPLY } from '../metrics.js';
import type { SupportMetricRows, SupportMetricThread } from '../records.js';
import { defaultSupportSettings } from '../settings.js';

/**
 * MUT-1246 (ADR-478): the support numbers' maths on seeded threads. Defaults: Monday to Friday 09:00-17:00 Asia/Jerusalem
 * (UTC+2 in winter, UTC+3 in summer); P1 = 4 working hours, P2 = one working day.
 */
const S = defaultSupportSettings();
const at = (iso: string) => new Date(iso);
const thread = (over: Partial<SupportMetricThread> = {}): SupportMetricThread => ({
  createdAt: at('2026-12-07T08:00:00Z'), channel: 'web', category: 'how_to', priority: 'P2', replyBy: at('2026-12-08T08:00:00Z'), firstReplyAt: null, ...over,
});
const rows = (over: Partial<SupportMetricRows> = {}): SupportMetricRows => ({ opened: [], closedOutcomes: [], staffReplies: 0, ...over });
const compute = (r: SupportMetricRows, over: { activeByMonth?: Record<string, number>; now?: Date; from?: string; to?: string; settings?: typeof S } = {}) =>
  computeSupportMetrics({ from: over.from ?? '2026-12-07', to: over.to ?? '2026-12-13', rows: r, activeByMonth: over.activeByMonth ?? { '2026-12': 31 }, settings: over.settings ?? S, now: over.now ?? at('2026-12-14T08:00:00Z') });

describe('opened, by channel and category, and the top ten', () => {
  it('counts every thread once per channel and per category, and ranks the categories', () => {
    const m = compute(rows({ opened: [thread(), thread({ channel: 'ios' }), thread({ category: 'money', channel: 'email' }), thread({ category: 'idea' }), thread({ category: 'money' })] }));
    expect(m.opened.total).toBe(5);
    expect(m.opened.byChannel).toEqual({ web: 3, ios: 1, android: 0, email: 1 });
    expect(m.opened.byCategory).toMatchObject({ how_to: 2, money: 2, idea: 1, signin: 0 });
    expect(m.topCategories).toEqual([{ category: 'money', count: 2 }, { category: 'how_to', count: 2 }, { category: 'idea', count: 1 }]);
  });

  it('keeps at most ten categories and leaves out the empty ones', () => {
    expect(compute(rows()).topCategories).toEqual([]);
    const all = (['signin', 'money', 'tax_authority', 'security', 'how_to', 'billing', 'idea', 'other'] as const).map((category) => thread({ category }));
    expect(compute(rows({ opened: all })).topCategories).toHaveLength(8);
  });
});

describe('first reply within the promise', () => {
  it('is the share of the answered or overdue threads whose first reply came by the reply-by time', () => {
    const m = compute(
      rows({
        opened: [
          thread({ firstReplyAt: at('2026-12-07T09:00:00Z') }), // on time
          thread({ firstReplyAt: at('2026-12-08T08:00:00Z') }), // exactly at the reply-by time: on time
          thread({ firstReplyAt: at('2026-12-08T08:01:00Z') }), // a minute late
          thread(), // never answered, past its time: counts as missed
        ],
      }),
    );
    expect(m.firstReply).toEqual({ measured: 4, withinPromise: 2, withinPromisePercent: 50 });
  });

  it('does not count a thread still inside its time, and has no percentage with nothing to measure', () => {
    const m = compute(rows({ opened: [thread({ replyBy: at('2026-12-15T08:00:00Z') })] }));
    expect(m.firstReply).toEqual({ measured: 0, withinPromise: 0, withinPromisePercent: null });
  });
});

describe('P1 median first reply in working minutes', () => {
  it('is the median of the answered P1 threads, in working minutes (nights and the weekend do not count)', () => {
    const m = compute(
      rows({
        opened: [
          thread({ priority: 'P1', createdAt: at('2026-12-07T07:00:00Z'), firstReplyAt: at('2026-12-07T08:00:00Z') }), // Monday 09:00 to 10:00 local: 60
          thread({ priority: 'P1', createdAt: at('2026-12-11T14:00:00Z'), firstReplyAt: at('2026-12-14T07:30:00Z') }), // Friday 16:00 to Monday 09:30 local: 60 minutes of Friday, none of the weekend, 30 of Monday
          thread({ priority: 'P1', createdAt: at('2026-12-08T07:00:00Z'), firstReplyAt: at('2026-12-08T11:00:00Z') }), // Tuesday 09:00 to 13:00 local: 240
          thread({ priority: 'P1', createdAt: at('2026-12-08T07:00:00Z') }), // unanswered: not in the median
          thread({ priority: 'P2', createdAt: at('2026-12-08T07:00:00Z'), firstReplyAt: at('2026-12-08T09:00:00Z') }), // not P1
        ],
      }),
    );
    expect(m.p1Answered).toBe(3);
    expect(m.p1MedianFirstReplyWorkingMinutes).toBe(90);
  });

  it('is the rounded mean of the two middle values for an even count, and null with no answered P1 thread', () => {
    expect(medianOf([60, 90])).toBe(75);
    expect(medianOf([5, 10])).toBe(8);
    expect(medianOf([])).toBeNull();
    expect(compute(rows({ opened: [thread()] })).p1MedianFirstReplyWorkingMinutes).toBeNull();
  });

  it('counts the DST day: the clocks went back on Sunday 2026-10-25 and Sunday is a working day here', () => {
    const sundays = { ...S, workingDays: [0, 1, 2, 3, 4] };
    // Opened 07:00 local (05:00Z), answered 10:00 local (08:00Z), at UTC+2 after the change: the window opens at 09:00 local
    // (07:00Z), so 60 working minutes. Read at the summer offset the window would open at 06:00Z and give 120.
    const m = compute(rows({ opened: [thread({ priority: 'P1', createdAt: at('2026-10-25T05:00:00Z'), firstReplyAt: at('2026-10-25T08:00:00Z') })] }), { settings: sundays, from: '2026-10-19', to: '2026-10-25' });
    expect(m.p1MedianFirstReplyWorkingMinutes).toBe(60);
  });
});

describe('outcome mix', () => {
  it('counts the closed threads by outcome', () => {
    expect(compute(rows({ closedOutcomes: ['guide', 'answer', 'guide', 'product_fix'] })).outcomes).toEqual({ product_fix: 1, guide: 2, answer: 1 });
    expect(compute(rows()).outcomes).toEqual({ product_fix: 0, guide: 0, answer: 0 });
  });
});

describe('per active customer and the cost', () => {
  it('weights each month by the days of the range inside it', () => {
    expect(monthShares('2026-12-29', '2027-01-04')).toEqual([{ month: '2026-12', days: 3, daysInMonth: 31 }, { month: '2027-01', days: 4, daysInMonth: 31 }]);
    expect(monthShares('2026-02-01', '2026-02-28')).toEqual([{ month: '2026-02', days: 28, daysInMonth: 28 }]);
  });

  it('divides the threads and the staff cost by the customer-months', () => {
    // A full December-week: 7/31 of 310 active customers = 70 customer-months.
    const m = compute(rows({ opened: Array.from({ length: 14 }, () => thread()), staffReplies: 30 }), { activeByMonth: { '2026-12': 310 } });
    expect(m.activeCustomerMonths).toBe(70);
    expect(m.threadsPerActiveCustomerPerMonth).toBe(0.2);
    // 30 replies x 10 minutes = 5 hours x ₪60 = 30000 agorot / 70 = 428.57 -> 429.
    expect(m.staff).toEqual({ replies: 30, minutesPerReply: STAFF_MINUTES_PER_REPLY, minutes: 300, basis: 'fixed_per_reply', hourlyCostMinor: 6000, costPerActiveCustomerMinor: 429 });
  });

  it('follows the hourly cost setting, and has nothing per customer when nobody was active', () => {
    const m = compute(rows({ staffReplies: 6 }), { activeByMonth: { '2026-12': 31 }, settings: { ...S, hourlyCostMinor: 12_000 } });
    expect(m.staff.costPerActiveCustomerMinor).toBe(Math.round(((60 / 60) * 12_000) / 7));
    const quiet = compute(rows({ opened: [thread()], staffReplies: 6 }), { activeByMonth: {} });
    expect(quiet.activeCustomerMonths).toBe(0);
    expect(quiet.threadsPerActiveCustomerPerMonth).toBeNull();
    expect(quiet.staff.costPerActiveCustomerMinor).toBeNull();
  });
});

describe('the weeks (a week boundary across DST)', () => {
  it('runs Monday to Sunday before the Monday it is called on, and the week before that', () => {
    // Monday 2026-12-07 08:00 local (06:00Z).
    expect(lastTwoWeeks(at('2026-12-07T06:00:00Z'), 'Asia/Jerusalem')).toEqual({ last: { from: '2026-11-30', to: '2026-12-06' }, before: { from: '2026-11-23', to: '2026-11-29' } });
    // Sunday 2026-12-13 23:30 local: still the week that started Monday 12-07, so last week is the one before it.
    expect(lastTwoWeeks(at('2026-12-13T21:30:00Z'), 'Asia/Jerusalem').last).toEqual({ from: '2026-11-30', to: '2026-12-06' });
  });

  it('judges the day by the desk zone, not UTC: Sunday 22:30Z in summer is already Monday in Jerusalem', () => {
    // 2026-07-12 is a Sunday; 22:30Z = Monday 01:30 local (UTC+3).
    expect(lastTwoWeeks(at('2026-07-12T22:30:00Z'), 'Asia/Jerusalem').last).toEqual({ from: '2026-07-06', to: '2026-07-12' });
  });

  it('puts a thread opened in the DST night in the right week: the week of 2026-10-19 is one hour longer', () => {
    const { start, end } = rangeInstants('2026-10-19', '2026-10-25', 'Asia/Jerusalem');
    expect(start.toISOString()).toBe('2026-10-18T21:00:00.000Z'); // Monday 00:00 at UTC+3
    expect(end.toISOString()).toBe('2026-10-25T22:00:00.000Z'); // the next Monday 00:00 at UTC+2
    expect(end.getTime() - start.getTime()).toBe((7 * 24 + 1) * 3_600_000);
    // 22:30Z on Sunday is Monday 00:30 local: the next week.
    expect(at('2026-10-25T21:59:00Z').getTime()).toBeLessThan(end.getTime());
    expect(at('2026-10-25T22:30:00Z').getTime()).toBeGreaterThanOrEqual(end.getTime());
  });
});
