import { isNoMoneyDocType } from './types.js';
import type { IssuedDocumentRecord, ReceivableRecord } from '../repositories/ports.js';
import type { PaymentRequestFacts } from './payment-request.js';
import { billsRequestShare, documentsReceipt } from './receipt-invoice.js';

/**
 * MUT-1641 (ADR-496): Postgres mirrors this file, `deliveryOf` and `paymentRequestFacts` in the view
 * `issued_document_states`. Change a rule here and replace the view in a new migration in the same commit; the parity
 * test (`store-prisma-issued-states.test.ts`) fails until they agree.
 *
 * MUT-664 (D22): how much of an issued document is settled, for the client page's Documents tab. Derived from the
 * Owed it stands on (`paidMinor + creditedMinor`; money with no Owed already settles the oldest open one first,
 * `OLDEST_FIRST`) and the credit notes against it. Pure. A credit note itself has no settlement.
 *
 * | Document            | settled                                  | settlement                                     |
 * | credit note, quote, | null                                     | null                                           |
 * | delivery note       |                                          |                                                |
 * | receipt             | gross                                    | PAID (money documents are paid when issued)    |
 * | invoice-receipt     | gross                                    | CANCELLED when credit notes cover the gross    |
 * |                     |                                          | (MUT-643), else PAID                           |
 * | tax invoice         | paid + credited on its Owed, ≤ gross      | CANCELLED when credit notes cover the gross,   |
 * |                     |                                          | else PAID / PARTLY_PAID / OPEN                 |
 * | tax invoice for a   | gross                                    | PAID (MUT-2167: the receipt's money came       |
 * | receipt (MUT-2167)  |                                          | first; `documentsReceipt`)                     |
 * | tax invoice for a   | paid + credited on the request's Owed     | PAID / PARTLY_PAID / OPEN (MUT-2168,           |
 * | request's open part | past its earlier part, ≤ gross            | `billsRequestShare`)                           |
 * | payment request     | what its 320s/400s cover (MUT-662), ≤ gross | its MUT-662 status, UNPAID shown as OPEN     |
 */
export type Settlement = 'OPEN' | 'PARTLY_PAID' | 'PAID' | 'CANCELLED';

export function settlementOf(doc: IssuedDocumentRecord, owed: ReceivableRecord | null, creditNotes: readonly IssuedDocumentRecord[], request: PaymentRequestFacts | null = null): { settledMinor: bigint | null; settlement: Settlement | null } {
  // MUT-1975: a quote is an offer, not money owed: its own facts are quote.ts's. MUT-2143: a delivery note carries no money.
  if (doc.docType === 'CREDIT_NOTE' || isNoMoneyDocType(doc.docType)) return { settledMinor: null, settlement: null };
  if (doc.docType === 'PAYMENT_REQUEST') {
    // A payment request is not money in: its settlement is what the documents issued against it cover (MUT-662).
    const covered = request?.coveredMinor ?? 0n;
    const settledMinor = covered > doc.grossMinor ? doc.grossMinor : covered;
    const status = request?.status ?? 'UNPAID';
    return { settledMinor, settlement: status === 'UNPAID' ? 'OPEN' : status };
  }
  const credited = creditNotes.filter((n) => n.originalId === doc.id).reduce((sum, n) => sum + n.grossMinor, 0n);
  if (doc.docType === 'RECEIPT') return { settledMinor: doc.grossMinor, settlement: 'PAID' };
  if (credited >= doc.grossMinor) return { settledMinor: doc.grossMinor, settlement: 'CANCELLED' };
  if (doc.docType === 'TAX_INVOICE_RECEIPT') return { settledMinor: doc.grossMinor, settlement: 'PAID' };
  if (documentsReceipt(doc)) return { settledMinor: doc.grossMinor, settlement: 'PAID' };
  // MUT-2168: a 305 for a request's open amount bills the last part of the request's Owed: what was paid past the part
  // its earlier documents covered is its own.
  const before = billsRequestShare(doc) && owed ? owed.grossMinor - doc.grossMinor : 0n;
  const paid = owed ? owed.paidMinor + owed.creditedMinor - before : credited;
  const covered = paid < 0n ? 0n : paid;
  const settledMinor = covered > doc.grossMinor ? doc.grossMinor : covered;
  return { settledMinor, settlement: settledMinor >= doc.grossMinor ? 'PAID' : settledMinor > 0n ? 'PARTLY_PAID' : 'OPEN' };
}

/** MUT-1605: what the status line needs beyond `settlementOf`: what is still owed, its due date, whether it is late. */
export interface DocumentState {
  settledMinor: bigint | null;
  settlement: Settlement | null;
  /** Gross − settled in the document's own currency (ADR-004); 0 when cancelled; null on a credit note, receipt and invoice-receipt. */
  outstandingMinor: bigint | null;
  dueDate: string | null;
  overdue: boolean;
}

export function stateOf(doc: IssuedDocumentRecord, owed: ReceivableRecord | null, creditNotes: readonly IssuedDocumentRecord[], request: PaymentRequestFacts | null, today: string): DocumentState {
  const { settledMinor, settlement } = settlementOf(doc, owed, creditNotes, request);
  const owes = doc.docType === 'TAX_INVOICE' || doc.docType === 'PAYMENT_REQUEST';
  const outstandingMinor = !owes || settledMinor === null ? null : settlement === 'CANCELLED' ? 0n : doc.grossMinor - settledMinor;
  const dueDate = owes ? (owed?.dueDate ?? null) : null;
  const overdue = (settlement === 'OPEN' || settlement === 'PARTLY_PAID') && dueDate !== null && dueDate < today;
  return { settledMinor, settlement, outstandingMinor, dueDate, overdue };
}
