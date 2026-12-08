import { describe, expect, it } from 'vitest';
import { orderedRange, presetOffered, rangeLabel, rangeOf, resolvePreset } from '../receiptDatePresets';

/** MUT-1334: the receipts filters' presets, resolved against today in the profile's zone. */
describe('resolvePreset', () => {
  it('this month and last month, across a year edge and a leap February', () => {
    expect(resolvePreset('thisMonth', '2026-12-06', null)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolvePreset('lastMonth', '2026-12-06', null)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(resolvePreset('lastMonth', '2027-01-01', null)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolvePreset('lastMonth', '2028-03-31', null)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(resolvePreset('thisYear', '2026-12-06', null)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
  it('last VAT period: bi-monthly is the last complete block, yearly the last year, others none', () => {
    expect(resolvePreset('vat', '2026-12-06', 'BIMONTHLY')).toEqual({ from: '2026-09-01', to: '2026-10-31' });
    expect(resolvePreset('vat', '2026-11-01', 'BIMONTHLY')).toEqual({ from: '2026-09-01', to: '2026-10-31' });
    expect(resolvePreset('vat', '2026-10-31', 'BIMONTHLY')).toEqual({ from: '2026-07-01', to: '2026-08-31' });
    expect(resolvePreset('vat', '2026-02-10', 'BIMONTHLY')).toEqual({ from: '2025-11-01', to: '2025-12-31' });
    expect(resolvePreset('vat', '2026-12-06', 'YEARLY')).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(resolvePreset('vat', '2026-12-06', 'MONTHLY')).toBeNull();
    expect(resolvePreset('vat', '2026-12-06', null)).toBeNull();
  });
  it('offers the VAT preset only for a bi-monthly or yearly rhythm', () => {
    expect(presetOffered('vat', 'BIMONTHLY')).toBe(true);
    expect(presetOffered('vat', 'MONTHLY')).toBe(false);
    expect(presetOffered('vat', null)).toBe(false);
    expect(presetOffered('lastMonth', null)).toBe(true);
  });
});

describe('rangeOf and orderedRange', () => {
  it('a preset resolves, a custom range is kept as set (half-open allowed), nothing is none', () => {
    expect(rangeOf({ preset: 'lastMonth' }, '2026-12-06', null)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(rangeOf({ from: '2026-09-01' }, '2026-12-06', null)).toEqual({ from: '2026-09-01' });
    expect(rangeOf({}, '2026-12-06', null)).toBeNull();
  });
  it('an inverted custom range swaps its ends', () => {
    expect(orderedRange('2026-10-31', '2026-09-01')).toEqual({ from: '2026-09-01', to: '2026-10-31' });
    expect(orderedRange('2026-09-01', undefined)).toEqual({ from: '2026-09-01' });
  });
});

describe('rangeLabel', () => {
  it('whole months show as months in the language (Levantine Arabic names), a year as the year, else two days', () => {
    expect(rangeLabel({ from: '2026-09-01', to: '2026-10-31' }, 'en')).toBe('September–October 2026');
    expect(rangeLabel({ from: '2026-11-01', to: '2026-11-30' }, 'en')).toBe('November 2026');
    expect(rangeLabel({ from: '2026-01-01', to: '2026-12-31' }, 'en')).toBe('2026');
    expect(rangeLabel({ from: '2025-11-01', to: '2026-02-28' }, 'en')).toBe('November 2025–February 2026');
    expect(rangeLabel({ from: '2026-09-01', to: '2026-10-31' }, 'ar')).toBe('أيلول–تشرين الأول 2026');
    expect(rangeLabel({ from: '2026-09-03', to: '2026-10-04' }, 'en')).toContain('–');
  });
});
