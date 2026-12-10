import { trackPortal } from './portalAnalytics';

/** MUT-1411 (contract 2.69.0): `document_sent`, once the server accepted a send. Never an address, an amount or a document. MUT-1582: `recipients`, how many addresses it went to. */
export function trackDocumentSent(channel: 'email', recipients = 1): void {
  void trackPortal('document_sent', { channel, recipients });
}

/** MUT-1582 (contract 2.81.0): the Send drawer opened by itself after issuing (the profile's "Offer to email after issuing"). */
export function trackSendAfterIssueOpened(): void {
  void trackPortal('send_after_issue_opened', {});
}

/** MUT-1582: that drawer closed; `sent` = at least one address went. Tells whether the setting helps. */
export function trackSendAfterIssueClosed(sent: boolean): void {
  void trackPortal('send_after_issue_closed', { sent });
}
