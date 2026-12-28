import type { PartnerScope } from '../auth/scopes.js';
import { ownsProfile } from '../personal-profile.js';
import type { IntegrationProvider, LedgerStore } from '../repositories/ports.js';
import { INTEGRATION_PROVIDERS, PARTNER_APPS } from './partner-apps.js';

/**
 * MUT-2620: which partner apps are connected to the businesses a person owns, and what each can do there. Only an owner
 * sees them (`ownsProfile`, the rule of the other owner settings): never another member, never an accountant.
 */
export const BUSINESS_APP_AREAS = ['clients', 'matters', 'agreements', 'payments', 'attachments', 'reports', 'activity', 'expenses', 'employees', 'business', 'plan', 'books', 'hours'] as const;
export type BusinessAppArea = (typeof BUSINESS_APP_AREAS)[number];

/** What each scope opens, and whether it changes it. `integration:*` is the connection itself, not something the app can do. */
const AREA_OF: Readonly<Record<PartnerScope, readonly [BusinessAppArea, 'read' | 'write'] | null>> = {
  'integration:read': null,
  'integration:write': null,
  'customers:read': ['clients', 'read'],
  'customers:write': ['clients', 'write'],
  'projects:read': ['matters', 'read'],
  'projects:write': ['matters', 'write'],
  'agreements:read': ['agreements', 'read'],
  'agreements:write': ['agreements', 'write'],
  'payments:read': ['payments', 'read'],
  'payments:write': ['payments', 'write'],
  'attachments:read': ['attachments', 'read'],
  'attachments:write': ['attachments', 'write'],
  'summaries:read': ['reports', 'read'],
  'audit:read': ['activity', 'read'],
  'expenses:read': ['expenses', 'read'],
  'people:read': ['employees', 'read'],
  'people:write': ['employees', 'write'],
  'business:read': ['business', 'read'],
  'business:write': ['business', 'write'],
  'entitlements:read': ['plan', 'read'],
  'entitlements:grant': ['plan', 'write'],
  'ledger:read': ['books', 'read'],
  'ledger:post': ['books', 'write'],
  'payroll:file': ['hours', 'write'],
  'issuing:device': null,
  // MUT-2505: the setup's Money and papers are parts of the business's details; no area of their own.
  'money:read': ['business', 'read'],
  'money:write': ['business', 'write'],
  'money:bank_details': ['business', 'read'],
  'papers:read': ['business', 'read'],
  'people:id_number': ['employees', 'read'],
  'business:owner_id': ['business', 'write'],
};

export function accessOf(scopes: Iterable<PartnerScope>): { area: BusinessAppArea; write: boolean }[] {
  const writes = new Map<BusinessAppArea, boolean>();
  for (const scope of scopes) {
    const entry = AREA_OF[scope];
    if (entry) writes.set(entry[0], writes.get(entry[0]) === true || entry[1] === 'write');
  }
  return BUSINESS_APP_AREAS.filter((a) => writes.has(a)).map((area) => ({ area, write: writes.get(area)! }));
}

export interface BusinessApp {
  app: IntegrationProvider;
  businesses: { profileId: string; name: string; connectedAt: Date }[];
  access: { area: BusinessAppArea; write: boolean }[];
}

/**
 * `access` is what the server holds: the scopes of the app's live keys for these businesses, and, where this server has
 * the app's service token, what that token may do on a connected business (`grants.service`).
 */
export async function businessAppsOf(store: LedgerStore, userId: string, serviceApps: ReadonlySet<IntegrationProvider>, now: Date): Promise<BusinessApp[]> {
  const owned = [];
  for (const membership of await store.memberships.listByUser(userId)) {
    const organization = await store.organizations.getById(membership.organizationId);
    if (organization && ownsProfile(organization, userId, membership.role)) owned.push(organization);
  }
  const found = new Map<IntegrationProvider, { businesses: BusinessApp['businesses']; scopes: Set<PartnerScope> }>();
  for (const organization of owned) {
    const connected = (await store.integrations.listByOrganization(organization.id)).filter((i) => i.status === 'CONNECTED');
    if (connected.length === 0) continue;
    const keys = (await store.apiKeys.listByOrganization(organization.id)).filter((k) => k.revokedAt === null && (k.expiresAt === null || k.expiresAt > now));
    for (const integration of connected) {
      const entry = found.get(integration.provider) ?? { businesses: [], scopes: new Set<PartnerScope>() };
      entry.businesses.push({ profileId: organization.id, name: organization.name, connectedAt: integration.connectedAt });
      for (const key of keys) if (key.provider === integration.provider) for (const scope of key.scopes) entry.scopes.add(scope);
      if (serviceApps.has(integration.provider)) for (const scope of PARTNER_APPS[integration.provider].grants.service) entry.scopes.add(scope);
      found.set(integration.provider, entry);
    }
  }
  return INTEGRATION_PROVIDERS.filter((app) => found.has(app)).map((app) => {
    const { businesses, scopes } = found.get(app)!;
    return { app, businesses: businesses.sort((a, b) => a.name.localeCompare(b.name)), access: accessOf(scopes) };
  });
}
