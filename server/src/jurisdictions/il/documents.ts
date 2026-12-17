import { isStatutoryDocType, type IssuedDocType, type StatutoryDocType } from '../../issuing/types.js';
import type { JurisdictionPack } from '../pack.js';

/**
 * MUT-568 (ADR-260), moved by MUT-741: Israel's document types. Codes are the Tax Authority's: the uniform file (מבנה אחיד
 * 1.31) and the allocation API use the same numbers. A payment request (MUT-662, חשבונית עסקה) shows VAT so the
 * invoice-receipts that follow match it, but is not a tax document: never allocated, never in VAT or the tax totals.
 */
export const IL_DOCUMENT_TYPES: JurisdictionPack['documentTypes'] = {
  TAX_INVOICE: { code: 305, vatBearing: true, taxDocument: true, takesPayment: false, hasDueDate: true, hasValidUntil: false, needsCustomer: true },
  TAX_INVOICE_RECEIPT: { code: 320, vatBearing: true, taxDocument: true, takesPayment: true, hasDueDate: false, hasValidUntil: false, needsCustomer: true },
  CREDIT_NOTE: { code: 330, vatBearing: true, taxDocument: true, takesPayment: false, hasDueDate: false, hasValidUntil: false, needsCustomer: true },
  RECEIPT: { code: 400, vatBearing: false, taxDocument: false, takesPayment: true, hasDueDate: false, hasValidUntil: false, needsCustomer: false },
  PAYMENT_REQUEST: { code: 300, vatBearing: true, taxDocument: false, takesPayment: false, hasDueDate: true, hasValidUntil: false, needsCustomer: true },
  // MUT-1975 (ADR-627): הצעת מחיר. The uniform file (1.31) has no type for it, so no code: never allocated, never in
  // VAT, PCN874, the uniform file or the journal. It shows VAT so the invoice it becomes matches.
  QUOTE: { code: null, vatBearing: true, taxDocument: false, takesPayment: false, hasDueDate: false, hasValidUntil: true, needsCustomer: true },
};

/**
 * The Tax Authority's code for each type it files (uniform file, allocation API, retention file names). MUT-1975: a
 * quote has none, so it is not here; statutory code narrows to StatutoryDocType first.
 */
export const IL_DOC_TYPE_CODES = Object.fromEntries(Object.entries(IL_DOCUMENT_TYPES).flatMap(([type, t]) => (t.code === null ? [] : [[type, t.code]]))) as Record<StatutoryDocType, number>;

/**
 * MUT-1975: the code of a document a statutory file holds. A quote has none and never reaches a statutory output (the
 * uniform file's source pages the statutory types only); asking for one is a programming error.
 */
export function ilStatutoryCode(docType: IssuedDocType): number {
  if (!isStatutoryDocType(docType)) throw new Error(`${docType} has no Tax Authority code and is never in a statutory file`);
  return IL_DOC_TYPE_CODES[docType];
}
