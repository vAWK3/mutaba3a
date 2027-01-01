import { addDays, type Day } from './contract/calendar.js';
import type { BillTo, PayerLink, SoldTo } from './contract/engine/types.js';
import { groupOf, type Payment } from './store.js';
import type { Account, OrgState, State } from './ledger.js';

/**
 * MUT-2653 (ADR-797): what closing an MTB3A account does to the billing engine's records (`suite_*`). Pure, one decision
 * applied by both stores (the accounts/purge-plan.ts pattern).
 *
 *   billing account that serves only MTB3A ── has bills ──► anonymized: name, bill-to (country kept), people and card gone
 *                                          └─ none ───────► deleted
 *   billing account that also serves another app ─────────► KEPT whole, with the person's place on it: what MTB3A's
 *                                                           closure may delete there is Basel's open decision
 *   someone else's MTB3A-only account ────────────────────► the person stops managing it; their address leaves its bill-to
 *
 * Bills (charges and documents) are never deleted: they name accounts and organizations by id. Who a document was made out to
 * (BAR-219) goes with whoever it names, a deleted profile or an anonymized account, its country kept; Stripe keeps each invoice with its bill-to,
 * as with `billing_invoices` (MUT-581). A deleted profile's own details go the same way.
 *
 * A paying account is handed over first (Basel, 2026-12-26): closing is refused while the person owns an account that
 * pays for an MTB3A line with no end arranged, and the purge waits while a stopped one still has days to run.
 */

export type SuiteAccountRef = Pick<Account, 'id' | 'name' | 'ownerUid' | 'managers' | 'stripeCustomerId'> & { billToEmail: string; hasCard: boolean };

/** Everything in the engine's records that concerns one person, as either store reads it. */
export interface SuiteFootprint {
  /** The person's Barmajiyat uids: the linked one, and any that came with their address. */
  uids: string[];
  /** Lower case. Null while the MTB3A account never proved it: an unproven address takes nobody's records. */
  email: string | null;
  /** The accounts they own, manage, are billed at or are invited to. */
  accounts: SuiteAccountRef[];
  /** The organizations any of those accounts is or was a payer of. */
  orgs: Array<{ orgId: string; links: PayerLink[]; lines: Array<{ line: string; endsAt?: Day | undefined; paid?: unknown }>; counted: Array<{ line: string }> }>;
  /** Every line those accounts were charged or billed for. */
  billed: Array<{ accountId: string; line: string }>;
  /** Requests to pay sent to their address or asked by them. */
  requests: Array<{ id: string; lines: string[] }>;
  invites: Array<{ id: string; accountId: string; email: string }>;
  /** A card payment of theirs, on an account of theirs, or for or in the name of a profile that goes, isn't finished. */
  unfinished: boolean;
}

export interface SuiteClosure {
  uids: string[];
  email: string | null;
  /** Paying with no end arranged: closing is refused. */
  blockers: Array<{ id: string; name: string }>;
  /** The purge waits: still paying, or a card payment isn't finished. */
  waits: boolean;
  anonymize: string[];
  remove: string[];
  /** Others' MTB3A-only accounts: the person stops managing them and their address leaves the bill-to. */
  release: string[];
  /** Kept because they serve another app too. */
  shared: string[];
  /** They are still on a shared account: their `suite_people` row stays. */
  keepPerson: boolean;
  inviteIds: string[];
  requestIds: string[];
  /** Customers of the anonymized and removed accounts: Stripe deletes them, its invoices stay. */
  stripeCustomerIds: string[];
}

const mtb3a = (line: string) => line.startsWith('mtb3a.');

