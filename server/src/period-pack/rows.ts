import { isNoMoneyDocType, isStatutoryDocType } from '../issuing/types.js';
import { approvalOf } from '../expenses/approval.js';
import { spendCreditsBetween } from '../summaries/spend-credits.js';
import { displayCategoryNames } from '../expenses/presets.js';
import { invoiceStatusOf, type InvoiceStatus } from '../income/invoice-class.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { moneyDateOf } from '../entries/merge.js';
import { docTypeName, documentNumberLabel } from '../issuing/labels.js';
import type { EntryRow, ExpenseCreditInRange, ExpenseRecord, IncomeContextRecord, IssuedDocumentRecord, LedgerStore, Organization, PaymentRecord, PeriodBounds, PeriodReceiptRecord, RefundRecord } from '../repositories/ports.js';
import { addDays } from '../dates.js';
import type { ProfileActivity } from '../tax-identity/business-type.js';
import type { Lang } from './columns.js';
import type { PeriodRange } from './range.js';

/**
 * MUT-314 (ADR-248): a period's rows, collected once per download, the same way for both downloads, so the report and
 * the receipts zip agree (D22). The one place Refs and receipt file names are made (red flag 2).
 *
 * - Rows: the entries feed (expenses and received payments only, MUT-560's `kinds`), by money date, a page at a time.
 *   Live rows by the feed's rules; reversed payments are left out (not money received, as the link's summary does);
 *   rows logged after `asOf` are left out of both downloads.
 * - Refs number rows oldest first within the period: money date, then createdAt, then id. E0001… and I0001….
 * - Receipts: READY, live, uploaded at or before `asOf`, on the period's expenses; `<Ref>-<n>.<ext>`, n by upload
 *   order within the row, the extension from the MIME type (D19).
 * - Names: categories in the download's language (MUT-464), clients, projects, vendors (canonical when linked, else as
 *   typed) and who logged each row, in one batch.
 */
export const FEED_PAGE = 200;
const RECEIPT_BATCH = 500;

export interface PeriodReceipt extends PeriodReceiptRecord {
  /** `E0001-1.pdf` */
  name: string;
  /** `receipts/E0001-1.pdf`, its path in the zip. */
  path: string;
}

export interface ExpenseLine {
  ref: string;
  record: ExpenseRecord;
  vendor: string | null;
  category: string | null;
  client: string | null;
  project: string | null;
  loggedBy: string | null;
  receipts: PeriodReceipt[];
}

export interface IncomeLine {
  ref: string;
  record: PaymentRecord;
  client: string | null;
  project: string | null;
  loggedBy: string | null;
  /** MUT-660: invoicing profiles only. */
  invoiceStatus?: InvoiceStatus;
}

/**
 * Review (MUT-314): what a download collects. The report reads both kinds and every name; the receipts zip reads
 * expenses and vendor names only. A link's files leave out who logged a row and every id (`forLink`).
 */
export interface CollectOptions {
  /** MUT-1170: `documents` collects what `receipts` does; its issued documents come from collectIssued. */
  scope: 'report' | 'receipts' | 'documents';
  forLink: boolean;
  /** MUT-736: the server's INVOICING_FOR_ALL; with the owner's grant, whether the Income sheet carries invoice status. */
  invoicingForAll: boolean;
  /** MUT-725: the server's MALAFAT_FIRM_ISSUING. Absent = off. */
  malafatFirmIssuing?: boolean;
  /** MUT-1416: CLIENT_IDENTITY is on, so the Summary names the business's line of business. */
  clientIdentity?: boolean;
}

/** MUT-1810: a supplier credit applied to an expense, on the Expenses sheet as a negative row on its date (ref C-n). */
export interface SupplierCreditLine {
  ref: string;
  credit: ExpenseCreditInRange;
  vendor: string | null;
  category: string | null;
  client: string | null;
  project: string | null;
}

/** MUT-643: a refund on the Income sheet (ref R-n). */
export interface RefundLine {
  ref: string;
  record: RefundRecord;
  client: string | null;
}

export interface PeriodRows {
  organization: Organization;
  range: PeriodRange;
  asOf: Date;
  lang: Lang;
  forLink: boolean;
  expenses: ExpenseLine[];
  income: IncomeLine[];
  /** MUT-643: money credit notes gave back in the range; the Income sheet lists each as a negative row. */
  refunds?: RefundLine[];
  /** MUT-1810: supplier credits applied to expenses, dated in the range; the Expenses sheet lists each as a negative row. */
  supplierCredits?: SupplierCreditLine[];
  /** MUT-660: invoicing is on, so the Income sheet carries the invoice status. */
  invoicing?: boolean;
  /** MUT-1416: a business profile's line of business, for the Summary (own downloads, CLIENT_IDENTITY on). */
  activity?: ProfileActivity;
}

