import type { IssuedDocument } from '../api/client';
import type { ActionId } from '../pages/views/issuedActions';
import type { ChipKey } from '../pages/views/issuedStatus';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1590 (contract 2.64.0): `issued_document_action` on every choice on an issued document's page: the bar's main
 * button, an Actions item, or a click on a PDF page (`view_pdf`). Never amounts, names or ids.
 */
const STATE: Record<ChipKey, string> = { UNPAID: 'unpaid', PARTLY_PAID: 'partly', OVERDUE: 'overdue', PAID: 'paid', CANCELLED: 'cancelled', CANCELLED_BY_CREDIT_NOTE: 'cancelled', CREDIT_NOTE: 'credit_note' };
const ANALYTICS_ACTION: Record<ActionId, string> = { send: 'send', send_again: 'send_again', record_payment: 'record_payment', view_pdf: 'view_pdf', download: 'download', print: 'print', similar: 'similar', credit_note: 'credit_note', cancel_request: 'cancel_request' };

export function trackIssuedDocumentAction(action: ActionId, doc: Pick<IssuedDocument, 'docType'>, chip: ChipKey, main: boolean): void {
  void trackPortal('issued_document_action', { action: ANALYTICS_ACTION[action], doc_type: doc.docType.toLowerCase(), state: STATE[chip], main });
}
