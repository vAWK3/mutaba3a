import { todayIn } from '../dates.js';
import { hasPack, packFor } from '../jurisdictions/index.js';
import { afterIssueOf } from '../issuing/after-issue.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { isExpired } from '../issuing/quote.js';
import type { CopyMark } from '../issuing/pdf/model.js';
import type { IssuedDocumentRecord, LedgerStore } from '../repositories/ports.js';
import { fromQuoteMeta, renderIssuedWithLogo, type IssuedPdf, type IssuedPdfRenderer } from './issuing.js';

/**
 * MUT-2800: what every produced copy prints besides its mark, one reading for the copy route and the selection zip, so
 * an original made in a zip is the one the single download would have made.
 */

/** The number of the document a credit note credits or a receipt pays (printed on it; PR-0007 for a payment request). */
export async function originalNumberOf(store: LedgerStore, organizationId: string, doc: IssuedDocumentRecord): Promise<string | null> {
  if (!doc.originalId) return null;
  const original = await store.issuing.getById(organizationId, doc.originalId);
  return original ? documentNumberLabel(original.docType, original.number) : null;
}

/** MUT-662: a cancelled payment request prints its cancellation on later copies. MUT-1975: a quote too. MUT-2143: a delivery note. */
async function cancelledAsOf(store: LedgerStore, organizationId: string, doc: IssuedDocumentRecord): Promise<number | null> {
  if (doc.docType === 'DELIVERY_NOTE') return (await store.issuing.cancellationsOf(organizationId, [doc.id])).get(doc.id)?.number ?? null;
  if (doc.docType === 'QUOTE') return (await store.issuing.quoteRows(organizationId, [doc.id])).get(doc.id)?.cancellation?.number ?? null;
  if (doc.docType !== 'PAYMENT_REQUEST') return null;
  return (await store.issuing.paymentRequestFacts(organizationId, [doc.id])).get(doc.id)?.cancellation?.number ?? null;
}

/** The zone a document's day is read in: its layer's, else its business's own. */
async function zoneOf(store: LedgerStore, doc: IssuedDocumentRecord): Promise<string> {
  if (hasPack(doc.jurisdiction)) return packFor(doc.jurisdiction).timezone;
  return (await store.issuing.rulesFactsOf([doc.organizationId])).get(doc.organizationId)?.timezone ?? 'UTC';
}

/** MUT-1975: a copy's own facts: its cancellation, and whether a quote has expired by the day it is produced (its country's day). */
export async function copyFactsOf(store: LedgerStore, organizationId: string, doc: IssuedDocumentRecord, now: Date): Promise<{ cancelledAs: number | null; expired: boolean; fromQuote: { number: string; percent: string | null } | null }> {
  const expired = doc.docType === 'QUOTE' && !!doc.validUntil && isExpired(doc.validUntil, todayIn(await zoneOf(store, doc), now));
  const from = doc.docType === 'QUOTE' ? null : (await store.issuing.fromQuoteOf(organizationId, [doc.id])).get(doc.id);
  return { cancelledAs: await cancelledAsOf(store, organizationId, doc), expired, fromQuote: from ? fromQuoteMeta(from) : null };
}

/** A stored document rendered with this mark, unsigned. */
export async function renderIssuedCopy(store: LedgerStore, issuedPdf: IssuedPdf | null, render: IssuedPdfRenderer, doc: IssuedDocumentRecord, mark: CopyMark, now: Date): Promise<Uint8Array> {
  const originalNumber = await originalNumberOf(store, doc.organizationId, doc);
  return renderIssuedWithLogo(store, issuedPdf, render, doc, { mark, originalNumber, certifiedWords: afterIssueOf(doc.jurisdiction)?.certifiedCopy.words, ...(await copyFactsOf(store, doc.organizationId, doc, now)) });
}
