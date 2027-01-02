import { closingSince, profileOwner } from '../access/owner-closing.js';
import { ownedProfileConflict } from '../errors.js';
import { profileWriterOf } from '../auth/writability.js';
import { addMonths, monthOf, todayIn } from '../dates.js';
import { readableClientIds } from '../billing/accountant-plan.js';
import { isBusinessProfile, isYou, profileOwnerOf } from '../personal-profile.js';
import { vatPackFor } from '../vat-periods/pack.js';
import { clientRecordFieldsOf, type ClientRecordFields } from '../client-records/desk.js';
import { CLIENT_NUMBERING_DEFAULTS, effectiveRanges } from '../client-records/numbering.js';
import { deskOfPerson } from '../client-records/service.js';
import { deskGrantsOf } from './office.js';
import { serializeWithoutCurrencies } from '../routes/without-bucket.js';
import { formatMoney, type Currency } from '../money.js';
import { customerBalances } from '../statements/balances.js';
import { ledgerEntries } from '../statements/lines.js';
import type { BusinessNames, AccountantGrantRecord, AuditEventInput, ClientActivity, ClientActivityWindow, ClientDeskCounts, LedgerStore, Organization, VatPeriodRecord } from '../repositories/ports.js';

/**
 * MUT-559 (ADR-245): an owner shares one profile, read-only, with an accountant. The rules of a grant's life live
 * here: its lifetime and cap, how a grant is shown and the masked address (the "last viewed" throttle is
 * access/view-touch.ts, shared with share links). Access itself
 * is decided in one place, selectProfile (auth/middleware.ts); the routes are routes/accountants.ts.
 *
 * Kept free of Node-only imports: the memory store (which the portal's signed-out mode runs in the browser) and the
 * middleware import it. The accept rule's domain lists (D4) are read in the routes file.
 */

/** An invite can be accepted for 14 days. Expiry is computed from `inviteExpiresAt`; no job sweeps it. */
export const ACCOUNTANT_INVITE_TTL_MS = 14 * 86_400_000;

/** ACCOUNTANTS_PER_PROFILE_MAX's default: live grants (pending or active) one profile may hold. */
export const ACCOUNTANTS_PER_PROFILE_DEFAULT = 5;

/** Invites one owner may send per hour, across their profiles (a refused one counts too). */
export const ACCOUNTANT_INVITE_POLICY = { perUserPerHour: 20 } as const;

/** Counts toward the per-profile cap and blocks a second invite to the address: ACTIVE, or PENDING and unexpired. */
export function isLiveGrant(grant: Pick<AccountantGrantRecord, 'status' | 'inviteExpiresAt'>, at: Date): boolean {
  return grant.status === 'ACTIVE' || (grant.status === 'PENDING' && grant.inviteExpiresAt > at);
}

/** How the owner's list shows a grant: the live ones, and (MUT-612) one the accountant left, as a quiet line. */
export const LEFT_LINE_DAYS = 30;
export function grantStatusView(grant: Pick<AccountantGrantRecord, 'status' | 'inviteExpiresAt'>, at: Date): 'pending' | 'expired' | 'active' | 'left' | 'declined' {
  if (grant.status === 'ACTIVE') return 'active';
  if (grant.status === 'LEFT') return 'left';
  // MUT-2001: the accountant declined the invite on their desk.
  if (grant.status === 'DECLINED') return 'declined';
  return grant.inviteExpiresAt > at ? 'pending' : 'expired';
}

/** `hadi@books.ps` → `h***@books.ps`: enough for the right person to recognise, not enough to harvest. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/** The invite link: the token rides in the fragment, which browsers never send (D3). */
export function accountantInviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/accountant-invite#${token}`;
}

