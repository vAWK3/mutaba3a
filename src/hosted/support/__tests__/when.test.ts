import { describe, expect, it } from 'vitest';
import { listWhen, replyByWhen } from '../when';

/** 2026-12-08 is a Tuesday. 10:00 UTC = 12:00 in Asia/Jerusalem (winter, +02:00). */
const NOW = new Date('2026-12-08T10:00:00Z');

describe('the reply-by time (MUT-1384 AC8): Asia/Jerusalem, 24-hour', () => {
  it('today', () => expect(replyByWhen('2026-12-08T14:00:00Z', 'ar', NOW)).toEqual({ kind: 'today', time: '16:00', day: '' }));
  it('tomorrow', () => expect(replyByWhen('2026-12-09T11:00:00Z', 'en', NOW)).toEqual({ kind: 'tomorrow', time: '13:00', day: '' }));

  it('a weekday within the week', () => {
    const when = replyByWhen('2026-12-11T11:00:00Z', 'en', NOW);
    expect(when).toEqual({ kind: 'weekday', time: '13:00', day: 'Friday' });
  });

  it('a date past a week, with Levantine month names in Arabic', () => {
    const when = replyByWhen('2027-01-20T11:00:00Z', 'ar', NOW);
    expect(when.kind).toBe('date');
    expect(when.day).toContain('كانون الثاني');
    expect(when.time).toBe('13:00');
  });

  it('a midnight hour reads 00, never 24 or a period', () => {
    expect(replyByWhen('2026-12-08T22:30:00Z', 'en', NOW).time).toBe('00:30');
  });
});

describe('a question’s date in the list', () => {
  const zone = 'Asia/Jerusalem';
  it('today shows the time', () => expect(listWhen('2026-12-08T07:05:00Z', 'en', NOW, zone)).toEqual({ kind: 'time', text: '09:05' }));
  it('yesterday is a word', () => expect(listWhen('2026-12-07T07:05:00Z', 'en', NOW, zone)).toEqual({ kind: 'yesterday', text: '' }));
  it('earlier is the day and month', () => {
    const when = listWhen('2026-12-05T07:05:00Z', 'ar', NOW, zone);
    expect(when.kind).toBe('date');
    expect(when.text).toContain('كانون الأول');
  });
});
