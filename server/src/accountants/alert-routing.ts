import { deskKey } from '../client-records/records.js';
import { ownsProfile } from '../personal-profile.js';
import type { AccountantGrantRecord, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1550 (epic MUT-1368, ADR-512 d4, design §15.6): each client alert reaches one responsible person. A grant held
 * through an office routes to the client's account manager while that person is still on the office's team, else to
 * every office owner (the office's creator and its OWNER members). A grant with no office (an accountant who set none
 * up) reaches the person who holds it, as before. Reassigning moves new alerts only: the routing is read when the alert
 * is sent, never stored on the alert.
 */
export type AlertRoute = 'manager' | 'owner' | 'holder';

export interface RoutedRecipient {
  userId: string;
  to: AlertRoute;
}

type RoutingStore = Pick<LedgerStore, 'accountantGrants' | 'clientRecords' | 'organizations' | 'memberships'>;

async function officeRecipients(store: RoutingStore, officeId: string, holderId: string, organizationId: string): Promise<RoutedRecipient[]> {
  const office = await store.organizations.getById(officeId);
  if (!office) return [];
  const members = await store.memberships.listByOrganization(officeId);
  const record = await store.clientRecords.get(deskKey(holderId, officeId, true), organizationId);
  const manager = record?.managerUserId ? members.find((m) => m.userId === record.managerUserId && m.role !== 'SUBMITTER') : undefined;
  if (manager) return [{ userId: manager.userId, to: 'manager' }];
  const owners = new Set<string>(office.ownerUserId ? [office.ownerUserId] : []);
  for (const m of members) if (ownsProfile(office, m.userId, m.role)) owners.add(m.userId);
  return [...owners].map((userId) => ({ userId, to: 'owner' as const }));
}

/** MUT-2869: the grant through whose office this person gets the client's alerts, holding none themselves; null when there is none. */
export async function routedGrantOf(store: RoutingStore, userId: string, organizationId: string): Promise<AccountantGrantRecord | null> {
  for (const grant of await store.accountantGrants.listByOrganization(organizationId)) {
    if (grant.status !== 'ACTIVE' || grant.accountantUserId === null || grant.officeOrganizationId === null) continue;
    if ((await officeRecipients(store, grant.officeOrganizationId, grant.accountantUserId, organizationId)).some((r) => r.userId === userId)) return grant;
  }
  return null;
}

/**
 * Who a client's alert reaches: one entry per person, the manager or the owners for an office's grants, the holder
 * otherwise. `holderId` (MUT-2894): through that accountant's access only, for what is between the client and them.
 */
export async function routedAccountantsOf(store: RoutingStore, organizationId: string, holderId?: string): Promise<RoutedRecipient[]> {
  const grants = (await store.accountantGrants.listByOrganization(organizationId)).filter((g: AccountantGrantRecord) => g.status === 'ACTIVE' && g.accountantUserId !== null && (holderId === undefined || g.accountantUserId === holderId));
  const routed = new Map<string, RoutedRecipient>();
  for (const grant of grants) {
    const userId = grant.accountantUserId!;
    const targets = grant.officeOrganizationId === null ? [{ userId, to: 'holder' as const }] : await officeRecipients(store, grant.officeOrganizationId, userId, organizationId);
    for (const t of targets) if (!routed.has(t.userId)) routed.set(t.userId, t);
  }
  return [...routed.values()];
}