export type GrantAuditAction =
  | 'accountant.invited'
  | 'accountant.accepted'
  | 'accountant.revoked'
  | 'accountant.left'
  | 'accountant.viewed'
  // MUT-1725 (ADR-512 d5): the owner's write switch.
  | 'accountant.write_on'
  | 'accountant.write_off'
  // MUT-762 (accountant channel): an approved accountant's customers. Only `customer_created` is written by MUT-764; the others by MUT-765/766.
  | 'accountant.customer_created'
  | 'accountant.customer_activated'
  | 'accountant.customer_claimed'
  | 'accountant.customer_email_changed'
  // MUT-765: a fresh link and code for a customer who has not claimed.
  | 'accountant.customer_link_reissued'
  | 'accountant.customer_lookup_existing'
  // The operator's approval of an accountant to create customers, and its withdrawal (MUT-764).
  | 'accountant.provisioning_approved'
  | 'accountant.provisioning_withdrawn'
  // MUT-2001 (ADR-626): the accountant answers an owner's invite on the desk.
  | 'accountant.invite.accepted_on_desk'
  | 'accountant.invite.declined_on_desk';

/** An audit row about a grant, on the shared profile. Never the address or a name in its metadata. */
export function grantAudit(grant: Pick<AccountantGrantRecord, 'id' | 'organizationId'>, action: GrantAuditAction, actorId: string | null, requestId: string | null): AuditEventInput {
  return { organizationId: grant.organizationId, actorType: 'USER', actorId, action, entityType: 'accountant_grant', entityId: grant.id, metadata: {}, requestId };
}

// ---- MUT-575 (ADR-249): the accountant's client books ---------------------------------------------------------
//
//   listForAccountant (ACTIVE + undismissed REVOKED) ──► per profile: org + owner (one read each) ──► clientRows
//                                                                                                     │
//   /v1/me .clients ◄── rows                    /v1/clients ◄── rows + entries.clientActivity (2 queries)

/** What the client list needs to know about one profile: the profile, its owner's name, and whether they are closing. */
export interface ClientProfileFacts {
  organization: Pick<Organization, 'id' | 'name' | 'profileType' | 'timezone' | 'ownerUserId' | 'personalOwnerUserId'>;
  ownerName: string | null;
  /** MUT-2861: `businessBrand.names` of the profile. */
  names?: BusinessNames;
  /** MUT-762 (desk v2): the owner's account email and own phone; null when there is no owner account (an operator firm). */
  ownerEmail: string | null;
  ownerPhone: string | null;
  /** MUT-2527: Malafat is the writer of record; read only for a grant that writes. */
  malafatFed: boolean;
  /** When the owner asked to close their account (MUT-333); null when they aren't closing. */
  closingSince: Date | null;
}

/** One client as the accountant sees it. An ended row carries nothing more: every profile-scoped call answers 404. */
export interface AccountantClientRow {
  profileId: string;
  name: string;
  names?: BusinessNames;
  ownerName: string | null;
  profileType: 'personal' | 'business' | null;
  sharedSince: string;
  status: 'active' | 'ended';
  endedReason: 'revoked' | 'closed' | null;
  endedAt: string | null;
  /** MUT-565 (ADR-251): active, but past the books the accountant may read without the plan: every read answers 402. */
  needsPlan: boolean;
  /** MUT-1725 (ADR-512 d5): the grant's write level; published only while ACCOUNTANT_WRITE is on (`withWriteLevel`). */
  canWrite?: boolean;
  /** MUT-2527: money received may be recorded with no client named: `canWrite` on a profile Malafat doesn't feed. Published as `canWrite` is. */
  canRecordIncome?: boolean;
}

/** MUT-1725: client rows as published: `canWrite` and `canRecordIncome` only while ACCOUNTANT_WRITE is on, so off answers exactly as before. */
export function withWriteLevel<T extends { canWrite?: boolean; canRecordIncome?: boolean }>(rows: readonly T[], on: boolean): T[] {
  if (on) return [...rows];
  return rows.map((r) => {
    const row = { ...r };
    delete row.canWrite;
    delete row.canRecordIncome;
    return row;
  });
}

/** MUT-762 (desk v2): the last filed (CONFIRMED) VAT period, as the desk words it. */
export interface LastFiledPeriod {
  periodKey: string;
  kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY';
  year: number;
  firstMonth: number;
  lastMonth: number;
  endDate: string;
}

