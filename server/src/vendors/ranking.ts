/**
 * MUT-1028 (ADR-525): ranks a profile's vendors for the moment and the amount. Pure and deterministic: no I/O, the
 * clock arrives as `now`, the profile's timezone as an argument. Both stores call it (MUT-1029), so signed-out local
 * mode ranks exactly like the API.
 *
 * score(v) = ln base(v) + wWeekday·ln Lwd(v) + wHour·ln Lh(v) + wAmount·ln A(v), see ADR-525 §3.
 */

import { localDateHourIn } from '../dates.js';

/** One live, vendor-linked expense of the profile (the caller reads the window, ADR-525 §2). */
export interface RankRow {
  vendorId: string;
  /** YYYY-MM-DD, the date the money moved. */
  occurredOn: string;
  /** HH:MM when the person set a time. */
  occurredTime: string | null;
  createdAt: Date;
  amountMinor: bigint;
  currency: string;
  categoryId: string | null;
}

export interface RankContext {
  /** The entry's date, YYYY-MM-DD in the profile's timezone. */
  entryDate: string;
  amountMinor?: bigint;
  currency?: string;
  timezone: string;
}

export interface RankVendor {
  id: string;
  lastUsedAt: Date;
  lastCurrency: string | null;
  lastCategoryId: string | null;
}

/** The numbers MUT-1028's replay settles (ADR-525 §3-§4). */
export interface RankTuning {
  tauDays: number;
  wWeekday: number;
  wHour: number;
  wAmount: number;
  /** Fewer vendor-linked rows than this and the list is the recent order. */
  coldStart: number;
  /** Rows older than this many days (before today) are not history. */
  windowDays: number;
}

export interface RankOptions extends Partial<RankTuning> {
  /** The profile's live (not archived) category ids: a suggested category outside it becomes null. */
  liveCategoryIds: ReadonlySet<string>;
}

export const DEFAULT_RANK_OPTIONS: RankTuning = {
  tauDays: 45,
  wWeekday: 1,
  wHour: 1,
  wAmount: 1,
  coldStart: 8,
  windowDays: 365,
};

export interface UsualAmount {
  amountMinor: bigint;
  currency: string;
}

export interface RankedVendor {
  vendorId: string;
  /** 0 in the recent ranking. */
  score: number;
  suggestedCategoryId: string | null;
  usualAmount: UsualAmount | null;
}

export interface RankResult {
  ranking: 'context' | 'recent';
  items: RankedVendor[];
}

const LIFT_MIN = 0.25;
const LIFT_MAX = 4;
const WEEKDAY_BUCKETS = 7;
const HOUR_BUCKET_HOURS = 3;
const HOUR_BUCKETS = 24 / HOUR_BUCKET_HOURS;
const AMOUNT_SCALE = 0.35;
const AMOUNT_FLOOR = 0.2;
const AMOUNT_NO_CURRENCY = 0.5;
const AMOUNT_MIN_ROWS = 2;
const CATEGORY_VOTE_ROWS = 3;
const CATEGORY_VOTE_NEEDED = 2;
const USUAL_AMOUNT_ROWS = 5;
const USUAL_AMOUNT_NEEDED = 3;
const USUAL_AMOUNT_BAND_PERCENT = 5n;
const MS_PER_DAY = 86_400_000;

