import { packFor, type JurisdictionPack } from '../jurisdictions/index.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { documentsDue, type DueItem } from './documents-due.js';
import { DEFAULT_COUNTRY } from './jurisdictions.js';

/** MUT-741 (ADR-287): the jurisdiction pack of a profile's issuer (an issuer saved before MUT-740 is Israel's). */
export async function issuerPackOf(store: Pick<LedgerStore, 'issuing'>, organizationId: string): Promise<JurisdictionPack> {
  const issuer = await store.issuing.getIssuer(organizationId);
  return packFor(issuer?.country ?? DEFAULT_COUNTRY);
}

/**
 * The profile's documents due. MUT-1314: while it issues its invoices in another system (MUT-1296, ADR-457) nothing is
 * due, so the due inputs aren't read at all. Callers that need the rows themselves (the not-for-invoice view, the
 * allocation's HAS_DOCUMENT check) read `store.issuing.dueInputs` directly.
 */
export async function documentsDueOf(store: Pick<LedgerStore, 'issuing'>, organization: Pick<Organization, 'id' | 'issuesInvoicesElsewhere'>): Promise<DueItem[]> {
  if (organization.issuesInvoicesElsewhere === true) return [];
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), issuerPackOf(store, organization.id)]);
  return documentsDue(inputs, pack);
}
