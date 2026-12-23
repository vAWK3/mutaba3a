import type { IssuedDocumentLineRecord, IssuedDocumentRecord } from '../repositories/ports.js';
import { spread, type ComposedDocument } from './compose.js';
import { convertMinor } from './fx.js';
import type { IssuedPaymentLine } from '../repositories/ports.js';

/**
 * MUT-667 (ADR-544, plan T9/T3b): the one reader of a document's legal figures for everything a tax authority or the
 * books take: the allocation threshold and request, the uniform file, the journal, PCN874. A document in a foreign
 * currency reports its frozen shekel (base) figures, whichever rate they were taken at (the Bank of Israel's or the
 * person's own); a document in the base currency reports its own. Nothing recomputes them from a rate later.
 */
export interface LegalAmounts {
  currency: string;
  subtotalMinor: bigint;
  discountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
}

type DocumentFigures = Pick<IssuedDocumentRecord, 'currency' | 'subtotalMinor' | 'discountMinor' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'baseCurrency' | 'netBaseMinor' | 'vatBaseMinor' | 'grossBaseMinor'> & {
  /** Base subtotal: stored as the sum of the lines' base nets (`subtotalBaseOf`). */
  lines?: Pick<IssuedDocumentLineRecord, 'netBaseMinor'>[];
};

/** The base subtotal of a stored foreign-currency document: its lines' base nets add up to it. */
function subtotalBaseOf(doc: DocumentFigures): bigint | null {
  if (!doc.lines || doc.lines.length === 0 || doc.lines.some((l) => l.netBaseMinor === null || l.netBaseMinor === undefined)) return null;
  return doc.lines.reduce((sum, l) => sum + l.netBaseMinor!, 0n);
}

export function legalAmountsOf(doc: DocumentFigures): LegalAmounts {
  if (doc.baseCurrency && doc.netBaseMinor != null && doc.vatBaseMinor != null && doc.grossBaseMinor != null) {
    const subtotal = subtotalBaseOf(doc) ?? doc.netBaseMinor;
    return { currency: doc.baseCurrency, subtotalMinor: subtotal, discountMinor: subtotal - doc.netBaseMinor, netMinor: doc.netBaseMinor, vatMinor: doc.vatBaseMinor, grossMinor: doc.grossBaseMinor };
  }
  return { currency: doc.currency, subtotalMinor: doc.subtotalMinor, discountMinor: doc.discountMinor, netMinor: doc.netMinor, vatMinor: doc.vatMinor, grossMinor: doc.grossMinor };
}

/** A line's legal net: its base net on a foreign-currency document, else its own. */
export function legalLineNetOf(line: Pick<IssuedDocumentLineRecord, 'netMinor' | 'netBaseMinor'>): bigint {
  return line.netBaseMinor ?? line.netMinor;
}

/** The same figures for a document still being composed (the allocation check and request run before it is written). */
export function legalAmountsOfComposed(currency: string, composed: ComposedDocument): LegalAmounts {
  const fx = composed.fx;
  if (fx) return { currency: fx.baseCurrency, subtotalMinor: fx.subtotalBaseMinor, discountMinor: fx.discountBaseMinor, netMinor: fx.netBaseMinor, vatMinor: fx.vatBaseMinor, grossMinor: fx.grossBaseMinor };
  return { currency, subtotalMinor: composed.subtotalMinor, discountMinor: composed.discountMinor, netMinor: composed.netMinor, vatMinor: composed.vatMinor, grossMinor: composed.grossMinor };
}

/** What a store writes on the document row at insert (INSERT-only: every column now or never). All null without `fx`. */
export function fxColumnsOf(composed: ComposedDocument, vatTreatment: string | null | undefined) {
  const fx = composed.fx ?? null;
  return {
    baseCurrency: fx?.baseCurrency ?? null,
    fxRate: fx?.rate ?? null,
    fxRateDate: fx?.rateDate ?? null,
    fxRateSource: fx?.source ?? null,
    fxRateProposed: fx?.proposed?.rate ?? null,
    fxRateProposedSource: fx?.proposed?.source ?? null,
    fxRateProposedDate: fx?.proposed?.rateDate ?? null,
    netBaseMinor: fx?.netBaseMinor ?? null,
    vatBaseMinor: fx?.vatBaseMinor ?? null,
    grossBaseMinor: fx?.grossBaseMinor ?? null,
    vatTreatment: vatTreatment ?? null,
  };
}

