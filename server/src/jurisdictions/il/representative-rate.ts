import type { Logger } from '../../logger.js';
import type { LedgerStore, RepresentativeRateRecord } from '../../repositories/ports.js';

/**
 * MUT-667 (ADR-544, plan T2/T3): the Bank of Israel representative rate (שער יציג), shekels per 1 unit of a currency, the
 * rate an Israeli document in a foreign currency prints its shekel equivalent at. Pack-owned (Israel's rule, ADR-287).
 *
 * Source: the Bank of Israel SDMX API, CSV, one call per currency for a window of days. A published rate never changes,
 * so every row fetched is kept for ever (`representative_rates`): a document can always be reproduced. The rate for a
 * document is the latest one published on or before its date, read at issue time (a document dated today and issued
 * before the day's ~15:15 publication takes yesterday's: the rate known on that date). Never a guess: nothing stored
 * within the last week and the Bank unreachable is `null`, and the issue answers 422 FX_RATE_UNAVAILABLE.
 */

export const BOI_RATES_DEFAULT_URL = 'https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/';
/** A stored rate this many days older than the date still answers (weekends and holidays: the Bank publishes none). */
export const RATE_LOOKBACK_DAYS = 7;
/** How far back one fetch reaches, so a holiday stretch still finds the last business day. */
export const RATE_FETCH_WINDOW_DAYS = 10;
/** A day at most this old may still get its own rate later the same day: asked again, at most once per currency per interval. */
export const RATE_RECENT_DAYS = 4;
export const RATE_REFRESH_INTERVAL_MS = 15 * 60 * 1000;
/** The largest reply read; a window of ten days per currency is a few hundred bytes. */
export const RATE_REPLY_CAP_BYTES = 256 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL = /^\d{1,10}(\.\d{1,12})?$/;
const SCALE = 8;

export interface RepresentativeRate {
  currency: string;
  /** The day the Bank published it (YYYY-MM-DD), on or before the date asked for. */
  publishedOn: string;
  /** Shekels per 1 unit of `currency`, a canonical 8-decimal string. */
  rate: string;
  source: 'BOI';
}

export interface RepresentativeRateDeps {
  store: Pick<LedgerStore, 'representativeRates'>;
  /** The SDMX endpoint (BOI_RATES_URL); null = read the stored rates only (tests, the signed-out portal). */
  url: string | null;
  timeoutMs: number;
  fetch?: typeof fetch;
  now?: () => Date;
  logger?: Pick<Logger, 'warn'>;
  /** When each (currency, day) last asked the Bank, so a recent day is asked again at most once per interval. */
  attempts?: Map<string, number>;
}

/** `days` before a YYYY-MM-DD day. */
export function daysBefore(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

/** `value` ÷ 10^`unitMult`, as 8 decimals, rounded half up, in string arithmetic (never a float). */
export function perOneUnit(value: string, unitMult: number): string | null {
  if (!DECIMAL.test(value) || !Number.isInteger(unitMult) || unitMult < 0 || unitMult > 6) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  const digits = BigInt(whole + fraction);
  // value = digits / 10^fraction.length; per unit = digits / 10^(fraction.length + unitMult); scaled to 10^SCALE.
  const shift = fraction.length + unitMult - SCALE;
  const scaled = shift <= 0 ? digits * 10n ** BigInt(-shift) : (digits + 5n * 10n ** BigInt(shift - 1)) / 10n ** BigInt(shift);
  if (scaled <= 0n) return null;
  const text = scaled.toString().padStart(SCALE + 1, '0');
  return `${text.slice(0, -SCALE)}.${text.slice(-SCALE)}`;
}

/**
 * The rows of one SDMX CSV answer for `currency` against ILS: its columns are read by name (BASE_CURRENCY,
 * COUNTER_CURRENCY, UNIT_MULT, TIME_PERIOD, OBS_VALUE); a row for another pair, a malformed value or a day that is not
 * one is skipped. UNIT_MULT is a power of ten (JPY: 2, the rate of 100 yen).
 */
export function parseBoiCsv(text: string, currency: string): { publishedOn: string; rate: string }[] {
  const [header, ...rows] = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (!header) return [];
  const columns = header.split(',').map((c) => c.trim());
  const at = (name: string) => columns.indexOf(name);
  const [base, counter, mult, period, value] = ['BASE_CURRENCY', 'COUNTER_CURRENCY', 'UNIT_MULT', 'TIME_PERIOD', 'OBS_VALUE'].map(at);
  if ([base, counter, period, value].some((i) => i === undefined || i < 0)) return [];
  const out: { publishedOn: string; rate: string }[] = [];
  for (const row of rows) {
    const cells = row.split(',');
    if (cells[base!] !== currency || cells[counter!] !== 'ILS') continue;
    const day = cells[period!] ?? '';
    if (!DATE.test(day) || new Date(Date.parse(`${day}T00:00:00Z`)).toISOString().slice(0, 10) !== day) continue;
    const unitMult = mult !== undefined && mult >= 0 && cells[mult] ? Number(cells[mult]) : 0;
    const rate = perOneUnit((cells[value!] ?? '').trim(), unitMult);
    if (rate) out.push({ publishedOn: day, rate });
  }
  return out;
}

function windowUrl(base: string, currency: string, from: string, to: string): URL {
  const url = new URL(base);
  url.search = '';
  url.searchParams.set('c[DATA_TYPE]', 'OF00');
  url.searchParams.set('c[COUNTER_CURRENCY]', 'ILS');
  url.searchParams.set('c[BASE_CURRENCY]', currency);
  url.searchParams.set('startPeriod', from);
  url.searchParams.set('endPeriod', to);
  url.searchParams.set('format', 'csv');
  return url;
}

async function readCapped(res: Response): Promise<string | null> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > RATE_REPLY_CAP_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const decoder = new TextDecoder();
  return chunks.map((c, i) => decoder.decode(c, { stream: i < chunks.length - 1 })).join('');
}

