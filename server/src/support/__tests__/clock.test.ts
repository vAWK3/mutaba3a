import { describe, expect, it } from 'vitest';
import { addWorkingMinutes, dueStateOf, replyBy, workingMinutesBetween } from '../clock.js';
import { defaultSupportSettings } from '../settings.js';

/**
 * MUT-1240 (plan D7): the reply-by clock. Defaults: Monday to Friday, 09:00-17:00 Asia/Jerusalem (UTC+2 in winter,
 * UTC+3 in summer; 2026's changes: Friday 27 March and Sunday 25 October, both at 02:00).
 * 2026-12-04 is a Friday, 2026-12-07 a Monday.
 */
const S = defaultSupportSettings();
const at = (iso: string) => new Date(iso);

describe('replyBy (MUT-1240 D7)', () => {
  it('P1 inside hours: four working hours later the same day', () => {
    expect(replyBy(at('2026-12-07T08:00:00Z'), 'P1', S).toISOString()).toBe('2026-12-07T12:00:00.000Z'); // 10:00 → 14:00
  });

  it('P1 at 16:30: half an hour today, the rest from 09:00 the next working day', () => {
    expect(replyBy(at('2026-12-07T14:30:00Z'), 'P1', S).toISOString()).toBe('2026-12-08T10:30:00.000Z'); // Tue 12:30
  });

  it('a message after hours starts the clock at the next opening', () => {
    expect(replyBy(at('2026-12-07T18:00:00Z'), 'P1', S).toISOString()).toBe('2026-12-08T11:00:00.000Z'); // Mon 20:00 → Tue 13:00
  });

  it('a message before hours starts the clock at 09:00 the same day', () => {
    expect(replyBy(at('2026-12-07T05:00:00Z'), 'P1', S).toISOString()).toBe('2026-12-07T11:00:00.000Z'); // 07:00 → 13:00
  });

  it('P2 over a weekend: a Friday evening ask is due Monday at close', () => {
    expect(replyBy(at('2026-12-04T16:00:00Z'), 'P2', S).toISOString()).toBe('2026-12-07T15:00:00.000Z'); // Fri 18:00 → Mon 17:00
  });

  it('P3 has the same one-working-day budget as P2', () => {
    expect(replyBy(at('2026-12-04T16:00:00Z'), 'P3', S).toISOString()).toBe('2026-12-07T15:00:00.000Z');
  });

  it('a holiday is skipped', () => {
    const holiday = { ...S, holidays: ['2026-12-07'] };
    expect(replyBy(at('2026-12-04T16:00:00Z'), 'P2', holiday).toISOString()).toBe('2026-12-08T15:00:00.000Z');
  });

  it('DST spring: the window keeps its wall-clock hours across the change', () => {
    // Thu 26 Mar 16:00 (+2) → 1 h on Thursday, 7 h on Friday 27 Mar (+3) → 16:00 local = 13:00Z.
    expect(replyBy(at('2026-03-26T14:00:00Z'), 'P2', S).toISOString()).toBe('2026-03-27T13:00:00.000Z');
  });

  it('DST autumn: the change falls on a Sunday off; Monday runs on winter time', () => {
    // Fri 23 Oct 16:00 (+3) → 1 h on Friday, 7 h on Monday 26 Oct (+2) → 16:00 local = 14:00Z.
    expect(replyBy(at('2026-10-23T13:00:00Z'), 'P2', S).toISOString()).toBe('2026-10-26T14:00:00.000Z');
  });

  it('a Sunday-to-Thursday week is a setting', () => {
    const israeliWeek = { ...S, workingDays: [0, 1, 2, 3, 4] };
    expect(replyBy(at('2026-12-04T08:00:00Z'), 'P2', israeliWeek).toISOString()).toBe('2026-12-06T15:00:00.000Z'); // Fri → Sun 17:00
  });

  it('no working days at all never loops: the budget runs on the wall clock', () => {
    const none = { ...S, workingDays: [] };
    expect(replyBy(at('2026-12-07T08:00:00Z'), 'P1', none).toISOString()).toBe('2026-12-07T12:00:00.000Z');
    expect(addWorkingMinutes(at('2026-12-07T08:00:00Z'), 60, { ...S, endMinute: S.startMinute }).toISOString()).toBe('2026-12-07T09:00:00.000Z');
  });
});

describe('workingMinutesBetween and dueStateOf (MUT-1240 D7)', () => {
  it('counts only working minutes', () => {
    expect(workingMinutesBetween(at('2026-12-04T14:00:00Z'), at('2026-12-07T08:00:00Z'), S)).toBe(120); // Fri 16-17, Mon 09-10
    expect(workingMinutesBetween(at('2026-12-07T08:00:00Z'), at('2026-12-07T08:00:00Z'), S)).toBe(0);
    expect(workingMinutesBetween(at('2026-12-07T10:00:00Z'), at('2026-12-07T08:00:00Z'), S)).toBe(0);
  });

  it('on time, due soon under 25 % of the budget, late once past reply-by', () => {
    const due = at('2026-12-07T12:00:00Z'); // P1, 14:00 local
    expect(dueStateOf({ replyBy: due, priority: 'P1', now: at('2026-12-07T09:00:00Z') }, S)).toBe('on_time');
    expect(dueStateOf({ replyBy: due, priority: 'P1', now: at('2026-12-07T11:30:00Z') }, S)).toBe('due_soon');
    expect(dueStateOf({ replyBy: due, priority: 'P1', now: due }, S)).toBe('late');
  });
});