/** A line's base net at insert (null without `fx`). */
export function lineBaseOf(composed: ComposedDocument, lineIndex: number): bigint | null {
  return composed.fx?.lines[lineIndex]?.netBaseMinor ?? null;
}

type LegalDocumentInput = Pick<IssuedDocumentRecord, 'currency' | 'subtotalMinor' | 'discountMinor' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'lines' | 'baseCurrency' | 'fxRate' | 'netBaseMinor' | 'vatBaseMinor' | 'grossBaseMinor'> & {
  paymentLines?: IssuedPaymentLine[];
  /** MUT-1322 (ADR-705): a 320/400's withholding tax; in the base currency it is the base gross less the base money. */
  withheldMinor?: bigint;
};

/**
 * MUT-1867 (T9): the same document with every amount in its legal (base) currency, for the files a tax authority reads
 * (the uniform file's C100/D110/D120 and the journal). A base-currency document comes back as it is. A foreign one takes
 * its frozen figures; each line its base net and its share of the base VAT; its unit price and line discount converted at
 * the document's rate (half up, raised when needed so quantity × price never falls below the line's net); its payment
 * lines its base gross spread by their amounts. `foreign` keeps the document's own currency and gross.
 */
export function legalDocumentOf<D extends LegalDocumentInput>(doc: D): D & { foreign?: { currency: string; grossMinor: bigint } } {
  const legal = legalAmountsOf(doc);
  if (legal.currency === doc.currency || !doc.fxRate || !doc.baseCurrency) return doc;
  const { fxRate: rate, baseCurrency: base } = doc;
  const toBase = (minor: bigint) => convertMinor(minor, rate, doc.currency, base);
  const lineVat = spread(legal.vatMinor, doc.lines.map((l) => l.vatMinor));
  const lines = doc.lines.map((line, i) => {
    const netMinor = line.netBaseMinor ?? toBase(line.netMinor);
    let unitPriceMinor = toBase(line.unitPriceMinor);
    if (!line.pricesIncludeVat && line.quantityMilli > 0n && (line.quantityMilli * unitPriceMinor + 500n) / 1000n < netMinor) unitPriceMinor = (netMinor * 1000n + line.quantityMilli - 1n) / line.quantityMilli;
    return { ...line, unitPriceMinor, discountMinor: toBase(line.discountMinor), netMinor, vatMinor: lineVat[i]! };
  });
  const own = doc.paymentLines ?? [];
  const withheld = doc.withheldMinor ?? 0n;
  const paidOwn = own.reduce((s, l) => s + l.amountMinor, 0n);
  const paidBase = paidOwn === doc.grossMinor ? legal.grossMinor : toBase(paidOwn);
  // MUT-1322: the withheld part is what the base gross leaves after the base money, so the journal still balances.
  const withheldBase = withheld > 0n ? legal.grossMinor - (own.length > 0 ? paidBase : toBase(doc.grossMinor - withheld)) : 0n;
  const amounts = spread(paidBase, own.map((l) => l.amountMinor));
  const paymentLines = own.map((l, i) => ({ ...l, amountMinor: amounts[i]!, tenderedMinor: l.tenderedMinor === null ? null : toBase(l.tenderedMinor) }));
  return {
    ...doc,
    currency: legal.currency,
    subtotalMinor: legal.subtotalMinor,
    discountMinor: legal.discountMinor,
    netMinor: legal.netMinor,
    vatMinor: legal.vatMinor,
    grossMinor: legal.grossMinor,
    lines,
    ...(doc.paymentLines ? { paymentLines } : {}),
    ...(withheld > 0n ? { withheldMinor: withheldBase } : {}),
    foreign: { currency: doc.currency, grossMinor: doc.grossMinor },
  };
}
