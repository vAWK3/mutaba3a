import type { IssuedDocType } from './types.js';

/**
 * MUT-2539 (ADR-763): the invoice made from a delivery note ("Make the invoice"). A note carries no money, so the invoice
 * is an ordinary one (it posts its own Owed); it only names the note it bills in `originalId`, the link every issued
 * document already has. A note is invoiced while a live invoice names it: a payment request not cancelled, an invoice or
 * invoice-receipt that credit notes do not cover in full. The memory store applies this; Postgres mirrors it in
 * `noteToInvoiceWhere` (prisma.ts), and the store contract holds the two together.
 */
export const NOTE_INVOICE_TYPES = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'] as const satisfies readonly IssuedDocType[];
export const billsDeliveryNote = (docType: string): boolean => (NOTE_INVOICE_TYPES as readonly string[]).includes(docType);

export interface NoteInvoice {
  docType: IssuedDocType;
  grossMinor: bigint;
  creditedMinor: bigint;
  cancelled: boolean;
}

export const isLiveNoteInvoice = (i: NoteInvoice): boolean => billsDeliveryNote(i.docType) && (i.docType === 'PAYMENT_REQUEST' ? !i.cancelled : i.creditedMinor < i.grossMinor);

export type DeliveryNoteRefusal = 'DELIVERY_NOTE_NOT_FOUND' | 'DELIVERY_NOTE_CANCELLED' | 'DELIVERY_NOTE_INVOICED';

/** Why an invoice can't be made from this note now; null when it can. Asked under the note's lock. */
export function deliveryNoteRefusal(
  note: { docType: IssuedDocType; customerId: string | null; cancelled: boolean } | null,
  invoices: readonly NoteInvoice[],
  customerId: string | null,
): { kind: 'delivery_note_refused'; reason: DeliveryNoteRefusal } | null {
  if (!note || note.docType !== 'DELIVERY_NOTE' || note.customerId !== customerId) return { kind: 'delivery_note_refused', reason: 'DELIVERY_NOTE_NOT_FOUND' };
  if (note.cancelled) return { kind: 'delivery_note_refused', reason: 'DELIVERY_NOTE_CANCELLED' };
  return invoices.some(isLiveNoteInvoice) ? { kind: 'delivery_note_refused', reason: 'DELIVERY_NOTE_INVOICED' } : null;
}
