import { validationError } from '../agreements/compose.js';
import { currencyExponent, isSupportedCurrency } from '../money.js';
import { roundHalfUpDiv } from '../vat.js';

/**
 * MUT-667 (ADR-544, plan T3b/T5): a document in a foreign currency keeps its own amounts (ADR-004) and carries its
 * shekel (base) equivalent at a rate frozen on it. Pure, integer arithmetic: a rate is a decimal string held as a
 * bigint scaled by 10^8 (the column is DECIMAL(18,8)); never a float.
 */

/** Where a document's rate came from: the pack's official rate (Israel: BOI) or the person's own (ISSUER). */
export type FxRateSource = string;
export const ISSUER_RATE_SOURCE = 'ISSUER';

export interface FxRateChoice {
  baseCurrency: string;
  /** Base per 1 unit of the document's currency, a decimal string. */
  rate: string;
  /** YYYY-MM-DD: the day the official rate was published, or the document date for the person's own rate. */
  rateDate: string;
  source: FxRateSource;
  /** When the person set their own rate: the one proposed to them (null when none was available). */
  proposed: { rate: string; rateDate: string; source: FxRateSource } | null;
}

const RATE_SCALE = 10n ** 8n;
const RATE_PATTERN = /^\d{1,10}(\.\d{1,8})?$/;
/** T3b: a rate the person types: above 0, at most 6 integer digits and 4 decimals. */
const OVERRIDE_PATTERN = /^\d{1,6}(\.\d{1,4})?$/;
/** T3b: past this share away from the proposed rate an override is logged (`fx_rate_override_far`), never refused. */
export const FAR_OVERRIDE_BASIS_POINTS = 1000n;

/** A rate as a bigint scaled by 10^8; throws on anything but a positive decimal with at most 8 decimals. */
export function scaledRate(rate: string): bigint {
  if (!RATE_PATTERN.test(rate)) throw new RangeError(`not a rate: ${rate}`);
  const [whole = '0', fraction = ''] = rate.split('.');
  const scaled = BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(8, '0'));
  if (scaled <= 0n) throw new RangeError(`not a rate: ${rate}`);
  return scaled;
}

/** The canonical 8-decimal form a rate is stored and returned in. */
export function canonicalRate(rate: string): string {
  const scaled = scaledRate(rate);
  return `${scaled / RATE_SCALE}.${(scaled % RATE_SCALE).toString().padStart(8, '0')}`;
}

/** T3b: the person's own rate, checked; 422 FX_RATE_INVALID otherwise. Returned canonical. */
export function parseOverrideRate(raw: string): string {
  const text = raw.trim();
  if (!OVERRIDE_PATTERN.test(text) || /^0+(\.0+)?$/.test(text)) {
    throw validationError('FX_RATE_INVALID', 'A rate is a number above 0 with at most 6 digits before the point and 4 after it', { field: 'fxRateOverride.rate', reason: 'FX_RATE_INVALID' });
  }
  return canonicalRate(text);
}

/** T3b: the override is more than 10% away from the proposed rate. */
export function farFromProposed(rate: string, proposed: string): boolean {
  const a = scaledRate(rate);
  const b = scaledRate(proposed);
  const diff = a > b ? a - b : b - a;
  return diff * 10_000n > b * FAR_OVERRIDE_BASIS_POINTS;
}

function exponentOf(currency: string): number {
  if (!isSupportedCurrency(currency)) throw new RangeError(`unsupported currency ${currency}`);
  return currencyExponent(currency);
}

/**
 * T5: minor units of `from` converted to minor units of `to` at `rate` (`to` per 1 `from`), rounded half up:
 * minor × rate × 10^(toExp − fromExp).
 */
export function convertMinor(minor: bigint, rate: string, from: string, to: string): bigint {
  const shift = exponentOf(to) - exponentOf(from);
  const numerator = minor * scaledRate(rate) * (shift > 0 ? 10n ** BigInt(shift) : 1n);
  const denominator = RATE_SCALE * (shift < 0 ? 10n ** BigInt(-shift) : 1n);
  return roundHalfUpDiv(numerator, denominator);
}
