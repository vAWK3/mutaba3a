import { roundHalfUpDiv } from '../vat.js';
import { lineAmount, spread, type ComposedLine } from './compose.js';
import { creditCap } from './credit-split.js';

/**
 * MUT-2743: where a business sets its own rates, a document's money per rate, so credit notes never give the same tax
 * back twice. A document discount is spread over the lines as `composeDocument` spread it.
 */
export interface RatedDocument {
  pricesIncludeVat: boolean;
  netMinor: bigint;
  grossMinor: bigint;
  lines: ReadonlyArray<Pick<ComposedLine, 'quantityMilli' | 'unitPriceMinor' | 'discountMinor' | 'pricesIncludeVat' | 'vatRateBasisPoints' | 'vatMinor'>>;
}

const BP = 10_000n;

/** What the document comes to at each rate, tax included and its discount taken off. */
export function grossByRate(doc: RatedDocument): Map<number, bigint> {
  const lines = doc.lines.map((l) => ({ ...l, amount: lineAmount(l), factor: BP + BigInt(l.vatRateBasisPoints), sameTerms: l.vatRateBasisPoints === 0 || l.pricesIncludeVat === doc.pricesIncludeVat }));
  const toGross = (minor: bigint, factor: bigint) => roundHalfUpDiv(minor * factor, BP);
  const toNet = (minor: bigint, factor: bigint) => roundHalfUpDiv(minor * BP, factor);
  const inDocumentTerms = lines.map((l) => (l.sameTerms ? l.amount : doc.pricesIncludeVat ? toGross(l.amount, l.factor) : toNet(l.amount, l.factor)));
  const discount = inDocumentTerms.reduce((sum, a) => sum + a, 0n) - (doc.pricesIncludeVat ? doc.grossMinor : doc.netMinor);
  const shares = discount > 0n ? spread(discount, inDocumentTerms) : inDocumentTerms.map(() => 0n);
  const out = new Map<number, bigint>();
  lines.forEach((l, i) => {
    const share = l.sameTerms ? shares[i]! : doc.pricesIncludeVat ? toNet(shares[i]!, l.factor) : toGross(shares[i]!, l.factor);
    const gross = l.amount - share + (l.pricesIncludeVat ? 0n : l.vatMinor);
    out.set(l.vatRateBasisPoints, (out.get(l.vatRateBasisPoints) ?? 0n) + gross);
  });
  return out;
}

/** What credit notes may still give back at each of the original's rates. */
export function ratesLeft(original: RatedDocument, credits: readonly RatedDocument[]): Map<number, bigint> {
  const given = credits.map(grossByRate);
  return new Map([...grossByRate(original)].map(([rate, minor]) => [rate, creditCap(minor, given.reduce((sum, g) => sum + (g.get(rate) ?? 0n), 0n))]));
}
