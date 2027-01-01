import type { IssuedDocType } from '../repositories/ports.js';

/** MUT-2845 (ADR-834): the kinds that fix a charge: a receipt, and every invoice (a transaction invoice until it's cancelled). */
export const CHARGE_DOC_TYPES: ReadonlySet<IssuedDocType> = new Set(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'PAYMENT_REQUEST']);

interface ChargeDocument {
  receivableId: string | null;
  shareReceivableId: string | null;
  paymentId: string | null;
}

/**
 * Of these Owed, those a document stands on: its own, one for its share of a lump sum, or one for a payment that ever paid
 * it. A lump sum's document names the share it is for, so it never reaches the payment's other Owed. `entryIds` are the
 * entries documented another way: a payment on a document's later line, or an invoice issued elsewhere.
 */
export function documentedOf(receivableIds: readonly string[], paid: ReadonlyArray<{ receivableId: string; paymentId: string }>, documents: readonly ChargeDocument[], entryIds: readonly string[]): string[] {
  const owed = new Set([...entryIds, ...documents.flatMap((d) => [d.receivableId, d.shareReceivableId])]);
  const payments = new Set([...entryIds, ...documents.flatMap((d) => (d.shareReceivableId ? [] : [d.paymentId]))]);
  return receivableIds.filter((id) => owed.has(id) || paid.some((a) => a.receivableId === id && payments.has(a.paymentId)));
}