/** MUT-762 (desk v2): what an active, readable client row adds on /v1/clients; null on an ended or locked one. */
export interface DeskFields {
  ownerEmail: string | null;
  ownerPhone: string | null;
  contactPhone: string | null;
  lastFiled: LastFiledPeriod | null;
  invoicesSince: number | null;
  receiptsSince: number | null;
  receiptsCantClaim: number | null;
  /** MUT-1662: owed items written off after the last filed period while a tax invoice stands for them; the accountant handles the VAT. */
  writtenOffInvoiced: number | null;
  /** MUT-1197: live OPEN bills past their due date, as of the profile's own today. */
  overdueBills: number | null;
  /** MUT-1651 (D10): the Without receipt bucket's totals per currency and category share, no rows (ADR-258). */
  withoutReceipt: Array<ReturnType<typeof serializeWithoutCurrencies>[number]> | null;
  /** MUT-1651 (D10): how many expenses Needs receipt lists for the client. */
  needsReceiptCount: number | null;
}

/** The latest of a profile's CONFIRMED periods by period end, as the desk shows it; null when none is filed or the pack no longer reads the key. */
export function lastFiledOf(records: readonly VatPeriodRecord[], country: string | null): LastFiledPeriod | null {
  const periods = vatPackFor(country).vat.periods;
  let best: LastFiledPeriod | null = null;
  for (const record of records) {
    const period = periods.fromKey(record.periodKey);
    if (period && (best === null || period.endDate > best.endDate)) best = { periodKey: period.key, kind: period.kind, year: period.year, firstMonth: period.firstMonth, lastMonth: period.lastMonth, endDate: period.endDate };
  }
  return best;
}

const PROFILE_TYPE_VIEW = { PERSONAL: 'personal', BUSINESS: 'business' } as const;

/**
 * MUT-575 (ADR-249): the accountant's client rows, pure. Per profile: an ACTIVE grant is `active`, or `ended/closed`
 * while the owner is closing; else the latest REVOKED grant (by `revokedAt`) is `ended/revoked`. `grants` are what
 * `listForAccountant` answers (LEFT and dismissed are never there, and are skipped if they are). A profile missing
 * from `profiles` is gone (purged): no row. Active first, oldest accept first; then ended, newest end first.
 * MUT-565: `readable` (readableClientIds over the ACTIVE grants) marks every other active row `needsPlan`; null: none.
 */
export function clientRows(grants: readonly AccountantGrantRecord[], profiles: ReadonlyMap<string, ClientProfileFacts>, readable: ReadonlySet<string> | null = null): AccountantClientRow[] {
  const chosen = new Map<string, AccountantGrantRecord>();
  for (const grant of grants) {
    if (grant.status !== 'ACTIVE' && (grant.status !== 'REVOKED' || grant.dismissedAt !== null)) continue;
    const held = chosen.get(grant.organizationId);
    if (!held || outranks(grant, held)) chosen.set(grant.organizationId, grant);
  }
  const rows: Array<{ row: AccountantClientRow; order: number }> = [];
  for (const grant of chosen.values()) {
    const facts = profiles.get(grant.organizationId);
    if (facts) rows.push(clientRowOf(grant, facts, readable !== null && grant.status === 'ACTIVE' && !readable.has(grant.id)));
  }
  const byId = (a: { row: AccountantClientRow }, b: { row: AccountantClientRow }) => a.row.profileId.localeCompare(b.row.profileId);
  const active = rows.filter((r) => r.row.status === 'active').sort((a, b) => a.order - b.order || byId(a, b));
  const ended = rows.filter((r) => r.row.status === 'ended').sort((a, b) => b.order - a.order || byId(a, b));
  return [...active, ...ended].map((r) => r.row);
}

/** An ACTIVE grant beats a REVOKED one; between two REVOKED, the later revoke. */
function outranks(grant: AccountantGrantRecord, held: AccountantGrantRecord): boolean {
  if (grant.status !== held.status) return grant.status === 'ACTIVE';
  return (grant.revokedAt?.getTime() ?? 0) > (held.revokedAt?.getTime() ?? 0);
}

