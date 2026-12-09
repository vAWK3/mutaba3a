import { addDays, daysBetween, daysInMonth, type IsoDate, type IsoMonth } from '../dates.js';
import type { LedgerStore } from '../repositories/ports.js';
import { localDateOf, workingMinutesBetween, zonedInstant } from './clock.js';
import { SUPPORT_CATEGORIES, type SupportCategory } from './priority.js';
import { SUPPORT_CHANNELS, SUPPORT_OUTCOMES, type SupportChannel, type SupportOutcome, type SupportMetricRows } from './records.js';
import type { SupportSettingsRecord } from './settings.js';

/**
 * MUT-1246 (epic MUT-1238, ADR-478, plan D17): the support numbers. Pure over rows the store reads (counts and dates, never a
 * message, a name or an address), with `now` injected.
 *
 *   opened                  threads opened in the range, by channel and by category; the ten busiest categories
 *   firstReply              the share answered within the promise (`firstReplyAt <= replyBy`) of the threads whose promise has been
 *                           tested: answered, or past their reply-by time. A thread still inside its time is not counted yet.
 *   p1Median                the median working minutes from opening to the first staff reply of the P1 threads answered
 *   outcomes                threads closed in the range, by outcome (product_fix, guide, answer)
 *   customerMonths          active customers summed over the range's months, each month weighted by the days of it in the range.
 *                           Active = a payer holding a usage counter that month (`usage.standing`, the Operator > Usage definition).
 *   perCustomer             threads opened per active customer per month (= opened / customerMonths)
 *   staff                   staff minutes = a fixed 10 per staff reply until time tracking exists; x the hourly cost, per active
 *                           customer per month
 *
 * The range is whole local days in the desk's time zone, both ends included.
 */
export const STAFF_MINUTES_PER_REPLY = 10;
export const TOP_CATEGORIES = 10;
/** The most days one report covers. */
export const METRICS_MAX_DAYS = 366;

export interface SupportMetrics {
  from: IsoDate;
  to: IsoDate;
  timezone: string;
  opened: { total: number; byChannel: Record<SupportChannel, number>; byCategory: Record<SupportCategory, number> };
  firstReply: { measured: number; withinPromise: number; withinPromisePercent: number | null };
  p1MedianFirstReplyWorkingMinutes: number | null;
  p1Answered: number;
  outcomes: Record<SupportOutcome, number>;
  topCategories: { category: SupportCategory; count: number }[];
  activeCustomerMonths: number;
  threadsPerActiveCustomerPerMonth: number | null;
  staff: { replies: number; minutesPerReply: number; minutes: number; basis: 'fixed_per_reply'; hourlyCostMinor: number; costPerActiveCustomerMinor: number | null };
}

const zero = <K extends string>(keys: readonly K[]): Record<K, number> => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

export function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** The instants a local-day range covers: [start of `from`, start of the day after `to`). */
export function rangeInstants(from: IsoDate, to: IsoDate, timezone: string): { start: Date; end: Date } {
  return { start: new Date(zonedInstant(from, 0, timezone)), end: new Date(zonedInstant(addDays(to, 1), 0, timezone)) };
}

/** The months a range touches with the days of each inside it: the weights of the customer-months. */
export function monthShares(from: IsoDate, to: IsoDate): { month: IsoMonth; days: number; daysInMonth: number }[] {
  const out: { month: IsoMonth; days: number; daysInMonth: number }[] = [];
  for (let day = from; daysBetween(day, to) >= 0; day = addDays(day, 1)) {
    const month = day.slice(0, 7);
    const last = out[out.length - 1];
    if (last && last.month === month) last.days += 1;
    else out.push({ month, days: 1, daysInMonth: daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7))) });
  }
  return out;
}

export interface SupportMetricsInput {
  from: IsoDate;
  to: IsoDate;
  rows: SupportMetricRows;
  /** Active customers per month of the range (see `monthShares`). */
  activeByMonth: Readonly<Record<IsoMonth, number>>;
  settings: SupportSettingsRecord;
  now: Date;
}

