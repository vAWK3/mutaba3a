import { trackPortal } from './portalAnalytics';

/** MUT-1582 (contract 2.78.0): `customer_saved`, once the server accepted a customer. Never a name, number, address or contact. */
export function trackCustomerSaved(input: { kind: 'PERSON' | 'BUSINESS'; created: boolean; hasContact: boolean; hasEmail: boolean }): void {
  void trackPortal('customer_saved', { kind: input.kind === 'BUSINESS' ? 'business' : 'person', created: input.created, has_contact: input.hasContact, has_email: input.hasEmail });
}
