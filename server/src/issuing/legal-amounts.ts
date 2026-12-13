import type { IssuedDocumentLineRecord, IssuedDocumentRecord } from '../repositories/ports.js';
import type { ComposedDocument } from './compose.js';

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
