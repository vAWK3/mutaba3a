import { trackPortal } from './portalAnalytics';

/** MUT-1411 (contract 2.69.0): `document_sent`, once the server accepted a send. Never an address, an amount or a document. */
export function trackDocumentSent(channel: 'email'): void {
  void trackPortal('document_sent', { channel });
}
