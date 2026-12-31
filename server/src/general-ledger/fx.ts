import { isBlended, type BlendedCurrency } from '../fx-blend.js';
import { USD_PEGS, MAX_RATE_AGE_DAYS, type PeggedCurrency } from '../fx-rates.js';
import { daysBetween } from '../dates.js';
import { scaledRate } from '../issuing/fx.js';
import { isSupportedCurrency, type Currency } from '../money.js';
import { roundHalfUpDiv } from '../vat.js';

/** MUT-1281 (general-ledger.md T8): the home-currency rate of a posting, from the rates the server already stores. */
const SCALE = 10n ** 8n;

/** One ECB day, per 1 EUR. */
export interface EcbDayRates {
  publishedOn: string;
  usd: string;
  ils: string;
  gbp?: string;
  /** MUT-2421: the blended rates stored nearest the same date, per 1 USD. */
  blend?: Partial<Record<BlendedCurrency, { perUsd: string; publishedOn: string }>>;
}
/** One Bank of Israel rate: shekels per 1 of the currency. */
export interface BoiRate {
  publishedOn: string;
  rate: string;
}
/** The stored rates nearest a date: the last on or before it, else the first after it. */
export interface StoredRates {
  ecb: EcbDayRates | null;
  boi: BoiRate | null;
}

export interface PostingRate {
  rate: string;
  source: 'ECB' | 'BOI' | 'BLEND' | 'stale';
  date: string;
}

export function canonicalScaled(scaled: bigint): string {
  return `${scaled / SCALE}.${(scaled % SCALE).toString().padStart(8, '0')}`;
}

/** Units per 1 EUR, scaled by 10^8; null for a currency this day, or the ECB, doesn't price. */
function perEur(day: EcbDayRates, currency: Currency): bigint | null {
  if (currency === 'EUR') return SCALE;
  if (currency === 'USD') return scaledRate(day.usd);
  if (currency === 'ILS') return scaledRate(day.ils);
  if (currency === 'GBP') return day.gbp ? scaledRate(day.gbp) : null;
  if (isBlended(currency)) {
    const rate = day.blend?.[currency];
    return rate ? roundHalfUpDiv(scaledRate(day.usd) * scaledRate(rate.perUsd), SCALE) : null;
  }
  return roundHalfUpDiv(scaledRate(day.usd) * scaledRate(USD_PEGS[currency as PeggedCurrency].toFixed(8)), SCALE);
}

/**
 * Home currency per 1 of `from` on `date`: the newest stored rate published on or before it, ECB before BOI on the same
 * day (BOI prices shekels only). A rate from after the date, or older than MAX_RATE_AGE_DAYS, posts as `stale` (books
 * check lists it, MUT-1284). Null: no rate was ever stored, or the server no longer prices the currency (MUT-388).
 */
export function rateFor(stored: StoredRates, from: Currency, home: Currency, date: string): PostingRate | null {
  if (!isSupportedCurrency(from)) return null;
  const found: Array<{ scaled: bigint; date: string; source: 'ECB' | 'BOI' | 'BLEND' }> = [];
  if (stored.ecb) {
    const [toHome, toFrom] = [perEur(stored.ecb, home), perEur(stored.ecb, from)];
    const blended = [home, from].filter(isBlended);
    // A blended pair is dated by its oldest part.
    const day = [stored.ecb.publishedOn, ...blended.flatMap((c) => stored.ecb!.blend?.[c]?.publishedOn ?? [])].sort()[0]!;
    if (toHome && toFrom) found.push({ scaled: roundHalfUpDiv(toHome * SCALE, toFrom), date: blended.length > 0 ? day : stored.ecb.publishedOn, source: blended.length > 0 ? 'BLEND' : 'ECB' });
  }
  if (stored.boi && home === 'ILS') found.push({ scaled: scaledRate(stored.boi.rate), date: stored.boi.publishedOn, source: 'BOI' });
  const usable = found.filter((r) => r.scaled > 0n);
  if (usable.length === 0) return null;
  const age = (r: { date: string }) => (r.date <= date ? daysBetween(r.date, date) : 100_000 + daysBetween(date, r.date));
  const best = usable.reduce((a, b) => (age(b) < age(a) ? b : a));
  return { rate: canonicalScaled(best.scaled), date: best.date, source: best.date <= date && age(best) <= MAX_RATE_AGE_DAYS ? best.source : 'stale' };
}

/** The rate a fixed home value implies, for the line's record. */
export function impliedRate(homeMinor: bigint, originalMinor: bigint, homeExponent: number, originalExponent: number): string {
  return canonicalScaled(roundHalfUpDiv(homeMinor * SCALE * 10n ** BigInt(originalExponent), originalMinor * 10n ** BigInt(homeExponent)));
}
