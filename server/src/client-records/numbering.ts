import type { BusinessType } from '../tax-identity/business-type.js';

/**
 * MUT-1407 (epic MUT-1400, ADR-474): an accountant numbers their clients by what the client is registered as, from a
 * range per category. The ranges are data: the pack's defaults (the meeting's: companies 100s … other 600s, 700 and
 * above free), overridden per accountant (`accountant_numbering_ranges`). Pure functions only; the stores and routes call them.
 */
export const NUMBERING_CATEGORIES = ['COMPANY', 'LICENSED', 'EXEMPT', 'PARTNERSHIP', 'NONPROFIT', 'OTHER'] as const;
export type NumberingCategory = (typeof NUMBERING_CATEGORIES)[number];

export interface NumberRange {
  start: number;
  end: number;
}
export type NumberingRanges = Record<NumberingCategory, NumberRange>;

/** The largest client number (a 32-bit integer column; six digits is more than any office uses). */
export const MAX_CLIENT_NUMBER = 999_999;

/** A client with no business type yet is numbered in OTHER. */
export function categoryOf(businessType: BusinessType | null): NumberingCategory {
  return businessType ?? 'OTHER';
}

/** The ranges in force: the accountant's own per category, else the default. */
export function effectiveRanges(overrides: ReadonlyMap<NumberingCategory, NumberRange>, defaults: NumberingRanges): NumberingRanges {
  const out = {} as NumberingRanges;
  for (const category of NUMBERING_CATEGORIES) out[category] = { ...(overrides.get(category) ?? defaults[category]) };
  return out;
}

/** The next free number: one past the highest used inside the range (gaps are never refilled), else its start; null when the range is full. */
export function nextFree(range: NumberRange, used: Iterable<number>): number | null {
  let highest: number | null = null;
  for (const n of used) if (n >= range.start && n <= range.end && (highest === null || n > highest)) highest = n;
  const next = highest === null ? range.start : highest + 1;
  return next <= range.end ? next : null;
}

/** True when a number lies outside the range of the client's current category. */
export function numberOutOfRange(clientNumber: number | null, category: NumberingCategory, ranges: NumberingRanges): boolean {
  if (clientNumber === null) return false;
  const range = ranges[category];
  return clientNumber < range.start || clientNumber > range.end;
}

export type RangesProblem = { category: NumberingCategory; reason: 'INVALID' } | { category: NumberingCategory; other: NumberingCategory; reason: 'OVERLAP' };

/** The first problem in a full set of ranges: a bound that is not 1…MAX with start <= end, or two categories sharing a number. */
export function rangesProblem(ranges: NumberingRanges): RangesProblem | null {
  for (const category of NUMBERING_CATEGORIES) {
    const { start, end } = ranges[category];
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > MAX_CLIENT_NUMBER || start > end) return { category, reason: 'INVALID' };
  }
  for (let i = 0; i < NUMBERING_CATEGORIES.length; i++) {
    for (let j = i + 1; j < NUMBERING_CATEGORIES.length; j++) {
      const a = NUMBERING_CATEGORIES[i]!;
      const b = NUMBERING_CATEGORIES[j]!;
      if (ranges[a].start <= ranges[b].end && ranges[b].start <= ranges[a].end) return { category: a, other: b, reason: 'OVERLAP' };
    }
  }
  return null;
}

/**
 * MUT-1407: the numbering an accountant starts with (the meeting of 2026-12-07; Basel, 2026-12-08: editable by each
 * accountant at profile setup and later): companies 1xx, licensed dealers 2xx, exempt dealers 3xx, partnerships 4xx,
 * nonprofits 5xx, other 6xx; 7xx and above stay free. A product default, no country's rule (MUT-911).
 */
export const CLIENT_NUMBERING_DEFAULTS: NumberingRanges = {
  COMPANY: { start: 100, end: 199 },
  LICENSED: { start: 200, end: 299 },
  EXEMPT: { start: 300, end: 399 },
  PARTNERSHIP: { start: 400, end: 499 },
  NONPROFIT: { start: 500, end: 599 },
  OTHER: { start: 600, end: 699 },
};
