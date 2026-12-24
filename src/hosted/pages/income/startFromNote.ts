import type { IssuedDocument, IssuedDocType } from '../../api/client';
import type { IssueStart } from '../../components/IssueDocumentDrawer';

/**
 * MUT-2539: the issue form for a delivery note's invoice: the note's customer, project and lines, and the note it bills.
 * A line keeps the note's price when it had one; its unit goes beside the description, where an invoice line has no field for it.
 */
export function startFromNote(note: Pick<IssuedDocument, 'id' | 'customerId' | 'currency' | 'lines' | 'pricesIncludeVat'>, docType: IssuedDocType): IssueStart {
  const priced = (price: string | null | undefined) => (price && /[1-9]/.test(price) ? price : '');
  return {
    from: 'to_issue',
    ...(note.customerId ? { customerId: note.customerId } : {}),
    docType,
    ...(note.currency !== 'ILS' ? { currency: note.currency } : {}),
    pricesIncludeVat: note.pricesIncludeVat,
    fromDeliveryNote: note.id,
    lines: note.lines.map((l) => ({ description: l.unit ? `${l.description} (${l.unit})` : l.description, kind: l.kind === 'GOODS' ? 'GOODS' : 'SERVICE', quantity: l.quantity, unitPrice: priced(l.unitPrice), discount: '' })),
  };
}
