import { validationError } from '../agreements/compose.js';
import type { ComposePack } from '../jurisdictions/index.js';
import { roundHalfUpDiv } from '../vat.js';
import { convertMinor, type FxRateChoice } from './fx.js';
import { isNoMoneyDocType, type DealerType, type IssuedDocType, type LineKind } from './types.js';
import { MAX_DESCRIPTION_LENGTH, MAX_LINES } from './types.js';

/**
 * MUT-568: what a document will say, computed before anything is written: the issue route and the stateless preview
 * (D7) both call this. Integer arithmetic on agorot; a quantity is in thousandths.
 *
 * V1-a (Basel, 2026-11-22): prices include VAT or not per document, overridable per line, and a line may be VAT-exempt.
 * An inclusive line keeps the amount typed and its VAT is taken out of it (net = gross ÷ (1 + rate), half up), so an
 * all-inclusive invoice totals exactly what was typed. Exclusive lines are taxed together on their net, half up, and
 * that VAT is spread over them. The document discount is entered in the document's terms and spread over the lines by
 * their amounts, each share converted to its line's terms. Lines always add up to the document.
 */

export interface ComposeLineInput {
  description: string;
  kind: LineKind;
  quantityMilli: bigint;
  unitPriceMinor: bigint;
  discountMinor: bigint;
  /** Overrides the document's `pricesIncludeVat` for this line. */
  pricesIncludeVat?: boolean;
  /** No VAT on this line (e.g. a reimbursed fee). */
  vatExempt?: boolean;
  /** MUT-2419 (ADR-785): this line's own rate, 0 included; only where the business sets its tax itself. Absent: the document's. */
  taxRateBasisPoints?: number;
  /** MUT-2143 (ADR-639): a delivery-note line's unit of measure (the route allows it on that type only). */
  unit?: string | null;
}

export interface ComposeInput {
  /** MUT-741 (ADR-287): the issuer's jurisdiction pack: VAT table, currencies, document types, who may issue what. */
  pack: ComposePack;
  docType: IssuedDocType;
  currency: string;
  documentDate: string;
  dealerType: DealerType;
  /** In the document's terms (`pricesIncludeVat`). */
  documentDiscountMinor: bigint;
  pricesIncludeVat: boolean;
  /** A credit note credits at its tax invoice's rate (review fix 1), not the rate on its own date. MUT-2419: with no statutory rate, the business's own. */
  vatRateBasisPoints?: number;
  lines: ComposeLineInput[];
  /** MUT-667 (ADR-544): a document in a foreign currency: the rate its shekel (base) equivalent is taken at. */
  fx?: FxRateChoice | null;
  /** MUT-1866: zero-rated export: every line at 0% VAT (the price typed is the price; nothing is taken out for VAT). */
  zeroRated?: boolean;
}

/**
 * MUT-667 (ADR-544, T5): a foreign-currency document's figures in the base currency. Net = the document's net at the rate,
 * half up; VAT is computed in the base currency from the base net of the VAT-bearing lines (the figure the VAT report and
 * the tax authority take), at the document's VAT rate; gross = net + VAT. Lines: each line's net (before the document
 * discount, as `ComposedLine.netMinor`) spread from the base subtotal by largest remainder, so they add up to it.
 */
export interface ComposedFx extends FxRateChoice {
  subtotalBaseMinor: bigint;
  discountBaseMinor: bigint;
  netBaseMinor: bigint;
  vatBaseMinor: bigint;
  grossBaseMinor: bigint;
  /** Per line, in order: its net and its share of the base VAT (by its own VAT), in the base currency. */
  lines: { netBaseMinor: bigint; vatBaseMinor: bigint }[];
}

export interface ComposedLine extends Omit<ComposeLineInput, 'taxRateBasisPoints'> {
  /** 1-based, the order printed. */
  index: number;
  /** Resolved: the document's setting unless the line overrides it; false on an exempt line or a document without VAT. */
  pricesIncludeVat: boolean;
  vatExempt: boolean;
  /** Quantity × price less the line's own discount, before VAT (the allocation API's item Total_Amount). */
  netMinor: bigint;
  vatRateBasisPoints: number;
  vatMinor: bigint;
}