const RECEIPT_EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/tiff': 'tiff',
};

/** A receipt's extension, from its MIME type only, never the uploader's file name (D19). */
export function receiptExtension(mimeType: string): string {
  return RECEIPT_EXTENSIONS[mimeType.toLowerCase()] ?? 'bin';
}

export function refOf(prefix: 'E' | 'I' | 'R' | 'C', index: number): string {
  return `${prefix}${String(index + 1).padStart(4, '0')}`;
}

/** MUT-1170: no document predates this (the issuing core shipped in 2026); a range from the first record starts here. */
const EARLIEST_ISSUED = '2000-01-01';

/** MUT-1170: an issued document in the documents zip, `issued/<type>-<number>.pdf` in the download's language. */
export interface IssuedLine {
  document: IssuedDocumentRecord;
  /** `Tax invoice 1042`, `Payment request PR-0007`: the index's Ref. */
  ref: string;
  /** `issued/Tax-invoice-1042.pdf` */
  path: string;
  /** The client printed on it, or null (a receipt to no one). */
  client: string | null;
}

/** MUT-1170: the documents' first and last day for a range (both inclusive). */
export function issuedBoundsOf(range: PeriodRange): { from: string; to: string } {
  return { from: range.from ?? EARLIEST_ISSUED, to: range.to };
}

/**
 * MUT-1170: every document dated in the range and issued by `asOf` (tax invoices, invoice-receipts, receipts, credit
 * notes, payment requests, cancelled ones too), by type code then number, as the uniform file orders them. The caller
 * decides whether the downloader may read them (the stream's access check); this only collects.
 */
export async function collectIssued(store: LedgerStore, organizationId: string, range: PeriodRange, asOf: Date, lang: Lang): Promise<IssuedLine[]> {
  const { from, to } = issuedBoundsOf(range);
  // MUT-1975 (ADR-627): a quote is no accounting document; the period pack holds none.
  const documents = (await store.issuing.inRange(organizationId, from, to)).filter((d) => d.issuedAt.getTime() <= asOf.getTime() && isStatutoryDocType(d.docType) && !isNoMoneyDocType(d.docType));
  return documents.map((document) => {
    const title = docTypeName(lang, document.docType, document.jurisdictionPackVersion);
    const number = documentNumberLabel(document.docType, document.number);
    const name = typeof document.customer.name === 'string' ? document.customer.name : null;
    return { document, ref: `${title} ${number}`, path: `issued/${title.replace(/\s+/g, '-')}-${number}.pdf`, client: name };
  });
}

/**
 * MUT-1636: the files of an issued-documents selection zip, in the given order: "{type in the language} {number}.pdf"
 * at the zip's top, unique (a repeat takes " (2)"), no folder and no index.
 */
export function issuedSelectionLines(documents: readonly IssuedDocumentRecord[], lang: Lang): IssuedLine[] {
  const taken = new Set<string>();
  return documents.map((document) => {
    const title = docTypeName(lang, document.docType, document.jurisdictionPackVersion);
    const base = `${title} ${documentNumberLabel(document.docType, document.number)}`;
    let name = base;
    for (let n = 2; taken.has(name); n += 1) name = `${base} (${n})`;
    taken.add(name);
    return { document, ref: base, path: `${name}.pdf`, client: typeof document.customer.name === 'string' ? document.customer.name : null };
  });
}

/** The entries feed's bounds for a range. */
export function boundsOf(range: PeriodRange): PeriodBounds {
  return { ...(range.from !== null && { occurredFrom: range.from }), occurredBefore: addDays(range.to, 1) };
}

function oldestFirst(a: EntryRow, b: EntryRow): number {
  const day = moneyDateOf(a).localeCompare(moneyDateOf(b));
  if (day !== 0) return day;
  const at = a.record.createdAt.getTime() - b.record.createdAt.getTime();
  return at !== 0 ? at : a.record.id < b.record.id ? -1 : a.record.id > b.record.id ? 1 : 0;
}

