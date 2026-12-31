/**
 * MUT-507 (ADR-448): the invoice inbox's audit actions (entity type `income_invoice`). A person's own review of their
 * documents, never Malafat's financial history: routes/audit.ts lists them in SESSION_ONLY_ACTIONS. Ids, field names
 * and counts only in their metadata, never what a document says.
 */
export const INCOME_INVOICE_UPLOADED = 'income_invoice.uploaded';
export const INCOME_INVOICE_EDITED = 'income_invoice.edited';
export const INCOME_INVOICE_DISCARDED = 'income_invoice.discarded';
export const INCOME_INVOICE_APPROVED = 'income_invoice.approved';
export const INCOME_INVOICE_UNDONE = 'income_invoice.approval_undone';
export const INCOME_INVOICE_MOVED = 'income_invoice.moved';
/** MUT-1297 (ADR-458): an item an email to the copies address filed (SYSTEM), and an emailed copy closed as a duplicate. */
export const INCOME_INVOICE_EMAILED = 'income_invoice.emailed';
export const INCOME_INVOICE_CLOSED_DUPLICATE = 'income_invoice.closed_duplicate';
export const INCOME_INVOICE_ACTIONS = [INCOME_INVOICE_UPLOADED, INCOME_INVOICE_EDITED, INCOME_INVOICE_DISCARDED, INCOME_INVOICE_APPROVED, INCOME_INVOICE_UNDONE, INCOME_INVOICE_MOVED, INCOME_INVOICE_EMAILED, INCOME_INVOICE_CLOSED_DUPLICATE] as const;

/** MUT-1297: the copies address's own actions (entity `invoice_copy_address`, actor USER). Ids only, never the address. */
export const INVOICE_COPY_ADDRESS_ENTITY = 'invoice_copy_address';
export const INVOICE_COPIES_CREATED = 'invoice_copies.created';
export const INVOICE_COPIES_TURNED_ON = 'invoice_copies.turned_on';
export const INVOICE_COPIES_TURNED_OFF = 'invoice_copies.turned_off';
export const INVOICE_COPIES_REPLACED = 'invoice_copies.replaced';
