import { addDays, addMonths, clampDay, compareIsoDates, daysBetween, localDateHourIn, monthOf, type IsoDate } from '../dates.js';

/**
 * MUT-2088 (ADR-640, epic MUT-2085): when each card's or bank account's statement is expected, and whether it is in.
 * Pure: the caller passes today, the profile's zone, the account and its reads; nothing is read or logged here.
 */

/** The day of the month used until a better one is known. */
export const DEFAULT_DAY = 1;
/** Learning needs confirmed statements uploaded in at least this many different months (Basel, 2026-12-17). */
export const LEARN_FROM_MONTHS = 2;
/** The expected day is the median of the first-upload days of the newest this many months with a confirmed upload. */
export const LEARN_WINDOW = 6;
/** An upload this many days before the expected day already answers it. */
export const EARLY_DAYS = 7;
/** An upload answers a day only when its period ends at most this many days before the upload. */
export const STALE_DAYS = 45;
/** A statement is LATE only once this many full days have passed after the expected day: due on the 10th, DUE the 10th to the 15th, LATE from the 16th (Basel, 2026-12-17). */
export const LATE_AFTER_DAYS = 5;
/** An account with no confirmed statement in this many months is DUE, not LATE: it was left alone. */
export const HISTORY_MONTHS = 13;
/** The days a person can choose, and the ring learned days live on. */
export const MAX_DAY = 28;

export type StatementState = 'ADDED' | 'TO_CONFIRM' | 'DUE' | 'LATE';
export type StatementDaySource = 'DEFAULT' | 'LEARNED' | 'CHOSEN';
export type ScheduleReadStatus = 'DONE' | 'REVIEW' | 'CONFIRMED';

export interface ScheduleRead {
  id: string;
  status: ScheduleReadStatus;
  createdAt: Date;
  /** The last transaction date on the statement; null when it had no rows. */
  periodTo: string | null;
}

export interface ScheduleInput {
  today: IsoDate;
  timezone: string;
  account: { statementDay: number | null };
  reads: readonly ScheduleRead[];
}

export interface StatementSchedule {
  expectedDay: number;
  source: StatementDaySource;
  state: StatementState;
  dueOn: IsoDate;
  lastAddedOn: IsoDate | null;
  /** The newest upload waiting to be confirmed, with state TO_CONFIRM. */
  readId: string | null;
}

/**
 * The median day on a 28-day ring: days above 28 count as 28; the ring is cut at its largest gap (a tie starts at the
 * smallest day) so uploads on the 30th, 1st and 2nd centre on the 1st, not the 15th; the middle one, the later of two.
 */
export function learnedDayOf(days: readonly number[]): number {
  if (days.length === 0) return DEFAULT_DAY;
  const sorted = days.map((d) => Math.min(Math.max(Math.trunc(d), 1), MAX_DAY)).sort((a, b) => a - b);
  let start = 0;
  let widest = -1;
  for (let i = 0; i < sorted.length; i += 1) {
    const before = i === 0 ? sorted[0]! + MAX_DAY - sorted[sorted.length - 1]! : sorted[i]! - sorted[i - 1]!;
    // A strictly larger gap wins; a tie keeps the earlier start, which is the smaller day.
    if (before > widest) {
      widest = before;
      start = i;
    }
  }
  const ring = [...sorted.slice(start), ...sorted.slice(0, start)];
  return ring[Math.floor(ring.length / 2)]!;
}

interface Dated {
  read: ScheduleRead;
  uploadedOn: IsoDate;
  coveredTo: IsoDate;
}

function answers(read: Dated, due: IsoDate, previousDue: IsoDate | null): boolean {
  if (previousDue !== null && compareIsoDates(read.coveredTo, previousDue) > 0) return true;
  return compareIsoDates(read.uploadedOn, addDays(due, -EARLY_DAYS)) >= 0 && daysBetween(read.coveredTo, read.uploadedOn) <= STALE_DAYS;
}

function expectedDayOf(input: ScheduleInput, confirmed: readonly Dated[]): Pick<StatementSchedule, 'expectedDay' | 'source'> {
  if (input.account.statementDay !== null) return { expectedDay: input.account.statementDay, source: 'CHOSEN' };
  // Each month counts once, by its first upload, so statements caught up in one evening never outvote the regular months.
  const firstOfMonth = new Map<string, IsoDate>();
  for (const r of confirmed) {
    const month = monthOf(r.uploadedOn);
    const seen = firstOfMonth.get(month);
    if (!seen || compareIsoDates(r.uploadedOn, seen) < 0) firstOfMonth.set(month, r.uploadedOn);
  }
  const months = [...firstOfMonth.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, LEARN_WINDOW);
  if (months.length >= LEARN_FROM_MONTHS) {
    return { expectedDay: learnedDayOf(months.map(([, on]) => Number(on.slice(8)))), source: 'LEARNED' };
  }
  return { expectedDay: DEFAULT_DAY, source: 'DEFAULT' };
}

export function statementScheduleOf(input: ScheduleInput): StatementSchedule {
  const { today, timezone } = input;
  const dated: Dated[] = input.reads
    .map((read) => {
      const uploadedOn = localDateHourIn(timezone, read.createdAt).date;
      return { read, uploadedOn, coveredTo: read.periodTo ?? uploadedOn };
    })
    .sort((a, b) => b.read.createdAt.getTime() - a.read.createdAt.getTime());
  const confirmed = dated.filter((r) => r.read.status === 'CONFIRMED');
  const waiting = dated.filter((r) => r.read.status !== 'CONFIRMED');

  const { expectedDay, source } = expectedDayOf(input, confirmed);
  const dayIn = (month: string) => clampDay(month, expectedDay);
  const thisMonth = monthOf(today);
  const lastDue = compareIsoDates(dayIn(thisMonth), today) <= 0 ? dayIn(thisMonth) : dayIn(addMonths(thisMonth, -1));
  const lastMonth = monthOf(lastDue);
  const prevDue = dayIn(addMonths(lastMonth, -1));
  const nextDue = dayIn(addMonths(lastMonth, 1));
  const afterNextDue = dayIn(addMonths(lastMonth, 2));

  const lastAddedOn = confirmed[0]?.uploadedOn ?? null;
  const base = { expectedDay, source, lastAddedOn };

  if (confirmed.some((r) => answers(r, lastDue, prevDue))) {
    const nextAnswered = confirmed.some((r) => answers(r, nextDue, null));
    return { ...base, state: 'ADDED', dueOn: nextAnswered ? afterNextDue : nextDue, readId: null };
  }
  const toConfirm = waiting.find((r) => answers(r, lastDue, prevDue));
  if (toConfirm) return { ...base, state: 'TO_CONFIRM', dueOn: lastDue, readId: toConfirm.read.id };

  const historyStart = clampDay(addMonths(thisMonth, -HISTORY_MONTHS), Number(today.slice(8)));
  const recentlyAdded = confirmed.some((r) => compareIsoDates(r.uploadedOn, historyStart) >= 0);
  if (!recentlyAdded) return { ...base, state: 'DUE', dueOn: lastDue === today ? lastDue : nextDue, readId: null };
  if (compareIsoDates(today, addDays(lastDue, LATE_AFTER_DAYS)) <= 0) return { ...base, state: 'DUE', dueOn: lastDue, readId: null };
  return { ...base, state: 'LATE', dueOn: lastDue, readId: null };
}
