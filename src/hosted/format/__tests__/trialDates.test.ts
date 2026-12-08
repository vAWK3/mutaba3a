import { describe, expect, it } from 'vitest';
import { daysUntil, trialLastDayOf, trialTodayOf } from '../dates';

// MUT-1353 (ADR-469, plan T15): the trial's days in the portal match the server's (Asia/Jerusalem, day 1 = today).
describe('trial dates', () => {
  it('counts today as day 1 in Jerusalem, even at 23:50 local', () => {
    const today = trialTodayOf(new Date('2026-12-07T21:50:00Z'));
    expect(today).toBe('2026-12-07');
    expect(trialLastDayOf(today, 1)).toBe('2026-12-07');
    expect(trialLastDayOf(today, 60)).toBe('2027-02-04');
  });

  it('takes the next day once Jerusalem passed midnight', () => {
    expect(trialTodayOf(new Date('2026-12-07T22:10:00Z'))).toBe('2026-12-08');
  });

  it('counts the days to the last day', () => {
    expect(daysUntil('2027-01-28', '2027-02-04')).toBe(7);
    expect(daysUntil('2027-02-04', '2027-02-04')).toBe(0);
    expect(daysUntil('2027-02-05', '2027-02-04')).toBe(-1);
  });
});
