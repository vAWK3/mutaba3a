import type { AttachmentRecord } from '../repositories/ports.js';

/**
 * MUT-2176 (epic MUT-2175, ADR-643): an outside paper linked to an issued document is an `Attachment` that carries
 * `issuedDocumentId` (no link table). Pure shapes: the wire row of a paper and the cap.
 */
export const MAX_ISSUED_PAPERS = 50;

export function serializePaper(a: AttachmentRecord) {
  return {
    id: a.id,
    kind: a.paperKind as 'DELIVERY_NOTE' | 'ORDER' | 'TAX_INVOICE' | 'RECEIPT' | 'CREDIT_NOTE' | 'OTHER',
    number: a.invoiceNumber,
    date: a.invoiceDate,
    filename: a.filename,
    fileType: a.mimeType === 'application/pdf' ? ('PDF' as const) : ('IMAGE' as const),
    status: a.status === 'READY' ? ('READY' as const) : ('UPLOADING' as const),
    linkedAt: a.linkedAt ? a.linkedAt.toISOString() : null,
  };
}