/** `order` sorts: the accept instant for an active row, the end instant for an ended one. */
function clientRowOf(grant: AccountantGrantRecord, facts: ClientProfileFacts, locked: boolean): { row: AccountantClientRow; order: number } {
  const { organization, ownerName, closingSince, malafatFed } = facts;
  const endedAt = grant.status === 'REVOKED' ? grant.revokedAt : closingSince;
  const endedReason = grant.status === 'REVOKED' ? 'revoked' : closingSince ? 'closed' : null;
  const shared = grant.acceptedAt ?? grant.createdAt;
  const row: AccountantClientRow = {
    profileId: organization.id,
    name: organization.name,
    ...(facts.names ? { names: facts.names } : {}),
    ownerName,
    profileType: organization.profileType ? PROFILE_TYPE_VIEW[organization.profileType] : null,
    sharedSince: shared.toISOString(),
    status: endedReason ? 'ended' : 'active',
    endedReason,
    endedAt: endedReason && endedAt ? endedAt.toISOString() : null,
    needsPlan: endedReason ? false : locked,
    canWrite: !endedReason && grant.canWrite,
    canRecordIncome: !endedReason && grant.canWrite && !malafatFed,
  };
  return { row, order: (endedReason ? (endedAt ?? shared) : shared).getTime() };
}

/** The facts behind each profile in `grants`: one organization read and one owner read per profile (bounded by grants). */
async function profileFactsOf(store: LedgerStore, grants: readonly AccountantGrantRecord[]): Promise<Map<string, ClientProfileFacts>> {
  const byProfile = new Map(grants.map((g) => [g.organizationId, g]));
  const facts = await Promise.all(
    [...byProfile.values()].map(async (grant): Promise<[string, ClientProfileFacts] | null> => {
      const organization = await store.organizations.getById(grant.organizationId);
      if (!organization) return null;
      const [owner, writer] = await Promise.all([profileOwner(store, organization), grant.status === 'ACTIVE' && grant.canWrite ? profileWriterOf(store, organization.id) : null]);
      const ownerName = owner?.displayName ?? (await displayNameOf(store, grant.invitedByUserId));
      const names = (await store.businessBrand.names([organization.id])).get(organization.id);
      return [organization.id, { organization, ...(names ? { names } : {}), ownerName, ownerEmail: owner?.email ?? null, ownerPhone: owner?.phone ?? null, malafatFed: writer === 'MALAFAT', closingSince: closingSince(owner) }];
    }),
  );
  return new Map(facts.filter((f) => f !== null));
}

/** A profile's today in its own calendar (UTC when its zone is unknown). */
function monthWindowTodayOf(organization: Pick<Organization, 'timezone'>, now: Date): string {
  try {
    return todayIn(organization.timezone, now);
  } catch {
    return todayIn('UTC', now);
  }
}

/** One profile's current month in its own calendar, as a money-date window [first of month, first of next). */
function monthWindowOf(organization: Pick<Organization, 'id' | 'timezone'>, now: Date): ClientActivityWindow {
  const today = monthWindowTodayOf(organization, now);
  const month = monthOf(today);
  return { organizationId: organization.id, from: `${month}-01`, before: `${addMonths(month, 1)}-01` };
}

/** MUT-583: of these profile owners, the ones the accountant brought through his partner link (partners/view.ts). */
export type PartnerLinkReferees = (ownerUserIds: readonly string[]) => Promise<ReadonlySet<string>>;

/**
 * MUT-2892: whether the business invited the accountant. Not a client they asked for, nor a customer they made: that access
 * is ACTIVE from the start, with no inviter. (An inviter whose account was deleted is null too, but the invite came first.)
 */
function wasInvited(grant: AccountantGrantRecord): boolean {
  return grant.origin === 'OWNER_INVITE' && grant.acceptedAt !== null && (grant.invitedByUserId !== null || grant.acceptedAt > grant.createdAt);
}

/** MUT-565: the person's client books with the cap applied: the rows, and how many grants are ACTIVE (what the cap counts). */
export interface ClientBooks<R> {
  rows: R[];
  activeCount: number;
  /** MUT-2892: the active rows whose business invited this person, who accepted (not a colleague in their office). */
  invitedIds: string[];
}

/** MUT-1779: posts what these clients' office fees have due (client-fees/fees.ts `billClientsDue`); absent with CLIENT_FEES off. */
export type PostClientFees = (officeId: string, profileIds: ReadonlySet<string>) => Promise<void>;

