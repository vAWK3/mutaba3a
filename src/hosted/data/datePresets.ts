import type { SupplierDateFilters } from './filters';

/**
 * MUT-1486: the Date filter's presets on Bills and Needs receipt, pure. A preset only sets `from` and `to` (the URL keeps
 * them, the server filters by them); which preset is showing is read back from those two. The VAT period is the one the
 * server names for the profile (`GET /v1/expenses/vat-period`): its own rhythm, monthly or two-monthly.
 */
export const DATE_PRESETS = ['thisMonth', 'lastMonth', 'thisYear', 'vatPeriod'] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export interface DatePresetContext {
  /** The profile's today, YYYY-MM-DD. */
  today: string;
  /** The current VAT period, or null while the profile files none (the preset is then not offered). */
  vatPeriod: { startDate: string; endDate: string } | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const monthRange = (year: number, month: number) => ({ from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDayOf(year, month))}` });

export function rangeOfPreset(preset: DatePreset, ctx: DatePresetContext): { from: string; to: string } | null {
  // Calendar parts of a date, never money.
  /* eslint-disable no-restricted-syntax */
  const year = Number.parseInt(ctx.today.slice(0, 4), 10);
  const month = Number.parseInt(ctx.today.slice(5, 7), 10);
  /* eslint-enable no-restricted-syntax */
  switch (preset) {
    case 'thisMonth':
      return monthRange(year, month);
    case 'lastMonth':
      return month === 1 ? monthRange(year - 1, 12) : monthRange(year, month - 1);
    case 'thisYear':
      return { from: `${year}-01-01`, to: `${year}-12-31` };
    case 'vatPeriod':
      return ctx.vatPeriod ? { from: ctx.vatPeriod.startDate, to: ctx.vatPeriod.endDate } : null;
  }
}

/** The presets offered now: the VAT period only while the profile has one. */
export function offeredPresets(ctx: DatePresetContext): DatePreset[] {
  return DATE_PRESETS.filter((p) => rangeOfPreset(p, ctx) !== null);
}

/** Which preset the range in the URL is, if any: the first whose range it equals. */
export function presetOf(filters: Pick<SupplierDateFilters, 'from' | 'to'>, ctx: DatePresetContext): DatePreset | undefined {
  if (!filters.from || !filters.to) return undefined;
  return offeredPresets(ctx).find((p) => {
    const r = rangeOfPreset(p, ctx)!;
    return r.from === filters.from && r.to === filters.to;
  });
}
