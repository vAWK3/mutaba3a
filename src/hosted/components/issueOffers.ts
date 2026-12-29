import type { DocumentsPreference, IncomeResponse } from '../api/client';
import type { EntryTypes } from '../data/issueFirst';
import type { IssueStart } from './IssueDocumentDrawer';

/**
 * MUT-648 / MUT-661: the documents an entry just saved can take, the suggested one first, following the client's
 * documents preference (MUT-660; `preference` is the client's own, else the profile default).
 *
 * An Owed with a client: Tax invoice first -> a tax invoice; Payment request first -> a payment request; On payment and
 * No document -> nothing (its document comes with each payment). A Received: No document -> nothing; otherwise an
 * invoice-receipt (when it has a client) or a receipt. An exempt dealer issues receipts and payment requests only, so
 * its Owed offer is a payment request unless the client takes no document before payment. Each offer is linked to the
 * entry (I1-a: it takes the entry over, so no second Owed or Received), with one line for the amount, VAT included, so
 * the totals equal the entry. MUT-2420: `entryTypes` is what the rules say an entry may become where no country layer applies.
 */
export function issueOffers(saved: IncomeResponse, defaultLine: string, exempt: boolean, preference: DocumentsPreference = 'TAX_INVOICE_FIRST', entryTypes?: EntryTypes): IssueStart[] {
  if (preference === 'NO_DOCUMENT') return [];
  const lines = [{ description: saved.title?.trim() || defaultLine, kind: 'SERVICE' as const, quantity: '1', unitPrice: saved.amount, discount: '', pricesIncludeVat: true }];
  const base = { customerId: saved.customerId ?? undefined, currency: saved.currency, lines, pricesIncludeVat: true, fromEntry: { kind: saved.kind === 'owed' ? ('owed' as const) : ('received' as const), id: saved.id } };
  if (saved.kind === 'owed') {
    if (!saved.customerId || preference === 'ON_PAYMENT') return [];
    if (entryTypes) return entryTypes.owed.slice(0, 1).map((docType) => ({ ...base, docType }));
    if (preference === 'PAYMENT_REQUEST_FIRST' || exempt) return [{ ...base, docType: 'PAYMENT_REQUEST' }];
    return [{ ...base, docType: 'TAX_INVOICE' }];
  }
  if (entryTypes) return entryTypes.received.slice(0, 1).map((docType) => ({ ...base, docType }));
  if (exempt) return [{ ...base, docType: 'RECEIPT' }];
  return saved.customerId ? [{ ...base, docType: 'TAX_INVOICE_RECEIPT' }, { ...base, docType: 'RECEIPT' }] : [{ ...base, docType: 'RECEIPT' }];
}

/**
 * MUT-1957: the issue drawer's start for the offer the server's `next` made for a Received just saved. The server decided
 * which document (and the payment request it settles); this only carries the entry over, as `issueOffers` does. A Received
 * with no customer starts with none: the drawer opens on its customer step (MUT-1956).
 */
export function issueStartForNext(saved: IncomeResponse, offer: { docType: NonNullable<IssueStart['docType']>; appliesToDocumentId: string | null; skipCustomer?: boolean }, defaultLine: string): IssueStart {
  const line = { description: saved.title?.trim() || defaultLine, kind: 'SERVICE' as const, quantity: '1', unitPrice: saved.amount, discount: '', pricesIncludeVat: true };
  const customer = saved.customerId ?? undefined;
  return {
    docType: offer.docType,
    ...(customer ? { customerId: customer } : {}),
    // MUT-1956 (S3b): an offer for a sale the person already skipped the customer for keeps the Skip.
    ...(!customer && offer.skipCustomer ? { skipCustomer: true } : {}),
    ...(offer.appliesToDocumentId ? { appliesToDocumentId: offer.appliesToDocumentId } : {}),
    currency: saved.currency,
    lines: [line],
    pricesIncludeVat: true,
    fromEntry: { kind: 'received', id: saved.id },
  };
}
