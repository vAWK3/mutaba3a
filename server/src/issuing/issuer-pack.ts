import { packFor, type JurisdictionPack } from '../jurisdictions/index.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { documentsDue, type DocumentsDueInput, type DueItem } from './documents-due.js';
import { DEFAULT_COUNTRY } from './jurisdictions.js';
import { foreignCurrencyOn, withIssuingCurrencies } from './foreign-currency.js';

type DueStore = Pick<LedgerStore, 'issuing' | 'features'>;
type DueProfile = Pick<Organization, 'id' | 'issuesInvoicesElsewhere' | 'ownerUserId' | 'personalOwnerUserId'>;

/** MUT-667 (T11): the pack the due list reads: its foreign currencies are issuable while the owner's gate is on. */
export async function duePackOf(store: DueStore, organization: DueProfile): Promise<JurisdictionPack> {
  const [pack, foreignOn] = await Promise.all([issuerPackOf(store, organization.id), foreignCurrencyOn(store, organization)]);
  return withIssuingCurrencies(pack, foreignOn);
}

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
 * MUT-1651 (ADR-497, D9): the To attach list of a profile that issues its invoices in another system (MUT-1296): what
 * would be due here, so each item is an invoice made elsewhere that is still missing. Attaching it (MUT-647/MUT-1294,
 * `externalInvoice`) takes the item off. Empty for a profile that issues here (its list is `documentsDueOf`).
 */
export async function documentsToAttachOf(store: DueStore, organization: DueProfile): Promise<DueItem[]> {
  if (organization.issuesInvoicesElsewhere !== true) return [];
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), duePackOf(store, organization)]);
  return documentsDue({ ...inputs, issuesElsewhere: false }, pack);
}

/** The To issue list as the profile reads it: To issue (action ISSUE), or, while it issues elsewhere, To attach (action ATTACH). */
export async function toIssueListOf(store: DueStore, organization: DueProfile): Promise<{ items: DueItem[]; action: 'ISSUE' | 'ATTACH' }> {
  return organization.issuesInvoicesElsewhere === true ? { items: await documentsToAttachOf(store, organization), action: 'ATTACH' } : { items: await documentsDueOf(store, organization), action: 'ISSUE' };
}

export async function documentsDueOf(store: DueStore, organization: DueProfile): Promise<DueItem[]> {
  if (organization.issuesInvoicesElsewhere === true) return [];
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), duePackOf(store, organization)]);
  return documentsDue(inputs, pack);
}

/**
 * MUT-2152: the due inputs (client preferences, dealer type) and the To issue items they give, from one read, for a
 * document's next steps. While the profile issues elsewhere nothing is due (as `documentsDueOf`).
 */
export async function dueWithInputsOf(store: DueStore, organization: DueProfile): Promise<{ inputs: DocumentsDueInput; pack: JurisdictionPack; items: DueItem[] }> {
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), duePackOf(store, organization)]);
  return { inputs, pack, items: organization.issuesInvoicesElsewhere === true ? [] : documentsDue(inputs, pack) };
}
