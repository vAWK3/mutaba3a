import type { Currency } from '../api/client';
import { minorToDecimal } from '../format/currencies';

/**
 * MUT-1322 (ADR-705): withholding tax (ניכוי במקור) on a payment, as the drawer takes it. Basel (2026-12-08): a percent,
 * 0%, 5%, 10% or another. The server computes the same (half up of the amount); this only previews what comes in.
 */
export type WithholdingOption = 'NONE' | '5' | '10' | 'OTHER';
export const WITHHOLDING_OPTIONS: readonly WithholdingOption[] = ['NONE', '5', '10', 'OTHER'];

const PERCENT = /^\d{1,2}(?:[.,]\d{1,2})?$/;

/** The percent to send ("5", "7.5"), null for none, or 'invalid' for a typed percent that is not above 0 and below 100. */
export function withholdingPercent(option: WithholdingOption, typed: string): string | null | 'invalid' {
  if (option === 'NONE') return null;
  if (option !== 'OTHER') return option;
  const text = typed.trim().replace(',', '.');
  if (!PERCENT.test(text)) return 'invalid';
  const bp = basisPoints(text);
  if (bp < 1 || bp >= 10_000) return 'invalid';
  // As the server prints it: "7.5", "2.25", "5".
  const whole = Math.trunc(bp / 100);
  const fraction = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** A percent string ("7.5") in basis points (750). Digits only, so no float is ever involved. */
function basisPoints(percent: string): number {
  const [whole = '0', fraction = ''] = percent.split('.');
  return digitsOf(whole) * 100 + digitsOf(fraction.padEnd(2, '0').slice(0, 2));
}

/** A run of ASCII digits (already checked by PERCENT) as a whole number: a percent, never an amount. */
function digitsOf(text: string): number {
  let n = 0;
  for (const c of text) n = n * 10 + (c.charCodeAt(0) - 48);
  return n;
}

/** What is withheld from `amountMinor` at `percent`, half up to the minor unit, as the server does. */
export function withheldMinorOf(amountMinor: number, percent: string): number {
  return Math.floor((amountMinor * basisPoints(percent) + 5_000) / 10_000);
}

/** The money that comes in after withholding, as a decimal string, or null when nothing is withheld or it can't be told. */
export function receivedAfterWithholding(amountMinor: number | null, percent: string | null | 'invalid', currency: Currency): string | null {
  if (amountMinor === null || percent === null || percent === 'invalid') return null;
  return minorToDecimal(amountMinor - withheldMinorOf(amountMinor, percent), currency);
}
