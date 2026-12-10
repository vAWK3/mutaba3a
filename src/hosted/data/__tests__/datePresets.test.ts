import { describe, expect, it } from 'vitest';
import { offeredPresets, presetOf, rangeOfPreset } from '../datePresets';

const ctx = { today: '2026-12-09', vatPeriod: { startDate: '2026-11-01', endDate: '2026-12-31' } };

describe('Date presets (MUT-1486)', () => {
  it('sets this month, last month and this year from the profile\'s day', () => {
    expect(rangeOfPreset('thisMonth', ctx)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(rangeOfPreset('lastMonth', ctx)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(rangeOfPreset('thisYear', ctx)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('last month crosses the year, and a short February is its own length', () => {
    expect(rangeOfPreset('lastMonth', { ...ctx, today: '2027-01-15' })).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(rangeOfPreset('thisMonth', { ...ctx, today: '2027-02-03' })).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });

  it('the VAT period is the server\'s (monthly or two-monthly), offered only while the profile has one', () => {
    expect(rangeOfPreset('vatPeriod', ctx)).toEqual({ from: '2026-11-01', to: '2026-12-31' });
    expect(offeredPresets({ today: ctx.today, vatPeriod: null })).toEqual(['thisMonth', 'lastMonth', 'thisYear']);
    expect(offeredPresets(ctx)).toContain('vatPeriod');
  });

  it('reads the showing preset back from from and to', () => {
    expect(presetOf({ from: '2026-12-01', to: '2026-12-31' }, ctx)).toBe('thisMonth');
    expect(presetOf({ from: '2026-11-01', to: '2026-12-31' }, ctx)).toBe('vatPeriod');
    expect(presetOf({ from: '2026-12-02', to: '2026-12-31' }, ctx)).toBeUndefined();
    expect(presetOf({ from: '2026-12-01' }, ctx)).toBeUndefined();
  });
});
