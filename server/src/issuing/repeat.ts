import { addMonths, clampDay, endOfMonth, isIsoDate, monthOf, type IsoDate } from '../dates.js';

/**
 * MUT-2008 (epic MUT-2005, ADR-657): a document repeated on a schedule. A schedule only proposes: each date it makes a
 * To issue item, and a person issues it (or skips it). It never issues, numbers, asks for an allocation, posts an Owed
 * or sends. Occurrences are computed from the schedule and the stored facts (issued or skipped); nothing is created
 * ahead of time and no job runs. Pure.
 */

/** Monthly, every two months, every three months (MUT-2219), yearly. Not the retainers' list (MUT-1727): a fee is never quarterly here. */
export const REPEAT_INTERVALS = [1, 2, 3, 12] as const;
export type RepeatInterval = (typeof REPEAT_INTERVALS)[number];
/** The types a schedule may repeat; quotes and receipts are not repeated. */
export const REPEAT_DOC_TYPES = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'] as const;
export type RepeatDocType = (typeof REPEAT_DOC_TYPES)[number];
/** Day of the month 1 to 28, or 0 for the month's last day. */
export const LAST_DAY = 0;
/** To issue lists at most this many missed occurrences per schedule (the latest); the rest are counted in `overflow`. */
export const MAX_DUE_PER_SCHEDULE = 3;
/** Never look further than this many occurrences (100 years monthly is far beyond any real schedule). */
const MAX_OCCURRENCES = 1200;

export const PAUSE_REASONS = ['PERSON', 'CUSTOMER_ARCHIVED', 'CANNOT_ISSUE'] as const;
export type PauseReason = (typeof PAUSE_REASONS)[number];

export type RepeatEnd = { kind: 'none' } | { kind: 'date'; date: IsoDate } | { kind: 'count'; count: number };

export interface RepeatTiming {
  interval: number;
  /** 1–28, or 0 = last day of the month. */
  day: number;
  firstDate: IsoDate;
  end: RepeatEnd;
  /** Occurrences before this date are never due (set on resume, so a pause's months are not owed afterwards). */
  dueFrom: IsoDate | null;
  pausedAt: Date | null;
  endedAt: Date | null;
}

export type TimingError = 'INTERVAL_INVALID' | 'DAY_INVALID' | 'FIRST_DATE_INVALID' | 'END_INVALID';

export function timingError(t: Pick<RepeatTiming, 'interval' | 'day' | 'firstDate' | 'end'>): TimingError | null {
  if (!(REPEAT_INTERVALS as readonly number[]).includes(t.interval)) return 'INTERVAL_INVALID';
  if (!Number.isInteger(t.day) || t.day < 0 || t.day > 28) return 'DAY_INVALID';
  if (!isIsoDate(t.firstDate)) return 'FIRST_DATE_INVALID';
  if (t.end.kind === 'date' && (!isIsoDate(t.end.date) || t.end.date < t.firstDate)) return 'END_INVALID';
  if (t.end.kind === 'count' && (!Number.isInteger(t.end.count) || t.end.count < 1 || t.end.count > 600)) return 'END_INVALID';
  return null;
}

const dateIn = (month: string, day: number): IsoDate => (day === LAST_DAY ? endOfMonth(`${month}-01`) : clampDay(month, day));

/**
 * The schedule's occurrence dates in order, up to and including `until`: in the first date's month and every `interval`
 * months after, on the day (clamped to the month's end), never before the first date, within the end.
 */
export function occurrences(t: Pick<RepeatTiming, 'interval' | 'day' | 'firstDate' | 'end'>, until: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  const first = monthOf(t.firstDate);
  for (let n = 0; out.length < MAX_OCCURRENCES; n += 1) {
    const date = dateIn(addMonths(first, n * t.interval), t.day);
    if (date < t.firstDate) continue;
    if (date > until) break;
    if (t.end.kind === 'date' && date > t.end.date) break;
    if (t.end.kind === 'count' && out.length >= t.end.count) break;
    out.push(date);
  }
  return out;
}

/** Whether `date` is one of the schedule's occurrences. */
export function isOccurrence(t: Pick<RepeatTiming, 'interval' | 'day' | 'firstDate' | 'end'>, date: IsoDate): boolean {
  return isIsoDate(date) && occurrences(t, date).at(-1) === date;
}

export interface DueOccurrences {
  /** Due now (on or before today), newest last, at most MAX_DUE_PER_SCHEDULE. */
  dates: IsoDate[];
  /** Older due occurrences left out of `dates`. */
  overflow: number;
  /** The next occurrence after today, or null when the schedule has ended. */
  next: IsoDate | null;
}

/**
 * What is due on `today` (the profile's day): every occurrence on or before today with no fact (issued or skipped),
 * from `dueFrom` on; nothing while paused or ended. Issue and skip both advance it: a done date is never due again.
 */
export function dueOccurrences(t: RepeatTiming, done: ReadonlySet<IsoDate>, today: IsoDate): DueOccurrences {
  if (t.endedAt || t.pausedAt) return { dates: [], overflow: 0, next: null };
  const upToNextYear = `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`;
  const all = occurrences(t, upToNextYear);
  const open = all.filter((d) => d <= today && !done.has(d) && (t.dueFrom === null || d >= t.dueFrom));
  const next = all.find((d) => d > today && !done.has(d)) ?? null;
  return { dates: open.slice(-MAX_DUE_PER_SCHEDULE), overflow: Math.max(0, open.length - MAX_DUE_PER_SCHEDULE), next };
}

/** Whether every occurrence is behind it (an end by date or count reached and each one done). */
export function finished(t: Pick<RepeatTiming, 'interval' | 'day' | 'firstDate' | 'end'>, done: ReadonlySet<IsoDate>): boolean {
  if (t.end.kind === 'none') return false;
  const until = t.end.kind === 'date' ? t.end.date : '9999-12-31';
  const all = occurrences(t, until);
  return all.length > 0 && all.every((d) => done.has(d));
}
