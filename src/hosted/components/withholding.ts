import type { Currency } from '../api/client';
import { minorToDecimal } from '../format/currencies';
import { parseIncomeAmount } from './incomeForm';
import { isZeroDecimal } from '../format/DecimalAmount';

/**
 * MUT-1322 (ADR-705): withholding tax (ניכוי במקור) on a payment, as the drawer takes it. Basel (2026-12-08): a percent,
 * 0%, 5%, 10% or another. The server computes the same (half up of the amount); this only previews what comes in.
 */
export type WithholdingOption = 'NONE' | '5' | '10' | 'OTHER' | 'AMOUNT';
export const WITHHOLDING_OPTIONS: readonly WithholdingOption[] = ['NONE', '5', '10', 'OTHER'];
/** MUT-2763: on a payment already recorded, the withheld part may also be given as an amount. */
export const WITHHOLDING_OPTIONS_WITH_AMOUNT: readonly WithholdingOption[] = [...WITHHOLDING_OPTIONS, 'AMOUNT'];

const PERCENT = /^\d{1,2}(?:[.,]\d{1,2})?$/;

/** The percent to send ("5", "7.5"), null for none, or 'invalid' for a typed percent that is not above 0 and below 100. */
export function withholdingPercent(option: WithholdingOption, typed: string): string | null | 'invalid' {
  if (option === 'NONE') return null;
  if (option === 'AMOUNT') return 'invalid';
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

export type WithholdingChoice = { kind: 'none' } | { kind: 'percent'; percent: string; withheldMinor: number } | { kind: 'amount'; amount: string; withheldMinor: number } | { kind: 'invalid' };

/** What the field says of a payment of `amountMinor`: nothing, a percent or an amount; invalid when all of it, more, or unreadable. */
export function withholdingChoice(option: WithholdingOption, typed: string, amountMinor: number, currency: Currency): WithholdingChoice {
  if (option === 'NONE') return { kind: 'none' };
  if (option === 'AMOUNT') {
    const parsed = parseIncomeAmount(typed, currency);
    return parsed.kind === 'ok' && parsed.minor > 0 && parsed.minor < amountMinor ? { kind: 'amount', amount: parsed.canonical, withheldMinor: parsed.minor } : { kind: 'invalid' };
  }
  const percent = withholdingPercent(option, typed);
  if (percent === null || percent === 'invalid') return { kind: 'invalid' };
  const withheldMinor = withheldMinorOf(amountMinor, percent);
  return withheldMinor > 0 && withheldMinor < amountMinor ? { kind: 'percent', percent, withheldMinor } : { kind: 'invalid' };
}

/** The field as a recorded payment left it. */
export function withholdingFieldOf(payment: { withheld: string; withholdingPercent: string | null }): { option: WithholdingOption; typed: string } {
  if (!payment.withheld || isZeroDecimal(payment.withheld)) return { option: 'NONE', typed: '' };
  const percent = payment.withholdingPercent;
  if (percent === null) return { option: 'AMOUNT', typed: payment.withheld };
  return percent === '5' || percent === '10' ? { option: percent, typed: '' } : { option: 'OTHER', typed: percent };
}