/**
 * MUT-575: the person's client books. Without `activityAt`, the rows (/v1/me `clients`, no stat queries); with it, each
 * active row adds `entriesThisMonth` (in the profile's own calendar month at that instant) and `lastActivityAt`, in
 * two queries in all (/v1/clients). Ended rows carry null stats. MUT-565: `cap` (clientCapOf; null = no cap) marks the
 * rows past the readable ones `needsPlan`, and those carry null stats too: a locked client is never read.
 */
export async function clientBooksOf(store: LedgerStore, userId: string, cap?: number | null, activityAt?: undefined, partnerLinkReferees?: undefined, clientIdentity?: boolean, accountantOffice?: boolean): Promise<ClientBooks<AccountantClientRow>>;
export async function clientBooksOf(
  store: LedgerStore,
  userId: string,
  cap: number | null,
  activityAt: Date,
  partnerLinkReferees?: PartnerLinkReferees,
  clientIdentity?: boolean,
  accountantOffice?: boolean,
  postClientFees?: PostClientFees,
): Promise<ClientBooks<AccountantClientRow & { entriesThisMonth: number | null; lastActivityAt: string | null } & DeskFields & { viaPartnerLink: boolean } & Partial<ClientRecordFields> & { customerId?: string | null; officeOwed?: OfficeOwed[] | null }>>;
export async function clientBooksOf(store: LedgerStore, userId: string, cap: number | null = null, activityAt?: Date, partnerLinkReferees?: PartnerLinkReferees, clientIdentity = false, accountantOffice = false, postClientFees?: PostClientFees) {
  // MUT-1548: the office's books while ACCOUNTANT_OFFICE is on (accountants/office.ts).
  const grants = await deskGrantsOf(store, userId, accountantOffice);
  const profiles = await profileFactsOf(store, grants);
  // MUT-565 review: a client shown as ended (owner closing, or the profile gone) takes no place, as in the store's count.
  const active = grants.filter((g) => g.status === 'ACTIVE' && profiles.has(g.organizationId) && profiles.get(g.organizationId)!.closingSince === null);
  const rows = clientRows(grants, profiles, cap === null ? null : readableClientIds(active, cap));
  const invited = new Set(active.filter((g) => g.accountantUserId === userId && wasInvited(g)).map((g) => g.organizationId));
  const invitedIds = rows.filter((r) => r.status === 'active' && invited.has(r.profileId)).map((r) => r.profileId);
  if (!activityAt) return { rows, activeCount: active.length, invitedIds };
  const read = rows.filter((r) => r.status === 'active' && !r.needsPlan);
  const windows = read.map((r) => monthWindowOf(profiles.get(r.profileId)!.organization, activityAt));
  const activity = windows.length > 0 ? await store.entries.clientActivity(windows) : new Map<string, ClientActivity>();
  // MUT-762 (desk v2): the last filed period per client, then the counts since its end; a fixed number of queries.
  const readIds = read.map((r) => r.profileId);
  const [confirmed, views] = readIds.length > 0 ? await Promise.all([store.vatPeriods.confirmedOf(readIds), store.vatPeriods.viewsOf(readIds)]) : [new Map<string, VatPeriodRecord[]>(), new Map()];
  const filed = new Map(readIds.map((id) => [id, lastFiledOf(confirmed.get(id) ?? [], views.get(id)?.country ?? null)]));
  const deskWindows = read.map((r) => ({ organizationId: r.profileId, after: filed.get(r.profileId)?.endDate ?? null, firm: isBusinessProfile(profiles.get(r.profileId)!.organization) }));
  const desk = deskWindows.length > 0 ? await store.entries.clientDeskCounts(deskWindows) : new Map<string, ClientDeskCounts>();
  // MUT-1197: overdue bills per client, as of each profile's own today; a Personal profile has none.
  const billWindows = read.map((r) => ({ organizationId: r.profileId, asOf: monthWindowTodayOf(profiles.get(r.profileId)!.organization, activityAt) }));
  const overdueBills = billWindows.length > 0 ? await store.bills.overdueCounts(billWindows) : new Map<string, number>();
  // MUT-1651 (D10): the bucket's totals and Needs receipt's count per client, one query each: aggregates only, never a row without a receipt (ADR-258).
  const [withoutReceipt, needsReceiptCount] = readIds.length > 0 ? await Promise.all([store.expenses.withoutReceiptSummaries(readIds), store.expenses.needsReceiptTotals(readIds)]) : [new Map(), new Map<string, number>()];
  const noteOf = new Map(grants.filter((g) => g.status === 'ACTIVE').map((g) => [g.organizationId, g.contactPhone]));
  // MUT-583: the "Via your link" badge: which rows' owners came through this accountant's partner link (one read).
  const ownerOfRow = new Map(rows.map((r) => [r.profileId, profileOwnerOf(profiles.get(r.profileId)!.organization)]));
  const owners = [...new Set([...ownerOfRow.values()].filter((id): id is string => id !== null))];
  const viaLink = partnerLinkReferees && owners.length > 0 ? await partnerLinkReferees(owners) : new Set<string>();
  // MUT-1407 (CLIENT_IDENTITY): the accountant's number, notes and the identities of the readable rows: one read each, whatever the list's length.
  const identityOn = clientIdentity && readIds.length > 0;
  // MUT-1547: the desk's records (the office's while ACCOUNTANT_OFFICE is on).
  const recordDesk = identityOn ? await deskOfPerson(store, userId, accountantOffice) : null;
  const [records, identities, overrides] = recordDesk ? await Promise.all([store.clientRecords.listFor(recordDesk), store.taxIdentities.listOf(readIds), store.clientRecords.rangesOf(recordDesk)]) : [[], [], new Map()];
  const recordOf = new Map(records.map((r) => [r.organizationId, r]));
  const identityOf = new Map(identities.map((i) => [i.organizationId, i]));
  const ranges = effectiveRanges(overrides, CLIENT_NUMBERING_DEFAULTS);
  const acceptedAt = new Map(grants.filter((g) => g.status === 'ACTIVE').map((g) => [g.organizationId, g.acceptedAt]));
  // MUT-1549: each client's manager, from the office's records (one read) while ACCOUNTANT_OFFICE is on.
  const officeDesk = accountantOffice && readIds.length > 0 ? await deskOfPerson(store, userId, true) : null;
  const officeRecords = officeDesk?.byOffice ? await store.clientRecords.listFor(officeDesk) : null;
  const managerOf = officeRecords ? new Map(officeRecords.map((r) => [r.organizationId, r.managerUserId])) : null;
  // MUT-1726: each client's customer on the office's books, and the office's balance with it (one ledger read).
  const customerOf = officeRecords ? new Map(officeRecords.map((r) => [r.organizationId, r.customerId])) : null;
  // MUT-1779: fees that came due are posted first, so `officeOwed` is the figure the Fees tab shows.
  if (postClientFees && customerOf && officeDesk?.officeId) await postClientFees(officeDesk.officeId, new Set(read.filter((r) => customerOf.get(r.profileId)).map((r) => r.profileId)));
  const officeOwed = customerOf && officeDesk?.officeId ? await officeBalancesOf(store, officeDesk.officeId, [...customerOf.values()], activityAt) : null;
  const withStats = rows.map((row) => {
    const readable = row.status === 'active' && !row.needsPlan;
    const stats = readable ? activity.get(row.profileId) : undefined;
    const counts = readable ? desk.get(row.profileId) : undefined;
    const facts = profiles.get(row.profileId)!;
    return {
      ...row,
      entriesThisMonth: stats ? stats.entriesThisMonth : null,
      lastActivityAt: stats?.lastActivityAt?.toISOString() ?? null,
      // An ended or locked client shows no owner contact: access to the profile (and what it knows of its owner) is over.
      ownerEmail: readable ? facts.ownerEmail : null,
      ownerPhone: readable ? facts.ownerPhone : null,
      contactPhone: readable ? (noteOf.get(row.profileId) ?? null) : null,
      lastFiled: readable ? (filed.get(row.profileId) ?? null) : null,
      invoicesSince: counts ? counts.invoices : null,
      receiptsSince: counts ? counts.receipts : null,
      receiptsCantClaim: counts ? counts.cantClaim : null,
      writtenOffInvoiced: counts ? counts.writtenOffInvoiced : null,
      overdueBills: readable ? (overdueBills.get(row.profileId) ?? 0) : null,
      withoutReceipt: readable ? serializeWithoutCurrencies(withoutReceipt.get(row.profileId) ?? []) : null,
      needsReceiptCount: readable ? (needsReceiptCount.get(row.profileId) ?? 0) : null,
      viaPartnerLink: viaLink.has(ownerOfRow.get(row.profileId) ?? ''),
      ...(managerOf ? { managerUserId: readable ? (managerOf.get(row.profileId) ?? null) : null } : {}),
      ...(customerOf ? officeLinkFields(readable ? (customerOf.get(row.profileId) ?? null) : null, officeOwed) : {}),
      ...(identityOn && readable ? clientRecordFieldsOf(recordOf.get(row.profileId), identityOf.get(row.profileId), ranges, acceptedAt.get(row.profileId) ?? null) : {}),
    };
  });
  return { rows: withStats, activeCount: active.length, invitedIds };
}

