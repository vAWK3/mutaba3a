import { addMonths, isIsoMonth, type IsoMonth } from '../dates.js';

/**
 * MUT-1515 (epic MUT-1513, ADR-743): a budget's months. A financial year is named by the calendar year it starts in and
 * runs twelve months from its start month: with April, 2027 is 2027-04 to 2028-03. Pure.
 */
export const BUDGET_MONTHS = 12;

export function fiscalMonths(fiscalYear: number, startMonth: number): IsoMonth[] {
  const first = `${String(fiscalYear).padStart(4, '0')}-${String(startMonth).padStart(2, '0')}`;
  return Array.from({ length: BUDGET_MONTHS }, (_, i) => addMonths(first, i));
}

/** The financial year `month` falls in. */
export function fiscalYearOf(month: IsoMonth, startMonth: number): number {
  const year = Number(month.slice(0, 4));
  return Number(month.slice(5, 7)) >= startMonth ? year : year - 1;
}

/**
 * A draft's months after its start month changed: the same calendar month of the new range, so a January insurance stays
 * in January. Twelve months map onto twelve, so nothing is lost and setting the old start month back restores it.
 */
export function remapMonths<T>(amounts: Readonly<Record<IsoMonth, T>>, fiscalYear: number, startMonth: number): Record<IsoMonth, T> {
  const byCalendarMonth = new Map(fiscalMonths(fiscalYear, startMonth).map((m) => [m.slice(5, 7), m]));
  return Object.fromEntries(Object.entries(amounts).filter(([m]) => isIsoMonth(m)).map(([m, v]) => [byCalendarMonth.get(m.slice(5, 7))!, v]));
}
