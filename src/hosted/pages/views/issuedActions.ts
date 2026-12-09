import type { IssuedDocument } from '../../api/client';

/**
 * MUT-1590 (ux.md §5): which action is the document page's one main button and what the Actions menu holds. Pure and
 * table-driven; the phone (MUT-1592) copies the same table and the same test cases.
 */
export type ActionId = 'send' | 'send_again' | 'record_payment' | 'view_pdf' | 'download' | 'print' | 'similar' | 'credit_note' | 'cancel_request';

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
}

type Doc = Pick<IssuedDocument, 'docType' | 'settlement' | 'outstanding' | 'delivery' | 'paymentRequest'>;

const isOwed = (doc: Doc) => (doc.settlement === 'OPEN' || doc.settlement === 'PARTLY_PAID') && doc.outstanding !== null && doc.outstanding !== '0.00';
const isCancelled = (doc: Doc) => doc.settlement === 'CANCELLED';
const notOut = (doc: Doc) => doc.delivery.state === 'NOT_SENT';

/** First match wins. */
export function mainActionOf(doc: Doc, ctx: ActionContext): ActionId {
  if (!ctx.canIssue) return 'download';
  if (isCancelled(doc)) return 'download';
  if (ctx.canSend && notOut(doc)) return 'send';
  if (isOwed(doc) && ctx.canRecordPayment) return 'record_payment';
  return 'download';
}

/** The menu, in order, without the main action. An accountant gets View the PDF and Download only. */
export function menuOf(doc: Doc, ctx: ActionContext): ActionId[] {
  const main = mainActionOf(doc, ctx);
  const items: ActionId[] = [];
  if (ctx.canIssue) {
    if (isOwed(doc) && !isCancelled(doc) && ctx.canRecordPayment) items.push('record_payment');
    if (ctx.canSend) items.push(notOut(doc) ? 'send' : 'send_again');
  }
  items.push('view_pdf', 'download');
  if (ctx.canIssue) {
    items.push('print');
    if (doc.docType !== 'CREDIT_NOTE') items.push('similar');
    if (ctx.canCredit) items.push('credit_note');
    if (doc.paymentRequest && doc.paymentRequest.status !== 'CANCELLED' && doc.paymentRequest.status !== 'PAID') items.push('cancel_request');
  }
  return items.filter((id) => id !== main);
}

/** What needs the server (disabled offline). Viewing the PDF needs it too, unless the pages are cached. */
export const NEEDS_SERVER: readonly ActionId[] = ['send', 'send_again', 'record_payment', 'download', 'print', 'view_pdf'];
