import { z } from 'zod';
import { BLENDED_CURRENCIES, fetchBlend, isBlended, LBP_MARKET_RATE_FROM, type Blend, type BlendedCurrency } from './fx-blend.js';
import type { Logger } from './logger.js';
import { MORE_CURRENCIES_ON, type Currency } from './money.js';
import type { FxDailyRateRecord, LedgerStore } from './repositories/ports.js';
import { isPegged, USD_PEGS } from './fx-rates.js';

/**
 * MUT-1093 (epic MUT-1055, D6): the ECB reference rate on a past day, for the books check (a receipt in USD against an
 * expense in ILS on the expense's date). Internal: no route, and `/v1/fx-rates` stays the current, display-only rate.
 *
 * The provider is Frankfurter (the ECB's rates, the same provider as fx-rates.ts). One request for a day returns USD and
 * ILS per 1 EUR; those two numbers are stored per EUR, for ever (a published rate never changes), and any pair is
 * derived from them: EUR is 1, JOD is its USD peg (USD_PEGS). The day asked for and the day the ECB published differ on
 * weekends and TARGET holidays (a Saturday has Friday's rate); the provider's own answer says which, and both days are
 * stored. Never a guess: a day with no rate (future, the provider down or slow, a malformed answer) is `null`, and the
 * caller skips the finding that needed it.
 */

