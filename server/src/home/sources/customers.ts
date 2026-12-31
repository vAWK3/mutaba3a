import { todayIn, type IsoDate } from '../../dates.js';
import { hasRegistrationNumbers } from '../../jurisdictions/offered.js';
import type { CustomerRecord } from '../../repositories/ports.js';
import type { HomeContext } from '../context.js';
import type { HomeCandidate } from '../types.js';

/** The business Home's Customers section shows the newest five. */
export const HOME_CUSTOMERS = 5;
/** How many of the newest income entries and issued documents say who was last worked with. */
export const HOME_CUSTOMER_ACTIVITY_READ = 50;

export interface HomeCustomer {
  id: string;
  name: string;
  /** The day the customer was last added, invoiced or had income recorded. */
  lastActivityOn: string;
}

export interface CustomerActivity {
  customerId: string;
  on: IsoDate;
}

/**
 * MUT-2163: the pure merge. The latest day per customer across the three sources (added, invoiced, income recorded);
 * a customer that is not ACTIVE is dropped; newest first, ties by name then id; at most `limit`.
 */
export function mergeRecentCustomers(customers: readonly Pick<CustomerRecord, 'id' | 'name' | 'status'>[], activity: readonly CustomerActivity[], limit = HOME_CUSTOMERS): HomeCustomer[] {
  const last = new Map<string, IsoDate>();
  for (const a of activity) {
    const seen = last.get(a.customerId);
    if (!seen || a.on > seen) last.set(a.customerId, a.on);
  }
  return customers
    .flatMap((c) => {
      const on = last.get(c.id);
      return c.status === 'ACTIVE' && on ? [{ id: c.id, name: c.name, lastActivityOn: on }] : [];
    })
    .sort((a, b) => (a.lastActivityOn < b.lastActivityOn ? 1 : a.lastActivityOn > b.lastActivityOn ? -1 : a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)))
    .slice(0, limit);
}

/**
 * MUT-2163: the profile's recent customers: the newest five added, plus the customers of the newest income entries and
 * (where the caller can issue) the newest issued documents. Only the name and a day leave the server.
 */
export async function homeCustomers(ctx: HomeContext): Promise<HomeCustomer[]> {
  const { store, organization } = ctx;
  const page = { limit: HOME_CUSTOMER_ACTIVITY_READ, cursor: null };
  const [added, income, documents] = await Promise.all([
    store.customers.listRecent(organization.id, HOME_CUSTOMERS),
    store.receivables.list(organization.id, {}, page),
    ctx.canIssue ? store.issuing.list(organization.id, { sort: 'date_desc' }, page) : Promise.resolve(null),
  ]);
  const activity: CustomerActivity[] = [
    ...added.map((c) => ({ customerId: c.id, on: todayIn(organization.timezone, c.createdAt) })),
    ...income.items.filter((r) => !r.deletedAt).map((r) => ({ customerId: r.customerId, on: r.postingDate })),
    ...(documents?.items ?? []).flatMap((d) => (d.customerId ? [{ customerId: d.customerId, on: d.documentDate }] : [])),
  ];
  const known = new Map(added.map((c) => [c.id, c]));
  const missing = [...new Set(activity.map((a) => a.customerId))].filter((id) => !known.has(id));
  const rows = await Promise.all(missing.map((id) => store.customers.getById(organization.id, id)));
  const customers = [...added, ...rows.flatMap((r) => (r ? [r] : []))];
  return mergeRecentCustomers(customers, activity);
}

/**
 * MUT-2414 (ADR-662 d6): clients still without a tax ID, one count that opens the first of them, on Details where the
 * number goes. The portal's rule (`src/hosted/data/noTaxId.ts`), for everyone Home answers. MUT-2754: only where the
 * business's country has registration numbers (Israel's layer, and an unconfirmed business).
 */
export async function noTaxIdCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!(await hasRegistrationNumbers(ctx.store, ctx.organization.id))) return [];
  const { count, first } = await ctx.store.customers.withoutTaxId(ctx.organization.id);
  if (!first) return [];
  return [{ id: 'clients_no_tax_id', type: 'clients_no_tax_id', urgency: 'open', count, target: { route: 'customer', params: { customerId: first.id, section: 'details' } } }];
}