export async function collectRows(store: LedgerStore, organization: Organization, range: PeriodRange, asOf: Date, lang: Lang, options: CollectOptions): Promise<PeriodRows> {
  const report = options.scope === 'report';
  const expenses: ExpenseRecord[] = [];
  const payments: PaymentRecord[] = [];
  const logged = (at: Date) => at.getTime() <= asOf.getTime();
  let cursor = null;
  do {
    const page = await store.entries.list([organization.id], { limit: FEED_PAGE, order: 'occurredOn', kinds: report ? ['expense', 'payment'] : ['expense'], cursor, ...boundsOf(range) });
    for (const row of page.items) {
      // MUT-307 (§5.2): the pack is the firm's books, so only approved expenses (waiting and rejected ones may still change).
      if (row.kind === 'expense' && logged(row.record.createdAt) && approvalOf(row.record) === 'APPROVED') expenses.push(row.record);
      if (row.kind === 'payment' && row.record.status === 'POSTED' && logged(row.record.createdAt)) payments.push(row.record);
    }
    cursor = page.nextCursor;
  } while (cursor);
  const sortedExpenses = expenses.map((record) => ({ kind: 'expense' as const, record })).sort(oldestFirst).map((r) => r.record);
  const sortedPayments = payments.map((record) => ({ kind: 'payment' as const, record })).sort(oldestFirst).map((r) => r.record);

  const receipts = await receiptsOf(store, organization.id, sortedExpenses, asOf);
  const names = await namesOf(store, organization.id, sortedExpenses, sortedPayments, lang, report);

  const expenseLines = sortedExpenses.map((record, i): ExpenseLine => {
    const ref = refOf('E', i);
    return {
      ref,
      record,
      vendor: (record.vendorId ? names.vendors.get(record.vendorId) : undefined) ?? record.vendor,
      category: record.categoryId ? (names.categories.get(record.categoryId) ?? null) : null,
      client: record.customerId ? (names.customers.get(record.customerId) ?? null) : null,
      project: record.projectId ? (names.projects.get(record.projectId) ?? null) : null,
      loggedBy: record.createdByUserId ? (names.users.get(record.createdByUserId) ?? null) : null,
      receipts: (receipts.get(record.id) ?? []).map((r, n) => {
        const name = `${ref}-${n + 1}.${receiptExtension(r.mimeType)}`;
        return { ...r, name, path: `receipts/${name}` };
      }),
    };
  });
  const invoicing = report && (await invoicingOn(store, organization, options.invoicingForAll, options.malafatFirmIssuing ?? false));
  const ctx = invoicing ? await store.issuing.incomeContext(organization.id, sortedPayments.map((p) => p.id)) : null;
  const incomeLines = sortedPayments.map(
    (record, i): IncomeLine => ({
      ref: refOf('I', i),
      record,
      client: record.customerId ? (names.customers.get(record.customerId) ?? null) : null,
      project: record.projectId ? (names.projects.get(record.projectId) ?? null) : null,
      loggedBy: record.createdByUserId ? (names.users.get(record.createdByUserId) ?? null) : null,
      ...(ctx ? { invoiceStatus: statusOf(record, ctx) } : {}),
    }),
  );
  // MUT-643: refunds are issuing money (a credit note's), so only a profile that issues has any.
  const refundRecords = invoicing ? await store.refunds.list(organization.id, { ...(range.from !== null ? { from: range.from } : {}), to: range.to }) : [];
  const missing = [...new Set(refundRecords.map((f) => f.customerId).filter((id) => !names.customers.has(id)))];
  const more = new Map((await Promise.all(missing.map((id) => store.customers.getById(organization.id, id)))).filter((c) => c !== null).map((c) => [c!.id, c!.name]));
  const refunds = refundRecords.map((record, i): RefundLine => ({ ref: refOf('R', i), record, client: names.customers.get(record.customerId) ?? more.get(record.customerId) ?? null }));
  const supplierCredits = report ? await creditLinesOf(store, organization.id, range, lang, names) : [];
  const identity = report && options.clientIdentity && !options.forLink ? await store.taxIdentities.get(organization.id) : null;
  return { organization, range, asOf, lang, forLink: options.forLink, expenses: expenseLines, income: incomeLines, ...(refunds.length > 0 ? { refunds } : {}), ...(supplierCredits.length > 0 ? { supplierCredits } : {}), ...(invoicing ? { invoicing: true } : {}), ...(identity?.businessType ? { activity: identity.activity } : {}) };
}