function dateParts(date: string): [number, number, number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

function dayNumber(date: string): number {
  const [y, m, d] = dateParts(date);
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

/** 0 = Sunday … 6 = Saturday, of a calendar date (no timezone involved). */
export function weekdayOf(date: string): number {
  const [y, m, d] = dateParts(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Per-row facts that only depend on the row, kept so a replay does not recompute them for every ranking. */
const dayFacts = new WeakMap<RankRow, { day: number; weekday: number }>();

function rowDay(row: RankRow): { day: number; weekday: number } {
  let facts = dayFacts.get(row);
  if (!facts) {
    facts = { day: dayNumber(row.occurredOn), weekday: weekdayOf(row.occurredOn) };
    dayFacts.set(row, facts);
  }
  return facts;
}

const hourCache = new WeakMap<RankRow, { timezone: string; hour: number | null }>();

/**
 * The clock hour of a row: the person's time when set, else the hour it was created at in the profile's timezone when
 * that local date is the row's own date; otherwise none (a desk entry for an earlier day tells nothing about the hour).
 */
export function rowHour(row: RankRow, timezone: string): number | null {
  const cached = hourCache.get(row);
  if (cached && cached.timezone === timezone) return cached.hour;
  let hour: number | null = null;
  if (row.occurredTime && /^\d{2}:\d{2}$/.test(row.occurredTime)) {
    hour = Number(row.occurredTime.slice(0, 2));
  } else {
    const local = localDateHourIn(timezone, row.createdAt);
    if (local.date === row.occurredOn) hour = local.hour;
  }
  hourCache.set(row, { timezone, hour });
  return hour;
}

/** The odds ratio of a vendor's share in a bucket against everyone's, with add-one smoothing, clamped. */
export function lift(vendorInBucket: number, vendorTotal: number, allInBucket: number, allTotal: number, buckets: number): number {
  const vendorShare = (vendorInBucket + 1) / (vendorTotal + buckets);
  const allShare = (allInBucket + 1) / (allTotal + buckets);
  return Math.min(LIFT_MAX, Math.max(LIFT_MIN, vendorShare / allShare));
}

/** Median of bigints; an even count averages the middle two and rounds half up to a minor unit. */
export function medianMinor(values: readonly bigint[]): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]! + 1n) / 2n;
}

/** The amount term: nearest median in the requested currency wins; no rows in that currency is the neutral 0.5. */
export function amountTerm(rowsInCurrency: readonly bigint[], amountMinor: bigint): number {
  const positives = rowsInCurrency.filter((a) => a > 0n);
  if (rowsInCurrency.length === 0) return AMOUNT_NO_CURRENCY;
  if (positives.length < AMOUNT_MIN_ROWS || amountMinor <= 0n) return 1;
  const median = Number(medianMinor(positives));
  return Math.max(AMOUNT_FLOOR, Math.exp(-Math.abs(Math.log(Number(amountMinor) / median)) / AMOUNT_SCALE));
}

/** A vendor's rows, newest first (created, then occurred), for the "last N" rules. */
function newestFirst(rows: readonly RankRow[]): RankRow[] {
  return [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.occurredOn < b.occurredOn ? 1 : a.occurredOn > b.occurredOn ? -1 : 0));
}

/**
 * The category a vendor fills: used in at least 2 of its last 3 rows, else its last category; null when that category
 * is archived (never the next best). `rowsDesc` is newest first.
 */
export function suggestedCategory(rowsDesc: readonly RankRow[], lastCategoryId: string | null, live: ReadonlySet<string>): string | null {
  const counts = new Map<string, number>();
  for (const row of rowsDesc.slice(0, CATEGORY_VOTE_ROWS)) {
    if (row.categoryId) counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
  }
  let winner: string | null = null;
  for (const [id, n] of counts) {
    if (n >= CATEGORY_VOTE_NEEDED) winner = id;
  }
  const chosen = winner ?? lastCategoryId;
  return chosen !== null && live.has(chosen) ? chosen : null;
}

/**
 * The amount a vendor usually costs: among its last 5 rows in the currency (the requested one, else the vendor's last),
 * when at least 3 lie within ±5% of the median, the median of those; otherwise null. Zero amounts are ignored.
 */
export function usualAmount(rowsDesc: readonly RankRow[], currency: string | null): UsualAmount | null {
  const chosen = currency ?? rowsDesc[0]?.currency ?? null;
  if (chosen === null) return null;
  const recent = rowsDesc.filter((r) => r.currency === chosen && r.amountMinor > 0n).slice(0, USUAL_AMOUNT_ROWS);
  if (recent.length < USUAL_AMOUNT_NEEDED) return null;
  const median = medianMinor(recent.map((r) => r.amountMinor));
  const near = recent.map((r) => r.amountMinor).filter((a) => (a > median ? a - median : median - a) * 100n <= USUAL_AMOUNT_BAND_PERCENT * median);
  if (near.length < USUAL_AMOUNT_NEEDED) return null;
  return { amountMinor: medianMinor(near), currency: chosen };
}