export function decideSuiteClosure(f: SuiteFootprint, today: Day): SuiteClosure {
  const uids = new Set(f.uids);
  const linked = (accountId: string) => f.orgs.filter((o) => o.links.some((l) => l.accountId === accountId && (l.to === undefined || l.to >= today)));
  const serves = (accountId: string) =>
    f.billed.some((b) => b.accountId === accountId && !mtb3a(b.line)) ||
    linked(accountId).some((o) => [...o.lines, ...o.counted].some((l) => !mtb3a(l.line)));
  const own = f.accounts.filter((a) => uids.has(a.ownerUid));
  /** Money moves for it: something is paid ahead, or there is a card to charge. A free trial with no card holds nobody. */
  const pays = (a: SuiteAccountRef, l: SuiteFootprint['orgs'][number]['lines'][number]) => mtb3a(l.line) && (a.hasCard || l.paid !== undefined);
  const unsettled = own.filter((a) =>
    f.orgs.some((o) => o.links.some((l) => l.accountId === a.id && l.to === undefined) && o.lines.some((l) => pays(a, l) && l.endsAt === undefined)),
  );
  /** Stopped, with paid or still chargeable days left. A hand-over or another payer doesn't wait. */
  const running = own.some((a) =>
    f.orgs.some((o) => o.links.some((l) => l.accountId === a.id && l.ending === 'stopped' && l.to! >= today) && o.lines.some((l) => pays(a, l) && (l.endsAt === undefined || l.endsAt >= today))),
  );
  const shared = new Set(f.accounts.filter((a) => serves(a.id)).map((a) => a.id));
  const hasBills = new Set(f.billed.map((b) => b.accountId));
  const free = f.accounts.filter((a) => !shared.has(a.id));
  const owned = free.filter((a) => uids.has(a.ownerUid));
  const gone = new Set(owned.map((a) => a.id));
  const requests = f.requests.filter((r) => r.lines.every(mtb3a));
  return {
    uids: f.uids,
    email: f.email,
    blockers: unsettled.map((a) => ({ id: a.id, name: a.name })),
    waits: f.unfinished || unsettled.length > 0 || running,
    anonymize: owned.filter((a) => hasBills.has(a.id)).map((a) => a.id),
    remove: owned.filter((a) => !hasBills.has(a.id)).map((a) => a.id),
    release: free.filter((a) => !uids.has(a.ownerUid) && (a.managers.some((m) => uids.has(m)) || a.billToEmail === f.email)).map((a) => a.id),
    shared: [...shared],
    keepPerson:
      f.accounts.some((a) => shared.has(a.id) && (uids.has(a.ownerUid) || a.managers.some((m) => uids.has(m)))) ||
      f.invites.some((i) => i.email === f.email && shared.has(i.accountId)) ||
      requests.length < f.requests.length,
    inviteIds: f.invites.filter((i) => gone.has(i.accountId) || (i.email === f.email && !shared.has(i.accountId))).map((i) => i.id),
    requestIds: requests.map((r) => r.id),
    stripeCustomerIds: owned.flatMap((a) => a.stripeCustomerId ?? []),
  };
}

/** What an anonymized account's bill-to keeps: the country, which its bills' VAT and issuer come from. */
export const anonymousBillTo = (billTo: BillTo): BillTo => ({ legalName: '', email: '', address: { country: billTo.address.country } });

export const anonymousParty = (to: SoldTo): SoldTo => ({ legalName: '', address: { country: to.address.country } });

/** A bill-to goes with whoever's details it is: a deleted profile's, or an anonymized (or removed) account's own address. */
export const namesNobody = (b: { accountId: string; of?: string | null | undefined }, d: Pick<SuiteClosure, 'anonymize' | 'remove'>, deletedOrgIds: readonly string[]): boolean =>
  b.of != null ? deletedOrgIds.includes(b.of) : d.anonymize.includes(b.accountId) || d.remove.includes(b.accountId);

/** An organization's details and the bill-tos it keeps by month, without the names of who goes. */
export function detailsWithout<T extends Pick<OrgState, 'soldTo' | 'billed'>>(org: T, deleted: boolean, d: Pick<SuiteClosure, 'anonymize' | 'remove'>, deletedOrgIds: readonly string[]): T {
  const goes = (key: string, of?: string) => deleted || namesNobody({ accountId: key.slice(0, key.indexOf('|')), of }, d, deletedOrgIds);
  return {
    ...org, ...(org.soldTo && deleted ? { soldTo: anonymousParty(org.soldTo) } : {}),
    ...(org.billed ? { billed: Object.fromEntries(Object.entries(org.billed).map(([k, n]) => [k, goes(k, n.of) ? { to: anonymousParty(n.to) } : n])) } : {}),
  };
}

/**
 * An organization's payer links without the accounts that go: a removed account never paid, so all of its links go; an
 * anonymized one keeps its past links, and the current one ends yesterday, so nothing more is charged to it.
 */
export function linksWithout(links: readonly PayerLink[], d: Pick<SuiteClosure, 'anonymize' | 'remove'>, today: Day): PayerLink[] {
  return links.flatMap((l) => {
    if (d.remove.includes(l.accountId)) return [];
    if (!d.anonymize.includes(l.accountId) || (l.to !== undefined && l.to < today)) return [l];
    return l.from >= today ? [] : [{ ...l, to: addDays(today, -1), ending: 'stopped' as const }];
  });
}

/** A deleted profile's organization that has nothing on and was never charged: its rows can go. */
export const nothingKept = (org: Pick<OrgState, 'lines' | 'counted'>): boolean => org.lines.length === 0 && org.counted.length === 0;

// ─── The in-memory state (MemoryEngineStore) ──────────────────────────────

const personOfCommand = (p: Payment, uids: ReadonlySet<string>, email: string | null) =>
  p.command !== null && (uids.has(p.command.person.uid) || (email !== null && p.command.person.email?.toLowerCase() === email));