/** MUT-1726: the office's balance with a customer, per currency (charges less credits and payments; negative = in credit). */
export interface OfficeOwed {
  currency: Currency;
  balance: string;
}

/** MUT-1726: the office's balance with each of these customers, as of the office's own today; zero balances left out. */
export async function officeBalancesOf(store: LedgerStore, officeId: string, customerIds: ReadonlyArray<string | null>, at: Date): Promise<Map<string, OfficeOwed[]>> {
  const wanted = new Set(customerIds.filter((id): id is string => id !== null));
  const office = wanted.size > 0 ? await store.organizations.getById(officeId) : null;
  if (!office) return new Map();
  const rows = await store.receivables.periodSources(officeId, null);
  const byCustomer = new Map<string, OfficeOwed[]>();
  for (const b of customerBalances(ledgerEntries(rows, { asOf: monthWindowTodayOf(office, at), timezone: office.timezone }))) {
    if (!wanted.has(b.customerId) || b.balanceMinor === 0n) continue;
    byCustomer.set(b.customerId, [...(byCustomer.get(b.customerId) ?? []), { currency: b.currency as Currency, balance: formatMoney({ minor: b.balanceMinor, currency: b.currency as Currency }) }]);
  }
  return byCustomer;
}

/** MUT-1726: a desk row's `customerId` and `officeOwed` (null when unlinked). */
function officeLinkFields(customerId: string | null, owed: ReadonlyMap<string, OfficeOwed[]> | null): { customerId: string | null; officeOwed: OfficeOwed[] | null } {
  return { customerId, officeOwed: customerId ? (owed?.get(customerId) ?? []) : null };
}