/** One window from the Bank, one retry; null when it could not be read (the reason is logged, never thrown). */
async function fetchWindow(deps: RepresentativeRateDeps, currency: string, from: string, to: string): Promise<{ publishedOn: string; rate: string }[] | null> {
  const doFetch = deps.fetch ?? fetch;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await doFetch(windowUrl(deps.url!, currency, from, to), { headers: { accept: 'text/csv' }, redirect: 'error', signal: AbortSignal.timeout(deps.timeoutMs) });
      if (!res.ok) {
        await res.body?.cancel();
        deps.logger?.warn({ code: 'boi_rate_status', status: res.status, currency }, 'representative rate not available');
        if (res.status < 500) return null;
        continue;
      }
      const text = await readCapped(res);
      if (text === null) {
        deps.logger?.warn({ code: 'boi_rate_oversize', currency }, 'representative rate reply too large');
        return null;
      }
      return parseBoiCsv(text, currency).filter((r) => r.publishedOn >= from && r.publishedOn <= to);
    } catch (err) {
      deps.logger?.warn({ code: 'boi_rate_failed', currency, attempt, err: err instanceof Error ? err.name : 'error' }, 'representative rate not available');
    }
  }
  return null;
}

/**
 * The representative rate for a document dated `date` in `currency`: the latest published on or before it. Read from the
 * store; the Bank is asked when nothing stored lies within RATE_LOOKBACK_DAYS of the date, or when a recent date may have
 * a newer rate than the one stored (at most once per currency and day per RATE_REFRESH_INTERVAL_MS). What the Bank
 * answers is stored before it is used. Null when there is no rate (the issue refuses with FX_RATE_UNAVAILABLE).
 */
export async function representativeRateOn(deps: RepresentativeRateDeps, date: string, currency: string): Promise<RepresentativeRate | null> {
  if (!DATE.test(date) || currency === 'ILS') return null;
  const stored = await deps.store.representativeRates.latestOnOrBefore(currency, date);
  const fresh = stored !== null && stored.publishedOn >= daysBefore(date, RATE_LOOKBACK_DAYS);
  const now = (deps.now?.() ?? new Date()).getTime();
  const recent = date >= daysBefore(new Date(now).toISOString().slice(0, 10), RATE_RECENT_DAYS);
  const key = `${currency}|${date}`;
  const askedLately = now - (deps.attempts?.get(key) ?? 0) < RATE_REFRESH_INTERVAL_MS;
  const mayBeNewer = stored !== null && stored.publishedOn < date && recent && !askedLately;
  if (deps.url && (!fresh || mayBeNewer)) {
    deps.attempts?.set(key, now);
    const rows = await fetchWindow(deps, currency, daysBefore(date, RATE_FETCH_WINDOW_DAYS), date);
    if (rows && rows.length > 0) {
      const fetchedAt = new Date(now);
      await deps.store.representativeRates.putMany(rows.map((r): RepresentativeRateRecord => ({ currency, publishedOn: r.publishedOn, rate: r.rate, source: 'BOI', fetchedAt })));
      const latest = rows.reduce((a, b) => (b.publishedOn > a.publishedOn ? b : a));
      if (!stored || latest.publishedOn >= stored.publishedOn) return { currency, publishedOn: latest.publishedOn, rate: latest.rate, source: 'BOI' };
    }
  }
  return fresh ? { currency, publishedOn: stored!.publishedOn, rate: stored!.rate, source: 'BOI' } : null;
}