export interface ComposedDocument {
  lines: ComposedLine[];
  /** Σ line nets, before the document discount. */
  subtotalMinor: bigint;
  discountMinor: bigint;
  netMinor: bigint;
  /** MUT-2419: with rates per line, the highest one; the lines say their own. */
  vatRateBasisPoints: number;
  vatMinor: bigint;
  grossMinor: bigint;
  pricesIncludeVat: boolean;
  /** MUT-667: absent (or null) on a document in the base currency. */
  fx?: ComposedFx | null;
}

const MILLI = 1000n;
const BP = 10_000n;
const QUANTITY_PATTERN = /^\d{1,9}(\.\d{1,3})?$/;

export function parseQuantity(text: string): bigint {
  if (!QUANTITY_PATTERN.test(text)) throw validationError('QUANTITY_INVALID', 'quantity must be a positive number with at most 3 decimals', { field: 'quantity' });
  const [whole = '', fraction = ''] = text.split('.');
  const milli = BigInt(whole) * MILLI + BigInt(fraction.padEnd(3, '0'));
  if (milli <= 0n) throw validationError('QUANTITY_INVALID', 'quantity must be above zero', { field: 'quantity' });
  return milli;
}

export function composeDocument(input: ComposeInput): ComposedDocument {
  assertWhoMayIssue(input);
  assertLines(input.lines);
  // MUT-662: an exempt dealer's payment request carries no VAT (it is the only VAT-bearing type they may issue).
  const documentRate = input.zeroRated !== true && input.pack.documentTypes[input.docType].vatBearing && !input.pack.dealer.exemptFromVat(input.dealerType) ? (input.vatRateBasisPoints ?? input.pack.vat.rateOn(input.documentDate)) : 0;
  const { rate, lineRates } = ratesOf(input, documentRate);
  const documentInclusive = input.pricesIncludeVat && rate > 0;
  const lines = input.lines.map((typed, i) => {
    const line = { ...typed };
    delete line.taxRateBasisPoints;
    const lineRate = lineRates[i]!;
    const vatExempt = rate > 0 && lineRate === 0;
    const inclusive = lineRate > 0 && (line.pricesIncludeVat ?? input.pricesIncludeVat);
    return { line, lineRate, vatExempt, inclusive, amount: lineAmount(line) };
  });
  type Rated = { lineRate: number };
  const toNet = (gross: bigint, l: Rated) => roundHalfUpDiv(gross * BP, BP + BigInt(l.lineRate));
  const toGross = (net: bigint, l: Rated) => roundHalfUpDiv(net * (BP + BigInt(l.lineRate)), BP);
  const subtotalMinor = lines.reduce((sum, l) => sum + (l.inclusive ? toNet(l.amount, l) : l.amount), 0n);
  // The discount is in the document's terms: weigh and check it against the lines in those terms, then convert each
  // line's share back to the line's own terms. Too much is refused, never capped (review fix 6).
  const sameTerms = (l: { vatExempt: boolean; inclusive: boolean }) => l.vatExempt || l.inclusive === documentInclusive;
  const inDocumentTerms = lines.map((l) => (sameTerms(l) ? l.amount : documentInclusive ? toGross(l.amount, l) : toNet(l.amount, l)));
  const discountRefused = () => validationError('DISCOUNT_INVALID', 'the document discount must be between zero and the subtotal', { field: 'discount' });
  if (input.documentDiscountMinor < 0n || input.documentDiscountMinor > inDocumentTerms.reduce((sum, a) => sum + a, 0n)) throw discountRefused();
  const shares = spread(input.documentDiscountMinor, inDocumentTerms);
  const after = lines.map((l, i) => {
    const share = shares[i]!;
    const own = sameTerms(l) ? share : documentInclusive ? toNet(share, l) : toGross(share, l);
    if (own > l.amount) throw discountRefused();
    return l.amount - own;
  });
  const nets = lines.map((l, i) => (l.inclusive ? toNet(after[i]!, l) : after[i]!));
  const lineVat = lines.map((l, i) => (l.inclusive ? after[i]! - nets[i]! : 0n));
  // The exclusive lines of one rate are taxed together (one group wherever the rate is the country's).
  for (const groupRate of new Set(lineRates.filter((r) => r > 0))) {
    const group = lines.flatMap((l, i) => (!l.inclusive && l.lineRate === groupRate ? [i] : []));
    const groupNet = group.reduce((sum, i) => sum + nets[i]!, 0n);
    const parts = spread(roundHalfUpDiv(groupNet * BigInt(groupRate), BP), group.map((i) => nets[i]!));
    group.forEach((i, at) => (lineVat[i] = parts[at]!));
  }
  const netMinor = nets.reduce((sum, n) => sum + n, 0n);
  // MUT-2143 (ADR-639): a delivery note's prices are optional (the pack's `pricesOptional`): with none it totals zero.
  if (netMinor <= 0n && !(netMinor === 0n && input.pack.documentTypes[input.docType].pricesOptional)) throw validationError('TOTAL_NOT_POSITIVE', 'a document must be for more than zero');
  const vatMinor = lineVat.reduce((sum, v) => sum + v, 0n);
  const vatBearingNet = nets.reduce((sum, n, i) => (lines[i]!.vatExempt || rate === 0 ? sum : sum + n), 0n);
  // MUT-1975: nothing is reported from a quote, so it freezes no base-currency figures (its conversions take their own rate).
  // MUT-2143: nor from a delivery note (no money).
  const fx = input.fx && !isNoMoneyDocType(input.docType) ? baseFigures(input.fx, input.currency, rate, { subtotalMinor, netMinor, vatBearingNet, lineNets: lines.map((l) => (l.inclusive ? toNet(l.amount, l) : l.amount)), lineVat }) : null;
  return {
    lines: lines.map((l, i) => ({
      ...l.line,
      index: i + 1,
      pricesIncludeVat: l.inclusive,
      vatExempt: l.vatExempt,
      netMinor: l.inclusive ? toNet(l.amount, l) : l.amount,
      vatRateBasisPoints: l.lineRate,
      vatMinor: lineVat[i]!,
    })),
    subtotalMinor,
    discountMinor: subtotalMinor - netMinor,
    netMinor,
    vatRateBasisPoints: rate,
    vatMinor,
    grossMinor: netMinor + vatMinor,
    pricesIncludeVat: documentInclusive,
    ...(fx ? { fx } : {}),
  };
}