export function footprintOf(s: State, payments: readonly Payment[], who: { uid: string | null; email: string | null }, deletedOrgIds: readonly string[] = []): SuiteFootprint {
  const email = who.email?.toLowerCase() ?? null;
  const uids = new Set([...(who.uid ? [who.uid] : []), ...Object.entries(s.emails).flatMap(([uid, e]) => (e === email ? [uid] : []))]);
  const invited = new Set(Object.values(s.invites).flatMap((i) => (i.email === email ? [i.accountId] : [])));
  const accounts = Object.values(s.accounts).filter((a) => uids.has(a.ownerUid) || a.managers.some((m) => uids.has(m)) || a.billTo.email.toLowerCase() === email || invited.has(a.id));
  const ids = new Set(accounts.map((a) => a.id));
  const own = new Set(accounts.filter((a) => uids.has(a.ownerUid)).map((a) => a.id));
  return {
    uids: [...uids],
    email,
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, ownerUid: a.ownerUid, managers: a.managers, stripeCustomerId: a.stripeCustomerId, billToEmail: a.billTo.email.toLowerCase(), hasCard: a.paymentMethod !== null })),
    orgs: Object.entries(s.orgs).filter(([, o]) => o.links.some((l) => ids.has(l.accountId))).map(([orgId, o]) => ({ orgId, links: o.links, lines: o.lines, counted: o.counted })),
    billed: [
      ...Object.values(s.charges).flatMap((c) => (c.accountId !== null && ids.has(c.accountId) ? [{ accountId: c.accountId, line: c.line }] : [])),
      ...Object.values(s.invoices).filter((i) => ids.has(i.accountId)).flatMap((i) => i.lines.map((l) => ({ accountId: i.accountId, line: l.line }))),
    ],
    requests: Object.values(s.requests).filter((r) => r.email === email || uids.has(r.askedBy)).map((r) => ({ id: r.id, lines: r.lines.map((l) => l.line) })),
    invites: Object.values(s.invites).filter((i) => i.email === email || own.has(i.accountId)).map(({ id, accountId, email: to }) => ({ id, accountId, email: to })),
    unfinished: payments.some((p) => (p.status === 'pending' || p.status === 'held') && (own.has(p.accountId) || personOfCommand(p, uids, email) || [...p.orgIds, ...p.orgIds.flatMap((id) => s.orgs[id]?.links.map((l) => l.group?.toLowerCase()) ?? []), groupOf(p.command)?.toLowerCase(), p.documentId === null ? undefined : s.invoices[p.documentId]?.billToOf].some((id) => id !== undefined && deletedOrgIds.includes(id)))),
  };
}

/** Applies a decision to the in-memory state, as the Postgres store does to its rows. */
export function closeOutState(s: State, payments: Payment[], d: SuiteClosure, deletedOrgIds: readonly string[], today: Day): void {
  const uids = new Set(d.uids);
  for (const id of d.remove) delete s.accounts[id];
  for (const id of d.anonymize) {
    const a = s.accounts[id]!;
    Object.assign(a, { name: '', billTo: anonymousBillTo(a.billTo), ownerUid: '', managers: [], paymentMethod: null, stripeCustomerId: null, carriedMinor: 0 });
  }
  for (const id of d.release) {
    const a = s.accounts[id]!;
    a.managers = a.managers.filter((m) => !uids.has(m));
    if (a.billTo.email.toLowerCase() === d.email) a.billTo = { ...a.billTo, email: '' };
  }
  for (const [id, org] of Object.entries(s.orgs)) {
    Object.assign(org, detailsWithout(org, deletedOrgIds.includes(id), d, deletedOrgIds));
    org.links = linksWithout(org.links, d, today);
  }
  for (const i of Object.values(s.invoices)) if (namesNobody({ accountId: i.accountId, of: i.billToOf }, d, deletedOrgIds)) { i.billTo = anonymousParty(i.billTo); delete i.billToOf; }
  for (const id of d.inviteIds) delete s.invites[id];
  for (const id of d.requestIds) delete s.requests[id];
  if (!d.keepPerson) for (const uid of d.uids) delete s.emails[uid];
  for (const p of payments) if ((p.status === 'paid' || p.status === 'declined') && personOfCommand(p, uids, d.email)) p.command = null;
  const charged = new Set(Object.values(s.charges).map((c) => c.orgId));
  for (const orgId of deletedOrgIds) {
    for (const r of Object.values(s.requests)) if (r.orgId === orgId) delete s.requests[r.id];
    const org = s.orgs[orgId];
    if (org && !charged.has(orgId) && nothingKept(org)) delete s.orgs[orgId];
  }
}
