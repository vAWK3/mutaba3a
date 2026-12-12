import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../../dates.js';
import { booksCheckWindowOf, filterByWindow, inWindow, windowFrom } from '../window.js';

const TODAY = '2026-12-10' as IsoDate;

describe('MUT-1654 the Books check period (ADR-497 D11)', () => {
  it('starts on the first of the month: this month, 3 months back, 12 months back', () => {
    expect(windowFrom(TODAY, 'MONTH')).toBe('2026-12-01');
    expect(windowFrom(TODAY, 'M3')).toBe('2026-09-01');
    expect(windowFrom(TODAY, 'M12')).toBe('2025-12-01');
  });

  it('crosses a year edge', () => {
    expect(windowFrom('2026-02-15' as IsoDate, 'M3')).toBe('2025-11-01');
  });

  it('keeps a finding on the first day and drops the day before', () => {
    expect(inWindow('2026-09-01', TODAY, 'M3')).toBe(true);
    expect(inWindow('2026-08-31', TODAY, 'M3')).toBe(false);
    expect(inWindow('2026-08-31', TODAY, 'M12')).toBe(true);
  });

  it('keeps a finding about no day in every window', () => {
    expect(filterByWindow([{ subjectOn: null }, { subjectOn: '2025-01-01' }], TODAY, 'MONTH')).toEqual([{ subjectOn: null }]);
  });

  it('reads an unknown stored value as none', () => {
    expect(booksCheckWindowOf('M12')).toBe('M12');
    expect(booksCheckWindowOf('M6')).toBeNull();
    expect(booksCheckWindowOf(null)).toBeNull();
  });
});
