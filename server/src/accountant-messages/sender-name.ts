import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1815 (Basel, 2026-12-12, option A; overrides ADR-352 and the lock-screen no-name rule of ADR-300 d3 / MUT-981): the
 * accountant push and mail name the other side. A name only: never the message's text or an amount. Empty when there is
 * no name, and the copy then keeps its generic line.
 */
export const SENDER_NAME_MAX = 60;

/** One line, trimmed, at most SENDER_NAME_MAX characters (an ellipsis when cut). */
export function capName(name: string | null | undefined): string {
  const flat = (name ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > SENDER_NAME_MAX ? `${flat.slice(0, SENDER_NAME_MAX - 1).trimEnd()}…` : flat;
}

type SenderStore = Pick<LedgerStore, 'accountantGrants' | 'organizations' | 'accountantMessageTemplates' | 'users'>;

/**
 * What the client reads: the office the grant runs through (MUT-1548), else the office name the accountant set for
 * messages (MUT-980), else the accountant's display name.
 */
export async function accountantSenderName(store: SenderStore, accountantUserId: string, organizationId: string): Promise<string> {
  const grant = (await store.accountantGrants.findActive(accountantUserId, organizationId)) ?? (await store.accountantGrants.findActiveViaOffice(accountantUserId, organizationId))?.grant ?? null;
  const office = grant?.officeOrganizationId ? capName((await store.organizations.getById(grant.officeOrganizationId))?.name) : '';
  if (office) return office;
  const set = capName(await store.accountantMessageTemplates.getOfficeName(accountantUserId));
  if (set) return set;
  return capName((await store.users.getById(accountantUserId))?.displayName);
}

/** What the accountant reads: the client's business (profile) name, else the name of the client who wrote. */
export async function clientSenderName(store: SenderStore, organizationId: string, clientUserId: string | null): Promise<string> {
  const business = capName((await store.organizations.getById(organizationId))?.name);
  if (business || !clientUserId) return business;
  return capName((await store.users.getById(clientUserId))?.displayName);
}