function statusOf(p: PaymentRecord, ctx: IncomeContextRecord): InvoiceStatus {
  const links = ctx.payments.get(p.id);
  return invoiceStatusOf({ currency: p.currency, amountMinor: p.amountMinor, customerId: p.customerId, origin: p.origin, notForInvoice: p.notForInvoice, documented: links?.documented ?? false, externalInvoice: links?.externalInvoice ?? false, allocations: links?.allocations ?? [], documentedShares: links?.documentedShares ?? [] }, ctx);
}

/** Receipts per expense id, oldest upload first, in batches (one query each). */
async function receiptsOf(store: LedgerStore, organizationId: string, expenses: readonly ExpenseRecord[], asOf: Date): Promise<Map<string, PeriodReceiptRecord[]>> {
  const byExpense = new Map<string, PeriodReceiptRecord[]>();
  for (let i = 0; i < expenses.length; i += RECEIPT_BATCH) {
    const batch = expenses.slice(i, i + RECEIPT_BATCH).map((e) => e.id);
    for (const r of await store.expenseReceipts.listReadyByExpenseIds(organizationId, batch)) {
      if (r.createdAt.getTime() > asOf.getTime()) continue;
      byExpense.set(r.expenseId, [...(byExpense.get(r.expenseId) ?? []), r]);
    }
  }
  for (const list of byExpense.values()) list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return byExpense;
}

/** Every name the report writes; for the receipts zip (`all` false) only the vendors its index names. */
async function namesOf(store: LedgerStore, organizationId: string, expenses: readonly ExpenseRecord[], payments: readonly PaymentRecord[], lang: Lang, all: boolean) {
  const customers = new Set<string>();
  const projects = new Set<string>();
  const vendors = new Set<string>();
  const users = new Set<string>();
  const categoryIds = new Set<string>();
  const add = (set: Set<string>, id: string | null) => void (id && set.add(id));
  for (const e of expenses) {
    add(vendors, e.vendorId);
    if (!all) continue;
    add(customers, e.customerId);
    add(projects, e.projectId);
    add(users, e.createdByUserId);
    add(categoryIds, e.categoryId);
  }
  for (const p of payments) {
    add(customers, p.customerId);
    add(projects, p.projectId);
    add(users, p.createdByUserId);
  }
  const [batch, categories] = await Promise.all([
    store.periodPack.names(organizationId, { customers, projects, vendors, users }),
    categoryIds.size ? store.expenseCategories.list(organizationId, { includeArchived: true }) : Promise.resolve([]),
  ]);
  return { ...batch, categories: new Map(displayCategoryNames(categories, lang).map((c) => [c.id, c.name] as const)) };
}

/**
 * MUT-1810: the range's supplier credits on expenses (spend-credits.ts's one source), named like the expense rows. A
 * name the period's expenses did not bring is read here (a credit may sit on an expense from an earlier period).
 */
async function creditLinesOf(store: LedgerStore, organizationId: string, range: PeriodRange, lang: Lang, names: Awaited<ReturnType<typeof namesOf>>): Promise<SupplierCreditLine[]> {
  const credits = await spendCreditsBetween(store, organizationId, range.from, range.to);
  if (credits.length === 0) return [];
  const missing = (ids: Iterable<string | null>, known: ReadonlyMap<string, string>) => new Set([...ids].filter((id): id is string => id !== null && !known.has(id)));
  const [batch, categories] = await Promise.all([
    store.periodPack.names(organizationId, { customers: missing(credits.map((c) => c.customerId), names.customers), projects: missing(credits.map((c) => c.projectId), names.projects), vendors: missing(credits.map((c) => c.vendorId), names.vendors), users: new Set() }),
    missing(credits.map((c) => c.categoryId), names.categories).size ? store.expenseCategories.list(organizationId, { includeArchived: true }) : Promise.resolve([]),
  ]);
  const categoryNames = new Map(displayCategoryNames(categories, lang).map((c) => [c.id, c.name] as const));
  const name = (id: string | null, ...maps: ReadonlyArray<ReadonlyMap<string, string>>) => (id === null ? null : (maps.map((m) => m.get(id)).find((v) => v !== undefined) ?? null));
  return credits.map((credit, i) => ({
    ref: refOf('C', i),
    credit,
    vendor: name(credit.vendorId, names.vendors, batch.vendors) ?? credit.vendor,
    category: name(credit.categoryId, names.categories, categoryNames),
    client: name(credit.customerId, names.customers, batch.customers),
    project: name(credit.projectId, names.projects, batch.projects),
  }));
}