/** A rate asked for today or yesterday is not stored: the ECB publishes about 16:00 CET, so the day's rate may not exist yet. */
export const FX_HISTORY_CACHE_AFTER_DAYS = 2;
export const FX_HISTORY_CONCURRENCY = 4;
export const FX_HISTORY_DEFAULT_BUDGET_MS = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface FxHistoryDeps {
  store: Pick<LedgerStore, 'fxDaily'>;
  /** The provider's `latest` endpoint (FX_RATES_URL); a day is `…/{date}` beside it. */
  url: string;
  timeoutMs: number;
  /** Injectable for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
  now?: () => Date;
  logger?: Logger;
}

/** Units of `to` per 1 `from` on `date`, as a canonical 8-decimal string. */
export interface FxHistoricalRate {
  date: string;
  from: Currency;
  to: Currency;
  rate: string;
  /** The ECB day the rate is from (`date`, or the business day before it); null when no rate was needed (same currency). */
  publishedOn: string | null;
  /** A USD peg was used (JOD on either side). */
  derived: boolean;
}

interface EcbDay {
  publishedOn: string;
  usd: string;
  ils: string;
  /** Absent on a day stored before MUT-2421; asked again when a pound is needed. */
  gbp?: string;
}

const ProviderDaySchema = z.object({
  base: z.literal('EUR'),
  date: z.string().regex(DATE),
  rates: z.object({ USD: z.number().positive(), ILS: z.number().positive(), GBP: z.number().positive().optional() }),
});

/** YYYY-MM-DD that names a real day (Date.parse alone rolls 2026-02-30 over to March). */
export function isCalendarDay(value: string): boolean {
  if (!DATE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}

function dayUrl(latestUrl: string, date: string): URL {
  const url = new URL(latestUrl);
  url.pathname = url.pathname.replace(/\/latest\/?$/, `/${date}`);
  url.search = '';
  url.searchParams.set('base', 'EUR');
  url.searchParams.set('symbols', MORE_CURRENCIES_ON ? 'USD,ILS,GBP' : 'USD,ILS');
  return url;
}

/** Eight decimals, from the provider's own digits: `String(number)` keeps the shortest round-trip form, then padded. */
function canonical(value: number | string): string {
  return Number(value).toFixed(8);
}

async function readStored(deps: FxHistoryDeps, date: string): Promise<EcbDay | null> {
  const [usd, ils, gbp] = await Promise.all(['USD', 'ILS', 'GBP'].map((quote) => deps.store.fxDaily.get(date, 'EUR', quote)));
  return usd && ils ? { publishedOn: usd.publishedOn, usd: usd.rate, ils: ils.rate, ...(gbp ? { gbp: gbp.rate } : {}) } : null;
}

async function fetchDay(deps: FxHistoryDeps, date: string): Promise<EcbDay | null> {
  const doFetch = deps.fetch ?? fetch;
  try {
    // A redirect is a failure, not rates to accept (the provider moved), as fx-rates.ts.
    const res = await doFetch(dayUrl(deps.url, date), { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(deps.timeoutMs) });
    if (!res.ok) {
      await res.body?.cancel();
      deps.logger?.warn({ code: 'fx_history_status', status: res.status, date }, 'historical FX rate not available');
      return null;
    }
    const body = ProviderDaySchema.parse(await res.json());
    // The ECB never publishes ahead of the day asked for, and a date that is not a day is no answer.
    if (!isCalendarDay(body.date) || body.date > date) return null;
    return { publishedOn: body.date, usd: canonical(body.rates.USD), ils: canonical(body.rates.ILS), ...(body.rates.GBP ? { gbp: canonical(body.rates.GBP) } : {}) };
  } catch (err) {
    deps.logger?.warn({ code: 'fx_history_failed', date, err: err instanceof Error ? err.name : 'error' }, 'historical FX rate not available');
    return null;
  }
}

async function ecbDay(deps: FxHistoryDeps, date: string, needsPound: boolean): Promise<EcbDay | null> {
  if (!isCalendarDay(date)) return null;
  const now = (deps.now?.() ?? new Date()).getTime();
  // The future has no rate; never fetched, never stored.
  if (Date.parse(`${date}T00:00:00Z`) > now) return null;
  const stored = await readStored(deps, date);
  if (stored && (!needsPound || stored.gbp)) return stored;
  const fetched = await fetchDay(deps, date);
  if (!fetched) return null;
  if (now - Date.parse(`${date}T00:00:00Z`) >= FX_HISTORY_CACHE_AFTER_DAYS * DAY_MS) {
    const fetchedAt = new Date(now);
    // The day asked for and the day published: the next ask for either is one lookup.
    const days = date === fetched.publishedOn ? [date] : [date, fetched.publishedOn];
    // A failed write only costs a refetch; the rate in hand is still right.
    await Promise.all(days.flatMap((d) => ecbRows(fetched, d, fetchedAt)).map((row) => deps.store.fxDaily.put(row))).catch((err: unknown) => deps.logger?.warn({ code: 'fx_history_store_failed', err: err instanceof Error ? err.name : 'error' }, 'historical FX rate not stored'));
  }
  return fetched;
}

const ecbRows = (day: EcbDay, date: string, fetchedAt: Date): FxDailyRateRecord[] => [
  { date, base: 'EUR', quote: 'USD', rate: day.usd, publishedOn: day.publishedOn, source: 'ECB', fetchedAt },
  { date, base: 'EUR', quote: 'ILS', rate: day.ils, publishedOn: day.publishedOn, source: 'ECB', fetchedAt },
  ...(day.gbp ? [{ date, base: 'EUR', quote: 'GBP', rate: day.gbp, publishedOn: day.publishedOn, source: 'ECB' as const, fetchedAt }] : []),
];

/**
 * MUT-2407: stores the rates of these days that have none, for the ledger, which never waits on the network. A rate is stored
 * only under the day the ECB published it, so yesterday is safe to ask for: an answer from an earlier day means it had none. Weekend days need no rate of their own (a posting takes the last one before).
 */
export async function storeMissingDays(deps: FxHistoryDeps, dates: readonly string[]): Promise<{ stored: number; missing: number }> {
  const today = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  const queue = [...new Set(dates.map(lastBusinessDay))].filter((d) => d < today).sort();
  const counts = { stored: 0, missing: 0 };
  async function worker(): Promise<void> {
    for (let date = queue.shift(); date; date = queue.shift()) {
      // MUT-2421: the blend has its own rows, stored as the ECB's are: only under the day its sources published.
      if (MORE_CURRENCIES_ON && (await lacksBlend(deps, date))) {
        const at = deps.now?.() ?? new Date();
        const blend = await fetchBlendDay(deps, date, today);
        for (const currency of BLENDED_CURRENCIES) if (blend[currency]?.rateDate === date) await deps.store.fxDaily.put(blendRow(date, currency, blend[currency], at));
      }
      const stored = await readStored(deps, date);
      if (stored && (!MORE_CURRENCIES_ON || stored.gbp)) continue;
      const day = await fetchDay(deps, date);
      if (day?.publishedOn !== date) {
        counts.missing += 1;
        continue;
      }
      for (const row of ecbRows(day, date, deps.now?.() ?? new Date())) await deps.store.fxDaily.put(row);
      counts.stored += 1;
    }
  }
  await Promise.all(Array.from({ length: Math.min(FX_HISTORY_CONCURRENCY, queue.length) }, worker));
  return counts;
}

/** The day itself, or the Friday before a weekend day. */
function lastBusinessDay(date: string): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  const weekday = new Date(t).getUTCDay();
  return new Date(t - (weekday === 6 ? 1 : weekday === 0 ? 2 : 0) * DAY_MS).toISOString().slice(0, 10);
}

const blendRow = (date: string, quote: BlendedCurrency, rate: { perUsd: string; rateDate: string }, fetchedAt: Date): FxDailyRateRecord => ({ date, base: 'USD', quote, rate: canonical(rate.perUsd), publishedOn: rate.rateDate, source: 'BLEND', fetchedAt });

/** The blended feed for one day, never a throw: no answer is no rate. */
async function fetchBlendDay(deps: FxHistoryDeps, date: string, today: string): Promise<Blend> {
  try {
    return await fetchBlend({ url: deps.url, timeoutMs: deps.timeoutMs, fetch: deps.fetch, date, today });
  } catch (err) {
    deps.logger?.warn({ code: 'fx_history_blend_failed', date, err: err instanceof Error ? err.name : 'error' }, 'historical FX rate not available');
    return {};
  }
}

/** MUT-2421: the stored or fetched blend for a day, holding at least `needed` where the feed has a sound figure. */
async function blendDay(deps: FxHistoryDeps, date: string, needed: readonly BlendedCurrency[]): Promise<Blend> {
  const stored: Blend = {};
  for (const currency of needed) {
    const row = await deps.store.fxDaily.get(date, 'USD', currency);
    if (row) stored[currency] = { perUsd: row.rate, rateDate: row.publishedOn };
  }
  if (needed.every((c) => stored[c])) return stored;
  const now = deps.now?.() ?? new Date();
  const fetched = await fetchBlendDay(deps, date, now.toISOString().slice(0, 10));
  if (now.getTime() - Date.parse(`${date}T00:00:00Z`) >= FX_HISTORY_CACHE_AFTER_DAYS * DAY_MS) {
    const rows = BLENDED_CURRENCIES.flatMap((c) => (fetched[c] ? [blendRow(date, c, fetched[c], now)] : []));
    await Promise.all(rows.map((row) => deps.store.fxDaily.put(row))).catch((err: unknown) => deps.logger?.warn({ code: 'fx_history_store_failed', err: err instanceof Error ? err.name : 'error' }, 'historical FX rate not stored'));
  }
  return { ...fetched, ...stored };
}

/** MUT-2407: whether the ledger still lacks a blended rate the feed could have for this day. */
async function lacksBlend(deps: FxHistoryDeps, date: string): Promise<boolean> {
  for (const currency of BLENDED_CURRENCIES) {
    if (currency === 'LBP' && date < LBP_MARKET_RATE_FROM) continue;
    if (!(await deps.store.fxDaily.get(date, 'USD', currency))) return true;
  }
  return false;
}

/** Units of each currency per 1 EUR on a day. EUR is 1; JOD is its USD peg. */
function perEur(day: EcbDay, currency: Currency, blend: Blend): number {
  switch (currency) {
    case 'EUR':
      return 1;
    case 'USD':
      return Number(day.usd);
    case 'ILS':
      return Number(day.ils);
    case 'GBP':
      return Number(day.gbp);
    case 'EGP':
    case 'LBP':
    case 'KWD':
      return blend[currency] ? Number(blend[currency].perUsd) * Number(day.usd) : Number.NaN; // no rate: rateOn refuses it below
    default:
      // A pegged currency: units per USD times USD per EUR. A new currency nobody classified fails typecheck in fx-rates.ts.
      return USD_PEGS[currency] * Number(day.usd);
  }
}

/**
 * Units of `to` per 1 `from` on `date`. Same currency is 1 with no lookup. Null when the day has no usable rate: never
 * throws, so a slow or failing provider only means no FX candidates.
 */
export async function rateOn(deps: FxHistoryDeps, date: string, from: Currency, to: Currency): Promise<FxHistoricalRate | null> {
  if (from === to) return { date, from, to, rate: canonical(1), publishedOn: null, derived: false };
  const needed = [from, to].filter(isBlended);
  const day = await ecbDay(deps, date, from === 'GBP' || to === 'GBP');
  if (!day) return null;
  const blend = needed.length > 0 ? await blendDay(deps, date, needed) : {};
  const rate = perEur(day, to, blend) / perEur(day, from, blend);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  // A blended pair is as old as its oldest part.
  const publishedOn = [day.publishedOn, ...needed.map((c) => blend[c]!.rateDate)].sort()[0]!;
  return { date, from, to, rate: canonical(rate), publishedOn, derived: isPegged(from) || isPegged(to) };
}

export interface FxPair {
  date: string;
  from: Currency;
  to: Currency;
}

export const fxPairKey = (pair: FxPair): string => `${pair.date}|${pair.from}|${pair.to}`;

export interface FxPrefetch {
  rates: Map<string, FxHistoricalRate>;
  /** Pairs with no rate: failed, or the budget ran out first. The engine skips the findings that need them. */
  missing: FxPair[];
}

/**
 * Every distinct pair a run needs, before the pure engine starts. One provider call per distinct day (not per pair),
 * at most FX_HISTORY_CONCURRENCY at a time, stopping at `budgetMs`; whatever is not in hand then is `missing`. Never throws.
 */
export async function prefetchRates(deps: FxHistoryDeps, pairs: readonly FxPair[], options: { budgetMs?: number } = {}): Promise<FxPrefetch> {
  const budgetMs = options.budgetMs ?? FX_HISTORY_DEFAULT_BUDGET_MS;
  const started = Date.now();
  const unique = new Map<string, FxPair>();
  for (const pair of pairs) unique.set(fxPairKey(pair), pair);
  const byDate = new Map<string, FxPair[]>();
  for (const pair of unique.values()) byDate.set(pair.date, [...(byDate.get(pair.date) ?? []), pair]);
  const rates = new Map<string, FxHistoricalRate>();
  const missing: FxPair[] = [];
  const queue = [...byDate.entries()];

  async function worker(): Promise<void> {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [, group] = next;
      if (Date.now() - started >= budgetMs) {
        missing.push(...group);
        continue;
      }
      // Within one day the first pair fetches and stores; the others read the stored row (or fetch again if it was not stored).
      for (const pair of group) {
        const timeLeft = budgetMs - (Date.now() - started);
        const rate = timeLeft > 0 ? await Promise.race([rateOn(deps, pair.date, pair.from, pair.to), new Promise<null>((resolve) => setTimeout(() => resolve(null), timeLeft))]).catch(() => null) : null;
        if (rate) rates.set(fxPairKey(pair), rate);
        else missing.push(pair);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(FX_HISTORY_CONCURRENCY, queue.length) }, worker));
  return { rates, missing };
}