function recentOrder(vendors: readonly RankVendor[]): RankVendor[] {
  return [...vendors].sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * MUT-1029: what a suggested vendor carries (ADR-525 §6), from its own in-window rows in any order: the suggested
 * category and the usual amount in `currency` (else the vendor's last currency).
 */
export function vendorExtras(
  vendor: Pick<RankVendor, 'lastCategoryId' | 'lastCurrency'>,
  rows: readonly RankRow[],
  currency: string | undefined,
  liveCategoryIds: ReadonlySet<string>,
): Pick<RankedVendor, 'suggestedCategoryId' | 'usualAmount'> {
  const rowsDesc = newestFirst(rows);
  return {
    suggestedCategoryId: suggestedCategory(rowsDesc, vendor.lastCategoryId, liveCategoryIds),
    usualAmount: usualAmount(rowsDesc, currency ?? vendor.lastCurrency),
  };
}

function carry(vendor: RankVendor, rows: readonly RankRow[], context: RankContext, options: RankOptions, score: number): RankedVendor {
  return { vendorId: vendor.id, score, ...vendorExtras(vendor, rows, context.currency, options.liveCategoryIds) };
}

/**
 * Ranks `vendors` for the entry in `context`. Below `coldStart` in-window rows the list is today's: most recently used
 * first, `ranking: 'recent'`. Otherwise only vendors with a row inside the window are candidates (a vendor whose rows
 * all fall outside it is left to the recent list).
 */
export function rankVendors(rows: readonly RankRow[], context: RankContext, now: Date, vendors: readonly RankVendor[], options: RankOptions): RankResult {
  const t: RankTuning = { ...DEFAULT_RANK_OPTIONS, ...stripUndefined(options) };
  const today = localDateHourIn(context.timezone, now);
  const windowStart = dayNumber(today.date) - t.windowDays;
  const inWindow = rows.filter((r) => rowDay(r).day >= windowStart);
  const byVendor = new Map<string, RankRow[]>();
  for (const row of inWindow) {
    const list = byVendor.get(row.vendorId);
    if (list) list.push(row);
    else byVendor.set(row.vendorId, [row]);
  }

  if (inWindow.length < t.coldStart) {
    return { ranking: 'recent', items: recentOrder(vendors).map((v) => carry(v, byVendor.get(v.id) ?? [], context, options, 0)) };
  }

  const entryDay = dayNumber(context.entryDate);
  const entryWeekday = weekdayOf(context.entryDate);
  const useHour = context.entryDate === today.date && t.wHour !== 0;
  const hourBucket = Math.floor(today.hour / HOUR_BUCKET_HOURS);
  const useAmount = t.wAmount !== 0 && context.amountMinor !== undefined && context.amountMinor > 0n && context.currency !== undefined;

  let allWeekday = 0;
  let allHourRows = 0;
  let allHourBucket = 0;
  for (const row of inWindow) {
    if (rowDay(row).weekday === entryWeekday) allWeekday++;
    if (useHour) {
      const h = rowHour(row, context.timezone);
      if (h !== null) {
        allHourRows++;
        if (Math.floor(h / HOUR_BUCKET_HOURS) === hourBucket) allHourBucket++;
      }
    }
  }

  const scored: Array<{ vendor: RankVendor; score: number }> = [];
  for (const vendor of vendors) {
    const vRows = byVendor.get(vendor.id);
    if (!vRows) continue;
    let base = 0;
    let vWeekday = 0;
    let vHourRows = 0;
    let vHourBucket = 0;
    for (const row of vRows) {
      const facts = rowDay(row);
      base += Math.exp(-Math.max(0, entryDay - facts.day) / t.tauDays);
      if (facts.weekday === entryWeekday) vWeekday++;
      if (useHour) {
        const h = rowHour(row, context.timezone);
        if (h !== null) {
          vHourRows++;
          if (Math.floor(h / HOUR_BUCKET_HOURS) === hourBucket) vHourBucket++;
        }
      }
    }
    let score = Math.log(base);
    score += t.wWeekday * Math.log(lift(vWeekday, vRows.length, allWeekday, inWindow.length, WEEKDAY_BUCKETS));
    if (useHour) score += t.wHour * Math.log(lift(vHourBucket, vHourRows, allHourBucket, allHourRows, HOUR_BUCKETS));
    if (useAmount) {
      const inCurrency = vRows.filter((r) => r.currency === context.currency).map((r) => r.amountMinor);
      score += t.wAmount * Math.log(amountTerm(inCurrency, context.amountMinor!));
    }
    scored.push({ vendor, score });
  }

  scored.sort((a, b) => b.score - a.score || b.vendor.lastUsedAt.getTime() - a.vendor.lastUsedAt.getTime() || (a.vendor.id < b.vendor.id ? -1 : a.vendor.id > b.vendor.id ? 1 : 0));
  return { ranking: 'context', items: scored.map((s) => carry(s.vendor, byVendor.get(s.vendor.id)!, context, options, s.score)) };
}

function stripUndefined(options: RankOptions): Partial<RankTuning> {
  const out: Partial<RankTuning> = {};
  for (const key of ['tauDays', 'wWeekday', 'wHour', 'wAmount', 'coldStart', 'windowDays'] as const) {
    if (options[key] !== undefined) out[key] = options[key];
  }
  return out;
}
