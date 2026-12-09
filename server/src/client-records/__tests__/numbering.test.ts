import { describe, expect, it } from 'vitest';
import { IL_CLIENT_NUMBERING_DEFAULTS } from '../../jurisdictions/il/client-numbering.js';
import { categoryOf, effectiveRanges, nextFree, numberOutOfRange, rangesProblem, type NumberingRanges } from '../numbering.js';

describe('nextFree', () => {
  const range = { start: 100, end: 199 };
  it('an empty range starts at its start', () => expect(nextFree(range, [])).toBe(100));
  it('is one past the highest used in the range; gaps are never refilled', () => expect(nextFree(range, [100, 101, 105])).toBe(106));
  it('ignores numbers outside the range', () => expect(nextFree(range, [7, 205, 99])).toBe(100));
  it('is null when the range is full', () => expect(nextFree({ start: 5, end: 6 }, [5, 6])).toBeNull());
  it('the last number in the range is still offered', () => expect(nextFree({ start: 5, end: 6 }, [5])).toBe(6));
});

describe('categories and ranges', () => {
  it('a business type is its own category; none is OTHER', () => {
    expect(categoryOf('COMPANY')).toBe('COMPANY');
    expect(categoryOf('NONPROFIT')).toBe('NONPROFIT');
    expect(categoryOf(null)).toBe('OTHER');
  });

  it('the defaults are the meeting’s ranges with 5xx for nonprofits and 700 and above free', () => {
    expect(IL_CLIENT_NUMBERING_DEFAULTS.COMPANY).toEqual({ start: 100, end: 199 });
    expect(IL_CLIENT_NUMBERING_DEFAULTS.LICENSED).toEqual({ start: 200, end: 299 });
    expect(IL_CLIENT_NUMBERING_DEFAULTS.EXEMPT).toEqual({ start: 300, end: 399 });
    expect(IL_CLIENT_NUMBERING_DEFAULTS.PARTNERSHIP).toEqual({ start: 400, end: 499 });
    expect(IL_CLIENT_NUMBERING_DEFAULTS.NONPROFIT).toEqual({ start: 500, end: 599 });
    expect(IL_CLIENT_NUMBERING_DEFAULTS.OTHER).toEqual({ start: 600, end: 699 });
    expect(Math.max(...Object.values(IL_CLIENT_NUMBERING_DEFAULTS).map((r) => r.end))).toBeLessThan(700);
    expect(rangesProblem(IL_CLIENT_NUMBERING_DEFAULTS)).toBeNull();
  });

  it('an accountant’s override replaces one category; the rest stay default', () => {
    const ranges = effectiveRanges(new Map([['COMPANY', { start: 1000, end: 1999 }]]), IL_CLIENT_NUMBERING_DEFAULTS);
    expect(ranges.COMPANY).toEqual({ start: 1000, end: 1999 });
    expect(ranges.LICENSED).toEqual({ start: 200, end: 299 });
  });

  it('flags an overlap or an invalid bound, and nothing else', () => {
    const base: NumberingRanges = { ...IL_CLIENT_NUMBERING_DEFAULTS };
    expect(rangesProblem({ ...base, COMPANY: { start: 100, end: 250 } })).toMatchObject({ reason: 'OVERLAP', category: 'COMPANY', other: 'LICENSED' });
    expect(rangesProblem({ ...base, COMPANY: { start: 0, end: 10 } })).toMatchObject({ reason: 'INVALID', category: 'COMPANY' });
    expect(rangesProblem({ ...base, COMPANY: { start: 50, end: 40 } })).toMatchObject({ reason: 'INVALID' });
    expect(rangesProblem({ ...base, OTHER: { start: 700, end: 1_000_000 } })).toMatchObject({ reason: 'INVALID', category: 'OTHER' });
    expect(rangesProblem({ ...base, OTHER: { start: 700, end: 799 } })).toBeNull();
  });

  it('numberOutOfRange: none is never out; a number outside its category’s range is', () => {
    expect(numberOutOfRange(null, 'COMPANY', IL_CLIENT_NUMBERING_DEFAULTS)).toBe(false);
    expect(numberOutOfRange(150, 'COMPANY', IL_CLIENT_NUMBERING_DEFAULTS)).toBe(false);
    expect(numberOutOfRange(150, 'LICENSED', IL_CLIENT_NUMBERING_DEFAULTS)).toBe(true);
    expect(numberOutOfRange(750, 'OTHER', IL_CLIENT_NUMBERING_DEFAULTS)).toBe(true);
  });
});
