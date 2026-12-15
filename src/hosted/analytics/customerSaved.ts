import { trackPortal } from './portalAnalytics';

/**
 * MUT-1582 (contract 2.84.0): `customer_saved`, once the server accepted a customer. Never a name, number, address or contact.
 * MUT-1967 (contract 2.140.0 / 2.152.0): where it was saved, whether the save gave the customer a number, and what opened
 * the issue flow's client form. MUT-1969 (contract 2.160.0): `picker`, a client added from a drawer's client picker.
 */
export function trackCustomerSaved(input: {
  kind: 'PERSON' | 'BUSINESS';
  created: boolean;
  hasContact: boolean;
  hasEmail: boolean;
  where?: 'issue_panel' | 'add_client' | 'details' | 'issue_all' | 'picker';
  numberAdded?: boolean;
  openedFrom?: 'new' | 'fix' | 'allocation_line';
}): void {
  void trackPortal('customer_saved', {
    kind: input.kind === 'BUSINESS' ? 'business' : 'person',
    created: input.created,
    has_contact: input.hasContact,
    has_mail: input.hasEmail,
    ...(input.where ? { where: input.where } : {}),
    ...(input.numberAdded !== undefined ? { number_added: input.numberAdded } : {}),
    ...(input.openedFrom ? { opened_from: input.openedFrom } : {}),
  });
}
