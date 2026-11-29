import { roundHalfUpDiv } from '../vat.js';

/**
 * MUT-308 (B308-8, firm-books D9): the VAT carried by one payment's share of a bill. Pure; minor units.
 *
 * The share is taken against the running total, not the part alone: `round½↑(vat × paidAfter / gross)` less what live
 * payments already carried, so rounding never accumulates across many small parts. The part that settles the bill takes
 * exactly what VAT is left, so the live shares of a settled bill add up to its VAT. A share is never negative, never
 * more than the part itself, and never more than what VAT is left.
 */
export interface BillVatShareInput {
  grossMinor: bigint;
  /** The bill's VAT; 0 when it has none (a bill with no VAT recorded posts no VAT at all: the caller skips this). */
  vatMinor: bigint;
  /** What live (POSTED) payments already paid on the bill. */
  paidBeforeMinor: bigint;
  /** The VAT those live payments carried. */
  vatPostedBeforeMinor: bigint;
  /** This part. */
  amountMinor: bigint;
}

export function billVatShare(input: BillVatShareInput): bigint {
  const { grossMinor, vatMinor, paidBeforeMinor, vatPostedBeforeMinor, amountMinor } = input;
  if (grossMinor <= 0n || amountMinor <= 0n || vatMinor < 0n || paidBeforeMinor < 0n || vatPostedBeforeMinor < 0n) throw new RangeError('bill VAT share: amounts must be positive');
  const paidAfter = paidBeforeMinor + amountMinor;
  if (paidAfter > grossMinor) throw new RangeError('bill VAT share: payment exceeds what the bill owes');
  const left = vatMinor - vatPostedBeforeMinor;
  if (left <= 0n) return 0n;
  if (paidAfter === grossMinor) return left < amountMinor ? left : amountMinor;
  const share = roundHalfUpDiv(vatMinor * paidAfter, grossMinor) - vatPostedBeforeMinor;
  return clamp(share, 0n, left < amountMinor ? left : amountMinor);
}

function clamp(value: bigint, min: bigint, max: bigint): bigint {
  return value < min ? min : value > max ? max : value;
}