export function computeSupportMetrics(input: SupportMetricsInput): SupportMetrics {
  const { rows, settings, now } = input;
  const byChannel = zero(SUPPORT_CHANNELS);
  const byCategory = zero(SUPPORT_CATEGORIES);
  let measured = 0;
  let within = 0;
  const p1Minutes: number[] = [];
  for (const t of rows.opened) {
    byChannel[t.channel] += 1;
    byCategory[t.category] += 1;
    if (t.firstReplyAt !== null || t.replyBy.getTime() <= now.getTime()) {
      measured += 1;
      if (t.firstReplyAt !== null && t.firstReplyAt.getTime() <= t.replyBy.getTime()) within += 1;
    }
    if (t.priority === 'P1' && t.firstReplyAt !== null) p1Minutes.push(workingMinutesBetween(t.createdAt, t.firstReplyAt, settings));
  }
  const outcomes = zero(SUPPORT_OUTCOMES);
  for (const outcome of rows.closedOutcomes) outcomes[outcome] += 1;

  const customerMonths = round(monthShares(input.from, input.to).reduce((sum, m) => sum + ((input.activeByMonth[m.month] ?? 0) * m.days) / m.daysInMonth, 0), 2);
  const minutes = rows.staffReplies * STAFF_MINUTES_PER_REPLY;
  return {
    from: input.from,
    to: input.to,
    timezone: settings.timezone,
    opened: { total: rows.opened.length, byChannel, byCategory },
    firstReply: { measured, withinPromise: within, withinPromisePercent: measured === 0 ? null : Math.round((within / measured) * 100) },
    p1MedianFirstReplyWorkingMinutes: medianOf(p1Minutes),
    p1Answered: p1Minutes.length,
    outcomes,
    topCategories: SUPPORT_CATEGORIES.map((category) => ({ category, count: byCategory[category] }))
      .filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, TOP_CATEGORIES),
    activeCustomerMonths: customerMonths,
    threadsPerActiveCustomerPerMonth: customerMonths > 0 ? round(rows.opened.length / customerMonths, 2) : null,
    staff: {
      replies: rows.staffReplies,
      minutesPerReply: STAFF_MINUTES_PER_REPLY,
      minutes,
      basis: 'fixed_per_reply',
      hourlyCostMinor: settings.hourlyCostMinor,
      costPerActiveCustomerMinor: customerMonths > 0 ? Math.round(((minutes / 60) * settings.hourlyCostMinor) / customerMonths) : null,
    },
  };
}

type MetricsStore = Pick<LedgerStore, 'support' | 'usage'>;

/** Reads the rows and the active customers of a local-day range and computes its numbers. */
export async function supportMetricsFor(store: MetricsStore, range: { from: IsoDate; to: IsoDate }, now: Date): Promise<SupportMetrics> {
  const settings = await store.support.settings();
  const { start, end } = rangeInstants(range.from, range.to, settings.timezone);
  const rows = await store.support.metricRows({ from: start, to: end });
  const activeByMonth: Record<IsoMonth, number> = {};
  for (const { month } of monthShares(range.from, range.to)) activeByMonth[month] = (await store.usage.standing(month)).reduce((sum, plan) => sum + plan.payers, 0);
  return computeSupportMetrics({ ...range, rows, activeByMonth, settings, now });
}

/**
 * The last full Monday-to-Sunday week before `now`'s local day, and the week before it (what the Monday mail compares).
 * Days are local dates, so a week holding a DST change still runs from local midnight to local midnight.
 */
export function lastTwoWeeks(now: Date, timezone: string): { last: { from: IsoDate; to: IsoDate }; before: { from: IsoDate; to: IsoDate } } {
  const today = localDateOf(now, timezone);
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const sinceMonday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  const thisMonday = addDays(today, -sinceMonday);
  return {
    last: { from: addDays(thisMonday, -7), to: addDays(thisMonday, -1) },
    before: { from: addDays(thisMonday, -14), to: addDays(thisMonday, -8) },
  };
}
