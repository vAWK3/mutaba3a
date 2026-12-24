import type { IssuedDocument } from '../../api/client';

/**
 * MUT-1590 (ux.md §5): which action is the document page's one main button and what the Actions menu holds. Pure and
 * table-driven; the phone (MUT-1592) copies the same table and the same test cases.
 */
export type ActionId = 'send' | 'send_again' | 'record_payment' | 'view_pdf' | 'download' | 'print' | 'similar' | 'credit_note' | 'cancel_request' | 'convert' | 'cancel_quote' | 'cancel_note' | 'new_round' | 'deliver_first';

export interface ActionContext {
  /** The person may issue on this profile (an accountant's read-only grant: false). */
  canIssue: boolean;
  /** DOCUMENT_SEND is on, the person may issue, and MUT-1411's drawer is wired. */
  canSend: boolean;
  online: boolean;
  /** Record payment is offered: the person may issue, the document has an Owed, and the profile does not issue elsewhere (MUT-1296). */
  canRecordPayment: boolean;
  /** The credit-note rule (a tax invoice or invoice-receipt with something left to credit), decided by the page. */
  canCredit: boolean;
  /** MUT-1975: a quote may convert here: the person may issue and the profile issues in MTB3A (not elsewhere, MUT-1296). */
  canConvert: boolean;
  /** MUT-2142: the server sends the next steps (DOCUMENT_FLOW): Record payment, Issue from quote and the credit note are its steps, not items of ours. */
  flow?: boolean;
  /** MUT-2171: the server still offers this document's type (its Document types switch is not off); false hides Issue a similar document. */
  typeOffered?: boolean;
  /** MUT-2545 (ADR-764, portal_nav): a quote is negotiated in rounds: a new round leads until it is confirmed, its first invoice after. */
  rounds?: boolean;
  /** MUT-2545: the business issues delivery notes, so a confirmed quote may be delivered first. */
  canDeliver?: boolean;
}

type Doc = Pick<IssuedDocument, 'docType' | 'settlement' | 'outstanding' | 'delivery' | 'paymentRequest' | 'quote'> & Partial<Pick<IssuedDocument, 'deliveryNote' | 'acceptance' | 'quoteRound'>>;

/** MUT-1975: a quote with something left to convert (open, partly converted or expired; never cancelled, nor replaced by a newer round, MUT-2545). */
const convertible = (doc: Doc) => doc.docType === 'QUOTE' && doc.quote !== null && !doc.quoteRound?.replacedById && doc.quote.status !== 'CANCELLED' && doc.quote.status !== 'CONVERTED';

/** MUT-2545: the customer said yes, or part of it is invoiced: no new round goes out. */
const confirmed = (doc: Doc) => !!doc.acceptance || (doc.quote?.conversions.some((c) => c.live) ?? false);

const isOwed = (doc: Doc) => (doc.settlement === 'OPEN' || doc.settlement === 'PARTLY_PAID') && doc.outstanding !== null && doc.outstanding !== '0.00';
const isCancelled = (doc: Doc) => doc.settlement === 'CANCELLED' || doc.deliveryNote?.status === 'CANCELLED';
const notOut = (doc: Doc) => doc.delivery.state === 'NOT_SENT';

/** First match wins. */
export function mainActionOf(doc: Doc, ctx: ActionContext): ActionId {
  if (!ctx.canIssue) return 'download';
  if (isCancelled(doc)) return 'download';
  if (doc.docType === 'QUOTE' && doc.quote?.status === 'CANCELLED') return 'download';
  const negotiated = ctx.rounds && ctx.canConvert && convertible(doc);
  if (negotiated && confirmed(doc)) return 'convert';
  if (ctx.canSend && notOut(doc)) return 'send';
  if (negotiated) return 'new_round';
  if (ctx.flow) return 'download';
  if (convertible(doc) && ctx.canConvert) return 'convert';
  if (isOwed(doc) && ctx.canRecordPayment) return 'record_payment';
  return 'download';
}

/** The menu, in order, without the main action. An accountant gets View the PDF and Download only. */
export function menuOf(doc: Doc, ctx: ActionContext): ActionId[] {
  const main = mainActionOf(doc, ctx);
  const items: ActionId[] = [];
  if (ctx.canIssue) {
    if (!ctx.flow && isOwed(doc) && !isCancelled(doc) && ctx.canRecordPayment) items.push('record_payment');
    if (ctx.rounds && ctx.canConvert && convertible(doc) && !confirmed(doc)) items.push('new_round');
    if (!ctx.flow && convertible(doc) && ctx.canConvert) items.push('convert');
    if (ctx.rounds && ctx.canDeliver && convertible(doc) && confirmed(doc) && !doc.quote?.conversions.some((c) => c.live)) items.push('deliver_first');
    if (ctx.canSend) items.push(notOut(doc) ? 'send' : 'send_again');
  }
  items.push('view_pdf', 'download');
  if (ctx.canIssue) {
    items.push('print');
    if (doc.docType !== 'CREDIT_NOTE' && ctx.typeOffered !== false) items.push('similar');
    if (!ctx.flow && ctx.canCredit && doc.docType !== 'QUOTE' && doc.docType !== 'DELIVERY_NOTE') items.push('credit_note');
    // MUT-2171: a delivery note is cancelled like a quote (its number stays used); the cancelled one has nothing left to do.
    if (doc.docType === 'DELIVERY_NOTE' && !isCancelled(doc)) items.push('cancel_note');
    if (doc.paymentRequest && doc.paymentRequest.status !== 'CANCELLED' && doc.paymentRequest.status !== 'PAID') items.push('cancel_request');
    // N5: an open or partly converted quote may be cancelled (what is left no longer converts); a converted one has nothing left.
    if (convertible(doc)) items.push('cancel_quote');
  }
  return items.filter((id) => id !== main);
}

/** What needs the server (disabled offline). Viewing the PDF needs it too, unless the pages are cached. */
export const NEEDS_SERVER: readonly ActionId[] = ['send', 'send_again', 'record_payment', 'download', 'print', 'view_pdf', 'convert', 'cancel_quote', 'cancel_note', 'new_round', 'deliver_first'];
