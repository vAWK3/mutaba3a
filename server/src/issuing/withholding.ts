import { validationError } from '../agreements/compose.js';
import { roundHalfUpDiv } from '../vat.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-1322 (ADR-710): while WITHHOLDING_TAX is off a request that carries `withholding` is refused (422 VALIDATION_FAILED,
 * details.reason WITHHOLDING_UNAVAILABLE, field `withholding`). `on` is the app shell's `withholdingTax`. Reads are never gated.
 */
export function assertWithholdingAvailable(on: boolean, input: unknown): void {
  if (input !== undefined && input !== null && !on) {
    throw validationError('WITHHOLDING_UNAVAILABLE', 'Withholding tax is not available yet', { field: 'withholding' });
  }
}

/**
 * MUT-1322 (ADR-705): withholding tax (ניכוי במקור). The payer keeps part of what it pays and passes it to the Tax
 * Authority with an אישור ניכוי מס במקור. The part kept is part of the payment: the payment's whole amount (the gross)
 * settles the Owed, and the money that came in is amount − withheld. Basel (2026-12-08): a percentage, 0%, 5%, 10% or
 * another %; the API takes an amount too.
 */
export type WithholdingChoice = { percent: string } | { amountMinor: bigint };
export type Withholding = { withheldMinor: bigint; rateBasisPoints: number | null };
export type WithholdingRefusal = { refused: 'WITHHOLDING_INVALID' };

const PERCENT_PATTERN = /^\d{1,2}(?:\.\d{1,2})?$/;
const WHOLE = 10_000n;

/** A percent above 0 and below 100, at most two decimals, in basis points; null otherwise. */
function rateOf(text: string): number | null {
  if (!PERCENT_PATTERN.test(text)) return null;
  const [whole = '0', fraction = ''] = text.split('.');
  const bp = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return bp >= 1 && bp < 10_000 ? bp : null;
}

/**
 * What is withheld from a payment of `amountMinor` (its gross). A percent is of the gross, half up to the minor unit.
 * Refused: a bad percent, nothing withheld, or all of it (some money always comes in).
 */
export function withheldOf(choice: WithholdingChoice, amountMinor: bigint): Withholding | WithholdingRefusal {
  let withheldMinor: bigint;
  let rateBasisPoints: number | null = null;
  if ('percent' in choice) {
    rateBasisPoints = rateOf(choice.percent);
    if (rateBasisPoints === null) return { refused: 'WITHHOLDING_INVALID' };
    withheldMinor = roundHalfUpDiv(amountMinor * BigInt(rateBasisPoints), WHOLE);
  } else {
    withheldMinor = choice.amountMinor;
  }
  if (withheldMinor <= 0n || withheldMinor >= amountMinor) return { refused: 'WITHHOLDING_INVALID' };
  return { withheldMinor, rateBasisPoints };
}

/** Only the documents that record money in carry withholding. */
export function withholdingAllowedOn(docType: IssuedDocType): boolean {
  return docType === 'RECEIPT' || docType === 'TAX_INVOICE_RECEIPT';
}

/** Basis points as a percent string ("5", "7.5", "2.25"); null stays null. */
export function percentText(rateBasisPoints: number | null | undefined): string | null {
  if (rateBasisPoints === null || rateBasisPoints === undefined) return null;
  const whole = Math.trunc(rateBasisPoints / 100);
  const fraction = String(rateBasisPoints % 100).padStart(2, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** What a request sends (`WithholdingInput`), with an amount still as typed. */
export type WithholdingBody = { percent: string } | { amount: string };

/**
 * The request's withholding on a payment of `amountMinor`, or none. `parse` turns a typed amount into minor units (the
 * route's own parser, so a bad amount answers as every other amount does). Throws `refuse` when refused.
 */
export function withholdingFromBody(body: WithholdingBody | undefined, amountMinor: bigint, parse: (text: string) => bigint, refuse: () => Error): Withholding | null {
  if (!body) return null;
  const choice: WithholdingChoice = 'percent' in body ? { percent: body.percent } : { amountMinor: parse(body.amount) };
  const result = withheldOf(choice, amountMinor);
  if ('refused' in result) throw refuse();
  return result;
}

/** The store's fields for a withholding (absent when none, so records without it stay as they were). */
export function withholdingFields(w: Withholding | null): { withheldMinor?: bigint; withholdingRateBp?: number | null } {
  return w ? { withheldMinor: w.withheldMinor, withholdingRateBp: w.rateBasisPoints } : {};
}

/** 422 WITHHOLDING_INVALID. */
export const withholdingInvalid = (): Error =>
  validationError('WITHHOLDING_INVALID', 'Withholding is a percent above 0 and below 100 (two decimals), or an amount above 0 and below the payment', { field: 'withholding' });
