import { describe, expect, it } from 'vitest';
import { monthNotClosed, nextMonth } from './rules.js';

describe('the month not closed (MUT-312, shared by the portal and the Home read since MUT-2414)', () => {
  it('steps over a year', () => {
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextMonth('2026-09')).toBe('2026-10');
  });

  it('names the next month from the 5th of the month after it, only for a firm that has closed before (U6)', () => {
    expect(monthNotClosed(null, '2026-12-20')).toBeNull();
    expect(monthNotClosed('2026-10', '2026-11-20')).toBeNull();
    expect(monthNotClosed('2026-10', '2026-12-04')).toBeNull();
    expect(monthNotClosed('2026-10', '2026-12-05')).toBe('2026-11');
    expect(monthNotClosed('2026-09', '2026-12-01')).toBe('2026-10');
  });
});