/**
 * MUT-2419 (ADR-785): each line's rate and the document's. Where the country sets the rate every line takes it or none, and
 * a rate typed on a line is refused; where it doesn't, a line may name its own and the document shows the highest.
 */
function ratesOf(input: ComposeInput, documentRate: number): { rate: number; lineRates: number[] } {
  if (input.pack.vat.statutory) {
    if (input.lines.some((l) => l.taxRateBasisPoints !== undefined)) throw validationError('TAX_RATE_SET_BY_COUNTRY', 'The tax rate is set by the country’s rules', { field: 'taxRateBasisPoints' });
    return { rate: documentRate, lineRates: input.lines.map((l) => (l.vatExempt === true ? 0 : documentRate)) };
  }
  const bearing = input.pack.documentTypes[input.docType].vatBearing;
  const lineRates = input.lines.map((l) => (!bearing || l.vatExempt === true ? 0 : (l.taxRateBasisPoints ?? documentRate)));
  return { rate: Math.max(0, ...lineRates), lineRates };
}

/** T5: the shekel (base) figures of a composed document (see `ComposedFx`). */
function baseFigures(
  choice: FxRateChoice,
  currency: string,
  vatRate: number,
  doc: { subtotalMinor: bigint; netMinor: bigint; vatBearingNet: bigint; lineNets: bigint[]; lineVat: bigint[] },
): ComposedFx {
  const toBase = (minor: bigint) => convertMinor(minor, choice.rate, currency, choice.baseCurrency);
  const subtotalBaseMinor = toBase(doc.subtotalMinor);
  const netBaseMinor = toBase(doc.netMinor);
  const vatBaseMinor = vatRate > 0 ? roundHalfUpDiv(toBase(doc.vatBearingNet) * BigInt(vatRate), BP) : 0n;
  const lineNets = spread(subtotalBaseMinor, doc.lineNets);
  const lineVats = spread(vatBaseMinor, doc.lineVat);
  return {
    ...choice,
    subtotalBaseMinor,
    discountBaseMinor: subtotalBaseMinor - netBaseMinor,
    netBaseMinor,
    vatBaseMinor,
    grossBaseMinor: netBaseMinor + vatBaseMinor,
    lines: lineNets.map((netBase, i) => ({ netBaseMinor: netBase, vatBaseMinor: lineVats[i]! })),
  };
}

