import type { SessionAuth } from '../auth/middleware.js';
import { addDays, todayIn, type IsoDate } from '../dates.js';
import { suggestHistoryStart } from '../expenses/profile-suggestion.js';
import { writableExpenseProfiles } from '../expenses/writable-profiles.js';
import { effectiveFieldsOf, invoiceDirectionOf, issuerOf } from '../income-invoices/fields.js';
import { invoiceInboxKindAllowed } from '../income-invoices/gate.js';
import { ownsProfile } from '../personal-profile.js';
import type { AttachmentRecord, ExpenseReceiptRecord, IncomeInvoiceRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { invoiceItem } from '../review/sources/income-invoices.js';
import { receiptItem } from '../review/sources/receipts.js';
import { vendorNameKey } from '../vendors/keys.js';
import { DEFAULT_RANK_OPTIONS, vendorExtras } from '../vendors/ranking.js';
import { RANK_HISTORY_CAP } from '../vendors/suggest.js';
import { matchFile, type FileFacts, type MatchIndex, type MatchParty, type MatchResult, type Suggestion } from './match.js';

/** MUT-2547 (ADR-762): the files nobody recognised, as the page shows them. */

/** The most rows one read answers, newest first; `total` says how many there are. */
export const UNASSIGNED_LIMIT = 200;
/** How many customers, and how many approved copies, one read's matching looks at. */
const CUSTOMER_PAGE = 500;
const CUSTOMER_CAP = 5_000;
const LEARNED_CAP = 300;

export const FILE_PREFIX = 'file';
export const UNASSIGNED_SOURCES = ['EMAIL', 'SCAN', 'UPLOAD'] as const;
export type UnassignedSource = (typeof UNASSIGNED_SOURCES)[number];

export type UnassignedRecord = { kind: 'receipt'; record: ExpenseReceiptRecord } | { kind: 'invoice'; record: IncomeInvoiceRecord } | { kind: 'file'; record: AttachmentRecord };

/** What this caller can reach here: the receipts library, the invoice inbox (its own door and gate) and the profile's files. */
export interface UnassignedAccess {
  receipts: boolean;
  invoices: boolean;
  files: boolean;
}

export interface UnassignedScope {
  store: LedgerStore;
  organization: Organization;
  user: SessionAuth['user'];
  now: Date;
  access: UnassignedAccess;
}

export interface UnassignedRow {
  id: string;
  version: number;
  filename: string;
  mimeType: string;
  source: UnassignedSource;
  arrivedAt: string;
  opens: { kind: 'RECEIPT' | 'INVOICE_COPY' | 'FILE'; id: string };
  readState: 'READING' | 'READ' | 'FAILED';
  read: { party: string | null; taxNumber: string | null; phone: string | null; number: string | null; amountMinor: string | null; currency: string | null; date: string | null };
  suggestion: (Suggestion & { categoryId: string | null }) | null;
  none: MatchResult['none'];
  matches: MatchResult['matches'];
  can: { customer: boolean; supplier: boolean; addNew: boolean; move: boolean };
}

export interface UnassignedList {
  total: number;
  items: UnassignedRow[];
  /** Where a file can move to; `takesInvoices` says whether an invoice copy can too. */
  profiles: Array<{ id: string; name: string; takesInvoices: boolean }>;
}

/** READY files on nothing count here with no mark: no other list ever showed them. */
export async function countUnassigned({ store, organization, access }: Pick<UnassignedScope, 'store' | 'organization' | 'access'>): Promise<number> {
  const counts = await Promise.all([
    access.receipts ? store.expenseReceipts.countUnknown(organization.id) : 0,
    access.invoices ? store.incomeInvoices.countUnknown(organization.id) : 0,
    access.files ? store.attachments.countUnplaced(organization.id) : 0,
  ]);
  return counts.reduce((n, x) => n + x, 0);
}

/** What the file says about the other side, for the matcher. A receipt never says its direction: money out is only its default. */
export function factsOf(u: UnassignedRecord): FileFacts {
  if (u.kind === 'receipt') {
    const s = u.record.suggested;
    return { name: s?.vendorName?.value ?? null, taxNumber: s?.registrationNo?.value ?? null, phone: s?.phone?.value ?? null, direction: null };
  }
  if (u.kind === 'invoice') {
    const direction = invoiceDirectionOf(u.record);
    const known = direction === 'IN' || direction === 'OUT' ? direction : null;
    if (u.record.billToYou) return { name: issuerOf(u.record).name, taxNumber: issuerOf(u.record).registrationNo, phone: null, direction: known };
    const f = effectiveFieldsOf(u.record);
    return { name: f.billedToName, taxNumber: f.billedToRegistrationNo, phone: null, direction: known };
  }
  return { name: null, taxNumber: null, phone: null, direction: null };
}

const NOBODY: MatchResult = { suggestion: null, none: 'NOTHING_READ', matches: [] };

function rowOf(u: UnassignedRecord, access: UnassignedAccess, match: MatchResult, categoryId: string | null, movable: boolean): UnassignedRow {
  const facts = factsOf(u);
  const shared = { filename: u.record.filename, mimeType: u.record.mimeType, arrivedAt: u.record.createdAt.toISOString(), suggestion: match.suggestion ? { ...match.suggestion, categoryId } : null, none: match.none, matches: match.matches };
  if (u.kind === 'file') {
    return {
      ...shared,
      id: `${FILE_PREFIX}:${u.record.id}`,
      version: 1,
      source: 'UPLOAD',
      opens: { kind: 'FILE', id: u.record.id },
      readState: 'READ',
      read: { party: null, taxNumber: null, phone: null, number: u.record.invoiceNumber, amountMinor: null, currency: null, date: u.record.invoiceDate },
      can: { customer: true, supplier: false, addNew: false, move: false },
    };
  }
  const item = u.kind === 'receipt' ? receiptItem(u.record) : invoiceItem(u.record);
  const number = u.kind === 'receipt' ? (u.record.suggested?.documentNumber?.value ?? null) : effectiveFieldsOf(u.record).number;
  return {
    ...shared,
    id: item.id,
    version: item.version,
    source: u.record.source === 'EMAIL' ? 'EMAIL' : item.source === 'SCAN' ? 'SCAN' : 'UPLOAD',
    opens: { kind: u.kind === 'receipt' ? 'RECEIPT' : 'INVOICE_COPY', id: u.record.id },
    readState: item.readState,
    read: { party: facts.name, taxNumber: facts.taxNumber, phone: facts.phone, number, amountMinor: item.read.amountMinor, currency: item.read.currency, date: item.read.date },
    // A bill addressed to this business is a supplier's: its customer would be the business itself.
    can: { customer: access.invoices && !(u.kind === 'invoice' && u.record.billToYou), supplier: access.receipts, addNew: true, move: movable },
  };
}

async function customersOf(store: LedgerStore, organizationId: string): Promise<MatchParty[]> {
  const parties: MatchParty[] = [];
  let cursor = null as Parameters<LedgerStore['customers']['list']>[2]['cursor'];
  do {
    const page = await store.customers.list(organizationId, { status: 'ACTIVE' }, { limit: CUSTOMER_PAGE, cursor });
    for (const c of page.items) parties.push({ kind: 'CUSTOMER', id: c.id, name: c.name, taxNumber: c.taxId, phone: c.phone, nameKeys: [vendorNameKey(c.name)] });
    cursor = page.nextCursor;
  } while (cursor && parties.length < CUSTOMER_CAP);
  return parties;
}

/** Everything the matcher compares a page of files with, read once for the page. */
async function indexFor(scope: UnassignedScope, facts: readonly FileFacts[], businesses: ReadonlyArray<{ id: string; name: string }>): Promise<MatchIndex> {
  const { store, organization, user, access, now } = scope;
  const vendorKeys = [...new Set(facts.flatMap((f) => (f.name && vendorNameKey(f.name) ? [vendorNameKey(f.name)] : [])))];
  const [customers, vendors, approved, filings] = await Promise.all([
    access.invoices ? customersOf(store, organization.id) : [],
    access.receipts ? store.vendors.listWithNames(organization.id) : [],
    access.invoices ? store.incomeInvoices.list(organization.id, { status: 'APPROVED' }, { cursor: null, limit: LEARNED_CAP }) : null,
    vendorKeys.length > 0 && businesses.length > 0 ? store.expenses.vendorFilingsBy({ userId: user.id, profileIds: [organization.id, ...businesses.map((b) => b.id)], vendorKeys, since: suggestHistoryStart(now) as IsoDate }) : [],
  ]);
  return {
    parties: [...customers, ...vendors.map((v): MatchParty => ({ kind: 'SUPPLIER', id: v.id, name: v.canonicalName, taxNumber: v.registrationNo, phone: v.phone, nameKeys: v.nameKeys }))],
    // What a file said when somebody put it on a customer: the read, not the correction, is what the next one will say.
    learned: (approved?.items ?? []).flatMap((r) => {
      const customerId = r.outcome?.customerId;
      if (!customerId || r.billToYou) return [];
      const read = effectiveFieldsOf({ ...r, edited: null });
      return read.billedToName || read.billedToRegistrationNo ? [{ customerId, name: read.billedToName, taxNumber: read.billedToRegistrationNo }] : [];
    }),
    filings,
    businesses,
    hereId: organization.id,
  };
}

/** The category each suggested supplier usually gets (ADR-525 §6), one history read for all of them. */
async function categoriesFor(scope: UnassignedScope, vendorIds: readonly string[]): Promise<Map<string, string>> {
  if (vendorIds.length === 0) return new Map();
  const { store, organization, now } = scope;
  const since = addDays(todayIn(organization.timezone, now), -DEFAULT_RANK_OPTIONS.windowDays);
  const [vendors, rows, categories] = await Promise.all([
    store.vendors.listByIds(organization.id, vendorIds),
    store.vendors.history(organization.id, { since, cap: RANK_HISTORY_CAP, vendorIds }),
    store.expenseCategories.list(organization.id, { includeArchived: false }),
  ]);
  const live = new Set(categories.map((c) => c.id));
  return new Map(
    vendors.flatMap((v) => {
      const id = vendorExtras(v, rows.filter((r) => r.vendorId === v.id), undefined, live).suggestedCategoryId;
      return id ? [[v.id, id] as const] : [];
    }),
  );
}

export const categoryForVendor = async (scope: UnassignedScope, vendorId: string): Promise<string | null> => (await categoriesFor(scope, [vendorId])).get(vendorId) ?? null;

export async function listUnassigned(scope: UnassignedScope): Promise<UnassignedList> {
  const { store, organization, user, access } = scope;
  const page = { cursor: null, limit: UNASSIGNED_LIMIT };
  const [receipts, invoices, files, total] = await Promise.all([
    access.receipts ? store.expenseReceipts.list(organization.id, { filingStatus: 'TO_REVIEW', unknown: true }, page) : null,
    access.invoices ? store.incomeInvoices.list(organization.id, { status: 'TO_REVIEW', unknown: true }, page) : null,
    access.files ? store.attachments.listUnplaced(organization.id, UNASSIGNED_LIMIT) : [],
    countUnassigned(scope),
  ]);
  // Another profile is looked at only when there is a file that could move to it.
  const [writable, memberships] = (receipts?.items.length ?? 0) + (invoices?.items.length ?? 0) > 0 ? await Promise.all([writableExpenseProfiles(store, user), store.memberships.listByUser(user.id)]) : [[], []];
  const roleOf = new Map(memberships.map((m) => [m.organizationId, m.role]));
  const profiles = writable.filter((o) => o.id !== organization.id).map((o) => ({ id: o.id, name: o.name, takesInvoices: access.invoices && invoiceInboxKindAllowed(o) && ownsProfile(o, user.id, roleOf.get(o.id) ?? null) }));
  const records: UnassignedRecord[] = [
    ...(receipts?.items ?? []).map((record) => ({ kind: 'receipt' as const, record })),
    ...(invoices?.items ?? []).map((record) => ({ kind: 'invoice' as const, record })),
    ...files.map((record) => ({ kind: 'file' as const, record })),
  ]
    .sort((a, b) => b.record.createdAt.getTime() - a.record.createdAt.getTime() || (a.record.id < b.record.id ? 1 : -1))
    .slice(0, UNASSIGNED_LIMIT);

  const facts = records.map(factsOf);
  const index = facts.some((f) => f.name || f.taxNumber || f.phone) ? await indexFor(scope, facts, profiles) : null;
  const found = records.map((u, i) => {
    if (!index || u.kind === 'file') return NOBODY;
    // Only what this caller can do with this file is suggested: no business that would refuse it, no customer for a bill addressed to us.
    const parties = u.kind === 'invoice' && u.record.billToYou ? index.parties.filter((p) => p.kind === 'SUPPLIER') : index.parties;
    return matchFile(facts[i]!, { ...index, parties, businesses: u.kind === 'invoice' ? profiles.filter((p) => p.takesInvoices) : profiles });
  });
  const categories = await categoriesFor(scope, [...new Set(found.flatMap((m) => (m.suggestion?.kind === 'SUPPLIER' ? [m.suggestion.id] : [])))]);
  return {
    total,
    items: records.map((u, i) => {
      const s = found[i]!.suggestion;
      return rowOf(u, access, found[i]!, s?.kind === 'SUPPLIER' ? (categories.get(s.id) ?? null) : null, u.kind === 'invoice' ? profiles.some((p) => p.takesInvoices) : profiles.length > 0);
    }),
    profiles,
  };
}
