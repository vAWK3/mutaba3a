/**
 * MUT-313 (ux §3.5, U7): the VAT summary's periods. Whole calendar periods of the profile's VAT kind (monthly, every two
 * months, yearly), the last complete one first, with previous and next. Months are `YYYY-MM`, days `YYYY-MM-DD`.
 */
export type VatKind = 'MONTHLY' | 'BIMONTHLY' | 'YEARLY';

export interface VatWindow {
  from: string;
  to: string;
  kind: VatKind;
}

const STEP: Record<VatKind, number> = { MONTHLY: 1, BIMONTHLY: 2, YEARLY: 12 };

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
/** Year × 12 + month index (0 to 11), read from a date, so no amount-style parsing of strings is needed. */
const indexOf = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();

/** The period of `kind` that holds the month at `index`. */
function windowAt(index: number, kind: VatKind): VatWindow {
  const step = STEP[kind];
  const startIndex = index - (index % step);
  const from = new Date(Date.UTC(Math.floor(startIndex / 12), startIndex % 12, 1));
  const to = new Date(Date.UTC(Math.floor((startIndex + step) / 12), (startIndex + step) % 12, 0));
  return { from: iso(from), to: iso(to), kind };
}

/** The last period of `kind` that has ended by `today` (YYYY-MM-DD). */
export function lastCompleteWindow(kind: VatKind, today: string): VatWindow {
  return stepWindow(windowAt(indexOf(day(today)), kind), -1);
}

/** The period `by` steps (±1) from `window`. */
export function stepWindow(window: VatWindow, by: 1 | -1): VatWindow {
  return windowAt(indexOf(day(window.from)) + by * STEP[window.kind], window.kind);
}

/** The window a server period (the profile's announced VAT period) names. */
export function windowOfPeriod(period: { kind: VatKind; startDate: string; endDate: string } | null | undefined): VatWindow | null {
  return period ? { from: period.startDate, to: period.endDate, kind: period.kind } : null;
}

/** Next is offered only up to the period that holds today: nothing in the future. */
export function hasNextWindow(window: VatWindow, today: string): boolean {
  return stepWindow(window, 1).from <= today;
}
