import { describe, expect, it } from 'vitest';
import { timeLeft } from '../supportClock';

/** MUT-1385: the console's "1 h 10 m left" / "Late by 40 m" from a thread's reply-by and now. */
describe('timeLeft (MUT-1385)', () => {
  const now = new Date('2026-12-08T10:00:00.000Z');

  it('splits what is left into hours and minutes, rounding a part minute down', () => {
    expect(timeLeft('2026-12-08T11:10:59.000Z', now)).toEqual({ late: false, hours: 1, minutes: 10 });
  });

  it('says how late a thread is past its reply-by, rounding a part minute up', () => {
    expect(timeLeft('2026-12-08T09:19:30.000Z', now)).toEqual({ late: true, hours: 0, minutes: 41 });
  });

  it('is not late at the very minute', () => {
    expect(timeLeft('2026-12-08T10:00:00.000Z', now)).toEqual({ late: false, hours: 0, minutes: 0 });
  });

  it('counts days as hours', () => {
    expect(timeLeft('2026-12-10T10:30:00.000Z', now)).toEqual({ late: false, hours: 48, minutes: 30 });
  });
});