/** One ACTIVE grant as the accountant sees it (what accepting answers). Null if the profile is gone. */
export async function clientOf(store: LedgerStore, grant: AccountantGrantRecord): Promise<AccountantClientRow | null> {
  return clientRows([grant], await profileFactsOf(store, [grant]))[0] ?? null;
}

export async function displayNameOf(store: LedgerStore, userId: string | null): Promise<string | null> {
  return userId ? ((await store.users.getById(userId))?.displayName ?? null) : null;
}

/** The profile's owner, else whoever invited (an operator firm has no owner). */
export async function ownerNameOf(store: LedgerStore, organization: Organization, grant: Pick<AccountantGrantRecord, 'invitedByUserId'>): Promise<string | null> {
  return (await displayNameOf(store, profileOwnerOf(organization))) ?? (await displayNameOf(store, grant.invitedByUserId));
}

/**
 * MUT-2449 (ADR-750 d6): while You is on, nobody new reads a person's You as their accountant: 409 CONFLICT, reason
 * PERSONAL_PROFILE, on every door that would make a grant ACTIVE or invite one. A grant that is already ACTIVE is not
 * asked here, so it stays until someone ends it.
 */
export function assertNotYou(personalYou: boolean, organization: Pick<Organization, 'personalOwnerUserId'> | null): void {
  if (personalYou && organization && isYou(organization)) throw ownedProfileConflict(organization, 'A personal profile is not shared with an accountant');
}
