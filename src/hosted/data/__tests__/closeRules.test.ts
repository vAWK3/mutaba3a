import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { closedMonthOf, monthNotClosed, nextMonth } from '../closeRules';

describe('month close rules (MUT-312)', () => {
  it('names the month of a PERIOD_CLOSED refusal only', () => {
    expect(closedMonthOf(new ApiError(409, 'PERIOD_CLOSED', 'x', { month: '2026-10', closedThrough: '2026-10' }))).toBe('2026-10');
    expect(closedMonthOf(new ApiError(409, 'CONFLICT', 'x', { reason: 'VERSION_MISMATCH' }))).toBeNull();
    expect(closedMonthOf(new Error('x'))).toBeNull();
  });

  it('steps over a year', () => {
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextMonth('2026-09')).toBe('2026-10');
  });

  it('Home names the next month from the 5th of the month after it, only for a firm that has closed before (U6)', () => {
    expect(monthNotClosed(null, '2026-12-20')).toBeNull();
    expect(monthNotClosed('2026-10', '2026-11-20')).toBeNull();
    expect(monthNotClosed('2026-10', '2026-12-04')).toBeNull();
    expect(monthNotClosed('2026-10', '2026-12-05')).toBe('2026-11');
    expect(monthNotClosed('2026-09', '2026-12-01')).toBe('2026-10');
  });
});
