import { clientCapOf, resolveAccountantPlan, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { readsIssuedDocuments } from '../issuing-profile.js';
import { clientBooksOf, type AccountantClientRow } from './grants.js';

export interface DocumentSearchAccess {
  store: LedgerStore;
  userId: string;
  now: Date;
  accountantPlan: AccountantPlanConfig;
  accountantOffice: boolean;
  invoicingForAll: boolean;
  malafatFirmIssuing: boolean;
  /** Only the clients this person manages in their office (the desk's My clients); no effect without an office. */
  mine: boolean;
}

/**
 * The client books the person may read now, as the desk lists them (`clientBooksOf`, called as GET /v1/clients calls
 * it, so an ended grant, a closing owner, a book past the plan and a client a member of staff doesn't manage are out by
 * the one rule).
 */
export async function readableClients(i: DocumentSearchAccess): Promise<AccountantClientRow[]> {
  const { store, userId } = i;
  const plan = i.accountantPlan.on ? resolveAccountantPlan(userId, await store.billing.factsFor({ ownerUserIds: [userId], organizationIds: [] }), i.now) : null;
  const books = await clientBooksOf(store, userId, plan ? clientCapOf(plan, i.accountantPlan) : null, undefined, undefined, false, i.accountantOffice);
  const rows = books.rows.filter((r) => r.status === 'active' && !r.needsPlan);
  if (!i.mine || !i.accountantOffice || rows.length === 0) return rows;
  const seat = await store.accountantGrants.officeMembershipOf(userId);
  if (!seat) return rows;
  const managed = new Set(await store.clientRecords.managedBy(seat.officeId, userId));
  return rows.filter((r) => managed.has(r.profileId));
}

/**
 * MUT-1837: the client books whose documents the person may search, worked out on every request: `readableClients`,
 * less the profiles where GET /v1/issued-documents answers 404 (`readsIssuedDocuments`).
 */
export async function searchableClients(i: DocumentSearchAccess, clients?: readonly AccountantClientRow[]): Promise<Array<{ organization: Organization; clientName: string }>> {
  const { store } = i;
  const rows = clients ?? (await readableClients(i));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.profileId);
  const [organizations, integrations] = await Promise.all([store.organizations.getByIds(ids), store.integrations.listByOrganizationsAndProvider(ids, 'MALAFAT')]);
  const connected = new Set(integrations.filter((x) => x.status === 'CONNECTED').map((x) => x.organizationId));
  const nameOf = new Map(rows.map((r) => [r.profileId, r.name]));
  const readable = await Promise.all(
    organizations.map((o) => readsIssuedDocuments(store, o, { malafatWrites: connected.has(o.id) && !o.moneyOwnerMtb3aAt, invoicingForAll: i.invoicingForAll, malafatFirmIssuing: i.malafatFirmIssuing })),
  );
  return organizations.filter((_, n) => readable[n]).map((organization) => ({ organization, clientName: nameOf.get(organization.id)! }));
}
