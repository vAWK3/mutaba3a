import { rulesOf, type CountryRules } from '../jurisdictions/index.js';
import type { Logger } from '../logger.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { CustomerRecord, LedgerStore } from '../repositories/ports.js';
import type { TaxIdentityRecord } from '../tax-identity/records.js';
import { deskKey } from './records.js';

/**
 * MUT-1726 (epic MUT-1368, ADR-512, design §17.1): every office client book is billed as one customer on the office's
 * books. Linked by itself when a grant the office holds is accepted and when the office is set up (the backfill: the ID
 * match needs the session pepper, so it can't run in SQL); by hand with PUT /v1/clients/{id}/customer-link. A link once
 * decided is never made by itself again, so an unlink stays unlinked. Unlinking never deletes the customer.
 *
 * The match, in order: an ACTIVE office customer whose registration number is the client's company number, VAT file
 * number or ID number (the sealed ID is opened here only to compare, never logged or stored elsewhere); else exactly
 * the client's legal name (else its profile name); else a new BUSINESS customer from the tax identity. A customer
 * already billed for another of the office's clients is passed over.
 */
export type LinkHow = 'matched' | 'created' | 'manual';

/** `serverEvents.client_customer_linked` (contract 2.112.0): codes only, never a name or an id. */
export interface ClientLinkEvents {
  linked(event: { how: LinkHow }): void;
}

export function loggedClientLinkEvents(logger: Pick<Logger, 'info'>): ClientLinkEvents {
  return { linked: (e) => logger.info({ event: 'client_customer_linked', ...e }, 'client_customer_linked') };
}

export const SILENT_CLIENT_LINK_EVENTS: ClientLinkEvents = { linked: () => {} };

/** What linking needs: the store beneath the guard (it writes on the office's books, not the client's), the ID vault and the events. */
export interface ClientLinker {
  store: LedgerStore;
  vault: SealedIdVault;
  events: ClientLinkEvents;
}

/** The registration numbers to look for, normalised as customer tax IDs are stored; the ID number last. */
function numbersOf(linker: ClientLinker, identity: TaxIdentityRecord | null, rules: Pick<CountryRules, 'taxId'>): string[] {
  if (!identity) return [];
  const id = linker.vault.open(identity.idNumberSealed);
  const raw = [identity.companyNumber, identity.vatFileNumber, id?.type === 'IL_ID' ? id.value : null];
  const normalised = raw.flatMap((n) => (n ? [rules.taxId.normalize(n)] : [])).filter((n): n is string => Boolean(n));
  return [...new Set(normalised)];
}

/** The office customer this client matches, by number then by name, leaving out customers billed for another client. */
async function matchCustomer(linker: ClientLinker, officeId: string, clientId: string, identity: TaxIdentityRecord | null, name: string): Promise<CustomerRecord | null> {
  const { store } = linker;
  const rules = await rulesOf(store, officeId);
  const candidates: Array<() => Promise<CustomerRecord | null>> = [...numbersOf(linker, identity, rules).map((n) => () => store.customers.findByTaxId(officeId, n)), () => store.customers.findByName(officeId, name)];
  for (const find of candidates) {
    const customer = await find();
    if (!customer) continue;
    const holder = (await store.clientRecords.clientsOfCustomers(officeId, [customer.id])).get(customer.id);
    if (holder === undefined || holder === clientId) return customer;
  }
  return null;
}

/** The name the office bills the client as: the legal name, else the trade name, else the profile's name. */
function billingNameOf(identity: TaxIdentityRecord | null, profileName: string): string {
  return identity?.legalName?.trim() || identity?.tradeName?.trim() || profileName;
}

async function createCustomer(linker: ClientLinker, officeId: string, identity: TaxIdentityRecord | null, name: string, actorId: string, at: Date, requestId: string | null): Promise<CustomerRecord> {
  const number = identity?.companyNumber ?? identity?.vatFileNumber ?? null;
  const taxId = number ? (await rulesOf(linker.store, officeId)).taxId.normalize(number) : null;
  const customer = await linker.store.customers.create({ organizationId: officeId, name, email: null, phone: null, notes: null, taxId, kind: 'BUSINESS', contactName: null }, at);
  await linker.store.audit.append({ organizationId: officeId, actorType: 'USER', actorId, action: 'customer.created', entityType: 'customer', entityId: customer.id, metadata: { via: 'client_link' }, requestId });
  return customer;
}

export interface AutoLinkInput {
  officeId: string;
  /** The person the link is written for (the office member who accepted or set up the office). */
  accountantUserId: string;
  clientId: string;
  at: Date;
  requestId: string | null;
}

/** Links one client by itself; null when its link was already decided (linked, or unlinked by hand) or the profile is gone. */
export async function autoLinkClient(linker: ClientLinker, input: AutoLinkInput): Promise<LinkHow | null> {
  const { store } = linker;
  const key = deskKey(input.accountantUserId, input.officeId, true);
  if ((await store.clientRecords.get(key, input.clientId))?.customerLinkedAt) return null;
  const [profile, identity] = await Promise.all([store.organizations.getById(input.clientId), store.taxIdentities.get(input.clientId)]);
  if (!profile) return null;
  const name = billingNameOf(identity, profile.name);
  const matched = await matchCustomer(linker, input.officeId, input.clientId, identity, name);
  const customer = matched ?? (await createCustomer(linker, input.officeId, identity, name, input.accountantUserId, input.at, input.requestId));
  const result = await store.clientRecords.setCustomerLink(key, input.clientId, customer.id, input.at);
  if (result.kind === 'taken') return null;
  const how: LinkHow = matched ? 'matched' : 'created';
  await store.audit.append({ organizationId: input.officeId, actorType: 'USER', actorId: input.accountantUserId, action: 'office.client_customer_linked', entityType: 'office', entityId: input.officeId, metadata: { clientProfileId: input.clientId, customerId: customer.id, how }, requestId: input.requestId });
  linker.events.linked({ how });
  return how;
}

/** The office's backfill: every ACTIVE client it holds whose link is not decided yet. Idempotent; how many were linked. */
export async function autoLinkOffice(linker: ClientLinker, input: Omit<AutoLinkInput, 'clientId'>): Promise<number> {
  const grants = (await linker.store.accountantGrants.listForOffice(input.officeId)).filter((g) => g.status === 'ACTIVE');
  let linked = 0;
  for (const grant of grants) if ((await autoLinkClient(linker, { ...input, clientId: grant.organizationId })) !== null) linked++;
  return linked;
}
