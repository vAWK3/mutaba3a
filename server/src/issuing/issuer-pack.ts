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
/**
 * MUT-1651 (ADR-495, D9): the To attach list of a profile that issues its invoices in another system (MUT-1296): what
 * would be due here, so each item is an invoice made elsewhere that is still missing. Attaching it (MUT-647/MUT-1294,
 * `externalInvoice`) takes the item off. Empty for a profile that issues here (its list is `documentsDueOf`).
 */
export async function documentsToAttachOf(store: Pick<LedgerStore, 'issuing'>, organization: Pick<Organization, 'id' | 'issuesInvoicesElsewhere'>): Promise<DueItem[]> {
  if (organization.issuesInvoicesElsewhere !== true) return [];
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), issuerPackOf(store, organization.id)]);
  return documentsDue({ ...inputs, issuesElsewhere: false }, pack);
}

/** The To issue list as the profile reads it: To issue (action ISSUE), or, while it issues elsewhere, To attach (action ATTACH). */
export async function toIssueListOf(store: Pick<LedgerStore, 'issuing'>, organization: Pick<Organization, 'id' | 'issuesInvoicesElsewhere'>): Promise<{ items: DueItem[]; action: 'ISSUE' | 'ATTACH' }> {
  return organization.issuesInvoicesElsewhere === true ? { items: await documentsToAttachOf(store, organization), action: 'ATTACH' } : { items: await documentsDueOf(store, organization), action: 'ISSUE' };
}

export async function documentsDueOf(store: Pick<LedgerStore, 'issuing'>, organization: Pick<Organization, 'id' | 'issuesInvoicesElsewhere'>): Promise<DueItem[]> {
  if (organization.issuesInvoicesElsewhere === true) return [];
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), issuerPackOf(store, organization.id)]);
  return documentsDue(inputs, pack);
}
