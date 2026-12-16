import type { DueItem, DueKind } from '../issuing/documents-due.js';
import type { IssuedDocType } from '../issuing/types.js';
import type { ExternalInvoiceRecord, IssuedDocumentRecord } from '../repositories/ports.js';
import type { StatementLine } from './build.js';

/**
 * MUT-664 (ADR-217 amendment): what the ledger card shows beside each line — the documents that stand on it and the
 * one it is still due. Pure: the route hands it the customer's issued documents (MUT-568), the invoices attached from
 * elsewhere (MUT-647) and MUT-660's due items, and it never moves an amount or a balance (documents never do).
 *
 * | Line             | Documents                                                                      | Due            |
 * | CHARGE           | tax invoice / invoice-receipt by receivableId; an attached OWED invoice         | the Owed's     |
 * | PAYMENT          | receipt / invoice-receipt by paymentId; an attached RECEIVED invoice; receiptNumber | the payment's |
 *
 * MUT-507: an attached document is tagged by its own type (`docType`); one linked to both a paid Owed and its payment
 * shows on the payment only.
 * | CREDIT           | the credit note by creditId                                                     | —              |
 * | PAYMENT_REVERSAL | —                                                                              | —              |
 */

export interface StatementDocumentTag {
  /** The issued document's id; null for a document issued elsewhere. */
  id: string | null;
  source: 'ISSUED' | 'EXTERNAL';
  docType: IssuedDocType;
  number: string;
  /**
   * MUT-1975 (N2, Basel 2026-12-14): a document issued from a quote names it (QT-0007) and, for a percent share, the
   * percent, so the card reconciles quote → advances → remainder with no deduction invoice. Absent otherwise.
   */
  fromQuote?: { id: string; number: string; percent: string | null };
}

export interface StatementLineTags {
  documents: StatementDocumentTag[];
  due: DueKind | null;
}

export interface StatementTagInputs {
  issued: readonly IssuedDocumentRecord[];
  external: readonly ExternalInvoiceRecord[];
  due: readonly DueItem[];
  /** MUT-1975: the quote each converted document came from, by document id (absent: none). */
  fromQuotes?: ReadonlyMap<string, { id: string; number: string; percent: string | null }>;
}

export const NO_TAGS: StatementLineTags = { documents: [], due: null };

const issuedTagOf =
  (fromQuotes: StatementTagInputs['fromQuotes']) =>
  (d: IssuedDocumentRecord): StatementDocumentTag => {
    const from = fromQuotes?.get(d.id);
    return { id: d.id, source: 'ISSUED', docType: d.docType, number: String(d.number), ...(from ? { fromQuote: from } : {}) };
  };
/**
 * MUT-507 (ADR-448 decision 6): a document issued elsewhere by its own type; a link from before (no type) by its entry
 * kind, as MUT-647 read it (an Owed's a tax invoice, a Received's an invoice-receipt). A Z report is a receipt here.
 */
function externalDocTypeOf(e: ExternalInvoiceRecord): IssuedDocType {
  switch (e.docType ?? null) {
    case 'TAX_INVOICE':
      return 'TAX_INVOICE';
    case 'INVOICE_RECEIPT':
      return 'TAX_INVOICE_RECEIPT';
    case 'RECEIPT':
    case 'DAILY_SUMMARY':
      return 'RECEIPT';
    case 'CREDIT_NOTE':
      return 'CREDIT_NOTE';
    default:
      return e.entryKind === 'OWED' ? 'TAX_INVOICE' : 'TAX_INVOICE_RECEIPT';
  }
}
const externalTag = (e: ExternalInvoiceRecord): StatementDocumentTag => ({ id: null, source: 'EXTERNAL', docType: externalDocTypeOf(e), number: e.number });

export function statementTags(lines: readonly StatementLine[], inputs: StatementTagInputs): Map<string, StatementLineTags> {
  const live = inputs.external.filter((e) => e.removedAt === null);
  // MUT-507: a paid Owed's document is linked to both entries (one file); the card shows its number once, on the payment.
  const onPayments = new Set(live.filter((e) => e.entryKind === 'RECEIVED' && e.attachmentId).map((e) => e.attachmentId));
  const tags = new Map<string, StatementLineTags>();
  const issuedTag = issuedTagOf(inputs.fromQuotes);
  for (const line of lines) {
    switch (line.kind) {
      case 'CHARGE': {
        const id = line.receivableId!;
        tags.set(line.id, {
          documents: [
            ...inputs.issued.filter((d) => d.receivableId === id && d.docType !== 'CREDIT_NOTE').map(issuedTag),
            ...live.filter((e) => e.entryKind === 'OWED' && e.entryId === id && !onPayments.has(e.attachmentId)).map(externalTag),
          ],
          due: inputs.due.find((i) => i.entry.kind === 'receivable' && i.entry.id === id)?.kind ?? null,
        });
        break;
      }
      case 'PAYMENT': {
        const id = line.paymentId!;
        const receipt = line.payment?.receiptNumber;
        tags.set(line.id, {
          documents: [
            ...inputs.issued.filter((d) => d.paymentId === id).map(issuedTag),
            ...live.filter((e) => e.entryKind === 'RECEIVED' && e.entryId === id).map(externalTag),
            ...(receipt ? [{ id: null, source: 'EXTERNAL' as const, docType: 'RECEIPT' as const, number: receipt }] : []),
          ],
          due: inputs.due.find((i) => i.entry.kind === 'payment' && i.entry.id === id)?.kind ?? null,
        });
        break;
      }
      case 'CREDIT':
        tags.set(line.id, { documents: inputs.issued.filter((d) => d.creditId !== null && d.creditId === line.credit?.id).map(issuedTag), due: null });
        break;
      case 'PAYMENT_REVERSAL':
        tags.set(line.id, NO_TAGS);
        break;
      case 'REFUND':
        // MUT-643: the credit note that gave the money back.
        tags.set(line.id, { documents: inputs.issued.filter((d) => d.id === line.refund?.issuedDocumentId).map(issuedTag), due: null });
        break;
    }
  }
  return tags;
}
