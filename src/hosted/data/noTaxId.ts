import type { Customer, HostedProfile } from '../api/client';
import { offers } from './jurisdiction';

/**
 * MUT-1899 (ADR-662 d6): every client should have a tax ID; missing is allowed and never blocks. The flag is the server's
 * derived `noTaxId` on an active client. Never a filter, never a chip on a row: it shows in the client's own details and
 * as one count on Home that opens the first such client.
 */
export function clientsWithoutTaxId(clients: Iterable<Customer> | undefined): Customer[] {
  if (!clients) return [];
  return [...clients].filter((c) => c.noTaxId && c.status === 'ACTIVE').sort((a, b) => a.name.localeCompare(b.name));
}

/** Where Home's count opens: the first client waiting for its number, or null at zero. */
export function firstClientWithoutTaxId(clients: Iterable<Customer> | undefined): string | null {
  return clientsWithoutTaxId(clients)[0]?.id ?? null;
}

/**
 * MUT-2754 (ADR-785): Home's suggestion is Israel's layer's, where a client's number is a registration number (the server's
 * `REGISTRATION_NUMBERS`); elsewhere the number is optional and nothing waits. An unconfirmed business works as Israel's.
 */
export function homeClientsWithoutTaxId(profile: Pick<HostedProfile, 'type' | 'jurisdiction'>, clients: Iterable<Customer> | undefined): Customer[] {
  return profile.type === 'BUSINESS' && offers(profile, 'REGISTRATION_NUMBERS') ? clientsWithoutTaxId(clients) : [];
}
