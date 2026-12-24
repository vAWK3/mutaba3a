import type { IsoMonth } from '../dates.js';
import { fiscalMonths, fiscalYearOf } from '../budgets/months.js';
import type { JurisdictionPack } from '../jurisdictions/index.js';
import { currentPeriod } from '../reminders/periods.js';
import type { VatPeriod, VatPeriodKind } from './types.js';

/**
 * MUT-2519 (ADR-773): the periods Books lists for a financial year, and so the only ones an owner may hand over late.
 *
 *   The business files every two months ──► its calendar pairs; everyone else (monthly, yearly, not sure, none) ──► months.
 *   A period belongs to the year its LAST month is in: with an April start, March and April sit together in the year that
 *   April opens. So each year has six pairs, and no month is in two years.
 *   A month already recorded under the other rhythm (the rhythm changed since) keeps that period: September and October
 *   handed over together never come back as two months to hand over again.
 *
 * Pure: no clock, no store.
 */
type Periods = JurisdictionPack['vat']['periods'];

const lastMonthOf = (period: Pick<VatPeriod, 'endDate'>): IsoMonth => period.endDate.slice(0, 7);
const monthOf = (year: number, month: number): IsoMonth => `${String(year)}-${String(month).padStart(2, '0')}`;

/** The period that holds `month`, given the keys the profile has records for. */
function periodHolding(month: IsoMonth, kind: VatPeriodKind, recorded: ReadonlySet<string>, periods: Periods): VatPeriod | null {
  const single = currentPeriod('MONTHLY', `${month}-01`, periods.latestEnded);
  const pair = currentPeriod('BIMONTHLY', `${month}-01`, periods.latestEnded);
  if (!single || !pair) return single;
  const monthRecorded = [pair.firstMonth, pair.lastMonth].some((m) => {
    const p = currentPeriod('MONTHLY', `${monthOf(pair.year, m)}-01`, periods.latestEnded);
    return p !== null && recorded.has(p.key);
  });
  const paired = kind === 'BIMONTHLY' ? recorded.has(pair.key) || !monthRecorded : recorded.has(pair.key) && !monthRecorded;
  return paired ? pair : single;
}

/** The periods of financial year `year` (the calendar year it starts in), oldest first. */
export function booksYearPeriods(input: { year: number; startMonth: number; kind: VatPeriodKind; recorded: ReadonlySet<string>; periods: Periods }): VatPeriod[] {
  const { year, startMonth, kind, recorded, periods } = input;
  const out = new Map<string, VatPeriod>();
  for (const month of fiscalMonths(year, startMonth)) {
    const period = periodHolding(month, kind, recorded, periods);
    if (period && booksYearOf(period, startMonth) === year) out.set(period.key, period);
  }
  return [...out.values()];
}

/** The financial year a period is listed in: the one its last month falls in. */
export const booksYearOf = (period: Pick<VatPeriod, 'endDate'>, startMonth: number): number => fiscalYearOf(lastMonthOf(period), startMonth);

/** Whether Books lists `period` for this business, so its owner may hand it over without the daily sweep's record. */
export function isBooksPeriod(period: VatPeriod, input: { startMonth: number; kind: VatPeriodKind; recorded: ReadonlySet<string>; periods: Periods }): boolean {
  return booksYearPeriods({ ...input, year: booksYearOf(period, input.startMonth) }).some((p) => p.key === period.key);
}
