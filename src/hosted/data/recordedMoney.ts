import type { IssueDocumentRequest, RecordedMoney } from '../api/client';

/**
 * MUT-2829 (ADR-828): what the answers to the question before a receipt or an invoice-receipt is issued send instead.
 * The client owes a tax invoice, or has a payment recorded that is on nothing yet: the money is counted once. Pure.
 */
export type RecordedPayment = RecordedMoney['payments'][number];
export type OwedInvoice = RecordedMoney['invoices'][number];

/** The starts whose money is a sale or an entry of its own: converting a quote, billing a note, a repeat, several cheques, a share. */
export function asksAboutMoney(body: Pick<IssueDocumentRequest, 'docType' | 'customerId' | 'fromEntry' | 'fromQuote' | 'fromRepeat' | 'fromDeliveryNote'>): boolean {
  if (body.docType !== 'RECEIPT' && body.docType !== 'TAX_INVOICE_RECEIPT') return false;
  if (!body.customerId || body.fromQuote || body.fromRepeat || body.fromDeliveryNote) return false;
  return !body.fromEntry || (body.fromEntry.kind === 'received' && !('shareOf' in body.fromEntry && body.fromEntry.shareOf));
}

const oneLine = (description: string, amount: string): IssueDocumentRequest['lines'] => [{ description, kind: 'SERVICE', quantity: '1', unitPrice: amount, pricesIncludeVat: true }];

/** "This invoice": a receipt that pays it. An invoice-receipt becomes one (the invoice is issued already), for the same total; a receipt keeps its own lines. */
export function onInvoice(body: IssueDocumentRequest, invoice: Pick<OwedInvoice, 'documentId'>, gross: string, line: string): IssueDocumentRequest {
  const receipt = body.docType === 'RECEIPT';
  return {
    docType: 'RECEIPT',
    documentDate: body.documentDate,
    currency: body.currency,
    language: body.language,
    customerId: body.customerId,
    appliesToDocumentId: invoice.documentId,
    ...(body.fxRateOverride ? { fxRateOverride: body.fxRateOverride } : {}),
    ...(body.payment ? { payment: body.payment } : {}),
    ...(body.fromEntry ? { fromEntry: body.fromEntry } : {}),
    ...(body.notes ? { notes: body.notes } : {}),
    pricesIncludeVat: receipt ? body.pricesIncludeVat : true,
    lines: receipt ? body.lines : oneLine(line, gross),
  };
}

/** "Same payment" for one with no receipt yet: the document is issued from it, for its own amount; no second payment is recorded. */
export function fromRecorded(body: IssueDocumentRequest, payment: Pick<RecordedPayment, 'id' | 'amount'>, gross: string): IssueDocumentRequest {
  const rest = { ...body };
  delete rest.payment;
  delete rest.projectId;
  return {
    ...rest,
    fromEntry: { kind: 'received', id: payment.id },
    ...(payment.amount === gross ? {} : { pricesIncludeVat: true, lines: oneLine(body.lines[0]!.description, payment.amount) }),
  };
}
