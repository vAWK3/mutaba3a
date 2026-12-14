import type { IssueStart } from '../IssueDocumentDrawer';

/**
 * MUT-1825 / MUT-1830: the receipt for the n cheques of one bundle (MUT-1481's `fromEntry {kind: 'bundle'}`), offered
 * with the save toast by Record income and Owed's Record payment. Null when nothing may be offered.
 */
export function bundleReceiptStart(input: {
  offer: boolean;
  currency: string;
  customerId: string;
  /** The cheques' sum, a canonical decimal; null while it has no value. */
  sum: string | null;
  bundleId: string;
  lineDescription: string;
  noDocument: boolean;
}): IssueStart | null {
  if (!input.offer || input.currency !== 'ILS' || !input.sum || input.noDocument) return null;
  return {
    docType: 'RECEIPT',
    customerId: input.customerId,
    lines: [{ description: input.lineDescription, kind: 'SERVICE', quantity: '1', unitPrice: input.sum, discount: '', pricesIncludeVat: true }],
    pricesIncludeVat: true,
    fromEntry: { kind: 'bundle', bundleId: input.bundleId },
  };
}

/**
 * MUT-1957: the document the server's `next` offers for a bundle (its `docType`), as the issue drawer's start. The server
 * already decided that it is offered, so none of `bundleReceiptStart`'s gates (shekels, the offer setting) apply here.
 */
export function bundleOfferStart(input: { docType: NonNullable<IssueStart['docType']>; currency: string; customerId: string; sum: string | null; bundleId: string; lineDescription: string }): IssueStart {
  return {
    docType: input.docType,
    customerId: input.customerId,
    ...(input.currency !== 'ILS' ? { currency: input.currency } : {}),
    lines: input.sum ? [{ description: input.lineDescription, kind: 'SERVICE', quantity: '1', unitPrice: input.sum, discount: '', pricesIncludeVat: true }] : [],
    pricesIncludeVat: true,
    fromEntry: { kind: 'bundle', bundleId: input.bundleId },
  };
}
