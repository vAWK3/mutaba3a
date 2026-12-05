/**
 * MUT-507 (ADR-446): the invoice inbox's audit actions (entity type `income_invoice`). A person's own review of their
 * documents, never Malafat's financial history: routes/audit.ts lists them in SESSION_ONLY_ACTIONS. Ids, field names
 * and counts only in their metadata, never what a document says.
 */
export const INCOME_INVOICE_UPLOADED = 'income_invoice.uploaded';
export const INCOME_INVOICE_EDITED = 'income_invoice.edited';
export const INCOME_INVOICE_DISCARDED = 'income_invoice.discarded';
export const INCOME_INVOICE_APPROVED = 'income_invoice.approved';
export const INCOME_INVOICE_MOVED = 'income_invoice.moved';
export const INCOME_INVOICE_ACTIONS = [INCOME_INVOICE_UPLOADED, INCOME_INVOICE_EDITED, INCOME_INVOICE_DISCARDED, INCOME_INVOICE_APPROVED, INCOME_INVOICE_MOVED] as const;
