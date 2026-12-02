import { describe, expect, it } from 'vitest';
import { partnerRangeOf, validRange } from '../partnerRange';

describe('MUT-1020 partner ranges', () => {
  it('this month begins on the 1st; 3 months and 12 months count whole months back, across a year end', () => {
    expect(partnerRangeOf('month', '2026-12-02')).toEqual({ from: '2026-12-01', to: '2026-12-02' });
    expect(partnerRangeOf('quarter', '2026-12-02')).toEqual({ from: '2026-10-01', to: '2026-12-02' });
    expect(partnerRangeOf('quarter', '2026-02-10')).toEqual({ from: '2025-12-01', to: '2026-02-10' });
    expect(partnerRangeOf('year', '2026-12-02')).toEqual({ from: '2026-01-01', to: '2026-12-02' });
  });

  it('a custom range needs two days in order', () => {
    expect(validRange({ from: '2026-01-01', to: '2026-01-01' })).toBe(true);
    expect(validRange({ from: '2026-02-01', to: '2026-01-01' })).toBe(false);
    expect(validRange({ from: '', to: '2026-01-01' })).toBe(false);
  });
});
