import { addDays, daysInMonth, type IsoDate } from '../dates.js';
import type { FilingPeriodKind, VatPeriod } from '../vat-periods/types.js';

/**
 * MUT-603 (ADR-382): the period arithmetic the reminders read, on top of the jurisdiction pack's own (`pack.vat.periods`).
 * Pure functions of a day: no clock, no store.
 */

/** The owner's day of the month after a period when the records are due, unless they chose another (1..28). */
export const DEFAULT_RECORDS_DUE_DAY = 15;
export const RECORDS_DUE_DAY_MIN = 1;
export const RECORDS_DUE_DAY_MAX = 28;

type LatestEnded = (kind: FilingPeriodKind, today: IsoDate) => VatPeriod | null;

const MONTHS_AHEAD = 13;

/**
 * The period of `kind` that holds `today`, from the pack's own `latestEnded` (so the key format stays the pack's): the
 * first period that has ended as seen from some first-of-month after today, and that starts on or before today.
 */
export function currentPeriod(kind: FilingPeriodKind, today: IsoDate, latestEnded: LatestEnded): VatPeriod | null {
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));
  for (let i = 0; i < MONTHS_AHEAD; i += 1) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const probe = `${String(year)}-${String(month).padStart(2, '0')}-01`;
    const period = latestEnded(kind, probe);
    if (period && period.startDate <= today && today <= period.endDate) return period;
  }
  return null;
}

/**
 * When the owner's records for `period` are due: `recordsDueDay` of the month after it ends (in the profile's zone, as
 * every `…On` date). A yearly period has none (Basel, MUT-603: no tax-law claims; the accountant says when).
 */
export function recordsDueDate(period: Pick<VatPeriod, 'kind' | 'endDate'>, recordsDueDay: number | null): IsoDate | null {
  if (period.kind === 'YEARLY') return null;
  const day = Math.min(Math.max(recordsDueDay ?? DEFAULT_RECORDS_DUE_DAY, RECORDS_DUE_DAY_MIN), RECORDS_DUE_DAY_MAX);
  const firstOfNext = addDays(period.endDate, 1);
  const year = Number(firstOfNext.slice(0, 4));
  const month = Number(firstOfNext.slice(5, 7));
  return `${firstOfNext.slice(0, 8)}${String(Math.min(day, daysInMonth(year, month))).padStart(2, '0')}`;
}
