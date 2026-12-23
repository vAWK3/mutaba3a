import { createHash } from 'node:crypto';
import { WALK_IN_NAME } from '../jurisdictions/il/uniform-file/accounts.js';
import type { CustomerRecord } from '../repositories/ports.js';

/**
 * MUT-1177 (ADR-A): the hidden client a profile's walk-in sales post their Owed and Received to, so the VAT summary and
 * the books stay whole. At most one per profile: its id is derived from the profile's, so every reader can name it without
 * a lookup and two first sales at once make one row. It never appears where a person picks or manages clients; the
 * document itself names no client. Not MUT-507's `walk_in_customers` client (daily totals), which stays visible.
 */
export function walkInSalesCustomerIdOf(organizationId: string): string {
  const h = createHash('sha256').update(`walk-in-sales:${organizationId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function isWalkInSalesCustomer(organizationId: string, customerId: string | null | undefined): boolean {
  return !!customerId && customerId === walkInSalesCustomerIdOf(organizationId);
}

/** The row itself. Its name is the walk-in account's, so anything that does resolve it never shows a blank. */
export function walkInSalesCustomer(organizationId: string, at: Date): CustomerRecord {
  return {
    id: walkInSalesCustomerIdOf(organizationId), organizationId, name: WALK_IN_NAME, email: null, phone: null, notes: null, vatTreatment: null, taxId: null, address: null,
    country: null, documentsPreference: null, kind: 'PERSON', contactName: null, status: 'ACTIVE', archivedAt: null, version: 1, createdAt: at, updatedAt: at,
  };
}
