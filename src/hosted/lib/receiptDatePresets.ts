import { getLocale } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { formatDay } from '../format/dates';

/**
 * MUT-1334 (epic MUT-1331): the Receipts page's two date filters, "Invoice date" and "Added". A filter is a preset
 * resolved against today in the profile's time zone (so a bookmarked link stays "last month"), or a custom range. Pure.
 */
export const RECEIPT_DATE_PRESETS = ['thisMonth', 'lastMonth', 'vat', 'thisYear'] as const;
export type ReceiptDatePreset = (typeof RECEIPT_DATE_PRESETS)[number];

/** The profile's VAT rhythm (MUT-782); `null` where the feature is off or the profile has none. */
export type VatRhythm = 'MONTHLY' | 'BIMONTHLY' | 'YEARLY' | null;

export interface DateRange {
  from: string;
  to: string;
}

/** What the URL holds for one date filter: a preset, or a (possibly half-set) custom range. */
export interface DateFilter {
  preset?: ReceiptDatePreset;
  from?: string;
  to?: string;
}

/** The year and month of a YYYY-MM-DD day (no string-to-number parsing in the portal: a date is read as a date). */
const yearAndMonth = (day: string): [number, number] => {
  const date = new Date(`${day}T00:00:00Z`);
  return [date.getUTCFullYear(), date.getUTCMonth() + 1];
};
const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const monthRange = (year: number, firstMonth: number, lastMonth: number): DateRange => ({
  from: `${year}-${pad(firstMonth)}-01`,
  to: `${year}-${pad(lastMonth)}-${pad(lastDayOf(year, lastMonth))}`,
});

/** Whether this preset is offered: the VAT one only for a bi-monthly or yearly rhythm (monthly is "Last month"). */
export function presetOffered(preset: ReceiptDatePreset, vat: VatRhythm): boolean {
  return preset !== 'vat' || vat === 'BIMONTHLY' || vat === 'YEARLY';
}

/** A preset's dates for `today` (YYYY-MM-DD in the profile's zone); null for the VAT preset where it is not offered. */
export function resolvePreset(preset: ReceiptDatePreset, today: string, vat: VatRhythm): DateRange | null {
  const [year, month] = yearAndMonth(today);
  switch (preset) {
    case 'thisMonth':
      return monthRange(year, month, month);
    case 'lastMonth':
      return month === 1 ? monthRange(year - 1, 12, 12) : monthRange(year, month - 1, month - 1);
    case 'thisYear':
      return monthRange(year, 1, 12);
    case 'vat': {
      if (vat === 'YEARLY') return monthRange(year - 1, 1, 12);
      if (vat !== 'BIMONTHLY') return null;
      // The last complete two-month block: Jan–Feb, Mar–Apr, … Nov–Dec.
      const current = Math.ceil(month / 2);
      return current === 1 ? monthRange(year - 1, 11, 12) : monthRange(year, (current - 1) * 2 - 1, (current - 1) * 2);
    }
  }
}

/** The range a filter holds today; a half-set custom range has one end open. Null: no filter. */
export function rangeOf(filter: DateFilter, today: string, vat: VatRhythm): { from?: string; to?: string } | null {
  if (filter.preset) return resolvePreset(filter.preset, today, vat);
  if (filter.from || filter.to)
    return {
      ...(filter.from ? { from: filter.from } : {}),
      ...(filter.to ? { to: filter.to } : {}),
    };
  return null;
}

/** A custom range whose ends are the wrong way round swaps them. */
export function orderedRange(from: string | undefined, to: string | undefined): { from?: string; to?: string } {
  if (from && to && from > to) return { from: to, to: from };
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

const monthOf = (day: string, language: Language) =>
  new Intl.DateTimeFormat(getLocale(language), {
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day.slice(0, 7)}-01T00:00:00Z`));

/**
 * A range as it is shown beside its preset: «أيلول–تشرين الأول 2026» for whole months, the year for a whole year, else
 * its two days. Levantine month names come from `getLocale`.
 */
export function rangeLabel(range: { from?: string; to?: string }, language: Language): string {
  const { from, to } = range;
  if (from && to && from.endsWith('-01') && to === `${to.slice(0, 8)}${pad(lastDayOf(...yearAndMonth(to)))}`) {
    const [y1, m1, y2, m2] = [from.slice(0, 4), from.slice(5, 7), to.slice(0, 4), to.slice(5, 7)];
    if (y1 === y2 && m1 === '01' && m2 === '12') return y1;
    if (y1 === y2 && m1 === m2) return `${monthOf(from, language)} ${y1}`;
    if (y1 === y2) return `${monthOf(from, language)}–${monthOf(to, language)} ${y1}`;
    return `${monthOf(from, language)} ${y1}–${monthOf(to, language)} ${y2}`;
  }
  if (from && to) return `${formatDay(from, language)} – ${formatDay(to, language)}`;
  if (from) return `≥ ${formatDay(from, language)}`;
  if (to) return `≤ ${formatDay(to, language)}`;
  return '';
}
