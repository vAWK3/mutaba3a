import type { IssuedDocType } from '../api/client';

/**
 * MUT-1956 (ADR-558, option A): the customer step of the issue drawer. Pure rules and the analytics values; the drawer
 * renders them. The server decides the same (`customerSkipAllowed` in server/src/issuing/next-step.ts) and refuses a
 * Skip the type doesn't allow (422 FIELD_NOT_ALLOWED_FOR_TYPE), so this only decides what to show.
 */

/** Skip (a private sale) is allowed for a receipt, and for an invoice-receipt from a Received entry; never otherwise. */
export function customerSkipAllowed(docType: IssuedDocType, fromReceived: boolean): boolean {
  return docType === 'RECEIPT' || (docType === 'TAX_INVOICE_RECEIPT' && fromReceived);
}

const STEP_DOC_TYPES = ['tax_invoice_receipt', 'receipt', 'tax_invoice', 'payment_request', 'credit_note', 'quote', 'delivery_note'] as const;
export type CustomerStepDocType = (typeof STEP_DOC_TYPES)[number];

/** The contract's `doc_type` for the customer step events (closed list); null for a type it doesn't name. */
export function customerStepDocType(docType: IssuedDocType): CustomerStepDocType | null {
  const lower = docType.toLowerCase();
  return (STEP_DOC_TYPES as readonly string[]).includes(lower) ? (lower as CustomerStepDocType) : null;
}

export type BuyerStep = 'chosen' | 'added' | 'skipped' | 'preset' | 'none';

/**
 * `document_issued.buyer_step` (contract 2.212.0, sent on every issue): preset by the place that started it, else how the
 * customer step ended. `none` (no customer and no Skip) is the bug's measure; the drawer never sends it from a Received.
 */
export function buyerStepOf(input: { preset: boolean; customerId: string; skipped: boolean; how: 'chosen' | 'added' }): BuyerStep {
  if (input.preset) return 'preset';
  if (input.customerId) return input.how;
  return input.skipped ? 'skipped' : 'none';
}