function assertWhoMayIssue(input: ComposeInput): void {
  if (!input.pack.currency.issuing.includes(input.currency)) {
    throw validationError('CURRENCY_NOT_SUPPORTED', `documents are issued in ${input.pack.currency.issuingLabel} only`, { field: 'currency' });
  }
  const refusal = input.pack.dealer.refusal(input.dealerType, input.docType);
  if (refusal) throw validationError(refusal.reason, refusal.message, { field: 'docType' });
}

function assertLines(lines: ComposeLineInput[]): void {
  if (lines.length === 0) throw validationError('LINES_REQUIRED', 'a document needs at least one line', { field: 'lines' });
  if (lines.length > MAX_LINES) throw validationError('TOO_MANY_LINES', `a document holds at most ${MAX_LINES} lines`, { field: 'lines' });
  for (const line of lines) {
    const description = line.description.trim();
    if (!description) throw validationError('DESCRIPTION_REQUIRED', 'every line needs a description', { field: 'description' });
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      throw validationError('DESCRIPTION_TOO_LONG', `a description holds at most ${MAX_DESCRIPTION_LENGTH} characters`, { field: 'description' });
    }
    if (line.quantityMilli <= 0n) throw validationError('QUANTITY_INVALID', 'quantity must be above zero', { field: 'quantity' });
    if (line.unitPriceMinor < 0n) throw validationError('AMOUNT_INVALID', 'a price cannot be negative', { field: 'unitPrice' });
  }
}

/** Quantity × price less the line's own discount, in the line's own terms (VAT included or not). */
export function lineAmount(line: Pick<ComposeLineInput, 'quantityMilli' | 'unitPriceMinor' | 'discountMinor'>): bigint {
  const gross = roundHalfUpDiv(line.quantityMilli * line.unitPriceMinor, MILLI);
  if (line.discountMinor < 0n || line.discountMinor > gross) {
    throw validationError('DISCOUNT_INVALID', 'a line discount must be between zero and the line amount', { field: 'discount' });
  }
  return gross - line.discountMinor;
}

/** `total` split in proportion to `weights` by largest remainder: the parts always add up to `total`. */
export function spread(total: bigint, weights: bigint[]): bigint[] {
  const sum = weights.reduce((s, w) => s + w, 0n);
  if (sum === 0n) return weights.map(() => 0n);
  const parts = weights.map((w) => (total * w) / sum);
  const order = weights
    .map((w, i) => ({ i, remainder: (total * w) % sum }))
    .sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1));
  let left = total - parts.reduce((s, p) => s + p, 0n);
  for (const { i } of order) {
    if (left === 0n) break;
    parts[i] = parts[i]! + 1n;
    left -= 1n;
  }
  return parts;
}
