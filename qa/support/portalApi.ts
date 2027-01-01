import { waitingBody } from './waitingStub';
import { storeZip } from './storeZip';
import fs from 'node:fs';
import { BooksCheckStub, type BooksCheckSeed } from './booksCheckStub';
import { IdentityStub, type StubIdentity } from './identityStub';
import { ChequesStub, type ChequesSeed } from './chequesStub';
import type { RequestsStub } from './requestsStub';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shouldAsk, type ConsentRuleEntry } from '../../server/src/consent/rules';
import type { Page, Request, Route } from '@playwright/test';
import type { BusinessBill, Verdict } from '../../src/hosted/api/client';
import { QA_TERMS_VERSION, QA_USER_ID, customer, meBody, openSignedInPortal, type StubProfile } from './portal';
import { FakeBills, type StubBill } from './billsApi';
import { paymentsClosedAsReleased } from './releaseSwitches';
import { entriesFromLedger, fullIncome, type IncomeEntrySeed } from './incomeListApi';

// ADR-811: the stubs answer the payments switch as the release will, unless a flow names it.
const PAYMENTS_CLOSED = paymentsClosedAsReleased();

/**
 * A small in-memory hosted API for portal specs (shapes from src/hosted/api/schema.d.ts).
 * It answers through openSignedInPortal's `handle`, so the defaults there (Malafat
 * suggestions, empty lists) still apply to anything it does not know. Every /v1 call
 * is logged, writes included, so a spec asserts the body the portal sent; `once()`
 * queues a one-shot answer (an error, an aborted connection) for the next match.
 */

export const STAMP = '2026-10-01T09:00:00.000Z';
/** The signed-in user meBody publishes (qa/support/portal.ts). */

const STUB_USER_ID = '99999999-9999-4999-8999-999999999999';
/** The receipt and document bucket, the origin the portal's CSP allows for uploads (server/src/app.ts). */
export const STORAGE = 'https://storage.googleapis.com/qa-bucket';

/** MUT-1115: the catalog's usage ask, the one entry the stub asks about. */
const consentCatalog = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../server/src/consent/catalog.json'), 'utf8')) as { consents: (ConsentRuleEntry & { id: string })[] };
const USAGE_CONSENT_ENTRY = consentCatalog.consents.find((c) => c.id === 'usage_analytics')!;
const RECEIPT_AI_AGREEMENT = consentCatalog.consents.find((c) => c.id === 'receipt_ai')!;

/** A UUID the portal's URL parsers accept; `kind` keeps families apart (customers use customer() from portal.ts). */
/** MUT-1909: the signed-in person's own id in seeded logs and notes. */
export const STUB_SELF_ID = 'a0000000-0000-4000-8000-000000000001';
export const uid = (kind: number, n: number) => `${kind.toString(16)}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;

/** Today's calendar date in the stub profiles' zone, as the portal computes it (format/dates.ts todayInZone). */
export const todayInJerusalem = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** The date a date field shows and edits (MUT-1807): dd/MM/yyyy in every language; its value on the wire stays YYYY-MM-DD. */
export const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** A calendar date `days` after `iso` (negative goes back). */
export const daysAfter = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** MUT-392: how far ahead the server takes an Owed or expense date (agreements/compose.ts DAYS_IN_FUTURE_LIMIT). */
export const DAYS_IN_FUTURE_LIMIT = 3660;

/** MUT-392: the latest Owed or expense date the server takes, today + DAYS_IN_FUTURE_LIMIT. */
export const ceilingOf = (iso: string) => daysAfter(iso, DAYS_IN_FUTURE_LIMIT);

type Json = Record<string, unknown>;

/** MUT-303: a vendor's remembered VAT, as the API sends it. */
type VendorVatStub = { treatment: string; rateBasisPoints: number };

/** MUT-254: the stub's minimal exact vendor key (case and spacing only). */
const vendorKey = (name: string | null | undefined): string | undefined => name?.trim().toLowerCase().replace(/\s+/g, ' ') || undefined;
type Currency = 'ILS' | 'USD' | 'EUR' | 'JOD';

/** MUT-1322, MUT-2763: tax withheld as a request names it, and as the server keeps it on the payment (a percent half up). */
type StubWithholding = { percent: string } | { amount: string };
function withheldOf(amount: string, withholding?: StubWithholding): { withheld: string; withholdingPercent: string | null } {
  if (!withholding) return { withheld: '0.00', withholdingPercent: null };
  if ('amount' in withholding) return { withheld: withholding.amount, withholdingPercent: null };
  return { withheld: toDecimal(Math.floor((toMinor(amount) * Math.round(Number(withholding.percent) * 100) + 5_000) / 10_000)), withholdingPercent: withholding.percent };
}

/** MUT-665: a live statement link as the fake keeps it. */
export interface StubStatementLink {
  id: string;
  customerId: string;
  currency: string;
  language: string;
  createdAt: string;
  openCount: number;
  revokedAt: string | null;
}

export interface TypeSuggestionStub {
  docType: 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT' | 'RECEIPT' | 'PAYMENT_REQUEST' | 'QUOTE' | 'DELIVERY_NOTE';
  /** MUT-2171: a DELIVERY_NOTE suggestion carries the client's last note's lines (the server's `prefill`). */
  prefill?: { fromDocumentId: string; pricesShown: boolean; lines: { description: string; kind: 'GOODS' | 'SERVICE'; quantity: string; unit: string | null; unitPrice: string | null }[] } | null;
  source: 'PREFERENCE' | 'LAST_TO_CLIENT' | 'LAST_BY_BUSINESS' | 'PROFILE_PREFERENCE' | 'DEFAULT';
}

export interface Logged {
  method: string;
  path: string;
  query: URLSearchParams;
  body: Json | null;
  headers: Record<string, string>;
  /** MUT-646: a file sent as it is (the logo). */
  raw: Buffer | null;
}

export type OnceAnswer = { status: number; body?: unknown } | 'abort';

/** Two-decimal currencies only (ILS/USD/EUR), which is all these fixtures use. */
const toMinor = (decimal: string) => Math.round(Number(decimal) * 100);
const toDecimal = (minor: number) => (minor / 100).toFixed(2);
/** MUT-1975: a calendar date `days` later. */
const addDaysIso = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** MUT-1975: a quote's status as the list's `quoteState` names it. */
const QUOTE_STATE_OF: Record<string, string> = { OPEN: 'open', PARTLY_CONVERTED: 'partly', CONVERTED: 'converted', EXPIRED: 'expired', CANCELLED: 'cancelled' };
/** What the live statement route answers: amounts grouped as the PDF prints them, dates as day/month/year. */
const shown = (minor: number) => (minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayMonthYear = (iso: string) => iso.split('-').reverse().join('/');

export function project(n: number, customerId: string | null, name: string, currency: Currency = 'ILS', more: { startOn?: string | null; endOn?: string | null; status?: 'ACTIVE' | 'ARCHIVED' } = {}) {
  return {
    id: uid(0xa, n),
    customerId: customerId as string | null,
    name,
    currency,
    vatTreatment: 'STANDARD_RATED',
    status: more.status ?? 'ACTIVE',
    archivedAt: more.status === 'ARCHIVED' ? STAMP : (null as string | null),
    /** MUT-1456 (projects_v2). */
    startOn: more.startOn ?? (null as string | null),
    endOn: more.endOn ?? (null as string | null),
    notes: null as string | null,
    externalReference: null,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

/** MUT-85: POST /v1/receivables/settle's body. */
type SettleBatchBody = { customerId: string; currency: string; allocations: { receivableId: string; amount: string }[]; paidAt: string; method: 'CASH' | 'BANK'; issue?: boolean };

export function receivable(
  n: number,
  r: { customerId: string; projectId?: string | null; gross: string; paid?: string; currency?: Currency; status?: string; origin?: string; dueDate?: string; postingDate?: string; title?: string | null; capturedBy?: string; bouncedChequeId?: string },
) {
  const paid = r.paid ?? '0.00';
  return {
    id: uid(0xb, n),
    customerId: r.customerId,
    projectId: r.projectId ?? null,
    agreementId: null,
    origin: r.origin ?? 'ADJUSTMENT',
    originId: null,
    currency: r.currency ?? 'ILS',
    net: r.gross,
    vat: '0.00',
    gross: r.gross,
    paid,
    credited: '0.00',
    outstanding: toDecimal(toMinor(r.gross) - toMinor(paid)),
    vatTreatment: null,
    vatRateBasisPoints: 0,
    dueDate: r.dueDate ?? '2026-11-15',
    postingDate: r.postingDate ?? '2026-10-01',
    postedAt: STAMP,
    status: r.status ?? 'DUE',
    title: r.title ?? null,
    // MUT-373: only who captured an Owed entry may re-date it; the signed-in QA user, unless a spec says a partner did.
    capturedByUserId: (r.origin ?? 'ADJUSTMENT') === 'ADJUSTMENT' ? (r.capturedBy ?? QA_USER_ID) : null,
    // MUT-1825: the bounced cheque an Owed was raised for.
    bouncedChequeId: r.bouncedChequeId ?? null,
    // MUT-1662: the unpaid rest the person will not collect.
    writtenOff: null as { amount: string; date: string | null; reason: string | null } | null,
    version: 1,
  };
}
export type StubReceivable = ReturnType<typeof receivable>;

export function allocation(n: number, a: { receivableId: string; projectId: string; amount: string; left: string }) {
  return {
    id: uid(0xd, n),
    receivableId: a.receivableId,
    projectId: a.projectId,
    origin: 'INSTALLMENT',
    amount: a.amount,
    receivableOutstanding: a.left,
    receivableStatus: a.left === '0.00' ? 'PAID' : 'PARTIALLY_PAID',
    createdAt: STAMP,
  };
}

export function payment(
  n: number,
  p: {
    customerId: string | null;
    amount: string;
    currency?: Currency;
    receivedOn?: string;
    method?: 'CASH' | 'BANK';
    status?: 'POSTED' | 'REVERSED';
    allocations?: ReturnType<typeof allocation>[];
    number?: string;
    /** MUT-224: captured by the signed-in user (what the server says for their own Received or settle). */
    mine?: boolean;
    /** MUT-1830: a REVERSED payment whose cheque bounced; the statement then carries its CHEQUE_BOUNCED reversal line. */
    bouncedCheque?: { number: string; bankCode: string; bankName?: string | null };
  },
) {
  const allocations = p.allocations ?? [];
  const allocated = allocations.reduce((sum, a) => sum + toMinor(a.amount), 0);
  return {
    id: uid(0xc, n),
    number: p.number ?? `PAY-${String(n).padStart(4, '0')}`,
    customerId: p.customerId,
    projectId: null,
    origin: 'capture',
    captureSource: 'app',
    capturedBy: p.mine ? { userId: STUB_USER_ID, displayName: 'Nour Haddad' } : null,
    currency: p.currency ?? 'ILS',
    amount: p.amount,
    allocated: toDecimal(allocated),
    unallocated: toDecimal(toMinor(p.amount) - allocated),
    allocationState: allocated === 0 ? 'unallocated' : allocated < toMinor(p.amount) ? 'partial' : 'allocated',
    receivedOn: p.receivedOn ?? '2026-10-05',
    method: p.method ?? 'BANK',
    reference: null,
    notes: null,
    status: p.status ?? 'POSTED',
    reversedAt: p.status === 'REVERSED' ? STAMP : null,
    reversalReason: null as string | null,
    bouncedCheque: p.bouncedCheque ?? null,
    replacesPaymentId: null,
    replacedByPaymentId: null,
    allocations,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}
export type StubPayment = ReturnType<typeof payment>;

export function attachment(n: number, a: { filename: string; kind?: 'INVOICE' | 'RECEIPT' | 'OTHER'; customerId?: string | null; invoiceNumber?: string | null; ready?: boolean; mimeType?: string; sizeBytes?: number; scanStatus?: 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED' }) {
  return {
    id: uid(0xe, n),
    kind: a.kind ?? 'INVOICE',
    filename: a.filename,
    mimeType: a.mimeType ?? 'application/pdf',
    sizeBytes: a.sizeBytes ?? 48_000,
    status: a.ready === false ? 'PENDING_UPLOAD' : 'READY',
    customerId: a.customerId ?? null,
    projectId: null,
    paymentId: null,
    invoiceNumber: a.invoiceNumber ?? null,
    invoiceDate: null,
    uploadedByKeyId: null,
    createdAt: STAMP,
    completedAt: a.ready === false ? null : STAMP,
    // MUT-56: absent = the fixtures from before the scan, which the portal treats as downloadable.
    ...(a.scanStatus ? { scanStatus: a.scanStatus } : {}),
  };
}

/**
 * A category as GET /v1/expense-categories answers it. MUT-464: a seeded one (`seeded` given) is named in the request's
 * Accept-Language, else the account's, as the server does; a typed one keeps `name` in both.
 */
export function category(n: number, name: string, seeded?: { presetKey: string; ar: string; he?: string; group?: CategoryGroupSeed }) {
  const group = seeded?.group ?? CATEGORY_GROUPS.other;
  return { id: uid(0xf, n), name, presetKey: seeded?.presetKey ?? null, color: null, archived: false, group: { key: group.key, order: group.order, name: group.name }, icon: group.icon, otherNames: [] as string[], version: 1, createdAt: STAMP, updatedAt: STAMP, ...(seeded ? { nameAr: seeded.ar, nameHe: seeded.he ?? seeded.ar } : {}) };
}

/** MUT-2138: a category group as the API answers it (`group`, and its header `icon`); `Other` is the default. */
export interface CategoryGroupSeed {
  key: string;
  order: number;
  name: string;
  icon: string;
}
export const CATEGORY_GROUPS: Record<'workplace' | 'workers' | 'animals' | 'other', CategoryGroupSeed> = {
  workplace: { key: 'workplace', order: 1, name: 'Workplace', icon: 'workplace' },
  workers: { key: 'workers', order: 2, name: 'Workers', icon: 'employees' },
  animals: { key: 'animals', order: 9, name: 'Animals', icon: 'animals' },
  other: { key: 'other', order: 99, name: 'Other', icon: 'tag' },
};

interface StubReceipt {
  id: string;
  expenseId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: 'PENDING_UPLOAD' | 'READY';
  /** MUT-56: the malware scan; absent = not scanned (the portal offers Download). */
  scanStatus?: 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED';
  uploadedByUserId: string;
  createdAt: string;
  completedAt: string | null;
}

/**
 * MUT-260: a receipt in the receipts library (MUT-255's /v1/receipts), as GET /v1/receipts/{id} returns it. The list
 * adds `expense`, computed from the FakeApi's expenses the way the server joins it.
 */
export interface StubLibraryReceipt {
  id: string;
  expenseId: string | null;
  filename: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  status: 'PENDING_UPLOAD' | 'READY';
  filingStatus: 'TO_REVIEW' | 'FILED';
  receivedOn: string;
  suggested: Json | null;
  approved: Json | null;
  approvedAt: string | null;
  version: number;
  uploadedByUserId: string | null;
  createdAt: string;
  completedAt: string | null;
  /** MUT-503: the profile it is on; absent = every profile sees it (the fixtures before moves existed). */
  profileId?: string;
  /** MUT-309: the bill it was filed on (B308-13). */
  billId?: string | null;
  /** MUT-2029/2070: a business profile's scan read as a supplier bill or tax invoice with no proof of payment. */
  suggest?: 'BILL' | null;
  /** MUT-1073: how it arrived; absent = upload. */
  source?: 'upload' | 'email';
  /** MUT-1332: the server made its thumbnail (served as a real 1×1 image at its own URL). */
  hasThumbnail?: boolean;
  /** MUT-1647: the AI fallback was not asked because the payer's reads ran out (the review's quiet limit line). */
  aiSkipped?: 'limit' | null;
}

export function libraryReceipt(n: number, r: Partial<StubLibraryReceipt> = {}): StubLibraryReceipt {
  return {
    id: uid(0xb, n),
    expenseId: null,
    filename: `receipt-${n}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: 2048,
    status: 'READY',
    filingStatus: 'TO_REVIEW',
    receivedOn: '2026-10-24',
    suggested: null,
    approved: null,
    approvedAt: null,
    version: 1,
    uploadedByUserId: STUB_USER_ID,
    createdAt: STAMP,
    completedAt: STAMP,
    ...r,
  };
}

/** A8: real 1×1 images, so an <img> of a signed receipt URL actually decodes in the browser. */
/** MUT-1615: the letterhead preview answers a real one-page PDF (pdf.js draws it). */
const LETTERHEAD_PDF = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/invoicing/letterhead-sample.pdf'));
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG_1PX = Buffer.from('/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaADAAQAAAABAAAAAQAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAAQABAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A+mKKKK/Kz/QA/9k=', 'base64');

export function expense(n: number, e: { amount: string; currency?: Currency; title?: string | null; vendor?: string | null; categoryId?: string | null; customerId?: string | null; projectId?: string | null; occurredOn?: string; notes?: string | null; madeIn?: 'MALAFAT' | 'MTB3A' }) {
  return {
    id: uid(0x9, n),
    occurredOn: e.occurredOn ?? '2026-10-03',
    amount: e.amount,
    currency: e.currency ?? 'ILS',
    title: e.title ?? null,
    vendor: e.vendor ?? null,
    vendorId: null as string | null,
    categoryId: e.categoryId ?? null,
    customerId: e.customerId ?? null,
    projectId: e.projectId ?? null,
    notes: e.notes ?? null,
    createdByUserId: '99999999-9999-4999-8999-999999999999',
    madeIn: e.madeIn ?? ('MTB3A' as 'MALAFAT' | 'MTB3A'),
    vat: null as StubExpenseVat | null,
    allocationNumber: null as string | null,
    allocationNumberMissing: false,
    /** MUT-574 (ADR-629): the last Tax Authority check, kept by POST /v1/expenses/{id}/allocation-check. */
    allocationCheck: null as { status: 'checked' | 'mismatch' | 'couldnt_check'; reason: string | null; fields: string[]; checkedAt: string } | null,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    receipts: [] as StubReceipt[],
    /** MUT-589: the profile it is on; absent = every profile sees it (the fixtures before moves existed). */
    profileId: undefined as string | undefined,
  };
}

/**
 * MUT-557: the server's flag (ADR-246) for the stub: an ILS expense with VAT whose net is at or above the threshold on
 * its date (₪10,000 from 2026-01-01, ₪5,000 from 2026-06-01) and no number. The stub's profiles are firms.
 */
export function stampAllocationNumber(e: StubExpense): void {
  if (typeof e.allocationNumber === 'string') e.allocationNumber = e.allocationNumber.replace(/[\s-]/g, '') || null;
  const net = e.vat && Number(e.vat.vat) > 0 ? Number(e.vat.net) : 0;
  const threshold = e.occurredOn >= '2026-06-01' ? 5000 : e.occurredOn >= '2026-01-01' ? 10000 : Infinity;
  e.allocationNumberMissing = e.currency === 'ILS' && net >= threshold && !e.allocationNumber;
}
export type StubExpense = ReturnType<typeof expense>;

/** MUT-574: the one invoice the fake Tax Authority knows (amounts in agorot). */
const ALLOCATION_FIXTURE = { allocationNumber: '245024664', supplierTaxId: '516123452', supplierName: 'Acme Digital Ltd.', invoiceDate: '2026-09-02', amountMinor: '708000', netMinor: '600000', vatMinor: '108000' };
interface AllocationCheckBody {
  allocationNumber?: string;
  expected?: { supplierTaxId?: string; occurredOn?: string; currency?: string; amountMinor?: string; netMinor?: string; vatMinor?: string };
}

/** MUT-302: an expense's VAT as the server answers it. */
export interface StubExpenseVat { treatment: string; rateBasisPoints: number; net: string; vat: string; gross: string }

/** MUT-302: the server's split (computeVat, VAT_INCLUSIVE, half-up) of a gross, so the stub answers what the API would. */
export function splitExpenseVat(amount: string, currency: Currency, input: { treatment: string; rateBasisPoints: number } | null): StubExpenseVat | null {
  if (!input) return null;
  // In the currency's own digits, as the server parses it (review: "100" in ILS is 10000 minor units, not 100).
  const exponent = currency === 'JOD' ? 3 : 2;
  const [whole = '0', fraction = ''] = amount.split('.');
  const gross = BigInt(whole + fraction.padEnd(exponent, '0'));
  const rate = input.treatment === 'STANDARD_RATED' ? input.rateBasisPoints : 0;
  const divisor = 10000n + BigInt(rate);
  const net = rate ? (gross * 10000n + divisor / 2n) / divisor : gross;
  const text = (minor: bigint) => {
    if (!exponent) return minor.toString();
    const digits = minor.toString().padStart(exponent + 1, '0');
    return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
  };
  return { treatment: input.treatment, rateBasisPoints: rate, net: text(net), vat: text(gross - net), gross: text(gross) };
}

export function conversion(n: number, c: { amount: string; currency: Currency; toAmount: string; toCurrency: Currency; occurredOn?: string; notes?: string | null }) {
  return {
    id: uid(0x8, n),
    occurredOn: c.occurredOn ?? '2026-10-04',
    amount: c.amount,
    currency: c.currency,
    toAmount: c.toAmount,
    toCurrency: c.toCurrency,
    notes: c.notes ?? null,
    createdByUserId: '99999999-9999-4999-8999-999999999999',
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}
export type StubConversion = ReturnType<typeof conversion>;

/** An expense group (MUT-267/268); `windowEnd` follows the API: the end, or a year after the start when open. */
export function expenseGroup(n: number, g: { name: string; startOn: string; endOn?: string | null; notes?: string | null }) {
  const endOn = g.endOn ?? null;
  return {
    id: uid(0xb, n),
    name: g.name,
    startOn: g.startOn,
    endOn,
    windowEnd: endOn ?? addDays(g.startOn, 365),
    notes: g.notes ?? null,
    createdByUserId: STUB_USER_ID,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}
export type StubGroup = ReturnType<typeof expenseGroup>;
type Mark = 'excluded' | 'included';

const addDays = (day: string, days: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const exponent = (currency: string) => (currency === 'JOD' ? 3 : 2);
const minorOf = (amount: string, currency: string) => Math.round(Number(amount) * 10 ** exponent(currency));
const decimalOf = (minor: number, currency: string) => (minor / 10 ** exponent(currency)).toFixed(exponent(currency));

/** Today's reference rates against ILS, the stub profiles' default currency (MUT-228 shape). */
export const FX_RATES_ILS = {
  base: 'ILS',
  rateDate: '2026-10-17',
  fetchedAt: '2026-10-18T06:00:00.000Z',
  source: 'live',
  rates: [
    { currency: 'ILS', rate: 1, derived: false },
    { currency: 'USD', rate: 0.27, derived: false },
    { currency: 'EUR', rate: 0.25, derived: false },
    { currency: 'JOD', rate: 0.191428, derived: true },
  ],
};

/** A per-currency block of the organization summary (OverviewPage, ClientsPage). */
export function currencyBlock(
  currency: Currency,
  b: { outstanding: string; overdue: string; proposed?: string; customers: { customerId: string; outstanding: string; overdue: string; lastPaymentOn?: string | null; status: string; daysOverdue?: number | null }[] },
) {
  return {
    currency,
    outstanding: b.outstanding,
    overdue: b.overdue,
    dueToday: '0.00',
    notYetDue: '0.00',
    unallocated: '0.00',
    proposed: b.proposed ?? '0.00',
    counts: { customers: b.customers.length, overdueCustomers: 0, unallocatedPayments: 0, openProposals: 0 },
    customers: b.customers.map((c) => ({
      customerId: c.customerId,
      outstanding: c.outstanding,
      overdue: c.overdue,
      dueToday: '0.00',
      notYetDue: '0.00',
      unallocated: '0.00',
      lastPaymentOn: c.lastPaymentOn ?? null,
      // MUT-657: home's Clients overdue says how late, as the server's row does
      daysOverdue: c.daysOverdue ?? null,
      oldestOverdueDueDate: null,
      status: c.status,
      proposals: [],
    })),
  };
}

/** One client's summary (ClientDetailPage): one currency block with its matters. */
export function customerSummary(
  customerId: string,
  s: { currency: Currency; outstanding: string; overdue: string; lastPaymentOn?: string | null; status: string; matters: { projectId: string; agreed: string; posted: string; paid: string; outstanding: string; status: string }[] },
) {
  return {
    customerId,
    asOf: '2026-10-15',
    lastPaymentOn: s.lastPaymentOn ?? null,
    currencies: [
      {
        currency: s.currency,
        outstanding: s.outstanding,
        overdue: s.overdue,
        dueToday: '0.00',
        notYetDue: '0.00',
        unallocated: '0.00',
        status: s.status,
        projects: s.matters.map((m) => ({
          projectId: m.projectId,
          currency: s.currency,
          kind: 'FIXED',
          agreed: m.agreed,
          monthly: null,
          posted: m.posted,
          paid: m.paid,
          credited: '0.00',
          outstanding: m.outstanding,
          overdue: '0.00',
          dueToday: '0.00',
          notYetDue: '0.00',
          pending: { count: 0, amount: '0.00' },
          status: m.status,
          proposal: null,
          contingency: null,
        })),
      },
    ],
  };
}


interface ProfileState {
  stub: StubProfile;
  defaultCurrency: Currency;
  version: number;
}

/** MUT-783: a client's VAT period as GET /v1/profiles/{id}/vat-periods/current answers it. */
export interface StubVatPeriod {
  periodKey: string;
  kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY';
  year: number;
  firstMonth: number;
  lastMonth: number;
  startDate: string;
  endDate: string;
  due: string | null;
  state: 'OPEN' | 'CLIENT_DONE' | 'CONFIRMED' | 'MORE_NEEDED';
  note: string | null;
  announcedAt: string;
  doneAt: string | null;
}

export interface FakeApiSeed {
  profiles: StubProfile[];
  /**
   * MUT-2124/2134: the person's default profile. Left out, an account with two or more profiles answers with its first one, so the
   * first-entry question (WhereLoggingStartsDialog) stays out of every other flow; pass `null` to see that question.
   */
  defaultProfileId?: string | null;
  /**
   * MUT-1099: the `/owner-invite` page. `check` answers POST /v1/owner-invites/check (absent: 404 INVITE_NOT_FOUND);
   * `joins` is the shared profile an accept or a signup adds to /v1/me; `refuse` makes the accept answer that error.
   */
  ownerInvite?: { check?: Record<string, unknown>; joins?: StubProfile; refuse?: { status: number; code: string; details?: Record<string, unknown> } };
  /** MUT-2378: /v1/me `marketingEmailAsk` says the sign-up's marketing ask is due, until any step of it is posted. */
  marketingEmailAsk?: boolean;
  /** MUT-834: /v1/me `handoverOffers` (the receiver's Take over card). */
  handoverOffers?: Array<{ inviteId: string; profileId: string; profileName: string; fromName: string | null; fromEmail: string | null; expiresAt: string }>;
  /** BAR-69: TEAM businesses the person is on without an MTB3A role (`/v1/me` `teamNoAccess`). */
  teamNoAccess?: Array<{ id: string; name: string | null }>;
  /** MUT-309: the firm's vendor bills (qa/support/billsApi.ts); none when absent, and every bills route still answers. */
  bills?: StubBill[];
  /** MUT-2178 (LINKED_PAPERS): a bill's `linked[]` by bill id, answered on its read; the list is the caller's, so its own paper routes can change it. */
  billLinked?: Record<string, Array<Record<string, unknown>>>;
  /** MUT-1472: the profile's cards and bank accounts (last 4 digits only); none when absent. */
  paymentAccounts?: StubPaymentAccount[];
  /** MUT-1578 (BUSINESS_DETAILS on, ADR-488): `/v1/me` names `business_details`; payment accounts carry the transfer fields and the print mark. */
  businessDetails?: boolean;
  /** MUT-1415 (CHEQUES on): `/v1/me` names `cheques`; the cheque routes answer (qa/support/chequesStub.ts) with these rows and readings. */
  cheques?: ChequesSeed;
  /** MUT-1662: WRITE_OFF is off (`/v1/me` features leaves out `write_off`). Default on, as the server. */
  writeOffOff?: boolean;
  /** MUT-2002: the accountant-request routes a client answers (qa/support/requestsStub.ts); pair with `extraFeatures: ['accountant_requests']`. */
  requests?: RequestsStub;
  /** MUT-2084 (BUSINESS_HOME on): `/v1/me` names `business_home` and sends `notificationsUnread`; the bell's list and read mark answer with these rows (read: false until opened). */
  notifications?: StubNotification[];
  /**
   * MUT-2145 (BUSINESS_HOME on): `/v1/me` names `business_home`; GET /v1/profiles/{id}/home answers these sections (each its own
   * status: a name in `errorIn` makes that section `error` with no items). Dates only, never an amount.
   */
  home?: StubHome;
  /** Further `/v1/me` features this world names (`accountant_threads`, ...), for a flag a spec needs and no seed field covers. */
  extraFeatures?: string[];
  /** MUT-1615: the second document look is on (`/v1/me` features names `document_look`; the letterhead preview PDF and the signature and stamp images answer). */
  documentLook?: boolean;
  /**
   * MUT-2107 (pair with `documentLook` and `extraFeatures: ['page_layout']`): Page and font. `customised` starts the business with a
   * saved layout (a summary row); `conflictOnSave` answers the next PUT of a page layout 409 VERSION_MISMATCH once. The preview
   * answers `X-Page-Count`: 2 while the draft's line spacing is 1.9 or more, else 1.
   */
  pageLayout?: { customised?: boolean; conflictOnSave?: boolean };
  /** MUT-995: the account's payroll feature, so an owned business profile has its Employees section (no employee routes). */
  payroll?: boolean;
  /** MUT-1580: GET /v1/issuing/due-suggestion answers this (days after the document date and its source); none when absent. */
  dueSuggestion?: { days: number | null; source: 'CUSTOMER' | 'PROFILE' | 'TERMS' | 'NONE' };
  /** MUT-2141 (ISSUE_FIRST, pair with `extraFeatures: ['issue_first']`): GET /v1/issuing/type-suggestion answers `byCustomer[customerId]`, else `business`. Absent: the pack default. */
  typeSuggestion?: { business?: TypeSuggestionStub; byCustomer?: Record<string, TypeSuggestionStub> };
  /** MUT-2171 (DELIVERY_NOTES, epic MUT-2133): the Document types switch of the delivery note: where the issue form offers it, and who set it. The rules, GET and PATCH /v1/issuing/settings answer it. Absent: the feature is off. */
  documentTypes?: { offer: 'CHIP' | 'MORE' | 'HIDDEN'; source?: 'INFERRED' | 'PERSON' };
  /** MUT-783 (MUT-782): the owner's VAT period on home, which turns the feature on. Absent: every vat-periods call answers 404, as with VAT_PERIOD_REMINDERS off. */
  vatPeriod?: StubVatPeriod;
  /**
   * MUT-604 (MUT-601): reminders on for the open Business profile: the rhythm (null = unset, the ask is due), the previous
   * period as period-status sends it, whether an accountant is on MTB3A, and the person's reminder switches.
   */
  reminders?: { rhythm: { kind: string; recordsDueDay: number; setBy: string } | null; previous?: Record<string, unknown>; accountant?: 'none' | 'pending' | 'active'; phones?: number; tipsLevel?: 'more' | 'normal' | 'fewer' | 'off' };
  /** How many customer(i) clients (Client 1, Client 2, …). */
  clients?: number;
  /** MUT-9: names for the first clients, in order, in place of "Client 1", "Client 2" (an Arabic name, a comma, a quote). */
  clientNames?: string[];
  /** MUT-1899: the clients' tax IDs by index (null = none, the default); `noTaxId` follows. */
  clientTaxIds?: (string | null)[];
  /** MUT-661: every seeded client already has this documents preference (none: the ask-once question is asked). */
  clientPreference?: string;
  /** MUT-1957: Owed entries (ids) that have an open transaction invoice: transaction invoice first then issues the tax invoice/receipt that names it. */
  openRequests?: string[];
  projects?: ReturnType<typeof project>[];
  receivables?: StubReceivable[];
  payments?: StubPayment[];
  /** MUT-2560: what GET /v1/payments/lookalikes answers for an amount: the recorded payments that may be the same money. */
  lookalikes?: Json[];
  attachments?: ReturnType<typeof attachment>[];
  categories?: ReturnType<typeof category>[];
  /** MUT-2139: GET /v1/expense-categories/offers answers this (the templates' add / restore / off); review and apply act on it. 404 without a seed. */
  categoryOffers?: { groups: unknown[]; templates: Array<{ key: string; name: string; add: Array<{ presetKey: string; name: string; group: { key: string; order: number; name: string }; categoryId: string | null }>; restore: unknown[]; off: unknown[] }>; reviewedAt?: string | null };
  expenses?: StubExpense[];
  /** MUT-589: what GET /v1/expenses/{id}/move-preview lists (and the move answers); [] when absent. */
  expenseMoveChanges?: Array<{ field: string; from: string | null; to: string | null }>;
  conversions?: StubConversion[];
  /** Expense groups (MUT-268) and their keep / leave-out marks, keyed `groupId:expenseId`. */
  groups?: StubGroup[];
  marks?: Record<string, Mark>;
  /** The profiles' today (YYYY-MM-DD) for group series; specs fix the browser clock to the same day. */
  today?: string;
  /** GET /v1/fx-rates: these rates (default FX_RATES_ILS), or 503 when 'unavailable'. */
  fxRates?: Json | 'unavailable';
  summary?: ReturnType<typeof currencyBlock>[];
  customerSummaries?: ReturnType<typeof customerSummary>[];
  /** MUT-642: GET /v1/business-lookup answers these by number; any other complete number is NOT_IN_REGISTRY. */
  registry?: { taxId: string; kind: 'company' | 'nonprofit'; name: string; nameEn: string | null; status: string; active: boolean; address: string | null }[];
  /** Expenses a type change would leave uncategorized (GET …/type-change). */
  uncategorizedOnTypeChange?: number;
  signedIn?: boolean;
  /** The setup link `/setup#<token>` carries (MUT-236); `valid` turns `used` once redeemed, as on the server. */
  setupLink?: StubSetupLink;
  /** MUT-2319: the public doors GET /v1/self-service answers (a spec that opens /sign-in or /signup signed out). Absent: not asked. */
  doors?: Record<string, boolean>;
  /** The account's password (MUT-237): POST /v1/me/password checks it against this. */
  currentPassword?: string;
  /** MUT-324: false makes the portal show the Updated-terms step until the spec agrees. Defaults to true. */
  termsAccepted?: boolean;
  /** MUT-361: /v1/me `billingStanding`, the lapse gate's verdict on the person; absent = null (the gate off). */
  billingStanding?: 'open' | 'read-only' | 'locked' | null;
  /** MUT-361: GET /v1/billing's answer (Settings › Billing, and whether a payment would cover a profile). */
  billing?: Json;
  /**
   * MUT-731 (ADR-284): the person is on the free Starter plan (the server's STARTER_PLAN on). GET /v1/billing, /v1/me
   * `plan` and every owned profile's billing follow it; issuing, library scans and New profile refuse at Starter's
   * limits (409 PLAN_LIMIT, as the server does); Continue free and the active business answer. Overrides `billing`.
   */
  starter?: StarterSeed;
  /**
   * MUT-705: the person pays for Solo, Business or Firm (monthly, ILS). GET /v1/billing, /v1/me `plan` and every owned
   * profile's billing follow it; issuing, library scans and New profile refuse at the plan's limits (409 PLAN_LIMIT, as
   * the server does with PAID_HARD_CAPS / PAID_BUSINESS_CAPS on). Overrides `billing` and `starter`.
   */
  paid?: PaidSeed;
  /** MUT-175: each profile's money for GET /v1/summaries/activity; a profile not named reads the shared payments and expenses. */
  reports?: Record<string, StubReportRecords>;
  /**
   * MUT-448: GET /v1/summaries/verdict, canned (build one with verdictBody): `current` answers the parameterless
   * default view, a `from` date answers that period, `*` any other. Absent: every profile with nothing in it (first run).
   */
  verdicts?: Record<string, Verdict | { refuse: 402 | 500 }>;
  /** MUT-333: the account is already closing (signing in during the grace): /v1/me carries it. */
  closure?: { requestedAt: string; deleteAfter: string };
  /**
   * MUT-260: the receipts library, which turns it on (GET /v1/receipts/counts answers). Absent: every /v1/receipts
   * call answers 404, as a server with RECEIPTS_LIBRARY off does, so the Receipts tab stays hidden.
   */
  receipts?: StubLibraryReceipt[];
  /** MUT-1062: the books check, with what a check finds (qa/support/booksCheckStub.ts). */
  booksCheck?: BooksCheckSeed;
  /** MUT-1409 (CLIENT_IDENTITY on): each profile's tax identity as seeded (qa/support/identityStub.ts); {} = on, nothing answered yet. */
  identity?: Record<string, Partial<StubIdentity>>;
  /** MUT-260: vendors already saved on the profile (as earlier expenses would have), with their last category. */
  vendors?: { name: string; categoryId?: string; currency?: string; vat?: VendorVatStub; usual?: { amount: string; currency: string }; registrationNo?: string; phone?: string; email?: string; id?: string }[];
  /**
   * MUT-561: each owned profile's accountants (MUT-559), which turns accountant access on (/v1/me carries `clients`).
   * Absent: the server has ACCOUNTANT_ACCESS off, so /v1/me has no `clients` and every …/accountants call answers 404.
   */
  accountants?: Record<string, StubGrant[]>;
  /** MUT-577: false withholds the person's `accountant_access` feature while the server has accountant access on. */
  accountantAccess?: boolean;
  /** MUT-2781: addresses that had access before: an `earlierAccess: ASK` invite (accountant or co-owner) answers with what they had. */
  former?: Record<string, { role: string; from: string; until: string }>;
  /**
   * MUT-561 slice B: each owned profile's share links (MUT-560), which turns share links on. Absent: SHARE_LINKS off,
   * so every …/share-links call answers 404 and the Sharing page shows Accountants alone.
   */
  shareLinks?: Record<string, StubShareLink[]>;
  /** MUT-561 + MUT-314: period downloads on (the ticket and the stream answer); absent = off, every call 404. */
  periodDownloads?: boolean;
  /** MUT-1173: the Documents zip ticket says `background: true`; the job answers preparing with numbers for `documentsJobPolls` reads (default 2), then ready. */
  documentsBackground?: { polls?: number };
  /** MUT-1323: period status names this latest ended VAT period for the detailed VAT report (PCN874); the ticket mints `vat-detailed` for its months. */
  vatDetailed?: { key: string; from: string; to: string };
  /** MUT-1585: issued documents already on a profile's Documents list (by profile id), newest first, as the server would hold them. */
  issuedDocs?: Record<string, StubIssuedSeed[]>;
  /** MUT-2387: the Owed and Received no document stands for, merged by date into GET /v1/income/amounts. */
  incomeEntries?: Array<{ source: 'owed' | 'received'; id: string; number: string; title: string | null; customerId: string | null; client: string | null; date: string; dueDate: string | null; overdue: boolean; amount: string; left: string; currency: Currency; state: 'TO_COLLECT' | 'PARTLY_COLLECTED' | 'COLLECTED' | 'WRITTEN_OFF'; mark: 'TO_ISSUE' | 'TO_ATTACH' | 'WITHOUT_DOCUMENT' | 'ISSUED_ELSEWHERE'; external?: IncomeEntrySeed['external']; writtenOff?: IncomeEntrySeed['writtenOff'] }>;
  /** MUT-1585: the person's `document_send` feature (Not sent, Delivery, bulk Send) and `document_actions` (the document page). */
  documentFeatures?: { send?: boolean; actions?: boolean };
  /** MUT-1856 (TAX_DETAILS_REQUIRED on; needs `identity`): the setup lists TAX_IDENTITY, with the fields the profile's tax identity still lacks, and issuing is refused until they are filled. */
  taxDetailsRequired?: boolean;
  /** MUT-1855: `/v1/me` names `tax_details_required` (the portal's own switch, apart from the issuing setup's `taxDetailsRequired`). */
  taxDetailsFeature?: boolean;
  /** MUT-1855: the clients' kinds by position (default PERSON, as the fake's customers have no kind). */
  clientKinds?: Array<'BUSINESS' | 'PERSON'>;
  /** MUT-1952: POST /v1/issued-documents answers this refusal (every issue is refused) and nothing is issued. */
  issueRefusal?: { status: number; code: string; details?: Json };
  /** MUT-2829: what GET /v1/issuing/recorded-money answers: without a document, and with one named. "Same payment" and its Undo move the named invoice and `onInvoice`. */
  recordedMoney?: { free: Record<string, Json>; onDocument: Record<string, Json> };
  /**
   * MUT-1964 (ONE_BUSINESS_IDENTITY on; needs `identity` and `invoicing`): /v1/me names `one_business_identity`, the profile carries
   * its address (`addresses`, saved by PATCH /v1/profiles/{id}), and the invoicing setup answers `identity` (name, type, number,
   * address, gaps) with the details step asking only the contacts.
   */
  oneBusinessIdentity?: boolean;
  /** MUT-1964: the profiles' addresses (street and city), by profile id. */
  addresses?: Record<string, { line1: string; city: string }>;
  /** MUT-646: issuing on for every business profile (the invoicing setup answers); off, every issuing call is 404. */
  invoicing?: boolean | 'ready' | 'details' | 'ready-no-contact';
  /**
   * MUT-727 (MALAFAT_FIRM_ISSUING on): every issuing call answers `managedBy: MALAFAT`; `missing` are the required items
   * Malafat still lacks (the setup lists them, a Partner's with a Fix in Malafat link; issuing is refused until
   * `fixInMalafat(item)` is called, as Malafat's save would). `matters` seeds projects with their clients.
   */
  malafatIssuing?: { missing?: Array<'firmName' | 'address' | 'vatId' | 'dealerType' | 'numbering'> };
  /** MUT-1578: the issuer's old free-text bank box (`bankDetails`), which Business details offers to review; null when absent. */
  issuerBankDetails?: string;
  /**
   * MUT-676 (ADR-344): the Get started state. `steps` are the ones that apply, in the server's order; `done` are those
   * finished (the invoicing step is not listed here: it follows the invoicing setup the person actually finishes);
   * `dismissed` is the person's Hide. Absent: the route answers 404, as a server without it does.
   */
  /**
   * MUT-1115 (MUT-1112): the person's `usage_analytics` consent in /v1/me `consents`. Absent: answered no under the
   * current version (no ask, nothing sent), so specs that aren't about the ask never see the drawer. `{}`: never
   * answered, so Home asks. `{ version, choice, source }`: an earlier answer (a phone yes, a v1 decline from the prompt).
   * PUT /v1/me/consents/usage_analytics keeps the answer in memory, so a reload or a second tab reads it.
   */
  usageConsent?: { version?: number; choice?: 'yes' | 'no'; source?: 'prompt' | 'settings' | 'legacy' };
  /**
   * MUT-1011: /v1/me `receiptAi` (a paid person with the flag on). `aiRead` is the suggestion the AI adds to a receipt the
   * moment it is read: PUT /v1/me/receipt-ai with `readFirst` merges it into that receipt, as the server's phase-2 job does.
   * MUT-1253: `agreed` is a yes to the current `receipt_ai` agreement (default: on, since on needs it); without it, turning
   * on answers 409 AI_AGREEMENT_REQUIRED, and PUT /v1/me/consents/receipt_ai records the answer.
   */
  receiptAi?: {
    on?: boolean;
    offer?: boolean;
    agreed?: boolean;
    cap?: { used: number; limit: number; level?: 'ok' | 'near' | 'nudge' | 'at_cap'; resetsOn?: string; window?: 'week' | 'month' };
    aiRead?: Record<string, unknown>;
    /**
     * MUT-1647: the AI reading ask due now, as the server's `receipt-ai-ask.ts` says (default: `review` while `offer`,
     * else none). An answer, Agree from any approach or the switch moving spends it here (null), as the server does.
     */
    ask?: 'start' | 'review' | 'home' | null;
    /** MUT-1647: the Home ask's count of the person's documents with missing fields. */
    missedCount?: number;
  };
  /**
   * MUT-611: the feature prompt (GET /v1/me/prompts/next?surface=portal). The scan prompt is offered while 5 or more of the
   * seeded `expenses` stand without a receipt (the stub's expenses carry none) and until it is answered; `guideId` is the
   * guide Show me how opens (null = none). MUT-1209: with the moments arbiter, `momentId` and `key` name another catalog tip
   * (`tip.co_owners`, `feature.co-owners`) offered in the scan tip's place under the same rule (the legacy route stays scan).
   */
  featurePrompt?: { guideId: string | null; momentId?: string; key?: string };
  /** MUT-1432: the empty pages whose guide row the person already hid (`income`, `expenses`, `reports`). */
  emptyGuideStopped?: string[];
  /**
   * MUT-1226 (ADR-443): the moments arbiter is on (`/v1/me` features names `moments`). GET /v1/me/moments/next answers as the
   * server's arbiter does in miniature: the due ask of highest class, skipping `exclude`, anything answered, and anything
   * but the app's own entry: consent.usage_analytics (the usage consent unanswered), ask.daily_checkin (named as a candidate
   * while `dailyCheckin.offerDue`), then tip.scan (the `featurePrompt` rule). Phone and portal read the same state, so an
   * answer on one is none on the other. POST /v1/me/moments/events keeps the rows (`momentEvents`) and applies an answer to
   * the ask, once.
   */
  moments?: boolean;
  /**
   * MUT-1384: the support desk is on (`/v1/me` features names `support`, `supportUnread` is sent) with these threads.
   * Each thread's messages are the person's (`you`) and the team's (`staff`); `unread` is a team reply not yet seen.
   */
  support?: { threads?: SupportSeedThread[] };
  /**
   * MUT-1248: which slot the scan tip is due in (default both). `after_save` leaves Home idle quiet, so a spec can save an
   * expense and see the card. Tips Off (the seeded reminders' `tipsLevel`) and a tip answered `fewer_like_this` (until its
   * `undo`) make the tip not due, as the server's arbiter does.
   */
  tipSlot?: 'after_save' | 'idle' | 'both';
  /**
   * MUT-609: the invite-your-accountant offer (`ask.invite_accountant`) is due on the profile the page names (`profileId` on
   * GET /v1/me/moments/next), in `slot` (default idle), as the server's eligibility says for an owned Business profile with
   * 20 entries at a period end (that rule is route-tested, not re-run here). An answer ends it as ADR-383 does: later and
   * ignored hide it, stop and accept end it; period-status reports the last answer (needs `reminders` for the route).
   */
  inviteOffer?: { slot?: 'after_save' | 'idle' | 'both' };
  getStarted?: { steps: Array<'invoicing' | 'tax_authority' | 'scan' | 'accountant' | 'claude' | 'categories'>; done?: string[]; dismissed?: boolean };
  /** MUT-740: a document has been issued, so the issuer's country is locked (the setup status says `countryLocked`). */
  countryLocked?: boolean;
  /** MUT-647: what reading an invoice issued elsewhere answers (default: a read invoice 3381 of 1,500.00). */
  externalReading?: { read: boolean; number: string | null; documentDate: string | null; amount: string | null };
  /** MUT-648: the business's "offer to issue after saving" (on unless false). */
  offerAfterSave?: boolean;
  /** MUT-660: the documents due (GET /v1/documents-due), with invoicing on; absent = nothing due. */
  documentsDue?: DueSeed[];
  /** MUT-1868 (ADR-544): the operator feature `issuing_foreign_currency` is on: the rules list the foreign currencies and the preview and the issue freeze the shekel equivalent at these official rates (ILS per 1 unit), published on `rateDate`. */
  foreignCurrency?: { rates: Partial<Record<'USD' | 'EUR' | 'JOD', string>>; rateDate: string };
  /** MUT-1868: the clients' countries by index (ISO 3166-1; null = none), beside `clientNames`. */
  clientCountries?: Array<string | null>;
  /** MUT-1955 (S2): each client's `lastCurrency` on GET /v1/customers/{id} (the server derives it from the issued documents). */
  clientLastCurrencies?: Array<string | null>;
  /** MUT-660: Reports' income split (GET /v1/summaries/activity invoiceSplit); absent = not an invoicing profile's answer. */
  invoiceSplit?: Array<{ currency: Currency; invoiceIncome: string; notForInvoice: string; all: string }>;
  /**
   * MUT-711: MTB3A can't request allocation numbers here (the Tax Authority is off or the profile not connected): a tax
   * invoice of 5,000.00 or more before VAT previews a MANUAL allocation (every QA client counts as VAT-registered,
   * 516123452) and is issued only with `manualAllocation` for the number it takes. MUT-1642: without `taxAuthority`
   * this is the pilot (no connection on the server): the preview's `automaticAvailable` is false.
   */
  manualAllocation?: boolean;
  /**
   * MUT-1967 (MUT-1966, ADR-555): clients count by their own number. A client with no number previews `allocationSkipped`
   * CUSTOMER_NO_NUMBER instead of an allocation (and issues with none); one with a number previews the allocation as above.
   */
  clientsByNumber?: boolean;
  /**
   * MUT-736 (ADR-282): the Tax Authority is on here, and the payer's plan is `plan`. Starter has no connection: the step
   * offers the upgrade, Connect answers 409 PLAN_LIMIT, a kept connection (`connected`) reads `suspended`, and a tax
   * invoice of 5,000.00 or more previews MANUAL with `automaticOn: 'solo'`. Solo connects (the stand-in sign-in comes
   * straight back with `taxAuthority=connected`) and, connected, such an invoice gets its number by itself.
   */
  /**
   * MUT-679 AC3c: `ended` is a connection whose 90 days have run out: the status reads `expired` until the person connects again.
   */
  taxAuthority?: { plan: 'starter' | 'solo'; connected?: boolean; ended?: boolean; /** MUT-1321: the send is refused with this reason (422). */ sendRefusal?: 'UNIFORM_FILE_TOO_LARGE' | 'UNIFORM_FILE_NO_PERMISSION' | 'UNIFORM_FILE_NO_REQUIREMENT' };
}

/** MUT-660: one due document as the server lists it. `hasTaxDocument` makes marking it answer 409 HAS_TAX_DOCUMENT. */
export interface DueSeed {
  kind: 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT' | 'RECEIPT' | 'PAYMENT_REQUEST';
  entry: { kind: 'owed' | 'received'; id: string; number: string };
  customerId: string | null;
  amount: string;
  currency?: Currency;
  date: string;
  issuable?: boolean;
  reason?: string | null;
  hasTaxDocument?: boolean;
  /** MUT-1957: the Tax Authority holds its allocation number: Issue all answers held and the item stays in To issue. */
  held?: boolean;
  /** MUT-2077: where the money behind the entry stands (the server's `backing`); absent for an older server. */
  backing?: { state: 'PARTLY_COLLECTED' | 'COLLECTED' | 'TO_COLLECT'; remaining?: string; gross?: string };
  /** MUT-1956 (S3b): a Received the person pressed Skip for: issuable with no client, in its own group. */
  privateSale?: boolean;
}

/** MUT-646: one profile's invoicing setup, as the server keeps it. */
/** The server's same-day order of statement lines (statements/lines.ts LINE_RANK). */
const LINE_RANK: Record<string, number> = { CHARGE: 0, CREDIT: 1, PAYMENT: 2, PAYMENT_REVERSAL: 3, REFUND: 4 };

/** MUT-570/643: an Owed an issued document posted, in minor units; `credited` is what its credit notes took. */
interface StubIssuedOwed {
  gross: number;
  outstanding: number;
  credited?: number;
  customerId: string | null;
  docId?: string;
  postingDate?: string;
}

/** MUT-1585: one issued document a spec seeds on the Documents list. Money in decimals, dates as YYYY-MM-DD. */
export interface StubIssuedSeed {
  docType: 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT' | 'RECEIPT' | 'CREDIT_NOTE' | 'PAYMENT_REQUEST' | 'QUOTE' | 'DELIVERY_NOTE';
  /** MUT-2171: a delivery note's lines (quantity and unit, no prices), when the goods left, and whether it was cancelled. */
  note?: { lines: Array<{ description: string; quantity: string; unit: string }>; exitTime?: string; cancelled?: boolean };
  /** MUT-1975: a quote's lines (prices before VAT); its gross is theirs plus 18%. */
  lines?: Array<{ description: string; unitPrice: string }>;
  /** MUT-1975: a quote's valid-until (default: its date + 30 days). */
  validUntil?: string;
  number: number;
  customerId?: string;
  customerName: string;
  gross: string;
  documentDate: string;
  settlement?: 'OPEN' | 'PARTLY_PAID' | 'PAID' | 'CANCELLED';
  outstanding?: string;
  dueDate?: string | null;
  overdue?: boolean;
  delivery?: 'SENT' | 'SHARED' | 'NOT_SENT' | 'BOUNCED';
  to?: string | null;
  /** Bulk send skips it: the customer has no email on record. */
  noEmail?: boolean;
  /** MUT-2799: the document needs an allocation number and has none; the client's VAT number, null when unsaved. */
  allocationMissing?: { customerTaxId: string | null };
  /** MUT-2800: when its original went out; unset = never produced. */
  originalGivenAt?: string;
  /** MUT-1909: the document's log (GET …/events), oldest first; none = one ISSUED entry. */
  events?: StubEventSeed[];
  /** MUT-1909: the document's internal notes (GET …/notes), oldest first. */
  notes?: StubNoteSeed[];
  /** MUT-2200 (LINKED_PAPERS, pair with `extraFeatures: ['linked_papers']`): the papers already linked to the document; the read answers `papers` and the paper routes change it. */
  papers?: Array<{ kind: 'DELIVERY_NOTE' | 'ORDER' | 'OTHER'; number?: string | null; date?: string | null; fileType?: 'PDF' | 'IMAGE'; filename?: string }>;
  /** MUT-2142 (DOCUMENT_FLOW): the document's `nextSteps` and `chain` as the server sends them; `$self` and `$doc:<index>` in an id name this document and the seeded one at that index. */
  flow?: { nextSteps?: Record<string, Json>; chain?: Array<Record<string, Json>> };
}

/** MUT-1909: one entry of a seeded document's log. `by` is who did it: the viewer, a named colleague, or nobody (the system). */
export interface StubEventSeed {
  kind: 'ISSUED' | 'SENT' | 'SEND_FAILED' | 'BOUNCED' | 'SHARED' | 'DOWNLOADED' | 'PAYMENT' | 'PAYMENT_REVERSED' | 'WRITTEN_OFF' | 'WRITE_OFF_UNDONE' | 'CREDITED' | 'CANCELLED';
  at: string;
  by?: 'self' | 'system' | string;
  to?: string | null;
  channel?: 'EMAIL' | 'SMS' | 'SHARE';
  copyIndex?: number;
  amount?: string;
  number?: number;
  source?: 'undo' | 'payment';
}

/** MUT-1909: one seeded internal note. */
export interface StubNoteSeed {
  id?: string;
  body: string;
  at: string;
  /** A colleague's name; none = the viewer's own note. */
  author?: string;
  editedAt?: string | null;
}

interface StubIssuing {
  issuer: (Record<string, Json> & { version: number }) | null;
  logo: { type: string; bytes: Buffer } | null;
  /** MUT-1615: the signature and stamp images. */
  signImages: { signature: { type: string; bytes: Buffer } | null; stamp: { type: string; bytes: Buffer } | null };
  introSeen: boolean;
  numbering: boolean;
  defaults: boolean;
  starts: Record<string, number>;
  /** MUT-570: what this profile issued, newest first, and each Owed it posted (outstanding, in minor units). */
  docs: Record<string, Json>[];
  owed: Map<string, StubIssuedOwed>;
  /** MUT-643: money credit notes gave back (minor units). */
  refunds?: { id: string; customerId: string; amount: number; refundedOn: string; creditNoteId: string; method: string; reference: string | null }[];
  /** MUT-647: invoices issued elsewhere, attached to an Owed or a Received; a removed one leaves the list. */
  external: (Record<string, Json> & { id: string; entryKind: string; entryId: string })[];
  /** MUT-1909: each document's log and notes (deleted notes keep their `deletedAt`). */
  events?: Map<string, Record<string, Json>[]>;
  notes?: Map<string, Record<string, Json>[]>;
  /** MUT-1883: the brand's own fields (PUT /v1/business-brand); the contacts, letterhead and images stay the issuer's. */
  brand?: StubBrand;
  /** MUT-2791: contacts held while there are no issuer details (PUT /v1/business-brand/contacts). */
  held?: { phone: string | null; email: string | null; website: string | null };
}
interface StubPageLayout {
  pageSize: string;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  bodyFont: string;
  headingFont: string;
  baseFontSize: number;
  lineHeight: number;
  headingScale: string;
}
interface StubBrand {
  /** MUT-2107: the saved page layout; absent = never customised. */
  pageLayout?: StubPageLayout;
  version: number;
  brandColor: string | null;
  documentLanguages: string[];
  locales: Record<string, { firmName: string | null; address: string | null; tagline: string | null }>;
  socialLinks: Record<'linkedin' | 'instagram' | 'facebook' | 'x', string | null>;
  replyToEmail: string | null;
  disclaimer: string | null;
}
const ISSUER_DEFAULTS = { country: 'IL', ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', pricesIncludeVat: false, paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true };
const ISSUED_DOC_TYPES = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'PAYMENT_REQUEST'] as const;

/** MUT-561: one share link as GET /v1/profiles/{id}/share-links lists it (no URL: the server never shows it again). */
export interface StubShareLink {
  id: string;
  period: 'LAST_1_MONTH' | 'LAST_2_MONTHS' | 'LAST_3_MONTHS' | 'WHOLE_PROFILE';
  from: string | null;
  to: string;
  createdAt: string;
  expiresAt: string;
  lastOpenedAt: string | null;
  status: 'active' | 'locked' | 'expired' | 'revoked';
  endedAt: string | null;
  viewers: number;
  maxViewers: number;
  createdByName: string | null;
}

/** The most live share links one profile may have (the server's default). */
export const SHARE_LINK_LIMIT = 3;

/** MUT-561: one accountant grant as GET /v1/profiles/{id}/accountants lists it. */
export interface StubGrant {
  id: string;
  email: string;
  name: string | null;
  status: 'pending' | 'expired' | 'active' | 'left';
  invitedAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  lastViewedAt: string | null;
  /** MUT-612: when the accountant left, on a `left` row. */
  leftAt?: string | null;
}

/** The most pending and active accountants one profile may have (the server's default). */
export const ACCOUNTANT_LIMIT = 5;
const INVITE_TTL_DAYS = 14;

/** MUT-175: what one profile's Reports reads. */
export interface StubReportRecords {
  payments: StubPayment[];
  expenses: StubExpense[];
  /** Each fully paid Owed entry's days (D2): the fake answers the median, n, samples and per-client rows as the server does. */
  daysToPaid?: { samples: number[]; byCustomer?: Array<{ customerId: string; median: number; n: number }> } | null;
  /** 403 / 500: the activity request is refused for this profile. */
  refuse?: 403 | 500;
}

/** The server's D2 figure from the samples a spec gives: the median with n, null below 3. */
function daysToPaidOf(given: StubReportRecords['daysToPaid']) {
  const samples = [...(given?.samples ?? [])].sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const median = samples.length % 2 === 1 ? samples[mid]! : Math.round((samples[mid - 1]! + samples[mid]!) / 2);
  return { overall: samples.length >= 3 ? { median, n: samples.length } : null, byCustomer: given?.byCustomer ?? [], samples };
}

export interface StubVerdictLine {
  profileId: string;
  name: string;
  kind?: 'BUSINESS' | 'PERSONAL' | 'FIRM';
  shared?: boolean;
  received?: string;
  spent?: string;
}

/**
 * MUT-448: a canned GET /v1/summaries/verdict in shekels. The portal shows the verdict as the server sends it and does
 * no maths of its own, so a spec gives the figures (MUT-447's server tests own the money rules); this only fills the
 * shape, kept = Σ received − spent unless given.
 */
export function verdictBody(lines: StubVerdictLine[], o: { from: string; to: string; asOf: string; kept?: string; usual?: string | null; owed?: string; overdueCount?: number }): Verdict {
  const profiles = lines.map((l) => {
    const received = l.received ?? '0.00';
    const spent = l.spent ?? '0.00';
    const net = toDecimal(toMinor(received) - toMinor(spent));
    const moved = toMinor(received) !== 0 || toMinor(spent) !== 0;
    return {
      profileId: l.profileId,
      name: l.name,
      kind: l.kind ?? 'BUSINESS',
      shared: l.shared ?? false,
      currencies: moved ? [{ currency: 'ILS' as const, received, spent, net }] : [],
      converted: { received, spent, net },
      history: [],
      owed: { currencies: [], overdueCount: 0 },
      omittedCurrencies: [],
    };
  });
  const kept = o.kept ?? toDecimal(profiles.reduce((sum, p) => sum + toMinor(p.converted.net), 0));
  const owed = o.owed ?? '0.00';
  return {
    from: o.from,
    to: o.to,
    asOf: o.asOf,
    base: 'ILS',
    rates: { date: o.asOf, source: 'live' },
    profiles,
    total: { label: lines.some((l) => l.kind === 'PERSONAL') ? 'kept' : 'businessNet', currencies: toMinor(kept) === 0 ? [] : [{ currency: 'ILS', net: kept }], converted: kept, inCurrencyOnly: null, sharedInFull: lines.some((l) => l.shared), partial: false },
    usual: o.usual ?? null,
    owed: { currencies: toMinor(owed) === 0 ? [] : [{ currency: 'ILS', outstanding: owed, overdue: '0.00' }], overdueCount: o.overdueCount ?? 0, converted: owed },
    unavailable: [],
  };
}

/** MUT-448: a canned verdict for this month (today in the stub profiles' zone), for specs that only pass through the Glance. */
export function currentVerdict(lines: StubVerdictLine[]): Verdict {
  const today = todayInJerusalem();
  const month = today.slice(0, 7);
  const to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return verdictBody(lines, { from: `${month}-01`, to, asOf: today });
}

const addMonthTo = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

/**
 * GET /v1/summaries/activity in miniature (server/src/summaries/activity.ts):
 * POSTED payments by receivedOn, expenses by occurredOn, per currency, zero-filled
 * buckets, the period's categories and clients, and the 12 months ending with `to`'s.
 * Two-decimal currencies only, like the rest of this fake.
 */
export function activitySummary(records: StubReportRecords, from: string, to: string, bucket: 'day' | 'month', asOf: string) {
  type Row = { on: string; currency: string; minor: number; kind: 'in' | 'out'; customerId: string | null; categoryId: string | null };
  const rows: Row[] = [
    ...records.payments.filter((p) => p.status === 'POSTED').map((p) => ({ on: p.receivedOn, currency: p.currency, minor: toMinor(p.amount), kind: 'in' as const, customerId: p.customerId, categoryId: null })),
    ...records.expenses.map((x) => ({ on: x.occurredOn, currency: x.currency, minor: toMinor(x.amount), kind: 'out' as const, customerId: x.customerId, categoryId: x.categoryId })),
  ];
  const sum = (list: Row[], kind: Row['kind']) => toDecimal(list.filter((r) => r.kind === kind).reduce((s, r) => s + r.minor, 0));
  const grouped = (list: Row[], key: (r: Row) => string | null) => {
    const map = new Map<string | null, Row[]>();
    for (const r of list) map.set(key(r), [...(map.get(key(r)) ?? []), r]);
    return [...map.entries()].sort(([ka, a], [kb, b]) => (ka === null ? 1 : kb === null ? -1 : b.reduce((s, r) => s + r.minor, 0) - a.reduce((s, r) => s + r.minor, 0)));
  };
  const block = (list: Row[]) =>
    [...new Set(list.map((r) => r.currency))].sort().map((currency) => {
      const own = list.filter((r) => r.currency === currency);
      return {
        currency,
        received: sum(own, 'in'),
        spent: sum(own, 'out'),
        byCategory: grouped(own.filter((r) => r.kind === 'out'), (r) => r.categoryId).map(([categoryId, g]) => ({ categoryId, total: sum(g, 'out'), count: g.length })),
        byCustomer: grouped(own.filter((r) => r.kind === 'in'), (r) => r.customerId).map(([customerId, g]) => ({ customerId, total: sum(g, 'in'), count: g.length })),
      };
    });
  const period = rows.filter((r) => r.on >= from && r.on <= to);
  const currencies = block(period);
  const starts: string[] = [];
  if (bucket === 'day') for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) starts.push(d.toISOString().slice(0, 10));
  else for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonthTo(m, 1)) starts.push(`${m}-01`);
  const keyOf = (on: string) => (bucket === 'day' ? on : `${on.slice(0, 7)}-01`);
  // The server's read window: from (or the first of the 12 months ending with to's month, if earlier) through to's month end
  const historyFirst = `${addMonthTo(to.slice(0, 7), -11)}-01`;
  const windowStart = from < historyFirst ? from : historyFirst;
  const read = rows.filter((r) => r.on >= windowStart && r.on.slice(0, 7) <= to.slice(0, 7));
  return {
    from,
    to,
    bucket,
    asOf,
    dataSince: read.map((r) => r.on).sort()[0] ?? null,
    earlierData: rows.some((r) => r.on < windowStart),
    buckets: starts.map((start) => ({
      start,
      currencies: currencies.map(({ currency }) => {
        const day = period.filter((r) => r.currency === currency && keyOf(r.on) === start);
        return { currency, received: sum(day, 'in'), spent: sum(day, 'out') };
      }),
    })),
    currencies,
    history: Array.from({ length: 12 }, (_, i) => addMonthTo(to.slice(0, 7), i - 11)).map((month) => ({ month, currencies: block(read.filter((r) => r.on.slice(0, 7) === month)) })),
    daysToPaid: daysToPaidOf(records.daysToPaid ?? null),
  };
}

export type SetupLinkState = 'valid' | 'expired' | 'used' | 'superseded' | 'invalid';
export interface StubSetupLink {
  state: SetupLinkState;
  email?: string;
  locale?: 'en' | 'ar' | 'he';
  purpose?: 'SETUP' | 'RESET' | 'SIGNUP';
  /** MUT-2319 (ADR-724): the sign-up screen already recorded the current terms; the redeem then needs no version. */
  termsAccepted?: boolean;
  /**
   * MUT-769: an account an accountant created (MUT-764/765): the check names him and the business, the code is checked
   * on /v1/account-setup/claim-code (five tries) and again with the password. On a dead link it adds `provisioned`.
   */
  claim?: { accountantName: string | null; businessName: string | null; code: string; triesLeft?: number; marketingEmail?: boolean | null };
}

/** MUT-731: a Starter person's month and choices, as the fake server holds them. */
export interface StarterSeed {
  /** Documents issued this month (cap 3) and scans finished (cap 12). */
  documents?: number;
  scans?: number;
  /** Read-only after cancelling a paid plan; Continue free on Starter moves them to Starter. */
  cancelled?: boolean;
  /** The businesses over Starter's count: none kept active until the person picks (Basel Q5). */
  businesses?: { active: string[]; readOnly: string[] };
  /** Whether a paid plan can be bought here (Upgrade to Solo shows). Default true. */
  sellable?: boolean;
  /** ADR-811 (PAYMENTS_OPEN off): Stripe is set up, nobody can pay, and GET /v1/billing says so. */
  paymentsClosed?: boolean;
  /** MUT-2630: billed per business. GET /v1/billing/businesses answers these cards, and /v1/me says `payPerBusiness`. */
  businessBills?: BusinessBill[];
  /** BAR-76: the server's PAID_BUSINESS_CAPS on for Starter: /v1/me `limits.businesses` names the count (1). */
  businessCaps?: boolean;
  /** MUT-2630: plans are bought per business and this person has no Barmajiyat account yet. */
  connectFirst?: boolean;
  /**
   * MUT-702 Part B: Solo, Business and Firm on sale (PLAN_CHECKOUT on): GET /v1/billing lists them, with this saved
   * billing address for the prefill, and Checkout answers a Stripe URL. Absent: none on sale (the Freelancer step).
   */
  plans?: { billingAddress?: { country: string; line1: string; city: string; postalCode: string } | null; /** MUT-703: the launch offer is open on every plan (50% off the first year). */ launch?: boolean; /** MUT-2740: no country's tax is on (the server's default). */ taxOff?: boolean };
}

/** MUT-705: a paying person's plan and month, as the fake server holds them. */
export interface PaidSeed {
  plan: 'solo' | 'business' | 'firm';
  /** ADR-811: payments closed, as production is: nothing is priced or sold. */
  paymentsClosed?: boolean;
  /** Documents issued and scans finished this month. */
  documents?: number;
  scans?: number;
  /** The businesses over the plan's count: which stay active and which are read-only. */
  businesses?: { active: string[]; readOnly: string[] };
  /** MUT-733: the once-ever over-cap gift; default unused. `running` names the meter it lifts this month. */
  gift?: { used?: boolean; running?: 'documents' | 'scans' };
  /** MUT-734: a change already scheduled for the period end. */
  scheduled?: { plan: 'starter' | 'solo' | 'business'; kind: 'DOWNGRADE' | 'TO_STARTER' };
  /**
   * BAR-76: the server's PAID_BUSINESS_CAPS on: /v1/me `limits.businesses` names the count, and a change down below the
   * businesses owned is refused (409 PLAN_LIMIT {used, cap}) instead of asking which stay active. Off by default (MUT-734).
   */
  businessCaps?: boolean;
  /** MUT-2607: the plan is included free (an operator grant with no end): no subscription, nothing to change to. */
  included?: boolean;
}

/** MUT-734: the ladder the fake's plan changes rank by (ADR-275 RANK). */
const PLAN_RANK = { starter: 0, solo: 1, business: 2, firm: 3 } as const;
/** MUT-734: the fake's proration for any upgrade (Stripe's preview amount, minor units). */
const QA_PRORATION = 3140;

const PAID_CAPS = {
  solo: { documents: 50, scans: 100, businesses: 1 },
  business: { documents: 250, scans: 500, businesses: 3 },
  firm: { documents: 1000, scans: 2000, businesses: 6 },
} as const;
/** The billing period's end the fake subscription renews on: 20 days from now. */
const PAID_PERIOD_END = () => new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString();

/** MUT-702 Part B: the catalog script's prices (minor units, before tax) and each plan's limits. */
const QA_PLANS = [
  { plan: 'solo', onSale: true, catalog: { ILS: { month: 3900, year: 42900 }, USD: { month: 1200, year: 13200 } }, limits: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100 } },
  { plan: 'business', onSale: false, catalog: { ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } }, limits: { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 } },
  { plan: 'firm', onSale: false, catalog: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, limits: { businesses: 6, partners: 2, documentsPerMonth: 1000, scansPerMonth: 2000 } },
];

/** MUT-703: GET /v1/billing `offer` and `plans[].launch` for the plans' launch, half the yearly list in the first year. */
const QA_LAUNCH_ID = 'launch-plans-2026';
const QA_PLANS_LAUNCH = QA_PLANS.map((p) => ({ ...p, launch: { id: QA_LAUNCH_ID, firstYear: { ILS: p.catalog.ILS.year / 2, USD: p.catalog.USD.year / 2 } } }));
const QA_LAUNCH_OFFER = { id: QA_LAUNCH_ID, percentOff: 50, endsAt: '2027-02-21T22:59:00.000Z', interval: 'year', eligible: true, firstYear: { ILS: 21450, USD: 6600 } };

const STARTER_CAPS = { documents: 3, scans: 12 } as const;
/** MUT-750 slice A, MUT-2740: Israel's billing tax switched on, as GET /v1/billing sends it. */
const QA_VAT = { vatRate: { country: 'IL', percent: 18 }, vatRates: [{ country: 'IL', percent: 18 }] } as const;

/** The server's levelOf (usage/caps.ts): at least two steps and one step before the cap, else 80% and 90%. */
function starterLevel(used: number, cap: number): 'ok' | 'near' | 'nudge' | 'at_cap' {
  if (used >= cap) return 'at_cap';
  if (used >= Math.min(cap * 0.9, cap - 1)) return 'nudge';
  if (used >= Math.min(cap * 0.8, cap - 2)) return 'near';
  return 'ok';
}

/** The 1st of next month (Asia/Jerusalem is close enough for the fake), as GET /v1/billing's `resetsOn`. */
function nextMonthStart(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

/** GET /v1/billing on a server with Stripe off and a person with no trial or plan (every field the schema requires). */
const BILLING_OFF: Json = {
  configured: false,
  subscription: null,
  canManage: false,
  trial: null,
  catalog: { ILS: null, USD: null },
  countries: { consumer: [], consumerEverywhere: true, customTaxId: [] },
  coveredProfileIds: [],
  offer: null,
  yearlySwitch: null,
  comeback: null,
  accountantPlan: null,
  currentPlan: null,
};

/** MUT-2145: the business Home read as the QA fake serves it. */
export interface StubHome {
  documents?: Array<{ id: string; kind: 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT' | 'CREDIT_NOTE' | 'RECEIPT' | 'PAYMENT_REQUEST' | 'QUOTE'; number: string; customerName: string | null; issuedOn: string; problem?: 'not_sent' | 'failed' | 'cancelled' | null }>;
  received?: Array<{ id: string; kind: 'RECEIPT' | 'BILL' | 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT' | 'CARD_SLIP' | 'CREDIT_NOTE' | 'OTHER' | null; party: string | null; receivedOn: string }>;
  customers?: Array<{ id: string; name: string; lastActivityOn: string }>;
  errorIn?: Array<'documents' | 'received' | 'customers'>;
  /**
   * MUT-2090: statements are on, and the Home read's `statements` carries these accounts in the order given (the server's
   * order; the stub never re-sorts). Each one also exists as a payment account. `GET /v1/bank-statements/reads` answers an
   * empty list, an upload (POST) is logged with its `paymentAccountId`, and PATCH `statementDay` on an account makes it CHOSEN.
   */
  statements?: StubStatementAccount[];
}

/** MUT-2090: one row of the statement schedule as the server sends it (dates only, never an amount). */
export interface StubStatementAccount {
  id: string;
  kind: 'CARD' | 'BANK';
  label: string | null;
  tail: string;
  state: 'ADDED' | 'TO_CONFIRM' | 'DUE' | 'LATE';
  dueOn: string;
  expectedDay?: number;
  source?: 'DEFAULT' | 'LEARNED' | 'CHOSEN';
  lastAddedOn?: string | null;
  readId?: string | null;
}

/** MUT-2084: a row of GET /v1/me/notifications as the QA fake serves it. */
export interface StubNotification {
  id: string;
  kind: 'message' | 'inquiry' | 'request' | 'reminder';
  reminderKind: 'receipts_ready' | 'receipts_asked' | 'period_ready' | 'accountant_accepted' | 'approvals_waiting' | 'expense_decided' | 'member_joined' | 'period_taken' | 'invoices_arrived' | 'money_received' | null;
  profileId: string | null;
  profileName: string | null;
  subject: string | null;
  at: string;
  read: boolean;
  target: { type: 'thread' | 'request' | 'receipts' | 'period' | 'accountant' | 'expense' | 'expense_queue' | 'people' | 'payment'; paymentId?: string; threadId?: string; requestId?: string; profileId?: string; periodKey?: string; expenseId?: string };
  /** MUT-2525: how many expenses, and what was decided. */
  count?: number;
  decision?: 'APPROVED' | 'REJECTED';
  /** MUT-2619: what the title says about money. */
  money?: { headline: string; amountMinor: string | null; currency: string | null; party: string | null };
}

export class FakeApi {
  readonly log: Logged[] = [];
  /** Requests that reached the storage bucket (receipt PUTs, signed-URL downloads). */
  readonly storage: { method: string; url: string }[] = [];
  signedIn: boolean;
  /** MUT-361: what /v1/me says about the lapse gate. */
  billingStanding: 'open' | 'read-only' | 'locked' | null;
  private readonly billingOverview: Json | null;
  private pilotDroppedSeenAt: string | null = null;
  /** MUT-731: the Starter state (null: the person isn't on Starter). */
  starter: (StarterSeed & { documents: number; scans: number }) | null;
  /** MUT-705: the paid plan's state (null: the person isn't on Solo, Business or Firm). */
  paid: (PaidSeed & { documents: number; scans: number; periodEnd: string }) | null;
  private profiles: ProfileState[];
  private readonly customers;
  private readonly projects;
  private readonly receivables;
  private readonly lookalikes: Json[];
  private readonly payments;
  private readonly attachments;
  private readonly categories;
  private readonly categoryOffers;
  private readonly expenses;
  private readonly expenseMoveChanges;
  /** MUT-254 (A18): vendors as the server saves them, matched on a minimal exact key (case and spacing only). */
  private readonly vendors: { id: string; name: string; keys: Set<string>; lastCategoryId: string | null; lastCurrency: string | null; lastVat: VendorVatStub | null; lastUsed: number; usual?: { amount: string; currency: string }; registrationNo?: string; phone?: string; email?: string }[] = [];
  private readonly conversions;
  /** MUT-665: live statement links as the server keeps them: one live link per client and currency; the token is the id's. */
  readonly statementLinks: StubStatementLink[] = [];
  /** MUT-2276: what the live page's `pay` carries (the resolved ways to pay); null = none resolve. */
  publicPay: { methods: Record<string, unknown>[] } | null = null;
  /** MUT-2276: the page's beacon posts (`opened`, `used`), in order. */
  readonly payEvents: Record<string, unknown>[] = [];
  private readonly groups: StubGroup[];
  private readonly marks: Map<string, Mark>;
  private readonly today: string;
  private readonly fxRates: Json | 'unavailable';
  private readonly summary;
  private readonly customerSummaries;
  private readonly registry;
  private readonly uncategorized: number;
  private readonly onceQueue: { method: string; path: RegExp; answer: OnceAnswer }[] = [];
  private readonly holds: { method: string; path: RegExp; until: Promise<void> }[] = [];
  /** MUT-2005 QA: a spec's own answer for a path the fake does not know (last registered wins); `page.route` registered beside it would be shadowed by the portal's catch-all. */
  private readonly stubs: { match: RegExp; handler: (route: Route) => unknown }[] = [];
  /** Answer requests whose URL matches `glob` (`**` any run, `*` any run inside a segment) with `handler`, the way `page.route` would. */
  private readonly patches: { match: RegExp; patch: (body: Record<string, unknown>) => Record<string, unknown> }[] = [];
  /** Answer with the fake's own JSON, changed by `patch` (a read the world already serves, plus what a stubbed route made). */
  patchAnswer(glob: string, patch: (body: Record<string, unknown>) => Record<string, unknown>) {
    this.patches.unshift({ match: this.globRegExp(glob), patch });
  }
  private globRegExp(glob: string): RegExp {
    const source = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '<<ANY>>').replace(/\*/g, '[^/]*').replace(/<<ANY>>/g, '.*');
    return new RegExp(`^${source}(\\?.*)?$`);
  }
  stub(glob: string, handler: (route: Route) => unknown) {
    this.stubs.unshift({ match: this.globRegExp(glob), handler });
  }
  private serial = 500;
  /** MUT-453: each Owed entry's credits, newest first. */
  private readonly credits = new Map<string, { id: string; receivableId: string; amount: string; net: string; vat: string; reason: string; effectiveDate: string; createdAt: string }[]>();
  private setupLink: StubSetupLink | null;
  private readonly doors: Record<string, boolean> | null;
  private currentPassword: string;
  /** MUT-324: false = the person is behind on the terms and the portal asks them first. */
  private termsAccepted: boolean;
  /** MUT-324: the version the server names; bumpTerms moves it, as a release would. */
  private termsVersion = QA_TERMS_VERSION;
  /** MUT-1099: the `/owner-invite` page's seed, and the receiver's handover offers. */
  private ownerInviteSeed: FakeApiSeed['ownerInvite'] | null = null;
  private marketingAskDue = false;
  private handoverOffers: NonNullable<FakeApiSeed['handoverOffers']> | null = null;
  private teamNoAccess: NonNullable<FakeApiSeed['teamNoAccess']> = [];
  /** MUT-373: profiles the person lost access to elsewhere; a request naming one answers 404, as the server does. */
  private readonly gone = new Set<string>();
  /** MUT-175: per-profile Reports records. */
  private readonly reports: Record<string, StubReportRecords>;
  /** MUT-448: canned verdicts (FakeApiSeed.verdicts). */
  private readonly verdicts: Record<string, Verdict | { refuse: 402 | 500 }>;
  /** MUT-333: set while the account is closing; then only Me, Keep my account and sign-out answer (403 ACCOUNT_CLOSING). */
  closure: { requestedAt: string; deleteAfter: string } | null;
  /** MUT-2124 (ADR-638): the person's default profile (`PATCH /v1/me`), as /v1/me `user.defaultProfileId` reads it. */
  defaultProfileId: string | null = null;
  /** MUT-2125 (ADR-638): `user.personalHidden`, set by `PATCH /v1/me`; /v1/me still lists the hidden Personal. */
  personalHidden = false;
  /** MUT-1062: the books check (BOOKS_CHECK on); absent = off, /v1/me carries no `booksCheck` and every /v1/books-check call answers 404. */
  readonly booksCheck: BooksCheckStub | null;
  /** MUT-1409: the tax identity routes (CLIENT_IDENTITY on); absent = off, /v1/me names no `client_identity` and the routes answer 404. */
  readonly identity: IdentityStub | null;
  /** MUT-1415: the cheque routes, present while the seed turns CHEQUES on. */
  readonly chequesFake: ChequesStub | null;
  /** MUT-260: the receipts library; null = off (404). */
  readonly libraryReceipts: StubLibraryReceipt[] | null;
  /** MUT-561: accountants per profile; null = accountant access off on this server. */
  readonly accountants: Map<string, StubGrant[]> | null;
  /** MUT-577: the person's accountant_access feature (on unless the seed says false). */
  readonly accountantAccess: boolean;
  /** MUT-561: share links per profile; null = SHARE_LINKS off on this server. */
  readonly shareLinks: Map<string, StubShareLink[]> | null;
  /** MUT-561 + MUT-314: period downloads on or off. */
  readonly periodDownloads: boolean;
  readonly documentsBackground: { polls: number } | null;
  private documentsJobReads = 0;
  /** MUT-1323: the VAT period the detailed VAT report is offered for; null = not offered. */
  readonly vatDetailed: { key: string; from: string; to: string } | null;
  /** MUT-646: per profile; null = issuing off. */
  readonly issuing: Map<string, StubIssuing> | null;
  private readonly issuedSeeds: Record<string, StubIssuedSeed[]>;
  /** MUT-2200: an issued document's papers, by document id (seeded from `papers`). */
  private readonly issuedPapers = new Map<string, Array<Record<string, Json>>>();
  private readonly documentFeatures: { send?: boolean; actions?: boolean } | undefined;
  /** MUT-1585: seeded documents whose customer has no email (bulk send skips them). */
  private readonly noEmailDocs = new Set<string>();
  /** MUT-1585: bulk sends answered so far (the spec reads the body), and the issued zips' tickets. */
  readonly bulkSends: { dryRun: boolean; body: Record<string, Json> }[] = [];
  private readonly issuedZips = new Map<string, Record<string, Json>[]>();
  /** MUT-570: the setup done (details and numbering), so issuing is open. */
  private readonly invoicingReady: boolean;
  private readonly taxDetailsRequired: boolean;
  private readonly taxDetailsFeature: boolean;
  private readonly recordedMoney: { free: Record<string, Json>; onDocument: Record<string, Json> };
  private readonly issueRefusal: { status: number; code: string; details?: Json } | null;
  private readonly oneIdentity: boolean;
  private readonly addresses = new Map<string, { line1: string; city: string; postalCode: null; country: string }>();
  /** MUT-1617: a ready profile whose saved details have no phone and no email (it predates the gate). */
  private readonly issuerWithoutContact: boolean;
  /** MUT-722: the details saved and the introduction read, the numbering still unanswered (the setup can't issue). */
  private readonly invoicingDetailsOnly: boolean;
  /** MUT-727: the required items Malafat lacks; null = the firm is not managed in Malafat. */
  private readonly malafatMissing: Set<string> | null;
  /** MUT-676: the Get started state: the steps that apply, those finished, and the person's Hide. */
  private usageAnswer: { version: number; choice: 'yes' | 'no'; source: 'prompt' | 'settings' | 'legacy' } | null;
  private incomeEntries: NonNullable<ConstructorParameters<typeof FakeApi>[0]['incomeEntries']> = [];
  private receiptAi: { on: boolean; offer: boolean; agreed: boolean; cap: { used: number; limit: number; level: string; resetsOn: string; window: 'week' | 'month' } | null; aiRead: Record<string, unknown>; ask: 'start' | 'review' | 'home' | null; missedCount: number } | null;
  private reminders: { rhythm: { kind: string; recordsDueDay: number; setBy: string } | null; previous: Record<string, unknown> | null; accountant: string; askAnswered: boolean; prefs: { kinds: Record<string, boolean>; bestTime: string; daysOff: string[]; tips: boolean; tipsLevel: 'more' | 'normal' | 'fewer' | 'off' } } | null;
  private readonly checkin: { email: boolean; time: string; days: string[]; phones: number; offerDue: boolean; enabled: boolean; timesShown: number } | null;
  private readonly mailPrefs: { accountantNotices: boolean; periodNotices: boolean; dailyCheckin: boolean; productNews: boolean; monthlySummary: boolean; weeklyGuide?: boolean } | null;
  private readonly getStarted: { steps: string[]; done: Set<string>; dismissed: boolean } | null;
  /** MUT-611: the feature prompt's guide and the answer the person gave (null = still due). */
  private readonly featurePrompt: { guideId: string | null; answer: string | null; momentId: string; key: string } | null;
  /** MUT-1432: the empty pages whose guide row is hidden (prompt key `emptyGuide.<page>`). */
  private readonly emptyGuideStopped: Set<string>;
  private readonly momentsOn: boolean;
  /** MUT-1384: the desk's threads, newest last message first when listed; null = the desk is off. */
  private readonly support: { threads: SupportSeedThread[] } | null;
  private readonly tipSlot: 'after_save' | 'idle' | 'both';
  /** MUT-609: the invite offer's slot and the answer it was given (null = still due). */
  private readonly inviteOffer: { slot: 'after_save' | 'idle' | 'both'; answer: string | null } | null;
  private readonly momentsAnswered = new Set<string>();
  /** MUT-740: the setup status's `countryLocked`. */
  private readonly countryLocked: boolean;
  private readonly externalReading: NonNullable<FakeApiSeed['externalReading']>;
  private readonly offerAfterSave: boolean;
  private readonly openRequests: Set<string>;
  private readonly manualAllocation: boolean;
  private readonly clientsByNumber: boolean;
  /** MUT-736: the Tax Authority here, per the payer's plan; `connected` per profile. */
  private readonly taxAuthority: { plan: 'starter' | 'solo'; connected: Set<string>; initiallyConnected: boolean; ended: boolean; sendRefusal: string | null } | null;
  /** MUT-1321: the uniform-file sends per profile, newest first (the Tax Authority's stand-in). */
  private readonly uniformSends = new Map<string, Json[]>();
  private readonly approvedSends = new Set<string>();
  /** MUT-660: what is due, and what was marked not for invoice. */
  private readonly due: { items: DueSeed[]; marked: DueSeed[] };
  /** MUT-864: the entry ids whose allocation number the Tax Authority is holding (set when Issue all answers held). */
  private readonly heldEntries = new Set<string>();
  private readonly invoiceSplit: FakeApiSeed['invoiceSplit'] | null;

  /** MUT-783: the owner's VAT period; "Done" moves it to CLIENT_DONE. */
  vatPeriod: StubVatPeriod | null;
  /** MUT-309: bills, bill payments and payables. */
  private readonly billsFake: FakeBills;
  private readonly billLinked: Record<string, Array<Record<string, unknown>>>;
  /** MUT-1472: the profile's payment accounts. */
  private readonly accounts: Required<StubPaymentAccount>[];
  private readonly businessDetails: boolean;
  private readonly writeOffOff: boolean;
  private readonly extraFeatures: string[];
  private notifications: StubNotification[] | null;
  private home: StubHome | null;
  /** MUT-2090: the statement schedule's rows, in the server's order. */
  private schedule: StubStatementAccount[] = [];
  private readonly requests: RequestsStub | null;
  private readonly documentLook: boolean;
  private pageLayoutConflicts: number;
  private readonly pageLayoutSeed: NonNullable<FakeApiSeed['pageLayout']>;
  private readonly payroll: boolean;
  private readonly dueSuggestion: { days: number | null; source: string };
  private readonly typeSuggestions: NonNullable<FakeApiSeed['typeSuggestion']>;
  private docTypes: FakeApiSeed['documentTypes'];
  /** MUT-1868: the foreign-currency gate and the official rates it freezes. */
  private readonly foreign: { rates: Partial<Record<string, string>>; rateDate: string } | null;
  /** MUT-1955 (S2): the clients' last document currencies by index (GET /v1/customers/{id} `lastCurrency`). */
  private readonly lastCurrencies: ReadonlyArray<string | null>;
  private readonly issuerBankDetails: string | null;

  private readonly former: NonNullable<FakeApiSeed['former']>;

  constructor(seed: FakeApiSeed) {
    this.former = seed.former ?? {};
    this.booksCheck = seed.booksCheck ? new BooksCheckStub(seed.booksCheck) : null;
    this.identity = seed.identity ? new IdentityStub(seed.identity) : null;
    this.chequesFake = seed.cheques
      ? new ChequesStub(seed.cheques, {
          today: seed.today ?? todayInJerusalem(),
          clientName: (customerId) => (customerId ? (this.customers.find((c) => c.id === customerId)?.name ?? null) : null),
          addPayment: (p) => {
            const made = payment(this.serial++, { customerId: p.customerId, amount: p.amount, currency: p.currency as Currency, receivedOn: p.receivedOn, mine: true });
            this.payments.unshift(made);
            return made.id;
          },
          reverseBillPayment: (id) => this.billsFake.reversePayment(id, 'Cheque returned'),
          restoreBillPayment: (id) => this.billsFake.restorePayment(id),
          makeBillOfExpense: (id) => {
            const found = this.expenses.find((x) => x.id === id);
            if (found) this.billsFake.makeBill(found, seed.today ?? todayInJerusalem());
          },
        })
      : null;
    this.businessDetails = seed.businessDetails === true;
    this.writeOffOff = seed.writeOffOff === true;
    this.extraFeatures = seed.extraFeatures ?? [];
    this.notifications = seed.notifications ?? null;
    this.home = seed.home ?? null;
    this.requests = seed.requests ?? null;
    this.documentLook = seed.documentLook === true;
    this.pageLayoutSeed = seed.pageLayout ?? {};
    this.pageLayoutConflicts = seed.pageLayout?.conflictOnSave ? 1 : 0;
    this.payroll = seed.payroll === true;
    this.dueSuggestion = seed.dueSuggestion ?? { days: null, source: 'NONE' };
    this.typeSuggestions = seed.typeSuggestion ?? {};
    this.docTypes = seed.documentTypes;
    // MUT-1053/1054: a fix moves the library the way the server does: a match files the receipt, a copy leaves, Undo reverses both.
    if (this.booksCheck) {
      const removed = new Map<string, StubLibraryReceipt>();
      this.booksCheck.hooks = {
        applied: (f, expenseId) => {
          const library = this.libraryReceipts ?? [];
          if (f.rule === 'R5') {
            const r = library.find((x) => x.id === f.receiptIds[0]);
            if (r) Object.assign(r, { filingStatus: 'FILED', expenseId: expenseId ?? f.candidates[0]?.expenseId ?? null });
          }
          if (f.rule === 'R2' && typeof f.actionArgs.expenseId === 'string') {
            for (const r of library.filter((x) => f.receiptIds.includes(x.id))) Object.assign(r, { filingStatus: 'FILED', expenseId: f.actionArgs.expenseId });
          }
          if (f.rule === 'R1') {
            const copy = library.find((x) => x.id === f.receiptIds.find((id) => id !== f.actionArgs.keepReceiptId));
            if (copy) {
              removed.set(copy.id, copy);
              library.splice(library.indexOf(copy), 1);
            }
          }
        },
        undone: (f) => {
          const library = this.libraryReceipts ?? [];
          if (f.rule === 'R5') {
            const r = library.find((x) => x.id === f.receiptIds[0]);
            if (r) Object.assign(r, { filingStatus: 'TO_REVIEW', expenseId: null });
          }
          if (f.rule === 'R2') for (const r of library.filter((x) => f.receiptIds.includes(x.id) && x.filingStatus === 'FILED')) Object.assign(r, { filingStatus: 'TO_REVIEW', expenseId: null });
          for (const [id, r] of removed) if (f.receiptIds.includes(id)) { library.push(r); removed.delete(id); }
        },
      };
    }
    this.vatPeriod = seed.vatPeriod ? { ...seed.vatPeriod } : null;
    this.reports = { ...(seed.reports ?? {}) };
    this.verdicts = { ...(seed.verdicts ?? {}) };
    this.signedIn = seed.signedIn ?? true;
    // MUT-731: Starter runs with the lapse gate on (a business over the count is READ_ONLY), so /v1/me has a verdict.
    this.billingStanding = seed.billingStanding ?? (seed.starter || seed.paid ? 'open' : null);
    this.billingOverview = seed.billing ?? null;
    this.starter = seed.starter && !seed.paid ? { ...seed.starter, documents: seed.starter.documents ?? 0, scans: seed.starter.scans ?? 0 } : null;
    this.paid = seed.paid ? { ...seed.paid, documents: seed.paid.documents ?? 0, scans: seed.paid.scans ?? 0, periodEnd: PAID_PERIOD_END() } : null;
    this.profiles = seed.profiles.map((stub) => ({ stub, defaultCurrency: 'ILS', version: 1 }));
    this.defaultProfileId = seed.defaultProfileId !== undefined ? seed.defaultProfileId : seed.profiles.length >= 2 ? (seed.profiles.find((p) => !p.personalDefault) ?? seed.profiles[0]).id : null;
    this.ownerInviteSeed = seed.ownerInvite ?? null;
    this.marketingAskDue = seed.marketingEmailAsk ?? false;
    this.handoverOffers = seed.handoverOffers ? [...seed.handoverOffers] : null;
    this.teamNoAccess = seed.teamNoAccess ? [...seed.teamNoAccess] : [];
    this.customers = Array.from({ length: seed.clients ?? 0 }, (_, i) => ({ ...customer(i), ...(seed.clientNames?.[i] ? { name: seed.clientNames[i] } : {}), ...(seed.clientPreference ? { documentsPreference: seed.clientPreference } : {}), ...(seed.clientTaxIds?.[i] ? { taxId: seed.clientTaxIds[i], noTaxId: false } : {}), country: seed.clientCountries?.[i] ?? null, ...(seed.clientKinds?.[i] ? { kind: seed.clientKinds[i] } : {}) }));
    this.foreign = seed.foreignCurrency ?? null;
    this.lastCurrencies = seed.clientLastCurrencies ?? [];
    this.projects = [...(seed.projects ?? [])];
    this.receivables = [...(seed.receivables ?? [])];
    this.payments = [...(seed.payments ?? [])];
    this.lookalikes = seed.lookalikes ?? [];
    this.attachments = [...(seed.attachments ?? [])];
    this.categories = [...(seed.categories ?? [])];
    this.categoryOffers = seed.categoryOffers ? structuredClone(seed.categoryOffers) : null;
    this.expenses = [...(seed.expenses ?? [])];
    this.expenseMoveChanges = seed.expenseMoveChanges ?? [];
    this.conversions = [...(seed.conversions ?? [])];
    // Copies: a PATCH changes the group in place, and a spec's seed outlives its test
    this.groups = (seed.groups ?? []).map((g) => ({ ...g }));
    this.marks = new Map(Object.entries(seed.marks ?? {}));
    this.today = seed.today ?? todayInJerusalem();
    this.fxRates = seed.fxRates ?? FX_RATES_ILS;
    this.summary = seed.summary ?? [];
    this.customerSummaries = new Map((seed.customerSummaries ?? []).map((s) => [s.customerId, s]));
    this.registry = new Map((seed.registry ?? []).map((r) => [r.taxId, r]));
    this.uncategorized = seed.uncategorizedOnTypeChange ?? 0;
    this.setupLink = seed.setupLink ?? null;
    this.doors = seed.doors ?? null;
    this.currentPassword = seed.currentPassword ?? 'the-current-password';
    this.termsAccepted = seed.termsAccepted ?? true;
    this.closure = seed.closure ?? null;
    this.libraryReceipts = seed.receipts ? [...seed.receipts] : null;
    this.accounts = (seed.paymentAccounts ?? []).map((a) => ({ bankCode: null, isDefault: false, archived: false, onDocuments: false, bankName: null, branchCode: null, accountNumber: null, holderName: null, iban: null, ...a }));
    // MUT-2090: every account of the statement schedule is also a payment account
    for (const a of seed.home?.statements ?? []) {
      if (!this.accounts.some((x) => x.id === a.id)) this.accounts.push({ id: a.id, kind: a.kind, label: a.label, tail: a.tail, bankCode: null, isDefault: false, archived: false, onDocuments: false, bankName: null, branchCode: null, accountNumber: null, holderName: null, iban: null } as never);
    }
    this.schedule = (seed.home?.statements ?? []).map((a) => ({ ...a }));
    this.billLinked = seed.billLinked ?? {};
    this.billsFake = new FakeBills(seed.bills ?? [], {
      today: this.today,
      chequeIssued: (cheque, paid) => this.chequesFake?.recordIssued(cheque, paid),
      chequeOf: (billPaymentId) => this.chequesFake?.chequeOfBillPayment(billPaymentId) ?? null,
      postExpense: (x) => {
        const made = { ...expense(this.serial++, { amount: x.amount, currency: x.currency as Currency, occurredOn: x.occurredOn, vendor: x.vendor, title: x.title, categoryId: x.categoryId }), id: this.nextId(0x9), postedBy: { billId: x.billId, billPaymentId: x.billPaymentId } } as StubExpense;
        this.expenses.unshift(made);
        return made.id;
      },
      removeExpense: (expenseId) => {
        const at = this.expenses.findIndex((x) => x.id === expenseId);
        if (at >= 0) this.expenses.splice(at, 1);
      },
      fileReceipt: (receiptId, billId) => {
        const found = (this.libraryReceipts ?? []).find((r) => r.id === receiptId && r.status === 'READY');
        if (!found) return 'missing';
        if (found.filingStatus === 'FILED') return 'filed';
        found.filingStatus = 'FILED';
        found.billId = billId;
        return 'ok';
      },
      freeReceipts: (billId) => {
        for (const r of this.libraryReceipts ?? []) if (r.billId === billId) Object.assign(r, { billId: null, filingStatus: 'TO_REVIEW' });
      },
      receiptsOf: (billId) => (this.libraryReceipts ?? []).filter((r) => r.billId === billId),
    });
    this.accountantAccess = seed.accountantAccess ?? true;
    this.accountants = seed.accountants ? new Map(Object.entries(seed.accountants).map(([id, grants]) => [id, [...grants]])) : null;
    this.periodDownloads = seed.periodDownloads ?? false;
    this.documentsBackground = seed.documentsBackground ? { polls: seed.documentsBackground.polls ?? 2 } : null;
    this.vatDetailed = seed.vatDetailed ?? null;
    this.issuing = seed.invoicing ? new Map() : null;
    this.issuedSeeds = seed.issuedDocs ?? {};
    this.incomeEntries = seed.incomeEntries ?? [];
    this.documentFeatures = seed.documentFeatures;
    this.issuerBankDetails = seed.issuerBankDetails ?? null;
    this.invoicingReady = seed.invoicing === 'ready' || seed.invoicing === 'ready-no-contact';
    this.taxDetailsRequired = seed.taxDetailsRequired === true;
    this.taxDetailsFeature = seed.taxDetailsFeature === true;
    this.issueRefusal = seed.issueRefusal ?? null;
    const nothing = { payments: [], invoices: [], onInvoice: [] };
    this.recordedMoney = { free: { ...nothing, ...seed.recordedMoney?.free }, onDocument: { ...nothing, ...seed.recordedMoney?.onDocument } };
    this.oneIdentity = seed.oneBusinessIdentity === true && seed.identity !== undefined;
    for (const [id, a] of Object.entries(seed.addresses ?? {})) this.addresses.set(id, { ...a, postalCode: null, country: 'IL' });
    this.issuerWithoutContact = seed.invoicing === 'ready-no-contact';
    this.invoicingDetailsOnly = seed.invoicing === 'details';
    this.malafatMissing = seed.malafatIssuing ? new Set(seed.malafatIssuing.missing ?? []) : null;
    this.usageAnswer = seed.usageConsent ? (seed.usageConsent.choice ? { version: seed.usageConsent.version ?? 2, choice: seed.usageConsent.choice, source: seed.usageConsent.source ?? 'prompt' } : null) : { version: 2, choice: 'no', source: 'prompt' };
    this.receiptAi = seed.receiptAi
      ? {
          on: seed.receiptAi.on ?? false,
          offer: seed.receiptAi.offer ?? true,
          agreed: seed.receiptAi.agreed ?? seed.receiptAi.on ?? false,
          cap: seed.receiptAi.cap ? { level: 'ok', resetsOn: '2027-01-01', window: 'month' as const, ...seed.receiptAi.cap } : null,
          aiRead: seed.receiptAi.aiRead ?? {},
          ask: seed.receiptAi.ask !== undefined ? seed.receiptAi.ask : (seed.receiptAi.offer ?? true) ? 'review' : null,
          missedCount: seed.receiptAi.missedCount ?? 0,
        }
      : null;
    this.reminders = seed.reminders ? { rhythm: seed.reminders.rhythm, previous: seed.reminders.previous ?? null, accountant: seed.reminders.accountant ?? 'active', askAnswered: false, prefs: { kinds: { period: true, receipts: true, bankTexts: true, quietDays: true, owed: true, streak: true }, bestTime: 'learn', daysOff: [], tips: seed.reminders.tipsLevel !== 'off', tipsLevel: seed.reminders.tipsLevel ?? 'normal' } } : null;
    this.checkin = seed.dailyCheckin ? { email: false, time: '19:30', days: ['sun', 'mon', 'tue', 'wed', 'thu'], phones: 0, offerDue: false, enabled: true, timesShown: 0, ...seed.dailyCheckin } : null;
    this.mailPrefs = seed.mailPrefs ? { accountantNotices: true, periodNotices: true, dailyCheckin: true, productNews: true, monthlySummary: true, ...seed.mailPrefs } : null;
    this.getStarted = seed.getStarted ? { steps: seed.getStarted.steps, done: new Set(seed.getStarted.done ?? []), dismissed: seed.getStarted.dismissed ?? false } : null;
    this.emptyGuideStopped = new Set(seed.emptyGuideStopped ?? []);
    this.featurePrompt = seed.featurePrompt ? { guideId: seed.featurePrompt.guideId, answer: null, momentId: seed.featurePrompt.momentId ?? 'tip.scan', key: seed.featurePrompt.key ?? 'feature.scan' } : null;
    this.momentsOn = seed.moments ?? false;
    this.support = seed.support ? { threads: (seed.support.threads ?? []).map((t) => ({ ...t, messages: [...t.messages] })) } : null;
    this.tipSlot = seed.tipSlot ?? 'both';
    this.inviteOffer = seed.inviteOffer ? { slot: seed.inviteOffer.slot ?? 'idle', answer: null } : null;
    this.countryLocked = seed.countryLocked ?? false;
    this.externalReading = seed.externalReading ?? { read: true, number: '3381', documentDate: '2026-10-12', amount: '1500.00' };
    this.offerAfterSave = seed.offerAfterSave ?? true;
    this.openRequests = new Set(seed.openRequests ?? []);
    this.manualAllocation = seed.manualAllocation ?? false;
    this.clientsByNumber = seed.clientsByNumber ?? false;
    this.taxAuthority = seed.taxAuthority ? { plan: seed.taxAuthority.plan, connected: new Set(), initiallyConnected: seed.taxAuthority.connected ?? false, ended: seed.taxAuthority.ended ?? false, sendRefusal: seed.taxAuthority.sendRefusal ?? null } : null;
    this.due = { items: [...(seed.documentsDue ?? [])], marked: [] };
    this.invoiceSplit = seed.invoiceSplit ?? null;
    this.shareLinks = seed.shareLinks ? new Map(Object.entries(seed.shareLinks).map(([id, links]) => [id, [...links]])) : null;
    for (const v of seed.vendors ?? []) {
      this.linkVendor(v.name, v.categoryId ?? null, { currency: v.currency, vat: v.vat ?? null });
      // MUT-1031: a vendor's usual amount, as GET /v1/vendors reports it when stable.
      if (v.usual) this.vendors.find((x) => x.name === v.name.trim())!.usual = v.usual;
      // MUT-2251: the details a vendor page shows (a vendor with none reads "No tax ID").
      Object.assign(this.vendors.find((x) => x.name === v.name.trim())!, { registrationNo: v.registrationNo, phone: v.phone, email: v.email, ...(v.id ? { id: v.id } : {}) });
    }
  }

  /** MUT-175: GET /v1/summaries/activity for the named profile (defaults: this month, by day). */
  private activityAnswer(profileId: string | undefined, q: (key: string) => string | undefined) {
    const records = (profileId && this.reports[profileId]) || { payments: this.payments, expenses: this.expenses };
    if (records.refuse === 403) return json({ error: { code: 'INSUFFICIENT_SCOPE', message: 'No access' } }, 403);
    if (records.refuse === 500) return json({ error: { code: 'INTERNAL', message: 'Failed' } }, 500);
    const month = this.today.slice(0, 7);
    const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const bucket = q('bucket') === 'month' ? 'month' : 'day';
    const summary = activitySummary(records, q('from') ?? `${month}-01`, q('to') ?? lastDay, bucket, this.today);
    return json(this.invoiceSplit ? { ...summary, invoiceSplit: this.invoiceSplit } : summary);
  }

  /** MUT-660: documents due, Issue all and the not-for-invoice marks, as the server answers them (in miniature). */
  private dueAnswer(e: Logged, id: string | undefined, q: (key: string) => string | undefined) {
    if (!this.issuing) return notFound();
    // MUT-1296 (ADR-457): nothing is due while the profile issues its invoices elsewhere; Not for invoice still lists what was marked.
    const elsewhere = this.profiles.find((p) => p.stub.id === e.headers['x-mutaba3a-profile'])?.stub.issuesInvoicesElsewhere === true;
    if (elsewhere && e.method === 'GET' && id === 'count') return json({ total: 0 });
    if (elsewhere && e.method === 'GET' && !id && q('view') !== 'not-for-invoice') return json({ view: 'to-issue', groups: [], counts: { total: 0, byKind: {} } });
    const wire = (d: DueSeed, marked: boolean) => ({ kind: marked ? null : d.kind, entry: d.entry, customerId: d.customerId, amount: d.amount, currency: d.currency ?? 'ILS', date: d.date, issuable: !marked && d.issuable !== false, reason: marked ? null : (d.reason ?? null), appliesToDocumentId: null, ...(d.privateSale ? { privateSale: true } : {}), ...(d.backing ? { backing: d.backing } : {}), hold: !marked && this.heldEntries.has(d.entry.id) ? { heldKey: `hold-${d.entry.id}`, status: 'HELD' } : null });
    const body = (e.body ?? {}) as { items?: Array<{ kind: string; id: string }>; value?: boolean; customerId?: string | null };
    const same = (d: DueSeed, r: { kind: string; id: string }) => d.entry.id === r.id && d.entry.kind === r.kind;
    if (e.method === 'GET' && id === 'count') return json({ total: this.due.items.length });
    if (e.method === 'GET' && !id) {
      const view = q('view') === 'not-for-invoice' ? 'not-for-invoice' : 'to-issue';
      const months = Number(q('olderThanMonths') ?? '0');
      const cutoff = months ? (() => { const d = new Date(`${this.today}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString().slice(0, 10); })() : null;
      const list = (view === 'to-issue' ? this.due.items : this.due.marked).filter((d) => !cutoff || d.date < cutoff);
      const groups: Array<{ customerId: string | null; privateSale: boolean; items: Json[] }> = [];
      for (const d of list) {
        // MUT-1956 (S3b): private sales and No client are two groups with no client.
        const privateSale = d.customerId === null && d.privateSale === true;
        let g = groups.find((x) => x.customerId === d.customerId && x.privateSale === privateSale);
        if (!g) groups.push((g = { customerId: d.customerId, privateSale, items: [] }));
        g.items.push(wire(d, view === 'not-for-invoice') as unknown as Json);
      }
      return json({ view, groups, counts: { total: list.length, byKind: {} } });
    }
    if (e.method === 'POST' && id === 'issue') {
      const results = (body.items ?? []).map((r) => {
        const d = this.due.items.find((x) => same(x, r));
        const waits = (why: string, reason: string) => ({ state: 'WAITS', document: null, offers: [], place: 'TO_ISSUE', why, reason, canSkip: null });
        if (!d || d.issuable === false) return { entry: r, status: 'refused', reason: d ? (d.reason ?? 'NOT_ISSUABLE') : 'NOT_DUE', document: null, ...(d ? { next: waits('NOT_ISSUABLE', d.reason ?? 'NOT_ISSUABLE') } : {}) };
        if (d.held) {
          this.heldEntries.add(d.entry.id);
          return { entry: r, status: 'held', reason: 'ALLOCATION_HELD', document: null, heldKey: `hold-${d.entry.id}`, next: waits('HELD', 'ALLOCATION_HELD') };
        }
        this.due.items = this.due.items.filter((x) => x !== d);
        const document = { id: `doc-${d.entry.id}`, docType: d.kind, number: this.due.items.length + 1, gross: d.amount };
        // MUT-1957: each item carries its own next step, as the server answers it
        return { entry: r, status: 'issued', reason: null, document, next: { state: 'ISSUED', document: { id: document.id, docType: document.docType, number: document.number, documentDate: this.today }, offers: [], place: null, why: null, reason: null, canSkip: null } };
      });
      return json({ results, issued: results.filter((r) => r.status === 'issued').length });
    }
    if (e.method === 'POST' && id === 'not-for-invoice') {
      const refs = body.items ?? [];
      const from = body.value ? this.due.items : this.due.marked;
      const blocked = body.value ? from.find((d) => refs.some((r) => same(d, r)) && d.hasTaxDocument) : undefined;
      if (blocked) return json({ error: { code: 'CONFLICT', message: 'Has a tax document', details: { reason: 'HAS_TAX_DOCUMENT', kind: blocked.entry.kind, id: blocked.entry.id } } }, 409);
      const moving = from.filter((d) => refs.some((r) => same(d, r)));
      if (body.value) {
        this.due.items = this.due.items.filter((d) => !moving.includes(d));
        this.due.marked.push(...moving);
      } else {
        this.due.marked = this.due.marked.filter((d) => !moving.includes(d));
        this.due.items.push(...moving);
      }
      return json({ changed: moving.length });
    }
    return notFound();
  }

  /** MUT-448: GET /v1/summaries/verdict, canned; with none given, every profile with nothing in this month. */
  private verdictAnswer(q: (key: string) => string | undefined) {
    const given = this.verdicts[q('from') ?? 'current'] ?? this.verdicts['*'];
    if (given && 'refuse' in given) return json({ error: { code: given.refuse === 402 ? 'SUBSCRIPTION_LAPSED' : 'INTERNAL', message: 'Refused' } }, given.refuse);
    if (given) return json(given);
    const month = this.today.slice(0, 7);
    const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    // MUT-2125: like the server, a hidden Personal is not in the Glance.
    const shown = this.profiles.filter((p) => !(this.personalHidden && p.stub.personalDefault));
    return json(verdictBody(shown.map((p) => ({ profileId: p.stub.id, name: p.stub.name })), { from: q('from') ?? `${month}-01`, to: q('to') ?? lastDay, asOf: this.today }));
  }

  /** MUT-175: a profile's Reports answers normally again (after a `refuse`). */
  serveReports(profileId: string) {
    const records = this.reports[profileId];
    if (records) this.reports[profileId] = { ...records, refuse: undefined };
  }

  /** The setup link changed behind the page's back: a lost answer that committed, a newer link, an expiry. */
  markSetupLink(state: SetupLinkState) {
    if (this.setupLink) this.setupLink = { ...this.setupLink, state };
  }

  /** MUT-1384: the person's side of the desk (MUT-1240): list, open, read, write, seen. 404 while the desk is off. */
  private supportAnswer(method: string, threadId: string | undefined, sub: string | undefined, body: Json | null) {
    if (!this.support) return notFound();
    const threads = this.support.threads;
    const view = (t: SupportSeedThread) => ({ id: t.id, category: t.category, status: t.status, replyBy: t.replyBy, firstReplyAt: null, lastMessageAt: t.lastMessageAt, unread: t.unread, createdAt: t.createdAt });
    const replyBy = new Date(Date.now() + 24 * 3_600_000).toISOString();
    if (!threadId && method === 'GET') {
      const listed = [...threads].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
      return json({ threads: listed.map((t) => ({ ...view(t), preview: t.messages.find((m) => m.from === 'you')?.body.slice(0, 120) ?? '' })), nextCursor: null });
    }
    if (!threadId && method === 'POST') {
      const asked = body as { category: SupportSeedThread['category']; body: string };
      const at = new Date().toISOString();
      const thread: SupportSeedThread = { id: crypto.randomUUID(), category: asked.category, status: 'open', replyBy, unread: false, createdAt: at, lastMessageAt: at, messages: [{ id: 'm-1', from: 'you', staffName: null, fromTeam: false, body: asked.body, createdAt: at }] };
      threads.push(thread);
      return json({ ...view(thread), messages: thread.messages }, 201);
    }
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) return notFound();
    if (!sub && method === 'GET') return json({ ...view(thread), messages: thread.messages });
    if (sub === 'seen' && method === 'POST') {
      thread.unread = false;
      return { status: 204, body: '' };
    }
    if (sub === 'messages' && method === 'POST') {
      const at = new Date().toISOString();
      thread.messages.push({ id: `m-${thread.messages.length + 1}`, from: 'you', staffName: null, fromTeam: false, body: String((body as { body?: string }).body ?? ''), createdAt: at });
      thread.status = 'open';
      thread.replyBy = replyBy;
      thread.lastMessageAt = at;
      return json({ ...view(thread), messages: thread.messages }, 201);
    }
    return notFound();
  }

  /** MUT-1384: the team replies on a thread (the operator console, in the QA server's stead); the person hasn't seen it. */
  supportReply(threadId: string, body: string, staffName: string | null = null) {
    const thread = this.support?.threads.find((t) => t.id === threadId);
    if (!thread) throw new Error(`No support thread ${threadId}`);
    const at = new Date().toISOString();
    thread.messages.push({ id: `m-${thread.messages.length + 1}`, from: 'staff', staffName, fromTeam: staffName === null, body, createdAt: at });
    thread.status = 'waiting_on_person';
    thread.unread = true;
    thread.lastMessageAt = at;
  }

  /** MUT-1384: the team closed a thread. */
  supportClose(threadId: string) {
    const thread = this.support?.threads.find((t) => t.id === threadId);
    if (thread) thread.status = 'closed';
  }

  /** The next request matching method + path gets this answer instead (then normal service resumes). */
  once(method: string, path: RegExp, answer: OnceAnswer): void {
    this.onceQueue.push({ method, path, answer });
  }

  /**
   * MUT-665: the next request matching method + path waits until the returned release is called, then is answered
   * as usual (a slow server, for a wait the page shows).
   */
  hold(method: string, path: RegExp): () => void {
    let release: () => void = () => {};
    this.holds.push({ method, path, until: new Promise<void>((resolve) => (release = resolve)) });
    return () => release();
  }

  /** Every logged call to method + path, in order. */
  calls(method: string, path: RegExp | string): Logged[] {
    const matches = typeof path === 'string' ? (entry: Logged) => entry.path === path : (entry: Logged) => path.test(entry.path);
    return this.log.filter((entry) => entry.method === method && matches(entry));
  }

  last(method: string, path: RegExp | string): Logged | undefined {
    return this.calls(method, path).at(-1);
  }

  /** MUT-324: a server release names newer terms; the person is behind until they accept those. */
  bumpTerms(version: string) {
    this.termsVersion = version;
    this.termsAccepted = false;
  }

  me(language: 'en' | 'ar' | 'he' = 'en') {
    const body = meBody(
      this.profiles.map((p) => p.stub),
      language,
      undefined,
      { version: this.termsVersion, accepted: this.termsAccepted },
    );
    return {
      ...body,
      // MUT-577: seeding accountants also gives this person the operator's accountant_access feature
      user: { ...body.user, defaultProfileId: this.defaultProfileId, personalHidden: this.personalHidden, closure: this.closure, features: [...body.user.features, ...(this.accountants && this.accountantAccess ? ['accountant_access'] : []), ...(this.issuing ? ['invoicing'] : []), ...(this.documentFeatures?.send ? ['document_send'] : []), ...(this.documentFeatures?.actions ? ['document_actions'] : []), ...(this.momentsOn ? ['moments'] : []), ...(this.support ? ['support'] : []), ...(this.identity ? ['client_identity'] : []), ...(this.oneIdentity ? ['one_business_identity'] : []), ...(this.businessDetails ? ['business_details'] : []), ...(this.chequesFake ? ['cheques'] : []), ...(this.documentLook ? ['document_look'] : []), ...(this.payroll ? ['payroll'] : []), ...(this.writeOffOff ? [] : ['write_off']), 'expense_events', ...(this.notifications || this.home ? ['business_home'] : []), ...(this.taxDetailsFeature ? ['tax_details_required'] : []), ...this.extraFeatures] },
      // MUT-1464: present only while the desk is on
      ...(this.support ? { supportUnread: this.support.threads.some((t) => t.unread) } : {}),
      // MUT-2083: present (true or false) only while BUSINESS_HOME is on
      ...(this.notifications ? { notificationsUnread: this.notifications.some((n) => !n.read) } : {}),
      // MUT-559: present only while the server has accountant access on (the portal's gate, MUT-561 D8)
      ...(this.accountants ? { clients: [] } : {}),
      ...(this.handoverOffers && this.handoverOffers.length > 0 ? { handoverOffers: this.handoverOffers } : {}),
      ...(this.teamNoAccess.length > 0 ? { teamNoAccess: this.teamNoAccess } : {}),
      billingStanding: this.billingStanding,
      ...(this.marketingAskDue ? { marketingEmailAsk: { due: true as const } } : {}),
      consents: [this.usageConsentState(), this.agreementState()],
      ...(this.receiptAi ? { receiptAi: this.receiptAiState() } : {}),
      ...(this.booksCheck ? { booksCheck: { access: this.booksCheck.access } } : {}),
      ...(this.starter ? { plan: this.starterPlan() } : {}),
      ...(this.paid ? { plan: this.paidPlan(), limits: { ...body.limits, maxOwnedProfiles: PAID_CAPS[this.paid.plan].businesses + 1, ...(this.paid.businessCaps ? { businesses: { owned: this.ownedBusinesses().length, cap: PAID_CAPS[this.paid.plan].businesses, plan: this.paid.plan } } : {}) } } : {}),
      // MUT-731: the server publishes Starter's one business plus the personal profile as the owned-profile cap (me.ts).
      ...(this.starter && !this.starter.cancelled ? { limits: { ...body.limits, maxOwnedProfiles: Math.min(body.limits.maxOwnedProfiles, 2), ...(this.starter.businessBills ? { businesses: { owned: this.ownedBusinesses().length, cap: 1, plan: 'starter', ...((this.starter.paymentsClosed ?? PAYMENTS_CLOSED) ? {} : { payPerBusiness: true }) } } : {}), ...(this.starter.businessCaps ? { businesses: { owned: this.ownedBusinesses().length, cap: 1, plan: 'starter' } } : {}) } } : {}),
      profiles: body.profiles.map((p) => {
        const state = this.profiles.find((s) => s.stub.id === p.id);
        const base = state ? { ...p, defaultCurrency: state.defaultCurrency, version: state.version, ...(this.oneIdentity && this.addresses.has(p.id) ? { address: this.addresses.get(p.id) } : {}) } : p;
        // MUT-1409: this map is the last word on `profiles`, so the tax identity's answer-state is added here.
        const withState = this.identity && base.type === 'BUSINESS' && base.owned ? { ...base, taxIdentityState: this.identity.stateOf(base.id) } : base;
        if (this.paid && withState.owned) return { ...withState, billing: this.paidBilling(withState.id) };
        // MUT-2813: a profile seeded as on the Barmajiyat bill (`billing.onBill`) keeps its own entitlement.
        return this.starter && withState.owned && !withState.billing?.onBill ? { ...withState, billing: this.starterBilling(withState.id) } : withState;
      }),
    };
  }

  /** MUT-1099 (MUT-1098, MUT-834): invite, cancel or dismiss, ask for a handover or cancel it, on the main owner's profile. */
  /** MUT-2781: the server's 409 EARLIER_ACCESS, for a seeded former address asked with ASK. */
  private askedAgain(e: Logged, email: string) {
    const had = this.former[email];
    if (!had || (e.body as { earlierAccess?: string } | null)?.earlierAccess !== 'ASK') return null;
    return json({ error: { code: 'CONFLICT', message: 'EARLIER_ACCESS', details: { reason: 'EARLIER_ACCESS', ...had } } }, 409);
  }

  private ownerInvitesOnProfile(e: Logged, state: { stub: StubProfile }, sub: string, inviteId: string | undefined) {
    const invites = state.stub.ownerInvites;
    if (!invites) return notFound();
    const expiresAt = new Date(Date.now() + 14 * 86_400_000).toISOString();
    if (sub === 'owner-invites' && e.method === 'POST') {
      const email = String((e.body as { email?: string }).email ?? '').trim().toLowerCase();
      const had = this.askedAgain(e, email);
      if (had) return had;
      if (invites.some((i) => i.email === email && i.state === 'pending')) return json({ error: { code: 'CONFLICT', message: 'Already invited', details: { reason: 'ALREADY_INVITED' } } }, 409);
      const row = { id: this.nextId(0xa), email, kind: 'CO_OWNER' as const, state: 'pending' as const, invitedAt: new Date().toISOString(), expiresAt, targetUserId: null };
      state.stub = { ...state.stub, ownerInvites: [...invites, row] };
      return json(row, 201);
    }
    if (sub === 'owner-invites' && e.method === 'DELETE' && inviteId) {
      const row = invites.find((i) => i.id === inviteId);
      if (!row) return notFound();
      state.stub = { ...state.stub, ownerInvites: invites.filter((i) => i.id !== inviteId) };
      return json({ result: row.state === 'pending' ? 'cancelled' : 'dismissed' });
    }
    if (sub === 'handover' && e.method === 'POST') {
      const toUserId = String((e.body as { toUserId?: string }).toUserId ?? '');
      const to = (state.stub.owners ?? []).find((o) => o.userId === toUserId && !o.creator);
      if (!to) return json({ error: { code: 'NOT_FOUND', message: 'Not a co-owner', details: { reason: 'NOT_CO_OWNER' } } }, 404);
      const row = { id: this.nextId(0xb), email: to.email, kind: 'HANDOVER' as const, state: 'pending' as const, invitedAt: new Date().toISOString(), expiresAt, targetUserId: toUserId };
      state.stub = { ...state.stub, ownerInvites: [...invites, row] };
      return json(row, 201);
    }
    if (sub === 'handover' && e.method === 'DELETE') {
      if (!invites.some((i) => i.kind === 'HANDOVER' && i.state === 'pending')) return notFound();
      state.stub = { ...state.stub, ownerInvites: invites.filter((i) => !(i.kind === 'HANDOVER' && i.state === 'pending')) };
      return json({ result: 'cancelled' });
    }
    return notFound();
  }

  /** MUT-1099: the `/owner-invite` page's check, accept, decline and signup; and the receiver's in-app handover answer. */
  private ownerInviteAnswer(e: Logged, id: string | undefined, sub: string | undefined) {
    const seed = this.ownerInviteSeed;
    if (e.method === 'POST' && id && (sub === 'accept-handover' || sub === 'decline-handover')) {
      const offer = this.handoverOffers?.find((o) => o.inviteId === id);
      if (!offer) return notFound();
      this.handoverOffers = this.handoverOffers!.filter((o) => o !== offer);
      const state = this.profiles.find((p) => p.stub.id === offer.profileId);
      if (state) {
        const owners = (state.stub.owners ?? []).map((o) => (sub === 'accept-handover' ? { ...o, creator: o.userId === QA_USER_ID } : o));
        state.stub = { ...state.stub, owners, ownerInvites: (state.stub.ownerInvites ?? []).filter((i) => i.id !== id) };
      }
      return json({ result: sub === 'accept-handover' ? 'accepted' : 'declined', profileId: offer.profileId, profileName: offer.profileName });
    }
    if (e.method !== 'POST') return notFound();
    if (id === 'check') return seed?.check ? json(seed.check) : json({ error: { code: 'NOT_FOUND', message: 'Gone', details: { reason: 'INVITE_NOT_FOUND' } } }, 404);
    if (id === 'decline') return { status: 204, body: '' };
    if (id === 'accept' || id === 'signup') {
      if (id === 'accept' && seed?.refuse) return json({ error: { code: seed.refuse.code, message: seed.refuse.code, details: seed.refuse.details ?? null } }, seed.refuse.status);
      const joins = seed?.joins;
      if (!joins) return notFound();
      if (!this.profiles.some((p) => p.stub.id === joins.id)) this.profiles.push({ stub: joins, defaultCurrency: 'ILS', version: 1 });
      return id === 'accept' ? json({ profileId: joins.id, profileName: joins.name }) : json({ email: 'reem@studio.ps', status: 'ACTIVE', profileId: joins.id, profileName: joins.name }, 201);
    }
    return notFound();
  }

  /** MUT-1226: every row POST /v1/me/moments/events took, in order (the ledger the phone and the portal share). */
  readonly momentEvents: Array<Record<string, unknown>> = [];

  /** MUT-1226: the arbiter in miniature (see `moments` in the seed). */
  private momentsAnswer(method: string, sub: string | undefined, query: URLSearchParams, body: unknown) {
    if (sub === 'events' && method === 'POST') {
      const events = ((body ?? {}) as { events?: Array<Record<string, unknown>> }).events ?? [];
      for (const event of events) {
        this.momentEvents.push(event);
        if (event.kind !== 'answered') continue;
        if (event.answer === 'undo') {
          // MUT-1248: Fewer like this taken back: the moment is due again.
          this.momentsAnswered.delete(String(event.momentId));
          if (event.momentId === this.featurePrompt?.momentId) this.featurePrompt.answer = null;
          continue;
        }
        this.momentsAnswered.add(String(event.momentId));
        if (event.momentId === 'ask.invite_accountant' && this.inviteOffer) this.inviteOffer.answer = String(event.answer);
        // MUT-1647: either AI reading moment's answer spends the one ask (the server applies it with the moment's approach).
        if (String(event.momentId).startsWith('ask.receipt_ai_') && this.receiptAi) this.receiptAi.ask = null;
        if (event.momentId === this.featurePrompt?.momentId) this.featurePrompt.answer = String(event.answer);
        if (event.momentId === 'ask.daily_checkin' && this.checkin) {
          this.checkin.timesShown += 1;
          this.checkin.offerDue = false;
        }
      }
      return json({ accepted: events.length, duplicates: 0 });
    }
    if (sub === 'next' && method === 'GET') {
      const exclude = new Set((query.get('exclude') ?? '').split(','));
      const named = new Set((query.get('candidates') ?? '').split(','));
      const consentDue = shouldAsk(USAGE_CONSENT_ENTRY, this.usageAnswer);
      const checkinDue = named.has('ask.daily_checkin') && this.checkin?.offerDue === true;
      // MUT-1697: the pilot recap sheet is a client moment: due when the portal names it (its own detector, `pilotRecapSheetOf`).
      const pilotRecapDue = named.has('notice.pilot_recap');
      // MUT-1697 M2: the "now on Starter" sheet, due when the portal names it (`pilotStarterSheetOf`).
      const pilotStarterDue = named.has('notice.pilot_starter');
      const tipsLevel = this.reminders?.prefs.tipsLevel ?? 'normal';
      const slotOk = this.tipSlot === 'both' || this.tipSlot === query.get('slot');
      const tipDue = tipsLevel !== 'off' && slotOk && this.featurePrompt !== null && this.featurePrompt.answer === null && this.expenses.filter((x) => !(x as { receipts?: unknown[] }).receipts?.length).length >= 5;
      const inviteProfile = query.get('profileId');
      const inviteDue = this.inviteOffer !== null && this.inviteOffer.answer === null && tipsLevel !== 'off' && inviteProfile !== null && (this.inviteOffer.slot === 'both' || this.inviteOffer.slot === query.get('slot'));
      const ordered: Array<{ id: string; due: boolean; class: string; source: Record<string, unknown>; payload: Record<string, unknown> }> = [
        { id: 'consent.usage_analytics', due: consentDue, class: 'consent', source: { kind: 'consent', consentId: 'usage_analytics' }, payload: {} },
        // MUT-1647: the AI reading ask's start screen and Home drawer, exactly the approach the server says is due.
        { id: 'ask.receipt_ai_start', due: this.receiptAi?.on === false && this.receiptAi.ask === 'start', class: 'consent', source: { kind: 'prompt', key: 'receiptAi', scope: 'user' }, payload: {} },
        { id: 'ask.receipt_ai_home', due: this.receiptAi?.on === false && this.receiptAi.ask === 'home', class: 'consent', source: { kind: 'prompt', key: 'receiptAi', scope: 'user' }, payload: {} },
        { id: 'notice.pilot_recap', due: pilotRecapDue, class: 'service', source: { kind: 'client', detector: 'pilot_recap_due' }, payload: {} },
        { id: 'notice.pilot_starter', due: pilotStarterDue, class: 'service', source: { kind: 'client', detector: 'pilot_starter_due' }, payload: {} },
        { id: 'ask.business_type', due: named.has('ask.business_type'), class: 'discovery', source: { kind: 'client', detector: 'business_type_missing' }, payload: {} },
        { id: 'ask.daily_checkin', due: checkinDue, class: 'service', source: { kind: 'prompt', key: 'dailyCheckin', scope: 'user' }, payload: {} },
        { id: this.featurePrompt?.momentId ?? 'tip.scan', due: tipDue, class: 'discovery', source: { kind: 'prompt', key: this.featurePrompt?.key ?? 'feature.scan', scope: 'user' }, payload: { guideId: this.featurePrompt?.guideId ?? null } },
        { id: 'ask.invite_accountant', due: inviteDue, class: 'discovery', source: { kind: 'prompt', key: 'inviteAccountant', scope: 'profile' }, payload: { profileId: inviteProfile } },
      ];
      const entryIsApp = (query.get('entry') ?? 'app') === 'app';
      const pick = entryIsApp ? ordered.find((m) => m.due && !exclude.has(m.id) && !this.momentsAnswered.has(m.id)) : undefined;
      const moment = pick ? { id: pick.id, class: pick.class, interrupting: true, source: pick.source, payload: pick.payload } : null;
      return json({ moment, allowance: { inApp: 1, push: 1, validUntil: '2099-01-01T00:00:00.000Z' }, tipsLevel, holdout: false, engine: true, off: [] });
    }
    return notFound();
  }

  /** MUT-1115: the usage consent as the server's `consentStatesOf` shows it, `ask` by its own pure rule. */
  private usageConsentState() {
    const entry = USAGE_CONSENT_ENTRY;
    const a = this.usageAnswer;
    return { id: entry.id, version: entry.version, answer: a && { version: a.version, choice: a.choice, answeredAt: '2026-12-01T09:00:00.000Z' }, ask: shouldAsk(entry, a) };
  }

  /** MUT-1115: PUT /v1/me/consents/usage_analytics. A legacy answer is kept only when there is none; the latest otherwise wins. */
  private consentAnswer(method: string, body: unknown) {
    if (method !== 'PUT') return notFound();
    const b = body as { version: number; choice: 'yes' | 'no'; source: 'prompt' | 'settings' | 'legacy' };
    if (b.source !== 'legacy' || !this.usageAnswer) this.usageAnswer = { version: b.version, choice: b.choice, source: b.source };
    return json(this.usageConsentState());
  }

  /** MUT-1253: the `receipt_ai` agreement as the server shows it (only a yes is ever recorded by the portal). */
  private agreementState() {
    const entry = RECEIPT_AI_AGREEMENT;
    const agreed = this.receiptAi?.agreed ?? false;
    return { id: entry.id, version: entry.version, answer: agreed ? { version: entry.version, choice: 'yes', answeredAt: '2026-12-04T09:00:00.000Z' } : null, ask: !agreed };
  }

  /** MUT-1253: PUT /v1/me/consents/receipt_ai. */
  private agreementAnswer(method: string, body: unknown) {
    if (method !== 'PUT') return notFound();
    const b = body as { version: number; choice: 'yes' | 'no' };
    if (this.receiptAi) this.receiptAi.agreed = b.choice === 'yes' && b.version === RECEIPT_AI_AGREEMENT.version;
    return json(this.agreementState());
  }

  /** MUT-1011, MUT-1647: /v1/me `receiptAi`; the offer is the review ask (approach b), true exactly while `ask` is review. */
  private receiptAiState() {
    const a = this.receiptAi!;
    const ask = a.on ? null : a.ask;
    return { on: a.on, available: true, offer: ask === 'review', ask, missedCount: ask === 'home' ? a.missedCount : 0, cap: a.cap };
  }

  /** MUT-1647: POST /v1/me/prompts/receiptAi/answer {answer, approach}: only the ask due now (409 ASK_NOT_DUE otherwise). */
  private receiptAiAskAnswer(body: unknown) {
    const a = this.receiptAi;
    if (!a) return notFound();
    const b = (body ?? {}) as { answer?: string; approach?: string };
    if (b.answer !== 'later' && b.answer !== 'accept') return json({ error: { code: 'VALIDATION_FAILED', message: 'This ask does not take that answer' } }, 422);
    if (!b.approach) return json({ error: { code: 'VALIDATION_FAILED', message: 'receiptAi needs the approach answered' } }, 422);
    if (b.approach !== (a.on ? null : a.ask)) return json({ error: { code: 'ASK_NOT_DUE', message: 'That ask is not the one due now' } }, 409);
    a.ask = null;
    return json({ timesShown: 1, hiddenUntil: null, lastAnswer: b.answer, stoppedAt: null, due: true });
  }

  /** MUT-1011: PUT /v1/me/receipt-ai (and the first read the person asked for), POST …/offer-dismissed. */
  private receiptAiAnswer(method: string, sub: string | undefined, body: unknown) {
    const a = this.receiptAi;
    if (!a) return notFound();
    if (method === 'PUT' && !sub) {
      const b = body as { on: boolean; readFirst?: string };
      if (b.on && !a.agreed) return json({ error: { code: 'AI_AGREEMENT_REQUIRED', message: 'Agree first' } }, 409);
      a.on = b.on;
      // MUT-1647: a yes spends the ask; off keeps it quiet 30 days (the server's rule): nothing is due here after either.
      a.ask = null;
      const target = b.on && b.readFirst ? (this.libraryReceipts ?? []).find((r) => r.id === b.readFirst) : undefined;
      if (target) {
        target.suggested = { ...((target.suggested as Record<string, unknown> | null) ?? { readerVersion: 'ocr-1' }), ...a.aiRead };
        if (a.cap) a.cap.used += 1;
      }
    } else if (method === 'POST' && sub === 'offer-dismissed') {
      // MUT-1647: the old offer's Not now is later on the review ask while it is the one due.
      if (a.ask === 'review') a.ask = null;
    }
    else return notFound();
    return json(this.receiptAiState());
  }

  /** MUT-731: /v1/me `plan`. */
  private starterPlan() {
    const s = this.starter!;
    const b = s.businesses;
    const cap = 1;
    const businesses = b && b.active.length + b.readOnly.length > cap ? { cap, active: b.active, readOnly: b.readOnly, mustChoose: b.active.length === 0 } : null;
    return { current: s.cancelled ? null : 'starter', businesses, soloTrialOffer: false };
  }

  /** MUT-731: each owned profile's entitlement: Starter, read-only for the count, or read-only after a cancel. */
  private starterBilling(profileId: string) {
    const s = this.starter!;
    if (s.cancelled) return { state: 'READ_ONLY', source: 'STRIPE', tier: 'FREELANCER', until: null, paused: false };
    if (s.businesses?.readOnly.includes(profileId)) return { state: 'READ_ONLY', source: 'STARTER', tier: 'STARTER', until: null, paused: false, planLimit: true };
    return { state: 'ACTIVE', source: 'STARTER', tier: 'STARTER', until: null, paused: false };
  }

  /** MUT-731: GET /v1/billing, Continue free and the active business, for a Starter person. */
  private starterAnswer(e: Logged, id?: string) {
    const s = this.starter!;
    if (e.method === 'GET' && !id) {
      const meters = (['documents', 'scans'] as const).map((meter) => ({ meter, used: s[meter], limit: STARTER_CAPS[meter], level: starterLevel(s[meter], STARTER_CAPS[meter]) }));
      const plan = this.starterPlan();
      return json({
        ...BILLING_OFF,
        configured: s.sellable !== false,
        ...((s.paymentsClosed ?? PAYMENTS_CLOSED) ? { paymentsOpen: false } : {}),
        catalog: s.sellable === false || (s.paymentsClosed ?? PAYMENTS_CLOSED) ? { ILS: null, USD: null } : { ILS: { month: 2900, year: 29000 }, USD: null },
        coveredProfileIds: this.profiles.filter((p) => p.stub.owned).map((p) => p.stub.id),
        currentPlan: plan.current,
        usage: { month: nextMonthStart().slice(0, 7), resetsOn: nextMonthStart(), plan: s.cancelled ? 'none' : 'starter', meters, businesses: { used: Math.max(1, this.profiles.filter((p) => p.stub.owned && p.stub.type === 'BUSINESS').length), limit: 1 }, partners: { limit: 0 } },
        starter: { chosenAt: null, canContinueFree: s.cancelled === true },
        ...(s.connectFirst ? { planRefusal: 'CONNECT_BARMAJIYAT_FIRST' } : {}),
        activeBusinesses: plan.businesses,
        countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] },
        ...(s.plans ? { plans: s.plans.launch ? QA_PLANS_LAUNCH : QA_PLANS, ...(s.plans.launch ? { offer: QA_LAUNCH_OFFER } : {}), billingAddress: s.plans.billingAddress ?? null, ...(s.plans.taxOff ? { vatRate: null, vatRates: [] } : QA_VAT) } : {}),
      });
    }
    // MUT-702 Part B: Stripe's side is not driven here; the spec stubs checkout.stripe.com.
    if (e.method === 'POST' && id === 'checkout-session' && s.plans) return json({ url: 'https://checkout.stripe.com/c/pay/qa' });
    if (e.method === 'POST' && id === 'starter') {
      s.cancelled = false;
      return json({ starterChosenAt: new Date().toISOString(), changed: true });
    }
    if (e.method === 'PUT' && id === 'active-businesses' && s.businesses) {
      const [chosen] = ((e.body ?? {}) as { organizationIds?: string[] }).organizationIds ?? [];
      const all = [...s.businesses.active, ...s.businesses.readOnly];
      if (!chosen || !all.includes(chosen)) return notFound();
      s.businesses = { active: [chosen], readOnly: all.filter((x) => x !== chosen) };
      return json({ cap: 1, active: s.businesses.active, readOnly: s.businesses.readOnly, mustChoose: false });
    }
    return null;
  }

  /** MUT-705: /v1/me `plan` on a paid plan. */
  private paidPlan() {
    const p = this.paid!;
    const cap = PAID_CAPS[p.plan].businesses;
    const b = p.businesses;
    const businesses = b && b.active.length + b.readOnly.length > cap ? { cap, active: b.active, readOnly: b.readOnly, mustChoose: b.active.length === 0 } : null;
    return { current: p.plan, businesses, soloTrialOffer: false };
  }

  /** MUT-705: each owned profile's entitlement: the Stripe plan, or read-only past the plan's business count. */
  private paidBilling(profileId: string) {
    const p = this.paid!;
    const tier = p.plan.toUpperCase();
    if (p.included) return { state: 'ACTIVE', source: 'OPERATOR', tier, until: null };
    if (p.businesses?.readOnly.includes(profileId)) return { state: 'READ_ONLY', source: 'STRIPE', tier, until: p.periodEnd, paused: false, planLimit: true };
    return { state: 'ACTIVE', source: 'STRIPE', tier, until: p.periodEnd, paused: false };
  }

  /** MUT-705 / MUT-733: the paid plan's meters as GET /v1/billing `usage` sends them. */
  private paidUsage() {
    const p = this.paid!;
    const caps = PAID_CAPS[p.plan];
    const graceUntil = new Date(`${nextMonthStart()}T00:00:00.000Z`).toISOString();
    const meters = (['documents', 'scans'] as const).map((meter) => ({ meter, used: p[meter], limit: caps[meter], level: starterLevel(p[meter], caps[meter]), ...(p.gift?.running === meter ? { graceUntil } : {}) }));
    const owned = this.profiles.filter((s) => s.stub.owned && s.stub.type === 'BUSINESS').length;
    return { month: nextMonthStart().slice(0, 7), resetsOn: nextMonthStart(), plan: p.plan, meters, businesses: { used: owned, limit: caps.businesses }, partners: { limit: p.plan === 'solo' ? 0 : 2 }, gift: { available: !p.gift?.used && !p.gift?.running && p.plan !== 'firm' } };
  }

  /** MUT-705: GET /v1/billing and the active businesses for a paying person. */
  private paidAnswer(e: Logged, id?: string, sub?: string) {
    const p = this.paid!;
    if (e.method === 'GET' && !id) {
      const plan = this.paidPlan();
      return json({
        ...BILLING_OFF,
        configured: true,
        canManage: true,
        subscription: { tier: p.plan.toUpperCase(), status: 'active', interval: 'month', currency: 'ILS', currentPeriodEnd: p.periodEnd, cancelAtPeriodEnd: false, renewsAtListPrice: true, offer: null, pause: null },
        catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } },
        coveredProfileIds: this.profiles.filter((s) => s.stub.owned).map((s) => s.stub.id),
        currentPlan: p.plan,
        usage: this.paidUsage(),
        starter: { chosenAt: null, canContinueFree: false },
        activeBusinesses: plan.businesses,
        countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] },
        plans: QA_PLANS,
        ...QA_VAT,
        billingAddress: { country: 'IL', line1: 'Az-Zahra St. 18', city: 'Jerusalem', postalCode: '9100000' },
        scheduledChange: p.scheduled ? { plan: p.scheduled.plan, at: p.periodEnd, kind: p.scheduled.kind } : null,
        pendingChange: null,
        ...(p.included ? { subscription: null, canManage: false } : {}),
        ...((p.paymentsClosed ?? PAYMENTS_CLOSED) ? { paymentsOpen: false, catalog: { ILS: null, USD: null }, plans: undefined } : {}),
        planChange: p.scheduled || p.included
          ? { canUpgradeTo: [], canDowngradeTo: [] }
          : {
              canUpgradeTo: (['business', 'firm'] as const).filter((x) => PLAN_RANK[x] > PLAN_RANK[p.plan]),
              canDowngradeTo: (['starter', 'solo', 'business'] as const).filter((x) => PLAN_RANK[x] < PLAN_RANK[p.plan]),
            },
      });
    }
    // MUT-734: Change plan: the preview, the change (up applied now, down scheduled), and Undo.
    if (e.method === 'POST' && id === 'plan-change') {
      const refused = this.belowCount(((e.body ?? {}) as { plan: 'starter' | 'solo' | 'business' | 'firm' }).plan);
      if (refused) return refused;
    }
    if (e.method === 'POST' && id === 'plan-change' && sub === 'preview') return json(this.planChangePreview(((e.body ?? {}) as { plan: 'starter' | 'solo' | 'business' | 'firm' }).plan));
    if (e.method === 'POST' && id === 'plan-change' && !sub) {
      const body = (e.body ?? {}) as { plan: 'starter' | 'solo' | 'business' | 'firm'; activeBusinessIds?: string[] };
      const from = p.plan;
      const at = new Date().toISOString();
      if (body.plan !== 'starter' && PLAN_RANK[body.plan] > PLAN_RANK[from]) {
        p.plan = body.plan as PaidSeed['plan'];
        return json({ state: 'applied', change: { id: 'aaaaaaaa-7340-4000-8000-000000000001', kind: 'UPGRADE', state: 'APPLIED', fromPlan: from.toUpperCase(), toPlan: body.plan.toUpperCase(), effectiveAt: at, amountMinor: QA_PRORATION, currency: 'ILS', createdAt: at }, hostedInvoiceUrl: null });
      }
      const kind = body.plan === 'starter' ? 'TO_STARTER' : 'DOWNGRADE';
      p.scheduled = { plan: body.plan as 'starter' | 'solo' | 'business', kind };
      return json({ state: 'scheduled', change: { id: 'aaaaaaaa-7340-4000-8000-000000000002', kind, state: 'SCHEDULED', fromPlan: from.toUpperCase(), toPlan: body.plan.toUpperCase(), effectiveAt: p.periodEnd, amountMinor: null, currency: null, createdAt: at }, hostedInvoiceUrl: null });
    }
    if (e.method === 'DELETE' && id === 'plan-change') {
      if (!p.scheduled) return json({ error: { code: 'CONFLICT', message: 'nothing', details: { reason: 'NOTHING_SCHEDULED' } } }, 409);
      const undone = p.scheduled;
      p.scheduled = undefined;
      const at = new Date().toISOString();
      return json({ change: { id: 'aaaaaaaa-7340-4000-8000-000000000002', kind: undone.kind, state: 'UNDONE', fromPlan: p.plan.toUpperCase(), toPlan: undone.plan.toUpperCase(), effectiveAt: p.periodEnd, amountMinor: null, currency: null, createdAt: at } });
    }
    // MUT-733: the once-ever gift for a meter at its cap; then that meter has no cap until the 1st.
    if (e.method === 'POST' && id === 'over-cap-gift') {
      const meter = ((e.body ?? {}) as { meter?: 'documents' | 'scans' }).meter ?? 'documents';
      if (p.gift?.running === meter) return json({ meter, until: new Date(`${nextMonthStart()}T00:00:00.000Z`).toISOString() });
      if (p.gift?.used || p.gift?.running) return json({ error: { code: 'GIFT_USED', message: 'used' } }, 409);
      if (p.plan === 'firm' || p[meter] < PAID_CAPS[p.plan][meter]) return json({ error: { code: 'GIFT_NOT_AVAILABLE', message: 'not available' } }, 409);
      p.gift = { running: meter };
      return json({ meter, until: new Date(`${nextMonthStart()}T00:00:00.000Z`).toISOString() });
    }
    // MUT-532's cancel flow on a paid plan: no pause or stay offer here, so Why? leads to the confirm.
    if (e.method === 'GET' && id === 'retention') return json({ endsOn: p.periodEnd, pause: null, stayOffer: null });
    if (e.method === 'PUT' && id === 'active-businesses' && p.businesses) {
      const chosen = ((e.body ?? {}) as { organizationIds?: string[] }).organizationIds ?? [];
      const all = [...p.businesses.active, ...p.businesses.readOnly];
      if (chosen.some((c) => !all.includes(c))) return notFound();
      p.businesses = { active: chosen, readOnly: all.filter((x) => !chosen.includes(x)) };
      return json({ cap: PAID_CAPS[p.plan].businesses, active: p.businesses.active, readOnly: p.businesses.readOnly, mustChoose: false });
    }
    return null;
  }

  /** The person's own businesses, as the plan counts them. */
  private ownedBusinesses() {
    return this.profiles.filter((s) => s.stub.owned && s.stub.type === 'BUSINESS');
  }

  /** BAR-76: with `businessCaps`, a change down below the businesses owned is 409 PLAN_LIMIT, as the server answers it. */
  private belowCount(plan: 'starter' | 'solo' | 'business' | 'firm') {
    const p = this.paid!;
    if (!p.businessCaps || (plan !== 'starter' && PLAN_RANK[plan] > PLAN_RANK[p.plan])) return null;
    const cap = plan === 'starter' ? 1 : PAID_CAPS[plan].businesses;
    const used = this.ownedBusinesses().length;
    if (used <= cap) return null;
    return json({ error: { code: 'PLAN_LIMIT', message: 'limit', details: { limit: 'businesses', plan, nextPlan: null, canUpgrade: false, used, cap } } }, 409);
  }

  /** MUT-734: POST /v1/billing/plan-change/preview, as the server answers it (the proration fixed for QA). */
  private planChangePreview(plan: 'starter' | 'solo' | 'business' | 'firm') {
    const p = this.paid!;
    const limitsOf = (x: typeof plan) => (x === 'starter' ? { businesses: 1, partners: 0, documentsPerMonth: 3, scansPerMonth: 12 } : QA_PLANS.find((q) => q.plan === x)!.limits);
    if (plan !== 'starter' && PLAN_RANK[plan] > PLAN_RANK[p.plan]) {
      return { kind: 'upgrade', plan, amountDue: QA_PRORATION, currency: 'ils', prorationAt: new Date().toISOString(), limits: limitsOf(plan) };
    }
    const cap = limitsOf(plan).businesses;
    const owned = this.profiles.filter((s) => s.stub.owned && s.stub.type === 'BUSINESS').map((s) => ({ id: s.stub.id, name: s.stub.name }));
    return { kind: plan === 'starter' ? 'to_starter' : 'downgrade', plan, effectiveAt: p.periodEnd, limits: limitsOf(plan), cap, businesses: owned, mustChoose: owned.length > cap };
  }

  /** MUT-705 / MUT-733: the server's 409 PLAN_LIMIT at a paid plan's doors, and the counters moving on success. */
  private paidRefusal(e: Logged, resource?: string, id?: string) {
    const p = this.paid!;
    const caps = PAID_CAPS[p.plan];
    // MUT-2630: one plan is sold, so a paid plan's refusal names no next one.
    const next = null;
    const limit = (kind: 'documents' | 'scans' | 'businesses') => {
      const monthly = kind !== 'businesses';
      const gift = monthly && !p.gift?.used && !p.gift?.running && p.plan !== 'firm' ? { gift: 'available' } : {};
      const counts = monthly ? { used: p[kind], cap: caps[kind], resetsOn: nextMonthStart() } : { used: caps.businesses, cap: caps.businesses };
      return json({ error: { code: 'PLAN_LIMIT', message: 'limit', details: { limit: kind, plan: p.plan, nextPlan: next, canUpgrade: next !== null, ...counts, ...gift } } }, 409);
    };
    // Firm is soft (MUT-733 Q2): counted, never refused.
    const capped = (kind: 'documents' | 'scans') => p.plan !== 'firm' && p.gift?.running !== kind && p[kind] >= caps[kind];
    if (resource === 'issued-documents' && e.method === 'POST' && !id) {
      const body = (e.body ?? {}) as { docType?: string; appliesToDocumentId?: string };
      // MUT-1975 (D-B3): a quote is recorded but never metered or capped.
      if (body.docType === 'QUOTE') return null;
      const exempt = body.docType === 'RECEIPT' && Boolean(body.appliesToDocumentId);
      if (!exempt && capped('documents')) return limit('documents');
      p.documents += 1;
    }
    if (resource === 'receipts' && id === 'uploads' && e.method === 'POST') {
      if (capped('scans')) return limit('scans');
      p.scans += 1;
    }
    if (resource === 'profiles' && e.method === 'POST' && !id) {
      const owned = this.profiles.filter((s) => s.stub.owned && s.stub.type === 'BUSINESS').length;
      if (owned >= caps.businesses) return limit('businesses');
    }
    return null;
  }

  /** MUT-731: the server's 409 PLAN_LIMIT at Starter's doors, and the counters moving on success. */
  private starterRefusal(e: Logged, resource?: string, id?: string) {
    const s = this.starter!;
    const limit = (kind: 'documents' | 'scans' | 'businesses') =>
      json({ error: { code: 'PLAN_LIMIT', message: 'limit', details: { limit: kind, plan: 'starter', nextPlan: 'solo', canUpgrade: s.sellable !== false, ...(kind === 'businesses' ? { used: 1, cap: 1 } : { used: s[kind], cap: STARTER_CAPS[kind], resetsOn: nextMonthStart() }) } } }, 409);
    if (resource === 'issued-documents' && e.method === 'POST' && !id) {
      const body = (e.body ?? {}) as { docType?: string; appliesToDocumentId?: string };
      // MUT-1975 (D-B3): a quote is recorded but never metered or capped.
      if (body.docType === 'QUOTE') return null;
      const exempt = body.docType === 'RECEIPT' && Boolean(body.appliesToDocumentId);
      if (!exempt && s.documents >= STARTER_CAPS.documents) return limit('documents');
      s.documents += 1;
    }
    if (resource === 'receipts' && id === 'uploads' && e.method === 'POST') {
      if (s.scans >= STARTER_CAPS.scans) return limit('scans');
      s.scans += 1;
    }
    if (resource === 'profiles' && e.method === 'POST' && !id) {
      const body = (e.body ?? {}) as { carriedOver?: boolean };
      const businesses = this.profiles.filter((p) => p.stub.owned && p.stub.type === 'BUSINESS').length;
      if (!body.carriedOver && businesses >= 1) return limit('businesses');
    }
    return null;
  }

  /** Sign in with every /v1 call answered by this API (and openSignedInPortal's defaults behind it). */
  /** MUT-727: the person completed `item` in Malafat (its save pushed the brand pack or wrote the invoicing item). */
  fixInMalafat(item: 'firmName' | 'address' | 'vatId' | 'dealerType' | 'numbering'): void {
    this.malafatMissing?.delete(item);
  }

  async open(page: Page, path: string, language: 'en' | 'ar' | 'he' = 'en', options: { chooseLanguage?: boolean; beforeGoto?: () => Promise<void> } = {}) {
    await page.context().route(`${STORAGE}/**`, (route) => this.serveStorage(route));
    return openSignedInPortal(page, {
      profiles: this.profiles.map((p) => p.stub),
      language,
      path,
      chooseLanguage: options.chooseLanguage,
      beforeGoto: options.beforeGoto,
      handle: (route, request, url) => this.handle(route, request, url, language),
    });
  }

  private async serveStorage(route: Route) {
    const request = route.request();
    this.storage.push({ method: request.method(), url: request.url() });
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'PUT, GET', 'Access-Control-Allow-Headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (request.method() === 'PUT') return route.fulfill({ status: 200, headers: cors, body: '' });
    // MUT-260 (A8): a library receipt's original, by its type, served the way its signed URL asked (inline or attachment),
    // under its own name as the real signed URL's response-content-disposition does (MUT-1330).
    const url = new URL(request.url());
    if (url.pathname.includes('/library/')) {
      const mime = url.searchParams.get('mime') ?? 'application/pdf';
      const disposition = url.searchParams.get('disposition') === 'inline' ? 'inline' : 'attachment';
      const body = mime === 'image/png' ? PNG_1PX : mime === 'image/jpeg' ? JPEG_1PX : Buffer.from('%PDF-1.4 qa');
      return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': mime, 'Content-Disposition': `${disposition}; filename="${url.searchParams.get('name') ?? 'receipt'}"` }, body });
    }
    return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="file.pdf"' }, body: '%PDF-1.4 qa' });
  }

  private record(request: Request, url: URL): Logged {
    let body: Json | null = null;
    try {
      body = request.postDataJSON() as Json | null;
    } catch {
      body = null;
    }
    const entry = { method: request.method(), path: url.pathname, query: url.searchParams, body, headers: request.headers(), raw: request.postDataBuffer() };
    this.log.push(entry);
    return entry;
  }

  private async handle(route: Route, request: Request, url: URL, language: 'en' | 'ar' | 'he'): Promise<boolean> {
    const entry = this.record(request, url);
    const stubbed = this.stubs.find((x) => x.match.test(request.url()));
    if (stubbed) {
      await stubbed.handler(route);
      return true;
    }
    const patched = this.patches.find((x) => x.match.test(request.url()) && request.method() === 'GET');
    if (patched) {
      const own = this.answer(entry, language) as { status?: number; contentType?: string; body?: string } | undefined;
      if (own?.body) {
        await route.fulfill({ ...own, body: JSON.stringify(patched.patch(JSON.parse(own.body) as Record<string, unknown>)) });
        return true;
      }
    }
    const held = this.holds.findIndex((h) => h.method === entry.method && h.path.test(entry.path));
    if (held >= 0) await this.holds.splice(held, 1)[0]!.until;
    const queued = this.onceQueue.findIndex((q) => q.method === entry.method && q.path.test(entry.path));
    if (queued >= 0) {
      const [{ answer }] = this.onceQueue.splice(queued, 1);
      if (answer === 'abort') await route.abort('failed');
      else await route.fulfill(json(answer.body ?? {}, answer.status));
      return true;
    }
    if (entry.path.startsWith('/v1/account-setup')) {
      await route.fulfill(this.setupAnswer(entry));
      return true;
    }
    const isSession = entry.path === '/v1/sessions' || entry.path === '/v1/sessions/current' || entry.path === '/v1/sessions/code';
    // MUT-2319: the public sign-in and sign-up routes (the doors, the emailed code, the sign-up ask) answer signed out.
    if (this.doors && (entry.path === '/v1/self-service' || /^\/v1\/(signups|sign-in-codes)$/.test(entry.path))) return this.publicAuth(entry, route);
    // MUT-1099: the owner invitation's check, decline and signup are public (the page opens signed out); the in-app handover answers need a session.
    const isPublicInvite = /^\/v1\/owner-invites\/(check|accept|decline|signup)$/.test(entry.path);
    if (!this.signedIn && !isSession && !isPublicInvite) {
      await route.fulfill(json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }, 401));
      return true;
    }
    const answer = this.answer(entry, language);
    if (answer === undefined) return false;
    await route.fulfill(answer);
    return true;
  }

  /** MUT-2319: GET /v1/self-service, POST /v1/signups (consent checked as the server does) and POST /v1/sign-in-codes. */
  private async publicAuth(e: Logged, route: Route): Promise<boolean> {
    if (e.path === '/v1/self-service') await route.fulfill(json(this.doors));
    else if (e.path === '/v1/sign-in-codes') await route.fulfill(json({ status: 'sent' }, 202));
    else {
      const consent = (e.body as { consent?: { termsVersion?: string } } | null)?.consent;
      if (consent && consent.termsVersion !== this.termsVersion) await route.fulfill(json({ error: { code: 'TERMS_VERSION_STALE', message: 'changed', details: { current: this.termsVersion } } }, 409));
      else await route.fulfill(json({ status: 'sent' }, 202));
    }
    return true;
  }

  private answer(e: Logged, language: 'en' | 'ar' | 'he') {
    if (e.path === '/v1/me/marketing-email-ask') {
      this.marketingAskDue = false;
      return json({ marketingEmail: (e.body as { step?: string } | null)?.step === 'accept' });
    }
    const { method, path, query } = e;
    const seg = path.split('/').filter(Boolean); // ['v1', resource, id?, sub?, subId?, action?]
    const [, resource, id, sub, subId, action] = seg;
    const q = (key: string) => query.get(key) ?? undefined;
    const named = e.headers['x-mutaba3a-profile'];
    if (named && this.gone.has(named)) return notFound();

    if (method === 'GET' && path === '/v1/waiting') return json(waitingBody([]));
    // MUT-2617: the Team page reads the members on an owner's business too; the owners themselves come from /v1/me.
    if (method === 'GET' && path === '/v1/members') return json({ items: [], managedInMalafat: false });
    // No budget yet, read only: the page itself, without the builder. Flows about budgets use budgetServer.ts.
    if (method === 'GET' && path === '/v1/budgets') {
      const year = new Date().getFullYear();
      const months = (y: number) => Array.from({ length: 12 }, (_, m) => `${y}-${String(m + 1).padStart(2, '0')}`);
      return json({ budgets: [], startMonth: 1, currentYear: year, years: [year, year + 1].map((y) => ({ fiscalYear: y, months: months(y), allowed: true })), baseCurrency: 'ILS', lineCap: null, canEdit: false, canApprove: false });
    }

    if (resource === 'sessions') {
      if (method === 'POST') {
        this.signedIn = true;
        return json(this.me(language));
      }
      if (method === 'DELETE') {
        this.signedIn = false;
        return { status: 204, body: '' };
      }
    }
    // Nothing waits unless a spec brings reviewApi.ts; Income and Expenses read the counts wherever `review_inbox` is on
    if (resource === 'review' && id === 'counts' && method === 'GET') return json({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } });
    if (resource === 'me' && method === 'GET' && !id) return json(this.me(language));
    // MUT-2124: the default profile; a profile the person has, else 422 as the server answers.
    // MUT-2125: personalHidden; hiding needs another owned profile (409 NO_OTHER_PROFILE) and clears a default on Personal.
    if (resource === 'me' && method === 'PATCH' && !id) {
      const { defaultProfileId, personalHidden } = (e.body ?? {}) as { defaultProfileId?: string | null; personalHidden?: boolean };
      if (defaultProfileId && !this.profiles.some((p) => p.stub.id === defaultProfileId)) return json({ error: { code: 'VALIDATION_FAILED', message: 'Not one of your profiles', details: { reason: 'DEFAULT_NOT_FOUND' } } }, 422);
      if (personalHidden === true && !this.profiles.some((p) => p.stub.owned && !p.stub.personalDefault && p.stub.type !== 'PERSONAL')) return json({ error: { code: 'CONFLICT', message: 'Personal is the only profile you own', details: { reason: 'NO_OTHER_PROFILE' } } }, 409);
      if (defaultProfileId !== undefined) this.defaultProfileId = defaultProfileId;
      if (personalHidden !== undefined) this.personalHidden = personalHidden;
      if (this.personalHidden && this.profiles.some((p) => p.stub.id === this.defaultProfileId && p.stub.personalDefault)) this.defaultProfileId = null;
      return json({ defaultProfileId: this.defaultProfileId, personalHidden: this.personalHidden });
    }
    // MUT-2084: the bell's list and its read mark; 404 without a seed (BUSINESS_HOME off)
    if (resource === 'me' && id === 'notifications') {
      if (!this.notifications) return notFound();
      if (method === 'GET' && !sub) return json({ items: this.notifications });
      const item = this.notifications.find((n) => n.id === decodeURIComponent(sub ?? ''));
      if (method === 'POST' && subId === 'read' && item) {
        item.read = true;
        return { status: 204, body: '' };
      }
      return notFound();
    }
    // MUT-2002: the client's side of an accountant's connection request; 404 without a stub (ACCOUNTANT_REQUESTS off)
    if (resource === 'me' && id === 'accountant-requests') return this.requests?.answer(method, path, e.body) ?? notFound();
    if (resource === 'me' && id === 'books-check-window' && method === 'PATCH' && this.booksCheck) return this.booksCheck.setWindow(e.body);
    if (resource === 'support' && id === 'threads') return this.supportAnswer(method, sub, subId, e.body);
    // MUT-676: the Get started steps and the person's Hide.
    if (resource === 'me' && id === 'consents' && sub === 'usage_analytics') return this.consentAnswer(method, e.body);
    if (resource === 'me' && id === 'consents' && sub === 'receipt_ai') return this.agreementAnswer(method, e.body);
    if (resource === 'me' && id === 'receipt-ai') return this.receiptAiAnswer(method, sub, e.body);
    if (resource === 'me' && id === 'get-started') return this.getStartedAnswer(method, sub);
    // MUT-1004: the daily check-in (GET|PUT); restored here, an earlier merge dropped it. Without a seed the server has none: no group.
    if (resource === 'me' && id === 'reminders' && sub === 'daily-checkin') {
      const c = this.checkin;
      if (!c) return notFound();
      if (method === 'PUT') {
        const patch = (e.body ?? {}) as { email?: boolean; time?: string; days?: string[] };
        if (patch.email !== undefined) c.email = patch.email;
        if (patch.time !== undefined) c.time = patch.time;
        if (patch.days !== undefined) c.days = patch.days;
        if (c.email) c.offerDue = false;
      }
      return json({ push: false, email: c.email, time: c.time, days: c.days, timezone: 'Asia/Jerusalem', enabled: c.enabled, phones: c.phones, offerDue: c.offerDue });
    }
    // MUT-1226: the moments arbiter (next, events).
    if (this.momentsOn && resource === 'me' && id === 'moments') return this.momentsAnswer(method, sub, query, e.body);
    // MUT-1647: the AI reading ask's answer route.
    if (resource === 'me' && id === 'prompts' && method === 'POST' && sub === 'receiptAi') return this.receiptAiAskAnswer(e.body);
    // MUT-1432: the empty page's guide row: Hide is a stop on `emptyGuide.<page>`, Undo clears it.
    if (resource === 'me' && id === 'prompts' && method === 'GET' && !sub) {
      const prompts = Object.fromEntries([...this.emptyGuideStopped].map((page) => [`emptyGuide.${page}`, { timesShown: 1, hiddenUntil: null, lastAnswer: 'stop', stoppedAt: '2026-12-08T09:00:00.000Z', due: false }]));
      return json({ prompts });
    }
    if (resource === 'me' && id === 'prompts' && method === 'POST' && typeof sub === 'string' && sub.startsWith('emptyGuide.')) {
      const page = sub.slice('emptyGuide.'.length);
      const answer = String((e.body as { answer?: unknown } | null)?.answer);
      if (answer === 'stop') this.emptyGuideStopped.add(page);
      else this.emptyGuideStopped.delete(page);
      return json({ timesShown: 1, hiddenUntil: null, lastAnswer: answer, stoppedAt: answer === 'stop' ? '2026-12-08T09:00:00.000Z' : null, due: answer !== 'stop' });
    }
    // MUT-611: the one feature prompt and its answer.
    if (resource === 'me' && id === 'prompts' && this.featurePrompt) {
      if (method === 'GET' && sub === 'next') {
        // MUT-1209: the catalog tips come only through the arbiter; this route keeps to scan.
        const due = this.featurePrompt.key === 'feature.scan' && this.featurePrompt.answer === null && this.expenses.filter((x) => !(x as { receipts?: unknown[] }).receipts?.length).length >= 5;
        return json({ prompt: due ? { id: 'scan', key: 'feature.scan', guideId: this.featurePrompt.guideId } : null });
      }
      if (method === 'POST' && sub === 'feature.scan') {
        this.featurePrompt.answer = String((e.body as { answer?: unknown } | null)?.answer);
        return json({ timesShown: 1, hiddenUntil: null, lastAnswer: this.featurePrompt.answer, stoppedAt: new Date().toISOString(), due: false });
      }
    }
    // MUT-604 (MUT-601): the owner's period status, rhythm, its soft ask, Done on the status's period, and the reminder switches.
    // MUT-1323: period status also answers for the detailed VAT report alone (reminders off: the status says so).
    if ((this.reminders || this.vatDetailed) && resource === 'profiles' && sub === 'period-status' && method === 'GET') return json(this.periodStatus(String(id)));
    if (this.reminders && resource === 'profiles' && sub === 'reporting-rhythm' && method === 'PUT') {
      const body = (e.body ?? {}) as { kind: string; recordsDueDay?: number };
      this.reminders.rhythm = { kind: body.kind, recordsDueDay: body.recordsDueDay ?? 15, setBy: body.kind === 'UNSURE' ? 'OWNER_UNSURE' : 'OWNER' };
      return json({ kind: body.kind, setBy: this.reminders.rhythm.setBy, recordsDueDay: this.reminders.rhythm.recordsDueDay, effectiveKind: body.kind === 'UNSURE' ? 'NONE' : body.kind, editable: true });
    }
    if (this.reminders && resource === 'profiles' && sub === 'prompts' && subId === 'rhythm' && method === 'POST') {
      this.reminders.askAnswered = true;
      return json({ timesShown: 1, hiddenUntil: null, lastAnswer: 'later', stoppedAt: null, due: false });
    }
    // MUT-2145: the business Home's one read; 404 without a seed (BUSINESS_HOME off)
    if (this.home && resource === 'profiles' && sub === 'home' && method === 'GET') {
      const failing = (name: 'documents' | 'received' | 'customers') => this.home?.errorIn?.includes(name) === true;
      const section = <T>(name: 'documents' | 'received' | 'customers', items: T[] | undefined) => ({ status: failing(name) ? 'error' : 'ok', items: failing(name) ? [] : (items ?? []) });
      return json({
        profileId: id,
        generatedAt: new Date().toISOString(),
        needsYou: { status: 'ok', cards: [], overflow: {} },
        documents: section('documents', this.home.documents?.map((d) => ({ problem: null, ...d }))),
        received: section('received', this.home.received),
        customers: section('customers', this.home.customers),
        accountant: null,
        statements: this.home.statements ? { status: 'ok', accounts: this.scheduleWire() } : null,
      });
    }
    if (this.reminders?.previous && resource === 'profiles' && sub === 'vat-periods' && action === 'done' && method === 'POST') {
      this.reminders.previous = { ...this.reminders.previous, state: 'CLIENT_DONE' };
      return json({});
    }
    // no reminders seed: a server without them answers 404 (no Phone reminders group)
    if (!this.reminders && resource === 'me' && id === 'reminders' && !sub) return notFound();
    if (this.reminders && resource === 'me' && id === 'reminders' && !sub) {
      if (method === 'PUT') {
        const patch = (e.body ?? {}) as { kinds?: Record<string, boolean>; tips?: boolean; tipsLevel?: 'more' | 'normal' | 'fewer' | 'off' };
        // MUT-1248: tipsLevel wins; an old app's `tips` boolean is on = Normal (unless a level is set), off = Off.
        const tipsLevel = patch.tipsLevel ?? (patch.tips === undefined ? this.reminders.prefs.tipsLevel : patch.tips ? (this.reminders.prefs.tipsLevel === 'off' ? 'normal' : this.reminders.prefs.tipsLevel) : 'off');
        this.reminders.prefs = { ...this.reminders.prefs, kinds: { ...this.reminders.prefs.kinds, ...patch.kinds }, tips: tipsLevel !== 'off', tipsLevel };
      }
      return json(this.reminders.prefs);
    }
    // MUT-1004: the check-in's soft ask (restored; an earlier merge dropped it). A server without a seed has none.
    if (resource === 'me' && id === 'prompts' && !this.featurePrompt) {
      const c = this.checkin;
      if (!c) return notFound();
      if (method === 'POST' && sub === 'dailyCheckin') {
        c.timesShown += 1;
        c.offerDue = false;
        return json({ timesShown: c.timesShown, hiddenUntil: null, lastAnswer: ((e.body ?? {}) as { answer?: string }).answer ?? 'later', stoppedAt: null, due: false });
      }
      return json({ prompts: { dailyCheckin: { timesShown: c.timesShown, hiddenUntil: null, lastAnswer: null, stoppedAt: null, due: c.offerDue } } });
    }
    // MUT-615: a reminder mail's mail-off page (restored).
    if (resource === 'mail-preferences' && id === 'category' && method === 'POST' && this.mailPrefs) {
      const change = (e.body ?? {}) as { token?: string; category: 'accountantNotices' | 'periodNotices' | 'dailyCheckin' | 'productNews' | 'weeklyGuide'; on: boolean };
      if (change.token === 'dead.token') return notFound();
      this.mailPrefs[change.category] = change.on;
      return json({ category: change.category, on: change.on, ...(change.category === 'weeklyGuide' ? { marketingEmail: { on: this.mailPrefs.productNews } } : {}) });
    }
    // MUT-2054: "Stop all marketing mail" on the weekly guide's mail-off page.
    if (resource === 'mail-preferences' && id === 'marketing-off' && method === 'POST' && this.mailPrefs) {
      this.mailPrefs.productNews = false;
      return json({ on: false });
    }
    // MUT-615: the reminder mail categories and the monthly summary switch (restored).
    if (resource === 'me' && (id === 'mail-prefs' || id === 'monthly-summary-mail')) return this.mailPrefsAnswer(id, method, e.body);
    // MUT-783: the owner's VAT period and Done.
    if (resource === 'profiles' && sub === 'vat-periods') {
      if (!this.vatPeriod) return notFound();
      if (method === 'GET' && subId === 'current') return json({ period: this.vatPeriod });
      if (method === 'POST' && action === 'done' && subId === this.vatPeriod.periodKey) {
        this.vatPeriod = { ...this.vatPeriod, state: 'CLIENT_DONE', doneAt: new Date().toISOString() };
        return json(this.vatPeriod);
      }
    }
    // MUT-333: Close my account and Keep my account; while closing, nothing else answers (the server's D3).
    if (resource === 'me' && id === 'closure' && method === 'DELETE') {
      this.closure = null;
      return json({ billingNeedsAttention: false });
    }
    if (this.closure && !(resource === 'device-sessions' && method === 'DELETE')) {
      return json({ error: { code: 'ACCOUNT_CLOSING', message: 'closing', details: { deleteAfter: this.closure.deleteAfter } } }, 403);
    }
    if (resource === 'me' && id === 'closure' && method === 'POST') return this.closeAnswer(e.body as { password?: string } | null);
    // Unseeded, the real API's shape with Stripe off: no subscription, no trial, nothing sellable. (Falling through
    // answered something without `subscription`, which Billing reads as a plan and crashed on, MUT-532.)
    if (resource === 'billing' && this.starter?.businessBills && id === 'businesses') {
      const [, , , , profileId, , pack, action] = e.path.split('?')[0]!.split('/');
      const bill = this.starter.businessBills.find((b) => b.profileId === profileId);
      if (!profileId) return json({ items: this.starter.businessBills });
      const offered = bill?.packs.find((p) => p.pack === pack);
      if (bill && offered && action === 'preview') {
        const totalMinor = Math.round(offered.priceMinor * 1.18);
        return json({ chargedOn: '2027-01-15', amountMinor: offered.priceMinor, totalMinor, currency: offered.currency, next: { on: bill.line!.renewsOn, totalMinor: bill.line!.totalMinor! + totalMinor } });
      }
      if (bill && offered) {
        offered.quantity = e.method === 'DELETE' ? 0 : (e.body as { quantity: number }).quantity;
        return json(bill);
      }
    }
    // MUT-2630: where businesses aren't billed one by one the server answers 404, and the portal buys a plan as before.
    if (resource === 'billing' && id === 'businesses' && method === 'GET') return notFound();
    if (resource === 'billing' && this.starter) {
      const answered = this.starterAnswer(e, id);
      if (answered) return answered;
    }
    if (resource === 'billing' && this.paid) {
      const answered = this.paidAnswer(e, id, sub);
      if (answered) return answered;
    }
    if (resource === 'billing' && method === 'GET' && !id) return json(this.billingOverview ?? BILLING_OFF);
    // MUT-1697 M2: the first call after the grace says `first`, as the server's `pilot-dropped-seen` does.
    if (resource === 'billing' && id === 'pilot-dropped-seen' && method === 'POST') {
      const first = !this.pilotDroppedSeenAt;
      this.pilotDroppedSeenAt ??= new Date().toISOString();
      return json({ first, droppedSeenAt: this.pilotDroppedSeenAt });
    }
    // MUT-731: Starter's limits at their doors, as the server refuses them (409 PLAN_LIMIT; nothing done).
    const refusal = this.paid ? this.paidRefusal(e, resource, id) : this.starter ? this.starterRefusal(e, resource, id) : null;
    if (refusal) return refusal;
    if (resource === 'me' && id === 'terms-acceptance' && method === 'POST') {
      const { version } = (e.body ?? {}) as { version?: string };
      if (version !== this.termsVersion) return json({ error: { code: 'TERMS_VERSION_STALE', message: 'changed', details: { current: this.termsVersion } } }, 409);
      this.termsAccepted = true;
      return json({ version: this.termsVersion, accepted: true });
    }
    if (resource === 'me' && id === 'password' && method === 'POST') return this.changePasswordAnswer(e.body as { currentPassword?: string; newPassword?: string } | null);

    if (this.identity && resource === 'profiles' && id && sub === 'tax-identity') return this.identity.answer(e, id, subId);
    if (resource === 'profiles') return this.profileAnswer(e, id, sub, subId);
    if (resource === 'owner-invites') return this.ownerInviteAnswer(e, id, sub);
    if (resource === 'period-downloads') return this.periodDownloadAnswer(e, id, q);

    // MUT-1472: payment accounts, the last 4 digits only.
    // MUT-2090: statements on (a seeded schedule): the list, the schedule, an upload for an account, and the day of an account
    // statements are off unless a schedule is seeded: the personal Home asks and reads a 404 as off
    if (!this.home?.statements && resource === 'bank-statements' && id === 'schedule') return notFound();
    if (this.home?.statements && resource === 'bank-statements') return this.statementScheduleAnswer(e, id, sub);
    if (this.home?.statements && resource === 'payment-accounts' && e.method === 'PATCH' && id && (e.body as { statementDay?: number | null } | null)?.statementDay !== undefined) {
      const day = (e.body as { statementDay: number | null }).statementDay;
      const row = this.schedule.find((a) => a.id === id);
      if (row) Object.assign(row, day === null ? { source: 'DEFAULT' as const } : { source: 'CHOSEN' as const, expectedDay: day });
    }
    if (resource === 'payment-accounts') return this.paymentAccountAnswer(e, id);

    // MUT-309: bills, bill payments and payables (qa/support/billsApi.ts).
    if (resource === 'bills' || resource === 'bill-payments' || (resource === 'summaries' && id === 'payables')) {
      const answered = this.billsFake.answer(method, path, query, e.body, e.headers['if-match']);
      const linked = resource === 'bills' && method === 'GET' && id && !sub ? this.billLinked[id] : undefined;
      if (answered && linked && answered.status === 200) return { ...answered, body: JSON.stringify({ ...(JSON.parse(answered.body) as object), linked }) };
      if (answered) return answered;
    }
    if (resource === 'summaries') {
      if (id === 'organization') return json({ asOf: '2026-10-15', currencies: this.summary });
      if (id === 'activity') return this.activityAnswer(named, q);
      if (id === 'expenses') return json(this.expenseTotals(q));
      if (id === 'verdict') return this.verdictAnswer(q);
      if (id === 'withholding') return this.withholdingAnswer(q);
      if (id === 'customers' && sub) return this.customerSummaries.has(sub) ? json(this.customerSummaries.get(sub)) : notFound();
    }
    if (resource === 'customers' && method === 'POST' && !id) {
      // MUT-286: the client picker's Add «name». The new client joins the directory the next GET returns.
      // MUT-1967: the full Add client form's fields are kept as sent (kind, number, contact, email, phone, address).
      const created = { ...customer(this.customers.length), ...((e.body as object | null) ?? {}), name: String((e.body as { name?: unknown } | null)?.name ?? '') };
      this.customers.push(created);
      return json(created, 201);
    }
    if (resource === 'issuer' || resource === 'issuing' || resource === 'issued-documents' || resource === 'business-brand') return this.issuingAnswer(e, resource, id, sub, subId, action);
    if (resource === 'documents-due') return this.dueAnswer(e, id, q);
    if (resource === 'income' && id === 'amounts' && method === 'GET' && q('list') === 'full') {
      const every = this.issuingAnswer({ ...e, query: new URLSearchParams('limit=200') }, 'issued-documents', undefined, undefined, undefined, undefined);
      const docs = every.status === 200 ? (JSON.parse(every.body as string) as { items: Parameters<typeof fullIncome>[0] }).items : [];
      // The Owed and Received the stub holds with no document are rows too, as the server builds them.
      const entries = this.incomeEntries as IncomeEntrySeed[];
      return json(fullIncome(docs, [...entries, ...entriesFromLedger(entries, this.receivables, this.payments, this.customers, this.today, {
        toIssue: (this.due?.items ?? []).map((d) => d.entry.id),
        elsewhere: this.profiles.find((p) => p.stub.id === e.headers['x-mutaba3a-profile'])?.stub.issuesInvoicesElsewhere === true,
      })], q, this.today));
    }
    if (resource === 'income' && id === 'amounts' && method === 'GET') {
      const listed = this.issuingAnswer(e, 'issued-documents', undefined, undefined, undefined, undefined);
      const documents = (JSON.parse(listed.body as string) as { items: Array<{ documentDate: string }> }).items;
      const wanted = q('state');
      const entries = this.incomeEntries.filter((x) => !wanted || (wanted === 'paid' ? x.state === 'COLLECTED' : x.state !== 'COLLECTED'));
      const items = [...documents.map((document) => ({ date: document.documentDate, item: { source: 'document', document } })), ...entries.map((entry) => ({ date: entry.date, item: entry }))];
      return json({ items: items.sort((a, b) => b.date.localeCompare(a.date)).map((x) => x.item), nextCursor: null });
    }
    // MUT-570: the Owed an issued tax invoice posted, as GET /v1/receivables/{id} reads it.
    if (resource === 'receivables' && method === 'GET' && id && this.issuedOwed(id)) return json(this.issuedOwed(id));
    if (resource === 'allocation-numbers' && id === 'check' && method === 'POST') return this.allocationCheckAnswer(e.headers['x-mutaba3a-profile'], (e.body ?? {}) as AllocationCheckBody);
    if (resource === 'business-lookup' && method === 'GET') {
      const found = this.registry.get(q('number') ?? '');
      return found ? json(found) : json({ error: { code: 'NOT_FOUND', message: 'Not in the registry', details: { reason: 'NOT_IN_REGISTRY' } } }, 404);
    }
    if (resource === 'customers' && method === 'PATCH' && id) {
      // MUT-642: the client's VAT or company number and address, If-Match the version read.
      const at = this.customers.findIndex((c) => c.id === id);
      if (at < 0) return notFound();
      const current = this.customers[at];
      if (e.headers['if-match'] !== String(current.version)) return json({ error: { code: 'CONFLICT', message: 'changed', details: { reason: 'VERSION_MISMATCH' } } }, 409);
      const saved = { ...current, ...(e.body as object), version: current.version + 1 };
      saved.noTaxId = !saved.taxId;
      this.customers[at] = saved;
      return json(saved);
    }
    // MUT-665: the statement PDF (a stub document; the server's figures are its own tests') and the live statement links.
    if (resource === 'customers' && method === 'POST' && id && sub === 'statement' && subId === 'pdf') return { status: 200, contentType: 'application/pdf', body: '%PDF-1.4 qa statement' };
    if ((resource === 'customers' && id && sub === 'statement-links') || resource === 'statement-links') return this.statementLinkAnswer(e, resource, id, sub);
    if (resource === 'customers' && method === 'GET' && id && sub === 'statement') return this.statementAnswer(id, q);
    // MUT-774: the clients list's balance column, from the same lines as the ledger card.
    if (resource === 'customer-balances' && method === 'GET') return this.balancesAnswer();
    if (resource === 'customers' && method === 'GET') {
      if (!id) return page(this.customers);
      const found = this.customers.find((c) => c.id === id);
      // MUT-1955 (S2): the single read carries the currency of the client's last document (null when none).
      return found ? json({ ...found, lastCurrency: this.lastCurrencies[this.customers.indexOf(found)] ?? null }) : notFound();
    }
    // MUT-1457 (ADR-475): with `projects_v2` among the world's features the projects routes answer as the server does.
    if ((resource === 'projects' || (resource === 'summaries' && id === 'projects')) && this.extraFeatures?.includes('projects_v2')) {
      const answered = this.projectsV2Answer(e, resource === 'summaries' ? sub : id, resource === 'summaries' ? 'summary' : sub);
      if (answered) return answered;
    }
    // MUT-2470: the expense-group routes answer whatever projects_v2 says (no 410)
    if (resource === 'projects' && method === 'POST' && !id) {
      // MUT-318: the matter picker's Add «name». The new matter joins every matter list the next GET returns.
      const b = (e.body ?? {}) as { customerId?: string; name?: string; currency?: Currency };
      const created = project(this.projects.length + 900, b.customerId ?? '', b.name ?? '', b.currency ?? 'ILS');
      this.projects.push(created);
      return json(created, 201);
    }
    if (resource === 'projects' && method === 'GET') {
      const customerId = q('customerId');
      return page(this.projects.filter((p) => !customerId || p.customerId === customerId));
    }
    if (resource === 'receivables') return this.receivableAnswer(e, id, sub);
    if (resource === 'payments' && method === 'GET' && !id) {
      // MUT-412: `origin` and `allocationState` as the server matches them (a REVERSED payment never matches a state).
      return page(
        this.payments.filter(
          (p) =>
            (!q('status') || p.status === q('status')) &&
            (!q('receivableId') || p.allocations.some((a) => a.receivableId === q('receivableId'))) &&
            (!q('customerId') || p.customerId === q('customerId')) &&
            (!q('projectId') || (p as { projectId?: string | null }).projectId === q('projectId')) &&
            (!q('origin') || p.origin === q('origin')) &&
            (!q('allocationState') || (p.status === 'POSTED' && p.allocationState === q('allocationState'))),
        ),
      );
    }
    if (resource === 'payments' && id === 'lookalikes') return json({ items: this.lookalikes.filter((p) => p.amount === q('amount') && p.currency === q('currency')) });
    if (resource === 'payments' && id) return this.paymentAnswer(e, id, sub);
    // MUT-1415: cheques (qa/support/chequesStub.ts).
    if (this.chequesFake && (resource === 'cheques' || resource === 'cheque-bundles')) {
      const answered = this.chequesFake.answer(method, path, query, e.body, e.headers['if-match']);
      if (answered) return answered;
    }
    if (resource === 'income' && method === 'POST') return this.income(e.body ?? {}, this.profiles.find((x) => x.stub.id === e.headers['x-mutaba3a-profile'])?.stub.issuesInvoicesElsewhere === true);
    if (resource === 'income' && method === 'PATCH' && id) return this.redateIncome(e, id);
    if (resource === 'attachments' && method === 'GET') {
      if (!id) return page(this.attachments.filter((a) => (!q('kind') || a.kind === q('kind')) && (!q('customerId') || a.customerId === q('customerId'))));
      const found = this.attachments.find((a) => a.id === id);
      if (!found && id && sub === 'download' && this.chequesFake?.hasImage(id)) return json({ url: `${STORAGE}/cheque.jpg`, expiresAt: '2026-10-15T12:15:00Z', filename: 'cheque.jpg', mimeType: 'image/jpeg' });
      if (found && sub === 'download') return json({ url: `${STORAGE}/${encodeURIComponent(found.filename)}`, expiresAt: '2026-10-15T12:15:00Z', filename: found.filename, mimeType: found.mimeType });
      return notFound();
    }
    // MUT-2139: the offers, the Suggested block's apply and the review (one write); the review ticks Get started.
    if (resource === 'expense-categories' && id === 'offers' && !this.categoryOffers) return json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    if (resource === 'expense-categories' && id === 'offers' && this.categoryOffers) {
      if (method === 'GET') return json({ reviewedAt: null, ...this.categoryOffers });
      const asked = ((e.body ?? {}) as { entries?: string[] }).entries ?? [];
      const entries = this.categoryOffers.templates.flatMap((t) => t.add).filter((a) => asked.includes(a.presetKey));
      const added = entries.map((a) => Object.assign(category(this.serial++, a.name), { group: a.group }));
      this.categories.push(...added);
      this.categoryOffers.templates.forEach((t) => (t.add = t.add.filter((a) => !asked.includes(a.presetKey))));
      return json({ added, restored: [], archived: [], reviewedAt: null });
    }
    if (resource === 'expense-categories' && id === 'review' && method === 'POST' && this.categoryOffers) {
      const b = (e.body ?? {}) as { outcome: 'done' | 'skipped'; add?: string[]; archive?: string[] };
      const entries = this.categoryOffers.templates.flatMap((t) => t.add).filter((a) => (b.add ?? []).includes(a.presetKey));
      this.categories.push(...entries.map((a) => Object.assign(category(this.serial++, a.name), { group: a.group })));
      for (const c of this.categories) if ((b.archive ?? []).includes(c.id)) c.archived = true;
      if (b.outcome === 'done') this.getStarted?.done.add('categories');
      return json({ added: [], restored: [], archived: [], reviewedAt: b.outcome === 'done' ? new Date().toISOString() : null });
    }
    if (resource === 'expense-categories' && method === 'GET') {
      const asked = e.headers['accept-language'];
      const lang = asked === 'en' || asked === 'ar' || asked === 'he' ? asked : language;
      const withArchived = q('includeArchived') === 'true';
      const live = (c: ReturnType<typeof category>) => this.expenses.filter((x) => x.categoryId === c.id).length;
      // MUT-2138: a seeded category names itself in the other languages too (`otherNames`), so a picker finds it by any of them.
      return json({
        items: this.categories.filter((c) => withArchived || !c.archived).map(({ nameAr, nameHe, ...c }: ReturnType<typeof category> & { nameAr?: string; nameHe?: string }) => {
          const shown = nameAr && lang === 'ar' ? nameAr : c.name;
          const names = nameAr ? [c.name, nameAr, ...(nameHe ? [nameHe] : [])] : [];
          return { ...c, name: shown, otherNames: names.filter((n) => n !== shown), expenseCount: live(c) };
        }),
      });
    }
    // MUT-964: the category editor's writes. A name in use (any letter case) answers 409 CATEGORY_NAME_TAKEN.
    if (resource === 'expense-categories' && method === 'POST') {
      const b = (e.body ?? {}) as { name: string; groupKey?: keyof typeof CATEGORY_GROUPS };
      const twin = this.categories.find((c: ReturnType<typeof category> & { nameAr?: string; nameHe?: string }) => [c.name, c.nameAr, c.nameHe].some((n) => n && n.toLowerCase() === b.name.toLowerCase()));
      if (twin) return json({ error: { code: 'CONFLICT', message: 'taken', details: { reason: 'CATEGORY_NAME_TAKEN', existingId: twin.id } } }, 409);
      const made = { ...category(this.serial++, b.name), otherNames: [] as string[] };
      const group = CATEGORY_GROUPS[b.groupKey ?? 'other'] ?? CATEGORY_GROUPS.other;
      Object.assign(made, { group: { key: group.key, order: group.order, name: group.name }, icon: group.icon });
      this.categories.push(made);
      return json(made, 201);
    }
    if (resource === 'expense-categories' && method === 'PATCH' && id) {
      const found = this.categories.find((c) => c.id === id);
      if (!found) return notFound();
      const b = (e.body ?? {}) as { name?: string; archived?: boolean };
      if (b.name !== undefined) found.name = b.name;
      if (b.archived !== undefined) found.archived = b.archived;
      found.version += 1;
      return json(found);
    }
    if (resource === 'expenses') return this.expenseAnswer(e, id, sub, subId, action);
    if (resource === 'vendors' && method === 'GET' && id) return this.vendorDetailAnswer(id);
    if (resource === 'vendors' && method === 'GET') return this.vendorAnswer(e);
    if (resource === 'expense-groups') return this.groupAnswer(e, id, sub, subId);
    if (resource === 'fx-rates' && method === 'GET') return this.fxRates === 'unavailable' ? json({ error: { code: 'FX_RATES_UNAVAILABLE', message: 'No rates' } }, 503) : json(this.fxRates);
    if (resource === 'conversions') return this.conversionAnswer(e, id);
    if (resource === 'receipts') return this.libraryAnswer(e, id, sub);
    if (resource === 'books-check') return (this.booksCheck && this.booksCheck.answer(e)) ?? notFound();
    return undefined;
  }

  /**
   * MUT-664: GET /v1/customers/{id}/statement, the ledger card, from the fake's receivables and payments in one
   * currency: charges debit, payments credit, running balance oldest first, served in the asked order. No documents.
   */
  private statementAnswer(customerId: string, q: (key: string) => string | undefined) {
    const currency = q('currency') ?? 'ILS';
    const toAmount = (minor: number) => toDecimal(minor);
    const all = this.statementRaw(customerId, currency);
    // MUT-9: the asked range, both ends inclusive, as the server's: what came before `from` is the opening balance.
    const from = q('from');
    const to = q('to');
    const raw = all.filter((x) => (!from || x.date >= from) && (!to || x.date <= to));
    let running = all.filter((x) => from && x.date < from).reduce((s, x) => s + x.debit - x.credit, 0);
    const opening = toAmount(running);
    const lines = raw.map((x) => {
      running += x.debit - x.credit;
      return { ...x.line, id: x.id, date: x.date, projectId: x.projectId ?? null, debit: toAmount(x.debit), credit: toAmount(x.credit), runningBalance: toAmount(running), documents: [], due: null };
    });
    const closing = toAmount(running);
    return json({ customerId, currency, projectId: null, from: from ?? null, to: to ?? null, asOf: '2026-10-15', openingBalance: opening, totals: { debit: toAmount(raw.reduce((s, x) => s + x.debit, 0)), credit: toAmount(raw.reduce((s, x) => s + x.credit, 0)) }, closingBalance: closing, lines: q('order') === 'desc' ? lines.reverse() : lines, nextCursor: null });
  }

  /**
   * MUT-665: the owner's link routes and the visitor's view, as the server answers them. A link's token is `tok-<id>`;
   * a turned-off link answers 410 STATEMENT_LINK_OFF to its visitor, an unknown one 404.
   */
  private statementLinkAnswer(e: Logged, resource: string, id: string | undefined, sub: string | undefined) {
    const { method } = e;
    const serialize = (l: StubStatementLink) => ({ id: l.id, currency: l.currency, language: l.language, url: `https://portal.example.test/s#tok-${l.id}`, createdAt: l.createdAt, openCount: l.openCount, lastOpenedAt: null });
    const live = (customerId: string) => this.statementLinks.filter((l) => l.customerId === customerId && l.revokedAt === null);
    if (resource === 'customers' && id && method === 'GET') return json({ links: live(id).map(serialize) });
    if (resource === 'customers' && id && method === 'POST') {
      const body = (e.body ?? {}) as { currency?: string; language?: string };
      const existing = live(id).find((l) => l.currency === body.currency);
      if (existing) return json(serialize(existing));
      const made = { id: uid(0x7, this.statementLinks.length + 1), customerId: id, currency: body.currency ?? 'ILS', language: body.language ?? 'en', createdAt: new Date().toISOString(), openCount: 0, revokedAt: null };
      this.statementLinks.push(made);
      return json(serialize(made), 201);
    }
    if (id === 'pay-event') {
      this.payEvents.push((e.body ?? {}) as Record<string, unknown>);
      return { status: 204, body: '' };
    }
    if (id === 'view' || id === 'pdf') {
      const token = String((e.body as { token?: string } | null)?.token ?? '');
      const link = this.statementLinks.find((l) => `tok-${l.id}` === token);
      if (!link) return notFound();
      if (link.revokedAt) return json({ error: { code: 'STATEMENT_LINK_OFF', message: 'off' } }, 410);
      if (id === 'pdf') return { status: 200, contentType: 'application/pdf', body: '%PDF-1.4 qa statement' };
      link.openCount += 1;
      return this.liveStatement(link);
    }
    const link = this.statementLinks.find((l) => l.id === id);
    if (!link) return notFound();
    if (method === 'DELETE') {
      link.revokedAt = new Date().toISOString();
      return json(serialize(link));
    }
    if (method === 'POST' && sub === 'restore') {
      if (live(link.customerId).some((l) => l.currency === link.currency)) return conflict('STATEMENT_LINK_REPLACED');
      link.revokedAt = null;
      return json(serialize(link));
    }
    return notFound();
  }

  /** MUT-665: POST /v1/statement-links/view, the live page's statement, from the same lines as the ledger card. */
  private liveStatement(link: StubStatementLink) {
    const raw = this.statementRaw(link.customerId, link.currency);
    let running = 0;
    const lines = raw.map((x) => {
      running += x.debit - x.credit;
      return { date: dayMonthYear(x.date), movement: x.debit > 0 ? 'Charge' : 'Payment', document: '', debit: x.debit ? shown(x.debit) : '', credit: x.credit ? shown(x.credit) : '', balance: shown(Math.abs(running)) };
    });
    const client = this.customers.find((c) => c.id === link.customerId);
    return json({
      language: link.language,
      business: { name: this.profiles[0]?.stub.name ?? 'Business', idLine: null, address: null, logo: null },
      client: { name: client?.name ?? '' },
      currency: link.currency,
      asOf: todayInJerusalem(),
      opening: '0.00',
      closing: `₪${shown(Math.abs(running))}`,
      inCredit: running < 0,
      truncatedBefore: false,
      lines,
      pay: this.publicPay,
    });
  }

  /** MUT-774: GET /v1/customer-balances: each client's closing balance per currency; a client with no movement is absent. */
  private balancesAnswer() {
    const balances: { customerId: string; currency: string; balance: string }[] = [];
    for (const c of this.customers) {
      const currencies = new Set<string>([...this.receivables.filter((r) => r.customerId === c.id).map((r) => r.currency as string), ...this.payments.filter((p) => p.customerId === c.id).map((p) => p.currency as string)]);
      if (this.issuedLines(c.id).length > 0) currencies.add('ILS');
      for (const currency of currencies) {
        const raw = this.statementRaw(c.id, currency);
        if (raw.length === 0) continue;
        balances.push({ customerId: c.id, currency, balance: toDecimal(raw.reduce((sum, x) => sum + x.debit - x.credit, 0)) });
      }
    }
    return json({ asOf: '2026-10-15', balances });
  }

  /** The ledger's lines for one client and currency, oldest first (the server's same-day order). */
  private statementRaw(customerId: string, currency: string) {
    return [
      ...this.receivables.filter((r) => r.customerId === customerId && r.currency === currency).map((r) => ({ id: r.id, date: r.postingDate as string, projectId: r.projectId as string | null, debit: toMinor(r.gross), credit: 0, line: { kind: 'CHARGE' as const, receivableId: r.id, number: (r as { number?: string }).number ?? null, outstanding: r.outstanding, origin: { type: 'ADJUSTMENT', title: r.title ?? null } } })),
      ...this.payments.filter((p) => p.customerId === customerId && p.currency === currency && p.status === 'POSTED').map((p) => ({ id: p.id, date: p.receivedOn as string, projectId: null as string | null, debit: 0, credit: toMinor(p.amount), line: { kind: 'PAYMENT' as const, paymentId: p.id, number: p.number, method: p.method, reference: (p as { reference?: string | null }).reference ?? null } })),
      ...this.payments.filter((p) => p.customerId === customerId && p.currency === currency && p.status === 'REVERSED' && p.bouncedCheque).flatMap((p) => [
        { id: p.id, date: p.receivedOn as string, projectId: null as string | null, debit: 0, credit: toMinor(p.amount), line: { kind: 'PAYMENT' as const, paymentId: p.id, number: p.number, method: p.method, reference: null as string | null } },
        { id: `${p.id}:reversal`, date: p.receivedOn as string, projectId: null as string | null, debit: toMinor(p.amount), credit: 0, line: { kind: 'PAYMENT_REVERSAL' as const, paymentId: p.id, number: p.number, receiptNumber: null, reason: 'Cheque bounced', reasonCode: 'CHEQUE_BOUNCED', cheque: { bankName: null, ...p.bouncedCheque! } } },
      ]),
      ...this.issuedLines(customerId),
    ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : LINE_RANK[a.line.kind as string]! - LINE_RANK[b.line.kind as string]!));
  }

  /**
   * MUT-643: the ledger lines issued documents make for a client, in the order the server's classifier ranks them:
   * an Owed's charge, a 320's payment, a credit note's credit, a refund's debit.
   */
  private issuedLines(customerId: string) {
    type Raw = { id: string; date: string; projectId?: string | null; debit: number; credit: number; line: Record<string, Json> };
    const out: Raw[] = [];
    for (const state of this.issuing?.values() ?? []) {
      for (const d of [...state.docs].reverse()) {
        if (d.customerId !== customerId) continue;
        const gross = toMinor(String(d.gross));
        const date = String(d.documentDate);
        if (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT') out.push({ id: `${d.id}:charge`, date, debit: gross, credit: 0, line: { kind: 'CHARGE', receivableId: d.receivableId ?? null, number: String(d.number), outstanding: '0.00', origin: { type: 'ISSUED_DOCUMENT', title: null } } });
        if (d.docType === 'TAX_INVOICE_RECEIPT') out.push({ id: `${d.id}:payment`, date, debit: 0, credit: gross, line: { kind: 'PAYMENT', paymentId: `${d.id}:payment`, number: String(d.number) } });
        if (d.docType === 'CREDIT_NOTE') out.push({ id: `${d.id}:credit`, date, debit: 0, credit: gross, line: { kind: 'CREDIT', receivableId: null, number: null } });
      }
      for (const f of state.refunds ?? []) if (f.customerId === customerId) out.push({ id: f.id, date: f.refundedOn, debit: f.amount, credit: 0, line: { kind: 'REFUND', refundId: f.id, creditNoteId: f.creditNoteId, method: f.method, reference: f.reference, number: null } });
    }
    return out;
  }

  private emailApproved = false;

  /** MUT-260: GET /v1/receipts (and counts, one, download), library uploads, approve and delete, as MUT-255 answers them. */
  private libraryAnswer(e: Logged, id: string | undefined, sub: string | undefined) {
    const library = this.libraryReceipts;
    if (!library) return notFound();
    const q = (key: string) => e.query.get(key) ?? undefined;
    // MUT-503: a receipt with a profile is that profile's only, so a move takes it from one list to the other.
    const here = e.headers['x-mutaba3a-profile'];
    const mine = (r: StubLibraryReceipt) => !r.profileId || r.profileId === here;
    const ready = library.filter((r) => r.status === 'READY' && mine(r));
    if (e.method === 'GET' && !id) {
      const { matching, rows } = this.libraryMatching(ready, q);
      const page = paged(rows, Number(q('limit') ?? 24), q('cursor'));
      return q('cursor') ? page : json({ ...(JSON.parse(page.body) as object), matchingCount: matching.length });
    }
    if (e.method === 'GET' && id === 'counts') return json({ toReview: ready.filter((r) => r.filingStatus === 'TO_REVIEW').length, filed: ready.filter((r) => r.filingStatus === 'FILED').length });
    if (e.method === 'POST' && id === 'zip-ticket') return this.zipTicketAnswer(ready, (e.body ?? {}) as { ids?: string[]; filter?: Record<string, string> });
    if (e.method === 'POST' && id === 'uploads') {
      const b = e.body as { filename: string; mimeType: StubLibraryReceipt['mimeType']; sizeBytes: number; batchId?: string };
      this.booksCheck?.noteUpload(b.batchId);
      const made = libraryReceipt(0, { id: this.nextId(0xb), filename: b.filename, mimeType: b.mimeType, sizeBytes: b.sizeBytes, status: 'PENDING_UPLOAD', receivedOn: this.today, completedAt: null });
      // MUT-574: the stand-in reader. A file named like invoice-245024664.pdf is read with that allocation number, its total
      // and its date; "-short" reads a lower total (the scan differs); a file with no nine digits in its name reads none.
      const named = /(\d{9})/.exec(b.filename)?.[1];
      if (named) {
        const short = /-short/.test(b.filename);
        made.suggested = { readerVersion: 'ocr-1', allocationNumber: { value: named, source: 'ocr', confidence: 0.9 }, totalMinor: { value: short ? '700000' : '708000', source: 'ocr', confidence: 0.9 }, currency: { value: 'ILS', source: 'ocr', confidence: 0.9 }, date: { value: '2026-09-02', source: 'ocr', confidence: 0.9 }, vendorName: { value: 'Acme Digital Ltd.', source: 'ocr', confidence: 0.9 }, registrationNo: { value: '516123452', source: 'ocr', confidence: 0.9 } };
      }
      library.unshift(made);
      return json({ receipt: made, upload: { url: `${STORAGE}/upload/${made.id}`, method: 'PUT', headers: { 'Content-Type': b.mimeType }, expiresAt: '2099-01-01T00:00:00Z' } }, 201);
    }
    if (e.method === 'POST' && sub === 'file' && id) {
      // MUT-574: a To-review receipt onto an expense that exists (MUT-389).
      const target = library.find((r) => r.id === id && mine(r));
      const onto = this.expenses.find((x) => x.id === (e.body as { expenseId: string }).expenseId);
      if (!target || !onto) return notFound();
      target.filingStatus = 'FILED';
      target.expenseId = onto.id;
      return json({ expense: listed(onto), receipt: target });
    }
    if (e.method === 'POST' && sub === 'refile' && id) return this.refileAnswer(id, (e.body as { expenseId: string | null }).expenseId);
    const found = library.find((r) => r.id === id && mine(r));
    if (!found) return notFound();
    if (e.method === 'GET' && !sub) return json({ ...found, ...(this.booksCheck?.checksFor(found.id) ? { checks: this.booksCheck.checksFor(found.id) } : {}), vendorDefaults: this.receiptVendorDefaults(found, here) });
    if (e.method === 'PATCH' && !sub) {
      // MUT-1421: the kind as the person says it, To-review files only.
      if (found.filingStatus === 'FILED') return json({ error: { code: 'CONFLICT', message: 'Already filed', details: { reason: 'RECEIPT_ALREADY_FILED' } } }, 409);
      if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
      Object.assign(found, { documentKind: (e.body as { documentKind: string }).documentKind, version: found.version + 1 });
      return json(found);
    }
    if (e.method === 'POST' && sub === 'move') return this.moveAnswer(found, here, (e.body as { profileId: string }).profileId);
    if (e.method === 'DELETE' && !sub) {
      library.splice(library.indexOf(found), 1);
      return { status: 204, body: '' };
    }
    if (e.method === 'POST' && sub === 'complete') {
      found.status = 'READY';
      found.completedAt = STAMP;
      return json(found);
    }
    if (e.method === 'GET' && sub === 'download') {
      if (found.status !== 'READY') return json({ error: { code: 'VALIDATION_FAILED', message: 'Not ready', details: { reason: 'ATTACHMENT_NOT_READY' } } }, 422);
      if (q('variant') === 'thumbnail') {
        // MUT-1332: the server-made WebP preview, inline; a 1×1 PNG stands in for it so the card's <img> decodes.
        if (!found.hasThumbnail) return json({ error: { code: 'NOT_FOUND', message: 'This receipt has no preview', details: { reason: 'THUMBNAIL_UNAVAILABLE' } } }, 404);
        return json({ url: `${STORAGE}/library/${found.id}?mime=image/png&disposition=inline&name=thumb.webp&thumb=1`, expiresAt: '2099-01-01T00:00:00Z', filename: 'thumb.webp', mimeType: 'image/webp' });
      }
      const disposition = q('disposition') === 'inline' ? 'inline' : 'attachment';
      return json({ url: `${STORAGE}/library/${found.id}?mime=${encodeURIComponent(found.mimeType)}&disposition=${disposition}&name=${encodeURIComponent(found.filename)}`, expiresAt: '2099-01-01T00:00:00Z', filename: found.filename, mimeType: found.mimeType });
    }
    if (e.method === 'POST' && sub === 'approve') {
      if (found.filingStatus === 'FILED') return json({ error: { code: 'CONFLICT', message: 'Already filed', details: { reason: 'RECEIPT_ALREADY_FILED', expenseId: found.expenseId } } }, 409);
      if (found.status !== 'READY') return json({ error: { code: 'VALIDATION_FAILED', message: 'Not ready', details: { reason: 'ATTACHMENT_NOT_READY' } } }, 422);
      const b = { ...(e.body as Json) };
      delete b.suggested;
      delete b.captureSource;
      // MUT-1219: `fileWith` files the pair's other documents onto the new expense and applies the R2 finding.
      const fileWith = Array.isArray(b.fileWith) ? (b.fileWith as string[]) : [];
      delete b.fileWith;
      const made = { ...expense(this.serial++, { amount: String(b.amount), currency: b.currency as Currency }), ...b, id: this.nextId(0x9), receipts: [] as StubReceipt[] } as StubExpense;
      delete (made as { vendorDetails?: unknown }).vendorDetails;
      if (fileWith.length > 0) {
        this.booksCheck?.applyPair(found.id);
        for (const other of library.filter((x) => fileWith.includes(x.id))) Object.assign(other, { filingStatus: 'FILED', expenseId: made.id });
      }
      const vatIn = (b.vat as VendorVatStub | null | undefined) ?? null;
      made.vat = splitExpenseVat(made.amount, made.currency as Currency, vatIn);
      stampAllocationNumber(made);
      made.vendorId = this.linkVendor(made.vendor, made.categoryId, { currency: made.currency, vat: vatIn });
      this.expenses.unshift(made);
      // MUT-2410: a receipt paid by cheque records its cheque with the expense.
      if (b.cheque) this.chequesFake?.recordIssued(b.cheque as Json, { amount: made.amount, currency: made.currency, vendor: made.vendor ?? null, expenseId: made.id });
      Object.assign(found, { filingStatus: 'FILED', expenseId: made.id, approvedAt: STAMP, version: found.version + 1, approved: { occurredOn: made.occurredOn, amountMinor: '0', currency: made.currency, vendor: made.vendor, categoryId: made.categoryId } });
      // MUT-1142: true once per account, on the first approved receipt that came by email.
      const firstEmailApproval = found.source === 'email' && !this.emailApproved;
      if (found.source === 'email') this.emailApproved = true;
      return json({ expense: listed(made), receipt: found, firstEmailApproval }, 201);
    }
    return undefined;
  }

  /**
   * MUT-589 (ADR-255): the expense move's preview (`expectedVersion` null) and the move, as the server answers them:
   * the same profile 422, a profile not the person's 404, a lapsed target 402, a stale version 409; the move takes the
   * expense and its filed library receipts to the target, with the seeded changes.
   */
  private expenseMoveAnswer(found: StubExpense, from: string | undefined, to: string, expectedVersion: number | null) {
    if (to === from) return json({ error: { code: 'VALIDATION_FAILED', message: 'Same profile', details: { reason: 'SAME_PROFILE' } } }, 422);
    const target = this.profiles.find((p) => p.stub.id === to)?.stub;
    if (!target) return json({ error: { code: 'NOT_FOUND', message: 'No such profile', details: { reason: 'PROFILE_NOT_FOUND' } } }, 404);
    const state = target.billing?.state;
    if (state === 'READ_ONLY' || state === 'LOCKED') return json({ error: { code: 'SUBSCRIPTION_LAPSED', message: 'Lapsed', details: { profileId: to, state, source: target.billing?.source ?? 'NONE', until: null } } }, 402);
    const filed = (this.libraryReceipts ?? []).filter((r) => r.expenseId === found.id && r.status === 'READY');
    const changes = this.expenseMoveChanges;
    if (expectedVersion === null) return json({ changes, receiptCount: filed.length + found.receipts.filter((r) => r.status === 'READY').length, expenseVersion: found.version });
    if (expectedVersion !== found.version) return conflict('VERSION_MISMATCH');
    Object.assign(found, { profileId: to, version: found.version + 1 });
    for (const r of filed) Object.assign(r, { profileId: to, version: r.version + 1 });
    return json({ expense: found, fromProfileId: from, changes });
  }

  /**
   * MUT-1328: POST /v1/receipts/{id}/refile, as the server answers it: a receipt on an expense (or in the library) moves
   * onto another expense, or back to To review for null; an unknown receipt or expense is 404. Answers the receipt.
   */
  private refileAnswer(receiptId: string, to: string | null) {
    const target = to ? this.expenses.find((x) => x.id === to) : null;
    if (to && !target) return json({ error: { code: 'NOT_FOUND', message: 'No such expense', details: { reason: 'EXPENSE_NOT_FOUND' } } }, 404);
    const source = this.expenses.find((x) => x.receipts.some((r) => r.id === receiptId));
    const onExpense = source?.receipts.find((r) => r.id === receiptId);
    if (source && onExpense) {
      source.receipts.splice(source.receipts.indexOf(onExpense), 1);
      if (target) {
        target.receipts.push({ ...onExpense, expenseId: target.id });
        return json({ ...onExpense, expenseId: target.id, filingStatus: 'FILED' });
      }
      const back = libraryReceipt(0, { id: onExpense.id, filename: onExpense.filename, mimeType: onExpense.mimeType as StubLibraryReceipt['mimeType'], sizeBytes: onExpense.sizeBytes, receivedOn: this.today });
      (this.libraryReceipts ?? []).unshift(back);
      return json(back);
    }
    const inLibrary = (this.libraryReceipts ?? []).find((r) => r.id === receiptId);
    if (!inLibrary) return json({ error: { code: 'NOT_FOUND', message: 'No such receipt', details: { reason: 'RECEIPT_NOT_FOUND' } } }, 404);
    Object.assign(inLibrary, { expenseId: to, filingStatus: to ? 'FILED' : 'TO_REVIEW', version: inLibrary.version + 1 });
    return json(inLibrary);
  }

  /** MUT-503: POST /v1/receipts/{id}/move, as the server answers it: filed 409, a lapsed target 402, else moved. */
  private moveAnswer(found: StubLibraryReceipt, from: string | undefined, to: string) {
    if (found.filingStatus === 'FILED') return json({ error: { code: 'CONFLICT', message: 'Already filed', details: { reason: 'RECEIPT_ALREADY_FILED', expenseId: found.expenseId } } }, 409);
    const target = this.profiles.find((p) => p.stub.id === to)?.stub;
    if (!target || to === from) return json({ error: { code: 'NOT_FOUND', message: 'No such profile', details: { reason: 'PROFILE_NOT_FOUND' } } }, 404);
    const state = target.billing?.state;
    if (state === 'READ_ONLY' || state === 'LOCKED') return json({ error: { code: 'SUBSCRIPTION_LAPSED', message: 'Lapsed', details: { profileId: to, state, source: target.billing?.source ?? 'NONE', until: null } } }, 402);
    Object.assign(found, { profileId: to, version: found.version + 1, approved: null, approvedAt: null });
    return json({ receipt: found, fromProfileId: from });
  }

  /** A list row: the receipt and, when filed on an expense that still exists, that expense's summary (MUT-258). */
  /** MUT-1335: the library's rows under the filters (a list query or a zip request's filter), and in the requested order. */
  private libraryMatching(ready: StubLibraryReceipt[], q: (key: string) => string | undefined) {
    const status = q('filingStatus');
    // MUT-1335: the invoice and upload date ranges, No date yet and the invoice-date sort, as the server answers them.
    const [invFrom, invTo, upFrom, upTo] = [q('invoiceFrom'), q('invoiceTo'), q('uploadedFrom') ?? q('from'), q('uploadedTo') ?? q('to')];
    const sort = q('sort');
    const matching = ready
      .filter((r) => !status || r.filingStatus === status)
      .map((r) => this.libraryItem(r))
      .filter((r) => (!upFrom || r.receivedOn >= upFrom) && (!upTo || r.receivedOn <= upTo))
      .filter((r) => (q('invoice') === 'none' ? r.invoiceOn === null : true))
      .filter((r) => (!invFrom && !invTo) || (r.invoiceOn !== null && (!invFrom || r.invoiceOn >= invFrom) && (!invTo || r.invoiceOn <= invTo)));
    const dated = (r: { invoiceOn: string | null }) => r.invoiceOn ?? '';
    const rows = sort ? [...matching].sort((a, b) => (a.invoiceOn === null ? 1 : b.invoiceOn === null ? -1 : sort === 'invoice_asc' ? dated(a).localeCompare(dated(b)) : dated(b).localeCompare(dated(a)))) : matching;
    return { matching, rows };
  }

  /** MUT-1333 over MUT-1336: the receipts zip's tickets, by ticket, and the zip the stream answers with. */
  private readonly zipTickets = new Map<string, ReturnType<FakeApi['libraryItem']>[]>();
  private zipTicketAnswer(ready: StubLibraryReceipt[], body: { ids?: string[]; filter?: Record<string, string> }) {
    const rows = body.ids ? body.ids.map((id) => ready.find((r) => r.id === id)).filter((r): r is StubLibraryReceipt => Boolean(r)).map((r) => this.libraryItem(r)) : this.libraryMatching(ready, (key) => body.filter?.[key]).matching;
    if (body.ids && rows.length < body.ids.length) return json({ error: { code: 'NOT_FOUND', message: 'No such receipt', details: { reason: 'RECEIPT_NOT_FOUND' } } }, 404);
    if (rows.length > 200) return json({ error: { code: 'VALIDATION_FAILED', message: 'too large', details: { reason: 'SELECTION_TOO_LARGE', count: rows.length, bytes: rows.length * 2048, maxCount: 200, maxBytes: 524_288_000 } } }, 422);
    const ticket = `qa-zip-${this.zipTickets.size + 1}`;
    this.zipTickets.set(ticket, rows);
    return json({ ticket, expiresAt: new Date(Date.now() + 120_000).toISOString(), count: rows.length, skipped: 0, bytes: rows.length * 2048 });
  }

  private zipStreamAnswer(ticket: string) {
    const rows = this.zipTickets.get(ticket);
    if (!rows) return notFound();
    const entries = rows.map((r, i) => ({ name: `receipts/${r.invoiceOn ?? r.receivedOn}-${r.filename.replace(/\.[^.]*$/, '')}-${i + 1}${/\.[^.]*$/.exec(r.filename)?.[0] ?? ''}`, data: Buffer.from(`qa ${r.id}`) }));
    const csv = ['Invoice date,Upload date,File name,File', ...rows.map((r, i) => `${r.invoiceOn ?? ''},${r.receivedOn},${r.filename},${entries[i]!.name}`)].join('\r\n') + '\r\n';
    const body = storeZip([...entries, { name: 'index.csv', data: Buffer.from(`\ufeff${csv}`) }]);
    return { status: 200, contentType: 'application/zip', headers: { 'Content-Disposition': `attachment; filename="mtb3a-receipts-${rows.length}.zip"` }, body };
  }

  private libraryItem(r: StubLibraryReceipt) {
    const x = r.expenseId ? this.expenses.find((e) => e.id === r.expenseId) : undefined;
    const checks = this.booksCheck?.checksFor(r.id);
    // MUT-1335: the invoice date: the filed expense's date, else the date read from the receipt, else none.
    const read = (r.suggested as { date?: { value?: string } } | null)?.date?.value;
    const invoiceOn = x ? x.occurredOn : read && /^\d{4}-\d{2}-\d{2}$/.test(read) ? read : null;
    return { ...r, ...(checks ? { checks } : {}), invoiceOn, expense: x ? { vendor: x.vendor, title: x.title, amount: x.amount, currency: x.currency, occurredOn: x.occurredOn, categoryId: x.categoryId } : null };
  }

  /** MUT-237: a wrong current password is refused; a correct one replaces it, as the server does. */
  /** MUT-333: 30 days from now, as the server counts it. */
  /**
   * MUT-647: invoices issued elsewhere, the way the server answers them: read (nothing kept), attach (one per entry;
   * 409 EXTERNAL_INVOICE_EXISTS, 409 ISSUED_HERE for an Owed MTB3A issued), list by entry, open the file, remove.
   */
  private externalAnswer(e: Logged, state: StubIssuing, sub: string | undefined, subId: string | undefined) {
    const { method, query: q } = e;
    if (sub === 'read' && method === 'POST') return json(this.externalReading);
    if (!sub && method === 'POST') {
      const entryKind = q.get('entryKind') ?? '';
      const entryId = q.get('entryId') ?? '';
      const owed = entryKind === 'OWED' ? this.receivables.find((r) => r.id === entryId) : undefined;
      const received = entryKind === 'RECEIVED' ? this.payments.find((p) => p.id === entryId) : undefined;
      if (!owed && !received) return notFound();
      if (owed?.origin === 'ISSUED_DOCUMENT') return conflict('ISSUED_HERE');
      const live = state.external.find((x) => x.entryKind === entryKind && x.entryId === entryId);
      if (live) return json({ error: { code: 'CONFLICT', message: 'exists', details: { reason: 'EXTERNAL_INVOICE_EXISTS', externalInvoiceId: live.id } } }, 409);
      const made = {
        id: uid(0xe7, state.external.length + 1),
        entryKind,
        entryId,
        attachmentId: uid(0xe8, state.external.length + 1),
        number: q.get('number') ?? '',
        documentDate: q.get('documentDate') ?? '',
        filename: q.get('filename') ?? 'invoice',
        mimeType: e.headers['content-type'] ?? 'application/pdf',
        sizeBytes: e.raw?.length ?? 0,
        createdAt: STAMP,
      };
      state.external.push(made);
      return json(made, 201);
    }
    if (!sub && method === 'GET') {
      const ids = new Set((q.get('entryIds') ?? '').split(',').filter(Boolean));
      return json({ items: state.external.filter((x) => x.entryKind === q.get('entryKind') && ids.has(x.entryId)) });
    }
    const found = state.external.find((x) => x.id === sub);
    if (!found) return notFound();
    if (subId === 'file' && method === 'GET') return json({ url: `${STORAGE}/external/${found.id}?disposition=inline`, expiresAt: '2099-01-01T00:00:00Z', filename: found.filename, mimeType: found.mimeType });
    if (!subId && method === 'DELETE') {
      state.external = state.external.filter((x) => x !== found);
      return { status: 204, body: '' };
    }
    return notFound();
  }

  /** MUT-646: the invoicing setup's routes, the way the server answers them (the gate's own rules: details and numbering). */
  private mailPrefsAnswer(id: string, method: string, body: unknown) {
    const state = this.mailPrefs;
    if (!state) return notFound();
    if (id === 'monthly-summary-mail') {
      if (method === 'PATCH') state.monthlySummary = Boolean((body as { on?: boolean } | undefined)?.on);
      return json({ on: state.monthlySummary });
    }
    if (method === 'PUT') {
      const change = body as { category: 'accountantNotices' | 'periodNotices' | 'dailyCheckin' | 'productNews' | 'weeklyGuide'; on: boolean };
      state[change.category] = change.on;
      return json({ category: change.category, on: change.on });
    }
    return json({ accountantNotices: { on: state.accountantNotices }, periodNotices: { on: state.periodNotices }, dailyCheckin: { on: state.dailyCheckin }, productNews: { on: state.productNews }, weeklyGuide: state.weeklyGuide === undefined ? null : { on: state.weeklyGuide } });
  }

  /** MUT-676: GET /v1/me/get-started and POST …/dismiss. The invoicing step follows the setup the person finishes (details and numbering), never a flag. */
  /** MUT-604: GET /v1/profiles/{id}/period-status for the seeded reminders. */
  private periodStatus(profileId: string) {
    const state = this.reminders ?? { rhythm: null, previous: null, accountant: 'none' as const, askAnswered: true };
    const unset = state.rhythm === null;
    return {
      profileId,
      rhythm: unset ? { kind: null, setBy: null, recordsDueDay: 15, effectiveKind: 'NONE', editable: true } : { ...state.rhythm, effectiveKind: state.rhythm!.kind === 'UNSURE' ? 'NONE' : state.rhythm!.kind, editable: state.rhythm!.setBy !== 'ACCOUNTANT' },
      period: state.previous ? { previous: state.previous, current: null } : null,
      counts: { unsorted: 0, receiptsToReview: 0, overdueClients: 0 },
      countsAsOf: new Date().toISOString(),
      accountant: { state: state.accountant },
      prompts: { rhythm: { timesShown: 0, hiddenUntil: null, lastAnswer: null, stoppedAt: null, due: unset && !state.askAnswered }, inviteAccountant: { timesShown: 0, hiddenUntil: null, lastAnswer: this.inviteOffer?.answer ?? null, stoppedAt: this.inviteOffer?.answer === 'stop' || this.inviteOffer?.answer === 'accept' ? '2026-11-27T09:00:00.000Z' : null, due: this.inviteOffer ? this.inviteOffer.answer === null : true } },
      schedulesReminders: true,
      reminderDefaults: { slot: 'morning', caps: { perDay: 1, perWeek: 2 }, flags: { reminders: this.reminders !== null, dailyCheckin: true } },
      vatDetailed: this.vatDetailed,
    };
  }

  private getStartedAnswer(method: string, sub: string | undefined) {
    const state = this.getStarted;
    if (!state) return notFound();
    if (method === 'POST' && sub === 'dismiss') state.dismissed = true;
    else if (!(method === 'GET' && !sub)) return notFound();
    const invoicingDone = [...(this.issuing?.values() ?? [])].some((setup) => !!setup.issuer && setup.numbering) || (this.issuing?.size === 0 && this.invoicingReady);
    return json({ steps: state.steps.map((id) => ({ id, done: id === 'invoicing' ? invoicingDone : state.done.has(id) })), dismissed: state.dismissed });
  }

  private issuingAnswer(e: Logged, resource: string, id: string | undefined, sub: string | undefined, subId?: string, action?: string) {
    const profileId = e.headers['x-mutaba3a-profile'];
    const profile = this.profiles.find((p) => p.stub.id === profileId);
    if (!this.issuing || !profile || profile.stub.type === 'PERSONAL') return notFound();
    let state = this.issuing.get(profileId!);
    if (!state) {
      state = { issuer: null, logo: profile.stub.hasLogo ? { type: 'image/png', bytes: PNG_1PX } : null, signImages: { signature: null, stamp: null }, introSeen: false, numbering: false, defaults: false, starts: {}, docs: [], owed: new Map(), external: [] };
      if (this.invoicingReady) {
        state.issuer = { ...ISSUER_DEFAULTS, bankDetails: this.issuerBankDetails, offerAfterSave: this.offerAfterSave, legalName: 'Nour Studio Ltd.', vatId: '516123452', dealerType: 'COMPANY', address: '12 Hermon St', city: 'Nazareth', phone: this.issuerWithoutContact ? null : '0501234567', email: null, website: null, version: 1 };
        Object.assign(state, { introSeen: true, numbering: true, defaults: true });
      } else if (this.invoicingDetailsOnly) {
        state.issuer = { ...ISSUER_DEFAULTS, bankDetails: this.issuerBankDetails, offerAfterSave: this.offerAfterSave, legalName: 'Nour Studio Ltd.', vatId: '516123452', dealerType: 'COMPANY', address: '12 Hermon St', city: 'Nazareth', phone: '0501234567', email: null, website: null, version: 1 };
        state.introSeen = true;
      }
      (this.issuedSeeds[profileId!] ?? []).forEach((d, i) => {
        const id = uid(0xd0, 500 + i);
        if (d.noEmail) this.noEmailDocs.add(id);
        const settled = d.settlement ?? 'PAID';
        // MUT-1975: a seeded quote carries its own lines (before VAT), owes nothing and stands until its valid-until.
        // MUT-2171: a seeded delivery note carries quantities and units, owes nothing and prints no money.
        if (d.docType === 'DELIVERY_NOTE') {
          const totals = this.composeDoc({ docType: 'DELIVERY_NOTE', pricesIncludeVat: false, lines: (d.note?.lines ?? [{ description: 'Goods', quantity: '1', unit: '' }]).map((l) => ({ description: l.description, kind: 'GOODS', quantity: l.quantity, unit: l.unit })) });
          state.docs.push({
            ...totals, style: 'PROFESSIONAL', ink: 'BLACK', issuer: state.issuer ?? {}, notes: null, paymentId: null, refundId: null,
            id, docType: 'DELIVERY_NOTE', number: d.number, documentDate: d.documentDate, issuedAt: `${d.documentDate}T10:00:00.000Z`, currency: 'ILS', language: 'en',
            customerId: d.customerId ?? null, customer: { name: d.customerName, address: 'Wadi Rd 4' }, allocationNumber: null, allocationSource: null, receivableId: null, originalId: null, paymentDetails: null, coreVersion: '1.0.0',
            exitTime: d.note?.exitTime ?? null,
            deliveryNote: { pricesShown: false, status: d.note?.cancelled ? 'CANCELLED' : 'ISSUED', cancellation: d.note?.cancelled ? { number: 1, displayNumber: 'CX-0001', cancelledAt: `${d.documentDate}T12:00:00.000Z`, reason: null } : null },
            delivery: { state: d.delivery ?? 'NOT_SENT', at: null, channel: null, to: null, emailState: null, sendCount: 0 },
          });
          return;
        }
        if (d.docType === 'QUOTE') {
          const totals = this.composeDoc({ docType: 'QUOTE', pricesIncludeVat: false, lines: (d.lines ?? [{ description: 'Services', unitPrice: d.gross }]).map((l) => ({ description: l.description, kind: 'SERVICE', quantity: '1', unitPrice: l.unitPrice, discount: '' })) });
          state.docs.push({
            ...totals, style: 'PROFESSIONAL', ink: 'BLACK', issuer: state.issuer ?? {}, notes: null, paymentId: null, refundId: null,
            id, docType: 'QUOTE', number: d.number, documentDate: d.documentDate, issuedAt: `${d.documentDate}T10:00:00.000Z`, currency: 'ILS', language: 'en',
            customerId: d.customerId ?? null, customer: { name: d.customerName }, allocationNumber: null, allocationSource: null, receivableId: null, originalId: null, paymentDetails: null, coreVersion: '1.0.0',
            validUntil: d.validUntil ?? addDaysIso(d.documentDate, 30),
            delivery: { state: d.delivery ?? 'NOT_SENT', at: null, channel: null, to: null, emailState: null, sendCount: 0 },
          });
          return;
        }
        state.docs.push({
          ...(d.allocationMissing ? { allocationNumberMissing: true, qaTaxId: d.allocationMissing.customerTaxId } : {}),
          ...(d.originalGivenAt ? { originalGivenAt: d.originalGivenAt } : {}),
          ...this.composeDoc({ docType: d.docType, pricesIncludeVat: true, lines: [{ description: 'Services', kind: 'SERVICE', quantity: '1', unitPrice: d.gross, discount: '' }] }),
          style: 'PROFESSIONAL', ink: 'BLACK', issuer: state.issuer ?? {}, notes: null, paymentId: null, refundId: null,
          id, docType: d.docType, number: d.number, documentDate: d.documentDate, issuedAt: `${d.documentDate}T10:00:00.000Z`, currency: 'ILS', language: 'en',
          customerId: d.customerId ?? null, customer: { name: d.customerName }, gross: d.gross, net: d.gross, allocationNumber: null, allocationSource: null,
          receivableId: null, originalId: null, paymentDetails: null, coreVersion: '1.0.0',
          settlement: settled, settled: settled === 'PAID' ? d.gross : '0.00', outstanding: settled === 'PAID' || settled === 'CANCELLED' ? (settled === 'PAID' ? '0.00' : null) : d.outstanding ?? d.gross,
          ...(d.flow ? (JSON.parse(JSON.stringify(d.flow).replace(/\$self/g, id).replace(/\$doc:(\d+)/g, (_, n) => uid(0xd0, 500 + Number(n)))) as Record<string, Json>) : {}),
          dueDate: d.dueDate ?? null, overdue: d.overdue ?? false,
          delivery: { state: d.delivery ?? 'NOT_SENT', at: d.delivery && d.delivery !== 'NOT_SENT' ? `${d.documentDate}T11:00:00.000Z` : null, channel: d.delivery === 'SENT' || d.delivery === 'BOUNCED' ? 'EMAIL' : null, to: d.to ?? null, emailState: d.delivery === 'BOUNCED' ? 'BOUNCED' : null, sendCount: d.delivery && d.delivery !== 'NOT_SENT' ? 1 : 0 },
        });
      });
      state.events = new Map();
      state.notes = new Map();
      (this.issuedSeeds[profileId!] ?? []).forEach((d, i) => {
        const id = uid(0xd0, 500 + i);
        if (d.events) state.events!.set(id, d.events.map((ev) => this.eventOf(ev)));
        if (d.notes) state.notes!.set(id, d.notes.map((n, j) => ({ id: n.id ?? uid(0xc0, 600 + i * 10 + j), body: n.body, author: n.author ? { id: uid(0xa0, 2), name: n.author } : { id: STUB_SELF_ID, name: 'Nour' }, createdAt: n.at, editedAt: n.editedAt ?? null, mine: !n.author, deletedAt: null })));
      });
      this.issuing.set(profileId!, state);
    }
    const body = (e.body ?? {}) as Record<string, Json>;
    const ifMatch = e.headers['if-match'] === undefined ? null : Number(e.headers['if-match']);
    // MUT-1617: the server's detailsGaps: an address, a city, and a phone or an email.
    const gapsOf = (): string[] => {
      const has = (key: string) => typeof state.issuer?.[key] === 'string' && (state.issuer[key] as string).trim() !== '';
      // MUT-1964: the address and city are the profile's; the details step asks the contacts only.
      if (this.oneIdentity) return has('phone') || has('email') ? [] : ['phone|email'];
      return [...(has('address') ? [] : ['address']), ...(has('city') ? [] : ['city']), ...(has('phone') || has('email') ? [] : ['phone|email'])];
    };
    const managed = this.malafatMissing;
    const missingOf = () => (managed ? [...(managed.has('numbering') ? ['NUMBERING'] : []), ...([...managed].some((m) => m !== 'numbering') ? ['DETAILS'] : [])] : [...(state.issuer && gapsOf().length === 0 ? [] : ['DETAILS']), ...(state.numbering ? [] : ['NUMBERING']), ...((this.taxDetailsRequired || this.oneIdentity) && this.identity && (this.identity.gapsOf(profileId!).length > 0 || (this.oneIdentity && !this.addresses.has(profileId!))) ? ['TAX_IDENTITY'] : [])]);
    // MUT-727: what the server's `missingItems` says; a Partner's carry Malafat's link back to this portal.
    const partner = profile.stub.role === 'OWNER' || profile.stub.role === undefined;
    // MUT-1883: the name and address are fixed in MTB3A (Business details), for every role; the invoicing items in Malafat.
    const inMtb3a = (item: string) => item === 'firmName' || item === 'address';
    const missingItems = () =>
      [...(managed ?? [])].map((item) =>
        inMtb3a(item)
          ? { item, source: 'brand', required: true, fixIn: 'MTB3A', fixUrl: `https://portal.test/p/${profileId}/profiles/${profileId}/business` }
          : { item, source: 'invoicing', required: true, fixIn: 'MALAFAT', ...(partner ? { fixUrl: `https://haddad.malafat.app/admin/settings/invoicing?tab=invoicing&focus=${item}&returnTo=${encodeURIComponent(e.query.get('returnTo') ?? '')}` } : {}) },
      );
    const setup = () => {
      const missing = missingOf();
      const done = (ok: boolean) => (ok ? 'done' : 'todo');
      return json({
        steps: { details: done(!!state.issuer && gapsOf().length === 0 && !(managed && [...managed].some((m) => m !== 'numbering'))), logo: done(!!state.logo), defaults: done(state.defaults), numbering: done(state.numbering && !managed?.has('numbering')), taxAuthority: this.automaticAllocation(profileId!) ? 'done' : 'later' },
        canIssue: missing.length === 0,
        missing,
        fields: gapsOf(),
        ...(missing.includes('TAX_IDENTITY') ? { taxIdentityFields: this.identity!.gapsOf(profileId!), ownerRemindedAt: this.identity!.remindedAt(profileId!) } : {}),
        ...(this.oneIdentity && this.identity ? { identity: this.identityBlock(profileId!) } : {}),
        introSeen: state.introSeen,
        hasLogo: !!state.logo,
        hasSignature: !!state.signImages.signature,
        hasStamp: !!state.signImages.stamp,
        country: (state.issuer?.country as string | undefined) ?? null,
        countryLocked: this.countryLocked,
        liveJurisdictions: ['IL'],
        ...(managed ? { managedBy: 'MALAFAT', missingItems: missingItems() } : {}),
      });
    };
    const { method } = e;
    if (resource === 'business-brand') {
      // MUT-2791: the contacts before the invoicing details exist; they answer the record, without a brand version.
      if (id === 'contacts' && method === 'PUT') {
        if (state.issuer) return conflict('VERSION_MISMATCH');
        state.held = { phone: null, email: null, website: null, ...state.held, ...(e.body as object) };
        return this.brandAnswer({ ...e, method: 'GET' }, profile.stub, state, ifMatch, managed);
      }
      return this.brandAnswer(e, profile.stub, state, ifMatch, managed);
    }
    if (resource === 'issued-documents') return this.issuedAnswer(e, state, id, sub, missingOf(), gapsOf(), subId, action);
    if (resource === 'issuing') {
      if (id === 'recorded-money' && method === 'GET') return json(e.query.get('documentId') ? this.recordedMoney.onDocument : this.recordedMoney.free);
      if (id === 'external-invoices') return this.externalAnswer(e, state, sub, subId);
      if (id === 'setup' && !sub && method === 'GET') return setup();
      if (id === 'setup' && sub === 'intro-seen' && method === 'POST') {
        state.introSeen = true;
        return setup();
      }
      if (id === 'numbering' && method === 'PUT') {
        state.numbering = true;
        state.starts = { ...state.starts, ...((body.starts ?? {}) as Record<string, number>) };
        return setup();
      }
      if (id === 'letterhead' && sub === 'preview' && subId === 'pdf' && method === 'POST') return this.documentLook ? { status: 200, contentType: 'application/pdf', headers: { 'X-Page-Count': String(((body.pageLayout as { lineHeight?: number } | null | undefined)?.lineHeight ?? 0) >= 1.9 ? 2 : 1) }, body: LETTERHEAD_PDF } : notFound();
      if (id === 'due-suggestion' && method === 'GET') return json(this.dueSuggestion);
      if (id === 'type-suggestion' && method === 'GET') return json((e.query.get('customerId') ? this.typeSuggestions.byCustomer?.[e.query.get('customerId')!] : undefined) ?? this.typeSuggestions.business ?? { docType: 'TAX_INVOICE', source: 'DEFAULT' });
      // MUT-864: the owner's one choice on a held number: Cancel the invoice. The item is an ordinary row again.
      if (id === 'allocation-decisions' && method === 'POST') {
        const heldKey = String((body as { heldKey?: unknown }).heldKey ?? '');
        const entryId = heldKey.replace(/^hold-/, '');
        this.heldEntries.delete(entryId);
        const seed = this.due.items.find((d) => d.entry.id === entryId);
        if (seed) seed.held = false;
        return { status: 204, body: '' };
      }
      if (id === 'rules' && method === 'GET') return this.foreign || this.quotesOn() || this.docTypes ? json(this.foreignRules()) : notFound();
      if (id === 'styles' && method === 'GET') return json({ styles: [{ key: 'PROFESSIONAL' }, { key: 'MODERN' }, { key: 'MINIMAL' }] });
      if (id === 'uniform-file' && sub === 'transmissions') return this.uniformSendsAnswer(e, profileId!, subId);
      // MUT-569: the uniform file: the documents dated in the range, counted as the API counts them; the zip is a stand-in.
      if (id === 'uniform-file' && method === 'GET') {
        const from = e.query.get('from') ?? '';
        const to = e.query.get('to') ?? '';
        if (!state.issuer) return json({ error: { code: 'VALIDATION_FAILED', message: 'Add the business details printed on documents first', details: { reason: 'ISSUER_DETAILS_REQUIRED' } } }, 422);
        if (from > to) return json({ error: { code: 'VALIDATION_FAILED', message: 'to comes before from', details: { reason: 'PERIOD_RANGE', field: 'to' } } }, 422);
        const docs = state.docs.filter((d) => String(d.documentDate) >= from && String(d.documentDate) <= to);
        const records = 2 + docs.reduce((sum, d) => sum + 1 + (d.docType === 'RECEIPT' ? 0 : ((d.lines as Json[] | undefined)?.length ?? 1)) + (d.paymentDetails ? 1 : 0), 0);
        const filename = `OPENFRMT-${String(state.issuer.vatId)}-${from}_${to}.zip`;
        return { status: 200, contentType: 'application/zip', headers: { 'Content-Disposition': `attachment; filename="${filename}"`, 'X-Uniform-File-Documents': String(docs.length), 'X-Uniform-File-Records': String(records) }, body: 'PK qa' };
      }
      if (id === 'tax-authority') return this.taxAuthorityAnswer(e, profileId!, sub);
      // MUT-2171: the owner's Document types switch; true or false is the person's, null returns it to the reading.
      if (id === 'settings' && method === 'PATCH' && this.docTypes) {
        const asked = ((body.documentTypes ?? {}) as Record<string, boolean | null>).DELIVERY_NOTE;
        this.docTypes = asked === null || asked === undefined ? { offer: 'MORE', source: 'INFERRED' } : { offer: asked ? 'CHIP' : 'HIDDEN', source: 'PERSON' };
        return json({ counters: [], documentTypeSettings: this.documentTypeSettings() });
      }
      if (id === 'settings' && method === 'GET') {
        return json({ counters: ISSUED_DOC_TYPES.map((docType) => ({ docType, start: state.starts[docType] ?? 1, next: state.starts[docType] ?? 1, hasDocuments: false })) });
      }
      return notFound();
    }
    if (!id && method === 'GET') return state.issuer ? json(state.issuer) : json({ error: { code: 'NOT_FOUND', message: 'No business details yet', details: { reason: 'ISSUER_DETAILS_REQUIRED' } } }, 404);
    if (!id && method === 'PUT') {
      if ((ifMatch === null) !== !state.issuer || (state.issuer && state.issuer.version !== ifMatch)) return conflict('VERSION_MISMATCH');
      const kept = state.issuer ?? ISSUER_DEFAULTS;
      // MUT-2791: no details without a printable name; the first ones take the held contacts where the body has none.
      if (!state.issuer && this.oneIdentity && !body.legalName && !this.ownersCopy(profileId!).legalName) return conflict('ISSUING_SETUP_INCOMPLETE');
      const held = state.issuer ? {} : Object.fromEntries(Object.entries(state.held ?? {}).filter(([key, value]) => value && !body[key]));
      state.issuer = { ...ISSUER_DEFAULTS, ...kept, address: null, city: null, phone: null, email: null, website: null, ...this.ownersCopy(profileId!), ...body, ...held, version: (state.issuer?.version ?? 0) + 1 };
      return json(state.issuer);
    }
    if (id === 'defaults' && method === 'PUT') {
      if (!state.issuer) return json({ error: { code: 'VALIDATION_FAILED', message: 'details first', details: { reason: 'ISSUER_DETAILS_REQUIRED' } } }, 422);
      if (state.issuer.version !== ifMatch) return conflict('VERSION_MISMATCH');
      state.issuer = { ...state.issuer, paymentTermsDays: null, bankDetails: null, footerNote: null, ...body, version: state.issuer.version + 1 };
      state.defaults = true;
      return json(state.issuer);
    }
    if ((id === 'signature' || id === 'stamp') && this.documentLook) {
      if (method === 'PUT') {
        state.signImages[id] = { type: e.headers['content-type'] ?? 'image/png', bytes: e.raw ?? PNG_1PX };
        return { status: 204, body: '' };
      }
      if (method === 'DELETE') {
        state.signImages[id] = null;
        return { status: 204, body: '' };
      }
      const image = state.signImages[id];
      if (method === 'GET') return image ? { status: 200, contentType: image.type, body: image.bytes } : notFound();
    }
    if (id === 'logo') {
      if (method === 'PUT') {
        state.logo = { type: e.headers['content-type'] ?? 'image/png', bytes: e.raw ?? PNG_1PX };
        return { status: 204, body: '' };
      }
      if (method === 'DELETE') {
        state.logo = null;
        return { status: 204, body: '' };
      }
      if (method === 'GET') return state.logo ? { status: 200, contentType: state.logo.type, body: state.logo.bytes } : notFound();
    }
    return notFound();
  }

  /**
   * MUT-1883: GET|PUT /v1/business-brand: the business profile as one record, from the issuer details, the images and the
   * brand's own fields, with the tiers as the server computes them. The profile's owners (a firm's Partners) save; a
   * Bookkeeper is 403 READ_ONLY_PROFILE; a stale If-Match is 409 VERSION_MISMATCH.
   */
  private brandAnswer(e: Logged, stub: StubProfile, state: StubIssuing, ifMatch: number | null, managed: Set<string> | null) {
    const brand = (state.brand ??= { ...(this.pageLayoutSeed.customised ? { pageLayout: { pageSize: 'A4', marginTop: 2.5, marginBottom: 2.5, marginLeft: 2, marginRight: 2, bodyFont: 'Serif', headingFont: 'Plex', baseFontSize: 10.5, lineHeight: 1.4, headingScale: 'FORMAL' } } : {}), version: 0, brandColor: null, documentLanguages: ['he'], locales: {}, socialLinks: { linkedin: null, instagram: null, facebook: null, x: null }, replyToEmail: null, disclaimer: null });
    if (e.method === 'PUT') {
      if (!(stub.role === 'OWNER' || (stub.role === undefined && stub.owned !== false))) return json({ error: { code: 'FORBIDDEN', message: 'Only an owner', details: { reason: 'READ_ONLY_PROFILE' } } }, 403);
      if (e.body && 'pageLayout' in (e.body as object) && this.pageLayoutConflicts > 0) {
        this.pageLayoutConflicts -= 1;
        brand.version += 1;
        return conflict('VERSION_MISMATCH');
      }
      if (ifMatch !== brand.version) return conflict('VERSION_MISMATCH');
      const body = (e.body ?? {}) as unknown as Partial<Omit<StubBrand, 'version' | 'locales' | 'socialLinks'>> & { socialLinks?: Partial<StubBrand['socialLinks']>; locales?: Record<string, Partial<StubBrand['locales'][string]> | null> };
      const blank = { firmName: null, address: null, tagline: null };
      if (body.pageLayout !== undefined) brand.pageLayout = body.pageLayout ?? undefined;
      if (body.brandColor !== undefined) brand.brandColor = body.brandColor;
      if (body.documentLanguages !== undefined) brand.documentLanguages = body.documentLanguages;
      if (body.replyToEmail !== undefined) brand.replyToEmail = body.replyToEmail;
      if (body.disclaimer !== undefined) brand.disclaimer = body.disclaimer;
      if (body.socialLinks) brand.socialLinks = { ...brand.socialLinks, ...body.socialLinks };
      for (const [language, fields] of Object.entries(body.locales ?? {})) brand.locales[language] = fields === null ? blank : { ...blank, ...brand.locales[language], ...fields };
      brand.version += 1;
    }
    const issuer = state.issuer;
    const text = (key: string) => (typeof issuer?.[key] === 'string' && (issuer[key] as string).trim() ? (issuer[key] as string) : null);
    const contacts = issuer ? { phone: text('phone'), email: text('email'), website: text('website') } : (state.held ?? { phone: null, email: null, website: null });
    const images = { logo: !!state.logo, signature: !!state.signImages.signature, stamp: !!state.signImages.stamp };
    const address = managed?.has('address') || !text('address') ? null : { line1: text('address')!, city: text('city') ?? '' };
    const essential = [...(managed?.has('firmName') || !text('legalName') ? ['legalName'] : []), ...(address ? [] : ['address']), ...(contacts.phone || contacts.email ? [] : ['contact'])];
    const recommended = [...(images.logo ? [] : ['logo']), ...(brand.brandColor ? [] : ['brandColor']), ...(images.signature ? [] : ['signature']), ...(images.stamp ? [] : ['stamp'])];
    return json({
      profileId: stub.id,
      version: brand.version,
      identity: { legalName: text('legalName'), tradeName: null, businessType: 'COMPANY', number: text('vatId') ? { kind: 'companyNumber', last4: text('vatId')!.slice(-4) } : null, address },
      contacts,
      images,
      letterhead: issuer ? { documentStyle: issuer.documentStyle ?? 'PROFESSIONAL', ink: issuer.ink ?? 'BLACK', accent: issuer.accent ?? null, signerName: issuer.signerName ?? null, signLine: issuer.signLine ?? false, footerNote: issuer.footerNote ?? null } : null,
      brandColor: brand.brandColor,
      documentLanguages: brand.documentLanguages,
      locales: Object.entries(brand.locales).map(([locale, fields]) => ({ locale, ...fields })),
      socialLinks: brand.socialLinks,
      replyToEmail: brand.replyToEmail,
      disclaimer: brand.disclaimer,
      pageLayout: brand.pageLayout ?? { pageSize: 'A4', marginTop: 2.5, marginBottom: 2.5, marginLeft: 2, marginRight: 2, bodyFont: 'Noto Sans', headingFont: 'Noto Sans', baseFontSize: 11, lineHeight: 1.6, headingScale: 'STANDARD' },
      pageLayoutCustomised: brand.pageLayout !== undefined,
      effectivePageLayout: brand.pageLayout ?? { pageSize: 'A4', marginTop: 1.2, marginBottom: 1.8, marginLeft: 1.4, marginRight: 1.4, bodyFont: 'Plex', headingFont: 'Serif', baseFontSize: 9.5, lineHeight: 1.3, headingScale: 'STANDARD' },
      pageLayoutBounds: { marginTop: { min: 0.9, max: 5, step: 0.1 }, marginBottom: { min: 1.8, max: 5, step: 0.1 }, marginLeft: { min: 0.5, max: 5, step: 0.1 }, marginRight: { min: 0.5, max: 5, step: 0.1 }, baseFontSize: { min: 8, max: 16, step: 0.5 }, lineHeight: { min: 1, max: 2, step: 0.1 } },
      issuerVersion: issuer?.version ?? null,
      importPending: false,
      tiers: { essential, recommended, next: recommended[0] ?? null },
    });
  }

  /** MUT-1883: the business details the latest issued document on a profile was issued with (its snapshot, ADR-260). */
  issuedIssuerOf(profileId: string): Record<string, Json> | null {
    return (this.issuing?.get(profileId)?.docs[0]?.issuer as Record<string, Json> | undefined) ?? null;
  }

  /** MUT-570: issued documents as the server answers them: 18% VAT, gap-free numbers per type, an Owed per tax invoice. */

  /** MUT-2200: the papers of an issued document; a seeded document's come from its `papers` the first time they are read. */
  private papersOf(documentId: string): Array<Record<string, Json>> {
    let list = this.issuedPapers.get(documentId);
    if (!list) {
      const seed = Object.values(this.issuedSeeds).flat().find((_, i) => uid(0xd0, 500 + i) === documentId);
      list = (seed?.papers ?? []).map((p, i) => ({ id: uid(0xe0, 700 + i), kind: p.kind, number: p.number ?? null, date: p.date ?? null, filename: p.filename ?? 'paper.pdf', fileType: p.fileType ?? 'PDF', status: 'READY' }));
      this.issuedPapers.set(documentId, list);
    }
    return list;
  }

  /** MUT-2200: POST …/papers (start), …/papers/{id}/complete, …/papers/from-receipt, DELETE and the relink, as the server answers them. */
  private issuedPapersAnswer(e: Logged, documentId: string, subId?: string, action?: string) {
    const list = this.papersOf(documentId);
    const body = (e.body ?? {}) as Record<string, Json>;
    const made = (extra: Record<string, Json>) => ({ id: uid(0xe0, 800 + list.length), kind: 'OTHER', number: null, date: null, filename: 'paper.pdf', fileType: 'PDF', status: 'READY', ...extra });
    if (e.method === 'POST' && !subId) {
      const paper = made({ kind: body.kind ?? 'OTHER', number: body.number ?? null, date: body.date ?? null, filename: body.filename ?? 'paper.pdf', status: 'UPLOADING' });
      list.push(paper);
      return json({ paper, upload: { url: `${STORAGE}/upload/${String(paper.id)}`, method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2099-01-01T00:00:00Z' } }, 201);
    }
    if (e.method === 'POST' && subId === 'from-receipt') {
      const paper = made({ kind: body.kind ?? 'OTHER', number: body.number ?? null, date: body.date ?? null });
      list.push(paper);
      return json(paper, 201);
    }
    const paper = list.find((p) => p.id === subId);
    if (!paper) return json({ error: { code: 'NOT_FOUND', message: 'No such paper', details: null, requestId: 'req-qa-2200' } }, 404);
    if (e.method === 'POST' && action === 'complete') {
      paper.status = 'READY';
      return json(paper);
    }
    if (e.method === 'DELETE') {
      list.splice(list.indexOf(paper), 1);
      return json({ ok: true });
    }
    return json(paper);
  }

  private issuedAnswer(e: Logged, state: StubIssuing, id: string | undefined, sub: string | undefined, missing: string[], fields: string[] = [], subId?: string, action?: string) {
    const { method } = e;
    const pdf = { status: 200, contentType: 'application/pdf', body: '%PDF-1.4 qa' };
    // MUT-662: a transaction invoice carries its derived status and its PR-0007 number, as the server's serializer does.
    // MUT-1605 / MUT-1641: every issued document carries its state (settlement, outstanding, due date, delivery),
    // as the server's serializer does; a seed that sets any of them keeps its own value.
    const stateOf = (d: Record<string, Json>): Record<string, Json> => {
      const owed = typeof d.receivableId === 'string' ? state.owed.get(d.receivableId) : undefined;
      const settlement = d.cancellation ? 'CANCELLED' : owed ? (owed.outstanding === 0 ? 'PAID' : owed.outstanding < owed.gross ? 'PARTLY_PAID' : 'OPEN') : null;
      return {
        settled: owed ? toDecimal(owed.gross - owed.outstanding) : null,
        settlement,
        // as server/src/issuing/settlement.ts: a cancelled document owes nothing
        outstanding: owed ? (d.cancellation ? '0.00' : toDecimal(owed.outstanding)) : null,
        dueDate: null,
        overdue: false,
        delivery: { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null, sendCount: 0 },
      };
    };
    const withFacts = (raw: Record<string, Json>): Record<string, Json> => {
      const d = { ...stateOf(raw), ...raw };
      const displayNumber = d.docType === 'DELIVERY_NOTE' ? `200-${String(d.number).padStart(4, '0')}` : d.docType === 'PAYMENT_REQUEST' ? `PR-${String(d.number).padStart(4, '0')}` : d.docType === 'QUOTE' ? `QT-${String(d.number).padStart(4, '0')}` : String(d.number);
      // MUT-1975: a quote owes nothing and carries its facts; a converted document names its quote.
      const quoteFacts = d.docType === 'DELIVERY_NOTE' ? { settlement: null, settled: null, outstanding: null, dueDate: null, overdue: false, quote: null } : d.docType === 'QUOTE' ? { settlement: null, settled: null, outstanding: null, dueDate: null, overdue: false, quote: this.quoteFactsOf(state, d) } : { quote: null };
      const from = d.fromQuote as Record<string, Json> | undefined;
      const fromQuote = { fromQuote: from ? { id: from.id, number: from.number, displayNumber: from.displayNumber, mode: from.mode, percent: from.percent, covers: from.covers, outcome: from.outcome, note: from.note } : null };
      const validUntil = { validUntil: (d.validUntil as string | undefined) ?? null };
      if (d.docType !== 'PAYMENT_REQUEST') return { ...d, displayNumber, paymentRequest: null, ...quoteFacts, ...fromQuote, ...validUntil };
      const linked = state.docs.filter((x) => x.originalId === d.id && (x.docType === 'TAX_INVOICE_RECEIPT' || x.docType === 'RECEIPT')).reverse();
      const covered = linked.reduce((sum, x) => sum + toMinor(String(x.gross)), 0);
      const cancellation = (d.cancellation as Record<string, Json> | undefined) ?? null;
      const status = cancellation ? 'CANCELLED' : covered >= toMinor(String(d.gross)) ? 'PAID' : covered > 0 ? 'PARTLY_PAID' : 'UNPAID';
      return { ...d, displayNumber, paymentRequest: { status, covered: toDecimal(covered), linked: linked.map((x) => ({ id: x.id, docType: x.docType, number: x.number, gross: x.gross })), cancellation }, quote: null, ...fromQuote, ...validUntil };
    };
    // MUT-1594/1596: the list's filters (state chip, Not sent, search, month range, sort), as the server applies them.
    const matching = (q: (key: string) => string | null | undefined, withState: boolean) => {
      const text = (q('q') ?? '').trim().toLowerCase();
      return state.docs.map(withFacts).filter((d) => {
        const customer = (d.customer as { name?: string } | undefined)?.name ?? '';
        return (!q('customerId') || d.customerId === q('customerId'))
          && (!q('docType') || d.docType === q('docType'))
          && (!q('from') || String(d.documentDate) >= q('from')!)
          && (!q('to') || String(d.documentDate) <= q('to')!)
          && (!text || `${d.displayNumber} ${customer}`.toLowerCase().includes(text))
          && (q('notSent') !== 'true' || (d.delivery as { state: string }).state === 'NOT_SENT')
          && (!withState || this.issuedStateMatches(d, q('state')))
          && (q('billing') !== 'true' || this.standsForAmount(d))
          && (!withState || !q('quoteState') || QUOTE_STATE_OF[String((d.quote as { status?: string } | null)?.status)] === q('quoteState'));
      }).map((d) => (q('billing') === 'true' ? { ...d, paidBy: state.docs.filter((x) => x.originalId === d.id && (x.docType === 'TAX_INVOICE_RECEIPT' || x.docType === 'RECEIPT')).map((x) => ({ id: x.id, docType: x.docType, number: x.number, displayNumber: String(x.number) })) } : d));
    };
    const sorted = (rows: Record<string, Json>[], sort: string | null | undefined) => {
      const key = (d: Record<string, Json>) => (sort?.startsWith('amount') ? toMinor(String(d.gross)) : String(d.documentDate));
      const dir = sort?.endsWith('_asc') ? 1 : -1;
      return [...rows].sort((a, b) => (key(a) < key(b) ? -dir : key(a) > key(b) ? dir : 0));
    };
    if (method === 'GET' && !id) {
      const rows = sorted(matching((k) => e.query.get(k), true), e.query.get('sort'));
      return paged(rows, Number(e.query.get('limit') ?? 50), e.query.get('cursor') ?? undefined);
    }
    if (method === 'POST' && id === 'send-batch') return this.sendBatchAnswer(e, matching, state);
    // MUT-2799, MUT-2800: the documents without an allocation number, the check before a download or send, and Add number.
    const lackingItem = (d: Record<string, Json>): Record<string, Json> => ({ id: d.id!, docType: d.docType!, number: d.number!, documentDate: d.documentDate!, customerName: (d.customer as { name?: string }).name ?? '', customerTaxId: d.qaTaxId ?? null, currency: d.currency!, net: d.net ?? d.subtotal!, vat: d.vat!, gross: d.gross! });
    const lacking = () => state.docs.filter((d) => d.allocationNumberMissing === true);
    const requestUrl = 'https://tax.example.test/allocation';
    if (method === 'GET' && id === 'without-allocation') {
      const items = lacking().map(lackingItem);
      return json({ available: true, items, total: items.length, requestUrl });
    }
    if (method === 'POST' && id === 'download-check') {
      const b = (e.body ?? {}) as { ids?: string[]; filter?: Record<string, string> };
      const rows = b.ids ? state.docs.filter((d) => b.ids!.includes(String(d.id))) : (matching((k) => b.filter?.[k] ?? null, true) as Record<string, Json>[]);
      const given = rows.filter((d) => typeof d.originalGivenAt === 'string');
      const items = rows.filter((d) => d.allocationNumberMissing === true).map(lackingItem);
      return json({
        count: rows.length,
        copies: { original: rows.length - given.length, given: given.length, givenAt: rows.length === 1 ? (given[0]?.originalGivenAt ?? null) : null, choices: given.length > 0 ? ['COPY', 'CERTIFIED_COPY'] : [] },
        allocation: { items, total: lacking().length, requestUrl },
      });
    }
    if (method === 'POST' && id && sub === 'allocation-number') {
      const d = state.docs.find((x) => x.id === id);
      if (!d) return notFound();
      const number = String((e.body as { allocationNumber?: string }).allocationNumber ?? '');
      delete d.allocationNumberMissing;
      d.addedAllocationNumber = number;
      return json({ allocationNumber: number, remaining: lacking().length });
    }
    if (method === 'POST' && id === 'zip-ticket') {
      const b = (e.body ?? {}) as { ids?: string[]; filter?: Record<string, string> };
      const rows = b.ids ? state.docs.filter((d) => b.ids!.includes(String(d.id))) : matching((k) => b.filter?.[k] ?? null, true);
      if (rows.length > 200) return json({ error: { code: 'TOO_MANY', message: 'too many', details: { count: rows.length, max: 200 } } }, 422);
      const ticket = `qa-zip-issued-${this.issuedZips.size + 1}`;
      this.issuedZips.set(ticket, rows as Record<string, Json>[]);
      return json({ ticket, expiresAt: new Date(Date.now() + 120_000).toISOString(), count: rows.length });
    }
    if (id && sub === 'recorded-payment') {
      const d = state.docs.find((x) => x.id === id);
      const asked = this.recordedMoney.onDocument;
      const paid = (asked.payments as Array<Record<string, Json>>)[0];
      if (!d || !paid) return notFound();
      const on = method === 'POST';
      const owes = state.owed.get(String(d.receivableId));
      if (owes) owes.outstanding = on ? 0 : owes.gross;
      Object.assign(d, { settlement: on ? 'PAID' : 'OPEN', settled: on ? d.gross : '0.00', outstanding: on ? '0.00' : d.gross });
      asked.onInvoice = on ? [{ paymentId: paid.id!, number: paid.number!, amount: paid.amount!, currency: paid.currency!, receivedOn: paid.receivedOn! }] : [];
      return json(withFacts(d));
    }
    if (method === 'POST' && id && sub === 'cancel') {
      const d = state.docs.find((x) => x.id === id);
      if (!d) return notFound();
      // MUT-1975 (N5): an open or partly converted quote is cancelled the same way; a converted one has nothing left.
      if (d.docType === 'QUOTE' && (this.quoteFactsOf(state, d) as { status: string }).status === 'CONVERTED') return json({ error: { code: 'CONFLICT', message: 'converted', details: { reason: 'QUOTE_CONVERTED' } } }, 409);
      if (d.docType !== 'PAYMENT_REQUEST' && d.docType !== 'QUOTE' && d.docType !== 'DELIVERY_NOTE') return json({ error: { code: 'VALIDATION_FAILED', message: 'not a request', details: { reason: 'NOT_A_PAYMENT_REQUEST' } } }, 422);
      if (d.cancellation) return json({ error: { code: 'CONFLICT', message: 'cancelled', details: { reason: 'ALREADY_CANCELLED' } } }, 409);
      if (d.docType === 'PAYMENT_REQUEST' && (withFacts(d).paymentRequest as { linked: unknown[] }).linked.length > 0) return json({ error: { code: 'CONFLICT', message: 'has documents', details: { reason: 'PAYMENT_REQUEST_HAS_DOCUMENTS' } } }, 409);
      const number = state.docs.filter((x) => x.cancellation).length + 1;
      d.cancellation = { number, displayNumber: `CX-${String(number).padStart(4, '0')}`, cancelledAt: '2026-11-22T11:00:00.000Z', reason: ((e.body as Record<string, Json> | null)?.reason as string | null) ?? null };
      // MUT-2171: a cancelled delivery note says so in its own facts (its number stays used).
      if (d.docType === 'DELIVERY_NOTE') d.deliveryNote = { ...(d.deliveryNote as Record<string, Json>), status: 'CANCELLED', cancellation: d.cancellation as Json };
      return json(withFacts(d));
    }
    // MUT-2568: a delivery note marked not for invoice, or brought back.
    if (method === 'PUT' && id && sub === 'not-for-invoice') {
      const d = state.docs.find((x) => x.id === id && x.docType === 'DELIVERY_NOTE');
      if (!d) return notFound();
      d.deliveryNote = { ...(d.deliveryNote as Record<string, Json>), notForInvoice: (e.body as { value: boolean }).value };
      return json(withFacts(d));
    }
    if (method === 'GET' && id && sub === 'convert-start') {
      const quote = state.docs.find((x) => x.id === id);
      if (!quote) return notFound();
      const conv = this.conversionOf(state, quote, { mode: e.query.get('mode'), percent: e.query.get('percent'), amount: e.query.get('amount') }, String(e.query.get('docType')));
      if ('error' in conv) return conv.error;
      return json({ covers: toDecimal(conv.covers), remainingAfter: toDecimal(conv.remaining - conv.covers), start: conv.start });
    }
    if (id === 'preview' && method === 'POST') {
      if (sub === 'pdf') return pdf;
      const body = e.body as Record<string, Json>;
      const totals = this.composeDoc(body);
      const from = body.fromQuote as { id: string; share: Record<string, string> } | undefined;
      const quoted = from ? state.docs.find((x) => x.id === from.id) : undefined;
      const conv = from && quoted ? this.conversionOf(state, quoted, from.share, String(body.docType)) : null;
      if (conv && 'error' in conv) return conv.error;
      const fromQuote = conv ? { covers: toDecimal(conv.covers), remainingAfter: toDecimal(conv.remaining - conv.covers), amended: this.amended(conv.start, body), deltaPercent: (((toMinor(totals.gross) - conv.covers) / conv.covers) * 100).toFixed(1) } : null;
      const facts = body.docType === 'CREDIT_NOTE' ? this.creditFacts(state, body.originalId as string | undefined, toMinor(totals.gross)) : null;
      const creditNote = facts ? { outstanding: toDecimal(facts.outstanding), paid: toDecimal(facts.paid), maximum: toDecimal(facts.maximum) } : null;
      const automatic = this.automaticAllocation(String(e.headers['x-mutaba3a-profile']));
      const foreignFacts = this.foreignFacts(body, totals);
      if ('error' in foreignFacts) return foreignFacts.error;
      const skipped = this.allocationSkippedFor(body, totals.net);
      // MUT-1956 (ADR-555): a Skip (private sale) at or over the threshold takes no number: no customer was chosen.
      const noCustomer = !skipped && this.noCustomerSkipped(body, totals.net);
      return json({ ...totals, ...foreignFacts.facts, fromQuote, validUntil: body.docType === 'QUOTE' ? (body.validUntil ?? addDaysIso(String(body.documentDate), 30)) : null, creditNote, allocationSkipped: skipped ? { reason: 'CUSTOMER_NO_NUMBER' } : noCustomer ? { reason: 'NO_CUSTOMER' } : null, allocation: !skipped && this.needsAllocation(body, totals.net) ? { mode: automatic ? 'AUTOMATIC' : 'MANUAL', nextNumber: this.nextNumber(state, String(body.docType)), documentDate: body.documentDate, net: totals.net, customerTaxId: '516123452', requestUrl: 'https://www.gov.il/he/departments/israel_tax_authority/govil-landing-page', automaticOn: this.automaticOn(), automaticAvailable: !!this.taxAuthority } : null });
    }
    if (method === 'GET' && id === 'counts') {
      const all = matching((k) => e.query.get(k), false);
      const by = (v: string) => all.filter((d) => d.settlement === v).length;
      // MUT-1700: the months with documents under the list's other filters, never the month itself, newest first
      const perMonth = new Map<string, number>();
      for (const d of matching((k) => (k === 'from' || k === 'to' ? undefined : e.query.get(k)), false)) {
        const month = String(d.documentDate).slice(0, 7);
        perMonth.set(month, (perMonth.get(month) ?? 0) + 1);
      }
      const months = [...perMonth].sort(([a], [b]) => b.localeCompare(a)).map(([month, count]) => ({ month, count }));
      const quoteCount = (v: string) => all.filter((d) => d.docType === 'QUOTE' && QUOTE_STATE_OF[String((d.quote as { status?: string }).status)] === v).length;
      return json({ quotes: { open: quoteCount('open'), partly: quoteCount('partly'), converted: quoteCount('converted'), expired: quoteCount('expired'), cancelled: quoteCount('cancelled') }, all: all.length, unpaid: by('OPEN') + by('PARTLY_PAID'), overdue: all.filter((d) => d.overdue === true).length, paid: by('PAID'), cancelled: by('CANCELLED'), notSent: this.documentFeatures?.send ? all.filter((d) => (d.delivery as { state: string }).state === 'NOT_SENT').length : null, months });
    }
    if (method === 'GET' && id && !sub) {
      const d = state.docs.find((x) => x.id === id);
      if (!d) return json(null, 404);
      return json(this.extraFeatures.includes('linked_papers') ? { ...withFacts(d), papers: this.papersOf(id) } : withFacts(d));
    }
    if (id && sub === 'link-matches' && method === 'GET') return json({ items: [] });
    if (id && sub === 'papers') return this.issuedPapersAnswer(e, id, subId, action);
    if (id && (sub === 'events' || sub === 'notes')) return this.historyAnswer(e, state, id, sub, subId, action);
    if (id && sub === 'pdf') return pdf;
    if (method === 'POST' && !id) {
      if (this.issueRefusal) return json({ error: { code: this.issueRefusal.code, message: this.issueRefusal.code, details: this.issueRefusal.details ?? null, requestId: 'req-qa-1952' } }, this.issueRefusal.status);
      if (missing.length) return json({ error: { code: 'CONFLICT', message: 'setup', details: { reason: 'ISSUING_SETUP_INCOMPLETE', missing, fields } } }, 409);
      const body = e.body as Record<string, Json>;
      // MUT-727 (ADR-513 d4): on a Malafat firm a free-standing document needs its matter, a project of the document's client.
      if (this.malafatMissing && !body.fromEntry && !body.originalId && !body.appliesToDocumentId) {
        if (!body.projectId) return json({ error: { code: 'VALIDATION_FAILED', message: 'matter', details: { reason: 'MATTER_REQUIRED', field: 'projectId' } } }, 422);
        const matter = this.projects.find((p) => p.id === body.projectId);
        if (!matter || matter.customerId !== body.customerId) return json({ error: { code: 'VALIDATION_FAILED', message: 'matter', details: { reason: 'PROJECT_CUSTOMER_MISMATCH', field: 'projectId' } } }, 422);
      }
      const docType = String(body.docType);
      const totals = this.composeDoc(body);
      // MUT-1975: a conversion: the share is checked, a changed document needs its outcome, and the record is kept.
      const from = body.fromQuote as { id: string; share: Record<string, string>; outcome?: string; note?: string } | undefined;
      let conversion: Record<string, Json> | null = null;
      if (from) {
        const quoted = state.docs.find((x) => x.id === from.id);
        if (!quoted) return notFound();
        const conv = this.conversionOf(state, quoted, from.share, docType);
        if ('error' in conv) return conv.error;
        const amended = this.amended(conv.start, body);
        if (amended && from.outcome !== 'NEGOTIATED' && from.outcome !== 'COUNTER_OFFER') return json({ error: { code: 'VALIDATION_FAILED', message: 'outcome', details: { reason: 'CONVERT_OUTCOME_REQUIRED', field: 'fromQuote.outcome' } } }, 422);
        conversion = { id: from.id, number: Number(quoted.number), displayNumber: `QT-${String(quoted.number).padStart(4, '0')}`, mode: from.share.mode!, percent: from.share.mode === 'PERCENT' ? from.share.percent! : null, covers: toDecimal(conv.covers), outcome: amended ? from.outcome! : 'AS_QUOTED', note: amended ? (from.note ?? null) : null, issued: totals.gross, amended, at: new Date().toISOString() };
      }
      const number = this.nextNumber(state, docType);
      // MUT-711 (ADR-273): the number is only a preview; a manual allocation number must be for the number this one takes.
      let allocationNumber: string | null = null;
      let allocationSource: 'API' | 'MANUAL' | null = null;
      if (this.needsAllocation(body, totals.net) && this.automaticAllocation(String(e.headers['x-mutaba3a-profile'])) && !body.manualAllocation) {
        // MUT-572: connected on a paid plan, the Tax Authority answers the number (its stand-in: 9 digits from the number).
        allocationNumber = String(100_000_000 + number);
        allocationSource = 'API';
      } else if (this.needsAllocation(body, totals.net)) {
        const manual = body.manualAllocation as { number?: string; forNumber?: number } | undefined;
        if (!manual) return json({ error: { code: 'CONFLICT', message: 'needs a number', details: { reason: 'ALLOCATION_NUMBER_REQUIRED', field: 'manualAllocation', next: number, automaticOn: this.automaticOn() } } }, 409);
        const digits = String(manual.number ?? '').replace(/[\s-]/g, '');
        if (!/^\d{9}$/.test(digits)) return json({ error: { code: 'VALIDATION_FAILED', message: 'nine digits', details: { reason: 'ALLOCATION_NUMBER_INVALID', field: 'allocationNumber' } } }, 422);
        if (manual.forNumber !== number) return json({ error: { code: 'CONFLICT', message: `now ${number}`, details: { reason: 'ALLOCATION_NUMBER_MOVED', field: 'manualAllocation', requestedFor: manual.forNumber ?? null, next: number } } }, 409);
        allocationNumber = digits;
        allocationSource = 'MANUAL';
      }
      const customer = this.customers.find((c) => c.id === body.customerId);
      const docId = uid(0xd0, state.docs.length + 1);
      const gross = toMinor(totals.gross);
      let receivableId: string | null = null;
      // MUT-643: an tax invoice/receipt posts its own Owed too, paid in full on issue.
      if (docType === 'TAX_INVOICE' || docType === 'PAYMENT_REQUEST' || docType === 'TAX_INVOICE_RECEIPT') {
        receivableId = uid(0xe0, state.docs.length + 1);
        state.owed.set(receivableId, { gross, outstanding: docType === 'TAX_INVOICE_RECEIPT' ? 0 : gross, credited: 0, customerId: (body.customerId as string) ?? null, docId, postingDate: String(body.documentDate) });
      }
      const target = (body.originalId ?? body.appliesToDocumentId) as string | undefined;
      let refundId: string | null = null;
      if (target && docType === 'CREDIT_NOTE') {
        // MUT-643 (ADR-276): the cap, then what is owed, then the paid part, which needs a choice.
        const facts = this.creditFacts(state, target, gross);
        const original = state.docs.find((d) => d.id === target);
        const owed = original?.receivableId ? state.owed.get(String(original.receivableId)) : undefined;
        if (!facts || !owed) return notFound();
        if (gross > facts.maximum) return json({ error: { code: 'VALIDATION_FAILED', message: 'over the original', details: { reason: 'CREDIT_EXCEEDS_ORIGINAL', field: 'lines', maximum: String(facts.maximum) } } }, 422);
        const paidPart = body.paidPart as { mode: string; refundedOn?: string; method?: string; reference?: string | null } | undefined;
        if (facts.paid > 0 && !paidPart) return json({ error: { code: 'VALIDATION_FAILED', message: 'paid part', details: { reason: 'ORIGINAL_PAID', field: 'paidPart', outstanding: String(facts.outstanding), paid: String(facts.paid) } } }, 422);
        owed.outstanding -= facts.outstanding < gross ? facts.outstanding : gross;
        owed.credited = (owed.credited ?? 0) + gross;
        if (facts.paid > 0 && paidPart?.mode === 'REFUND') {
          refundId = uid(0xf0, (state.refunds ?? []).length + 1);
          (state.refunds ??= []).push({ id: refundId, customerId: String(body.customerId), amount: facts.paid, refundedOn: paidPart.refundedOn ?? String(body.documentDate), creditNoteId: docId, method: paidPart.method ?? 'BANK', reference: paidPart.reference ?? null });
        }
      } else if (target) {
        const original = state.docs.find((d) => d.id === target);
        const owed = original?.receivableId ? state.owed.get(String(original.receivableId)) : undefined;
        if (owed) {
          if (gross > owed.outstanding) return json({ error: { code: 'VALIDATION_FAILED', message: 'too much', details: { reason: 'EXCEEDS_OUTSTANDING' } } }, 422);
          owed.outstanding -= gross;
        }
      }
      const foreignFacts = this.foreignFacts(body, totals);
      if ('error' in foreignFacts) return foreignFacts.error;
      const doc = { ...totals, ...foreignFacts.facts, id: docId, docType, number, documentDate: body.documentDate, issuedAt: '2026-11-22T10:00:00.000Z', currency: String(body.currency ?? 'ILS'), language: body.language, style: 'PROFESSIONAL', ink: 'BLACK', customerId: body.customerId ?? null, customer: customer ? { name: customer.name } : {}, issuer: state.issuer ?? {}, notes: body.notes ?? null, originalId: target ?? (body.fromDeliveryNote as string | undefined) ?? null, paymentDetails: body.payment ?? null, allocationNumber, allocationSource, receivableId, paymentId: null, refundId, coreVersion: '1.0.0', ...(docType === 'QUOTE' ? { validUntil: (body.validUntil as string | undefined) ?? addDaysIso(String(body.documentDate), 30) } : {}), ...(docType === 'DELIVERY_NOTE' ? { exitTime: (body.exitTime as string | undefined) ?? null, deliveryNote: { pricesShown: ((body.lines ?? []) as Record<string, string>[]).some((l) => l.unitPrice !== undefined), status: 'ISSUED', cancellation: null } } : {}), ...(conversion ? { fromQuote: conversion } : {}) };
      state.docs.unshift(doc);
      return json(withFacts(doc), 201);
    }
    return notFound();
  }

  /** MUT-1975: a quote's facts as server/src/issuing/quote.ts derives them: live conversions cover, the rest remains. */
  private quoteFactsOf(state: StubIssuing, quote: Record<string, Json>): Record<string, Json> {
    const quoted = toMinor(String(quote.gross));
    const conversions = state.docs
      .filter((d) => (d.fromQuote as { id?: string } | undefined)?.id === quote.id)
      .reverse()
      .map((d) => {
        const f = d.fromQuote as Record<string, Json>;
        return { documentId: d.id, docType: d.docType, number: d.number, displayNumber: d.docType === 'PAYMENT_REQUEST' ? `PR-${String(d.number).padStart(4, '0')}` : String(d.number), mode: f.mode, percent: f.percent, covers: f.covers, issued: f.issued, amended: f.amended, outcome: f.outcome, note: f.note, live: !d.cancellation, at: f.at };
      });
    const converted = conversions.filter((c) => c.live).reduce((sum, c) => sum + toMinor(String(c.covers)), 0);
    const remaining = Math.max(0, quoted - converted);
    const validUntil = String(quote.validUntil);
    const expired = todayInJerusalem() > validUntil;
    const cancellation = (quote.cancellation as Json) ?? null;
    const status = cancellation ? 'CANCELLED' : remaining === 0 ? 'CONVERTED' : converted > 0 ? 'PARTLY_CONVERTED' : expired ? 'EXPIRED' : 'OPEN';
    return { status, expired, validUntil, quoted: toDecimal(quoted), converted: toDecimal(converted), remaining: toDecimal(remaining), conversions, cancellation };
  }

  /** MUT-1975: a conversion's share and starting lines (N1, N2), or the server's refusal. */
  private conversionOf(state: StubIssuing, quote: Record<string, Json>, share: Record<string, string | null | undefined>, docType: string): { covers: number; remaining: number; start: { lines: Record<string, Json>[]; discount: string; pricesIncludeVat: boolean } } | { error: ReturnType<typeof json> } {
    const refuse = (status: number, code: string, details: Record<string, Json>) => ({ error: json({ error: { code, message: code, details } }, status) });
    if (quote.docType !== 'QUOTE') return refuse(422, 'VALIDATION_FAILED', { reason: 'NOT_A_QUOTE' });
    const facts = this.quoteFactsOf(state, quote) as { status: string; remaining: string; converted: string };
    if (facts.status === 'CANCELLED') return refuse(409, 'CONFLICT', { reason: 'QUOTE_CANCELLED' });
    const remaining = toMinor(facts.remaining);
    if (remaining === 0) return refuse(409, 'CONFLICT', { reason: 'QUOTE_FULLY_CONVERTED' });
    const dealer = (state.issuer as { dealerType?: string } | null)?.dealerType ?? 'COMPANY';
    const targets = dealer === 'EXEMPT' ? ['PAYMENT_REQUEST', 'RECEIPT'] : ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'];
    if (!targets.includes(docType)) return refuse(422, 'VALIDATION_FAILED', { reason: 'QUOTE_TARGET_NOT_ALLOWED' });
    const quoted = toMinor(String(quote.gross));
    const covers = share.mode === 'FULL' ? remaining : share.mode === 'PERCENT' ? Math.round((quoted * Number(share.percent)) / 100) : toMinor(String(share.amount));
    if (!(covers > 0) || (share.mode === 'PERCENT' && Number(share.percent) > 100)) return refuse(422, 'VALIDATION_FAILED', { reason: 'SHARE_INVALID' });
    if (covers > remaining) return refuse(422, 'VALIDATION_FAILED', { reason: 'SHARE_EXCEEDS_REMAINING', remaining: toDecimal(remaining) });
    const number = `QT-${String(quote.number).padStart(4, '0')}`;
    const untouched = toMinor(facts.converted) === 0;
    const lines =
      share.mode === 'FULL' && untouched
        ? (quote.lines as Record<string, Json>[]).map((l) => ({ description: l.description, kind: l.kind, quantity: l.quantity, unitPrice: l.unitPrice, discount: '0.00', pricesIncludeVat: false, vatExempt: false }))
        : [{ description: share.mode === 'PERCENT' ? `${share.percent}% of quote ${number}` : share.mode === 'FULL' ? `Remaining balance of quote ${number}` : `Part of quote ${number}`, kind: 'SERVICE', quantity: '1', unitPrice: toDecimal(covers), discount: '0.00', pricesIncludeVat: true, vatExempt: false }];
    return { covers, remaining, start: { lines, discount: '0.00', pricesIncludeVat: !(share.mode === 'FULL' && untouched) } };
  }

  /** MUT-1975: the request's lines differ from the conversion's start (description, quantity, price, discount). */
  private amended(start: { lines: Record<string, Json>[] }, body: Record<string, Json>): boolean {
    const lines = (body.lines ?? []) as Record<string, string>[];
    return lines.length !== start.lines.length || lines.some((l, i) => { const s = start.lines[i]!; return l.description !== s.description || Number(l.quantity) !== Number(s.quantity) || toMinor(l.unitPrice) !== toMinor(String(s.unitPrice)) || toMinor(l.discount ?? '0') !== 0; });
  }

  /** MUT-1909: a seeded log entry as the server's serializer writes it. */
  private eventOf(ev: StubEventSeed): Record<string, Json> {
    const named = ev.by !== undefined && ev.by !== 'self' && ev.by !== 'system';
    const self = ev.by === undefined || ev.by === 'self';
    return {
      at: ev.at, kind: ev.kind,
      actorUserId: ev.by === 'system' ? null : self ? STUB_SELF_ID : uid(0xa0, 2),
      actor: ev.by === 'system' ? null : { id: self ? STUB_SELF_ID : uid(0xa0, 2), name: named ? String(ev.by) : 'Nour' },
      isSelf: self, channel: ev.channel ?? null, to: ev.to ?? null, copyIndex: ev.copyIndex ?? null,
      copyMark: ev.copyIndex === undefined ? null : ev.copyIndex === 0 ? 'ORIGINAL' : 'COPY',
      source: ev.source ?? null, amount: ev.amount ?? null, number: ev.number ?? null, docType: null,
    };
  }

  /** MUT-1909: GET …/events and the notes routes (list, add, edit, delete, restore) over each document's seeded rows. */
  private historyAnswer(e: Logged, state: StubIssuing, id: string, sub: 'events' | 'notes', subId?: string, action?: string) {
    const doc = state.docs.find((x) => x.id === id);
    if (!doc) return notFound();
    const { method } = e;
    if (sub === 'events') {
      if (method !== 'GET') return notFound();
      const seeded = state.events?.get(id);
      return json({ items: seeded ?? [this.eventOf({ kind: 'ISSUED', at: String(doc.issuedAt) })] });
    }
    const all = state.notes?.get(id) ?? [];
    state.notes?.set(id, all);
    const live = () => all.filter((n) => !n.deletedAt);
    const shown = (n: Record<string, Json>) => ({ id: n.id, body: n.body, author: n.author, createdAt: n.createdAt, editedAt: n.editedAt, mine: n.mine });
    if (!subId) {
      if (method === 'GET') return json({ items: live().map(shown) });
      if (method === 'POST') {
        const body = String(((e.body ?? {}) as { body?: string }).body ?? '').trim();
        if (body === '' || body.length > 2000) return json({ error: { code: 'VALIDATION_FAILED', message: 'length', details: { reason: 'NOTE_BODY_LENGTH' } } }, 422);
        const note = { id: uid(0xc0, 900 + all.length), body, author: { id: STUB_SELF_ID, name: 'Nour' }, createdAt: `2026-12-11T${String(10 + all.length).padStart(2, '0')}:00:00.000Z`, editedAt: null, mine: true, deletedAt: null };
        all.push(note);
        return json(shown(note), 201);
      }
      return notFound();
    }
    const note = all.find((n) => n.id === subId);
    if (!note) return notFound();
    if (!note.mine) return json({ error: { code: 'FORBIDDEN', message: 'author only', details: { reason: 'NOT_NOTE_AUTHOR' } } }, 403);
    if (method === 'PATCH') {
      note.body = String(((e.body ?? {}) as { body?: string }).body ?? '').trim();
      note.editedAt = '2026-12-11T12:00:00.000Z';
      return json(shown(note));
    }
    if (method === 'DELETE') {
      note.deletedAt = '2026-12-11T12:00:00.000Z';
      return { status: 204, body: '' };
    }
    if (method === 'POST' && action === 'restore') {
      note.deletedAt = null;
      return json(shown(note));
    }
    return notFound();
  }

  /** MUT-1594: a list state chip's rule (unpaid = open or partly paid; overdue is a subset of unpaid). */
  /** MUT-2030 (MUT-2069's `billing=true`): the documents that stand for one amount; receipts and credit notes issued against another document do not. */
  private standsForAmount(d: Record<string, Json>): boolean {
    if (d.docType === 'CREDIT_NOTE') return false;
    if (d.docType === 'PAYMENT_REQUEST') return !d.cancellation;
    if (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT') return !d.originalId;
    return true;
  }

  private issuedStateMatches(d: Record<string, Json>, state: string | null | undefined): boolean {
    if (!state) return true;
    if (state === 'unpaid') return d.settlement === 'OPEN' || d.settlement === 'PARTLY_PAID';
    if (state === 'overdue') return d.overdue === true;
    if (state === 'paid') return d.settlement === 'PAID';
    return d.settlement === 'CANCELLED';
  }

  /** MUT-1636: POST /v1/issued-documents/send-batch: a dry run plans, the real call marks each sent document Sent. */
  private sendBatchAnswer(e: Logged, matching: (q: (key: string) => string | null | undefined, withState: boolean) => Record<string, Json>[], state: StubIssuing) {
    const body = (e.body ?? {}) as { ids?: string[]; filter?: Record<string, string>; dryRun?: boolean };
    this.bulkSends.push({ dryRun: body.dryRun === true, body: body as Record<string, Json> });
    const rows = body.ids ? state.docs.filter((d) => body.ids!.includes(String(d.id))) : matching((k) => body.filter?.[k] ?? null, true);
    const skipReason = (d: Record<string, Json>) => (d.settlement === 'CANCELLED' ? 'CANCELLED' : this.noEmailDocs.has(String(d.id)) ? 'NO_EMAIL' : null);
    const skipped = rows.flatMap((d) => (skipReason(d) ? [{ id: String(d.id), reason: skipReason(d) }] : []));
    const toSend = rows.filter((d) => !skipReason(d));
    if (body.dryRun) {
      const sentBefore = toSend.filter((d) => (d.delivery as { state: string }).state === 'SENT');
      return json({ toSend: toSend.length, skipped, alreadySent: sentBefore.map((d) => ({ id: d.id, docType: d.docType, number: d.number, to: (d.delivery as { to: string | null }).to ?? 'client@example.com', at: (d.delivery as { at: string | null }).at })), capped: false, rateLimited: null });
    }
    for (const d of toSend) d.delivery = { state: 'SENT', at: '2026-12-11T09:00:00.000Z', channel: 'EMAIL', to: 'client@example.com', emailState: null, sendCount: 1 };
    return json({ sent: toSend.map((d) => ({ id: d.id, copyIndex: 1, channel: 'EMAIL', to: 'client@example.com' })), skipped });
  }

  /** MUT-1595: the zip an issued-documents ticket stands for, on the period downloads' stream. */
  private issuedZipStreamAnswer(ticket: string) {
    const rows = this.issuedZips.get(ticket);
    if (!rows) return notFound();
    const entries = rows.map((d) => ({ name: `${String(d.docType).toLowerCase()}-${d.number}.pdf`, data: Buffer.from(`%PDF-1.4 qa ${d.id}`) }));
    return { status: 200, contentType: 'application/zip', headers: { 'Content-Disposition': `attachment; filename="mtb3a-documents-${rows.length}.zip"` }, body: storeZip(entries) };
  }

  /** MUT-643: a credit note's facts against its original: still owed, the part of this credit already paid, the cap. */
  private creditFacts(state: StubIssuing, originalId: string | undefined, creditMinor: number): { outstanding: number; paid: number; maximum: number } | null {
    const original = state.docs.find((d) => d.id === originalId && (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT'));
    const owed = original?.receivableId ? state.owed.get(String(original.receivableId)) : undefined;
    if (!owed) return null;
    const maximum = owed.gross - (owed.credited ?? 0);
    const upTo = creditMinor < maximum ? creditMinor : maximum;
    return { outstanding: owed.outstanding, paid: upTo > owed.outstanding ? upTo - owed.outstanding : 0, maximum };
  }

  /** The number the next document of this type takes (gap-free per type). */
  private nextNumber(state: StubIssuing, docType: string): number {
    return (state.starts[docType] ?? 1) + state.docs.filter((d) => d.docType === docType).length;
  }

  /** MUT-711: a tax invoice of 5,000.00 or more before VAT to a client, where allocation numbers are in play here. */
  private needsAllocation(body: Record<string, Json>, net: string): boolean {
    return this.qualifiesForAllocation(body, net) && !this.allocationSkippedFor(body, net);
  }

  private qualifiesForAllocation(body: Record<string, Json>, net: string): boolean {
    return (this.manualAllocation || !!this.taxAuthority) && (body.docType === 'TAX_INVOICE' || body.docType === 'TAX_INVOICE_RECEIPT') && !!body.customerId && toMinor(net) >= 500_000;
  }

  /** MUT-1956: an invoice-receipt issued with Skip (no customer) at or over the threshold, where numbers are in play. */
  private noCustomerSkipped(body: Record<string, Json>, net: string): boolean {
    return (this.manualAllocation || !!this.taxAuthority) && body.skipCustomer === true && body.docType === 'TAX_INVOICE_RECEIPT' && toMinor(net) >= 500_000;
  }

  /** MUT-1967 (`clientsByNumber`): a qualifying invoice to a client with no number gets no allocation request. */
  private allocationSkippedFor(body: Record<string, Json>, net: string): boolean {
    return this.clientsByNumber && this.qualifiesForAllocation(body, net) && !this.customers.find((c) => c.id === body.customerId)?.taxId;
  }

  /** MUT-736: MTB3A requests the number itself: the Tax Authority is on, the plan includes it and the profile is connected. */
  private automaticAllocation(profileId: string): boolean {
    return !!this.taxAuthority && this.taxAuthority.plan !== 'starter' && this.isConnected(profileId);
  }

  /** MUT-736: the plan on which numbers would come automatically, when the plan is why they don't. */
  private automaticOn(): 'solo' | null {
    return this.taxAuthority?.plan === 'starter' ? 'solo' : null;
  }

  private isConnected(profileId: string): boolean {
    return !!this.taxAuthority && (this.taxAuthority.connected.has(profileId) || this.taxAuthority.initiallyConnected);
  }

  /** MUT-1321: send the unified files (a stand-in that keeps one row per send), list the sends, read one's answer. */
  private uniformSendsAnswer(e: Logged, profileId: string, sendId: string | undefined) {
    const rows = this.uniformSends.get(profileId) ?? [];
    if (!sendId && e.method === 'GET') return json({ transmissions: rows });
    if (!sendId && e.method === 'POST') {
      if (!this.isConnected(profileId)) return json({ error: { code: 'CONFLICT', message: 'Connect this profile to the Tax Authority first', details: { reason: 'TAX_AUTHORITY_NOT_CONNECTED' } } }, 409);
      if (this.taxAuthority?.sendRefusal) return json({ error: { code: 'VALIDATION_FAILED', message: 'Refused', details: { reason: this.taxAuthority.sendRefusal } } }, 422);
      const body = (e.body ?? {}) as { from?: string; to?: string };
      const row = { id: uid(0xf1, rows.length + 1), from: String(body.from), to: String(body.to), ini: 'Uploaded', bkm: 'Uploaded', description: null, createdAt: '2026-12-06T10:00:00.000Z', updatedAt: '2026-12-06T10:00:00.000Z' };
      this.uniformSends.set(profileId, [row, ...rows]);
      return json(row, 201);
    }
    if (sendId && e.method === 'POST' && e.path.endsWith('/refresh')) {
      const row = rows.find((r) => r.id === sendId);
      if (!row) return notFound();
      if (this.approvedSends.has(profileId)) Object.assign(row, { ini: 'Approved', bkm: 'Approved' });
      return json(row);
    }
    return notFound();
  }

  /** MUT-1321: from now on the Tax Authority's stand-in answers Approved for this profile's sends (the next read). */
  approveSends(profileId: string): void {
    this.approvedSends.add(profileId);
  }

  /** MUT-574: the registration number of the vendor an expense names, when the fake knows it (the registry's names). */
  private vendorRegistration(name: string | null): string | null {
    return name && /acme/i.test(name) ? ALLOCATION_FIXTURE.supplierTaxId : null;
  }

  /**
   * MUT-574: POST /v1/allocation-numbers/check. 245024664 is a known invoice (Acme Digital Ltd.), anything else is
   * unknown to the Tax Authority; a profile that is not connected is refused with 409, nothing sent.
   */
  private allocationCheckAnswer(profileId: string | undefined, body: AllocationCheckBody) {
    if (!this.taxAuthority) return json({ error: { code: 'NOT_FOUND', message: 'Not found', details: { reason: 'TAX_AUTHORITY_OFF' } } }, 404);
    if (!profileId || !this.isConnected(profileId)) return json({ error: { code: 'CONFLICT', message: 'Connect this profile to the Tax Authority first', details: { reason: 'TAX_AUTHORITY_NOT_CONNECTED' } } }, 409);
    const digits = String(body.allocationNumber ?? '').replace(/[\s-]/g, '').slice(-9);
    if (!/^\d{9}$/.test(digits)) return json({ error: { code: 'VALIDATION_FAILED', message: 'nine digits', details: { reason: 'ALLOCATION_NUMBER_INVALID' } } }, 422);
    if (digits !== ALLOCATION_FIXTURE.allocationNumber) return json({ status: 'couldnt_check', reason: 'unknown', mismatches: [], invoice: null });
    const f = ALLOCATION_FIXTURE;
    const x = body.expected ?? {};
    const mismatches: { field: string; expected: string; reported: string }[] = [];
    if (x.supplierTaxId && x.supplierTaxId !== f.supplierTaxId) mismatches.push({ field: 'issuer', expected: x.supplierTaxId, reported: f.supplierTaxId });
    if (x.currency === 'ILS' && x.amountMinor && x.amountMinor !== f.amountMinor) mismatches.push({ field: 'amount', expected: x.amountMinor, reported: f.amountMinor });
    if (x.currency === 'ILS' && x.vatMinor && x.vatMinor !== f.vatMinor) mismatches.push({ field: 'vat', expected: x.vatMinor, reported: f.vatMinor });
    if (x.occurredOn && x.occurredOn !== f.invoiceDate) mismatches.push({ field: 'date', expected: x.occurredOn, reported: f.invoiceDate });
    return json({ status: mismatches.length > 0 ? 'mismatch' : 'checked', reason: null, mismatches, invoice: { ...f, vendorId: null, invoiceType: 305, referenceNumber: null, currency: 'ILS' } });
  }

  /** MUT-571 + MUT-736: the Tax Authority step's routes. 404 where the Tax Authority isn't on here (no seed). */
  private taxAuthorityAnswer(e: Logged, profileId: string, sub: string | undefined) {
    const ta = this.taxAuthority;
    if (!ta) return json({ error: { code: 'NOT_FOUND', message: 'Not found', details: { reason: 'TAX_AUTHORITY_OFF' } } }, 404);
    const allowed = ta.plan !== 'starter';
    const plan = { allowed, nextPlan: allowed ? null : 'solo' };
    if (!sub && e.method === 'GET') {
      const connected = this.isConnected(profileId);
      if (!connected && ta.ended) return json({ state: 'expired', connectedAt: '2026-08-01T10:00:00.000Z', until: '2026-11-01T10:00:00.000Z', environment: 'sandbox', plan });
      if (!connected) return json({ state: 'none', connectedAt: null, until: null, environment: null, plan });
      return json({ state: allowed ? 'connected' : 'suspended', connectedAt: '2026-11-01T10:00:00.000Z', until: '2027-01-30T10:00:00.000Z', environment: 'sandbox', plan });
    }
    if (sub === 'connect' && e.method === 'POST') {
      if (!allowed) return json({ error: { code: 'PLAN_LIMIT', message: 'The Tax Authority connection is on Solo and above', details: { limit: 'taxAuthority', plan: 'starter', nextPlan: 'solo', canUpgrade: true } } }, 409);
      // The stand-in sign-in: the owner approves at once and the browser comes back to the setup, as the callback sends it.
      ta.connected.add(profileId);
      return json({ authorizeUrl: `/p/${profileId}/you/invoicing?taxAuthority=connected` });
    }
    if (!sub && e.method === 'DELETE') {
      ta.connected.delete(profileId);
      ta.initiallyConnected = false;
      return { status: 204, body: '' };
    }
    return notFound();
  }

  /** MUT-711 (AC3): another session issues a tax invoice now, taking the number a preview showed. */
  issueElsewhere(profileId: string, docType = 'TAX_INVOICE'): number {
    const state = this.issuing?.get(profileId);
    if (!state) throw new Error('open the profile first');
    const number = this.nextNumber(state, docType);
    state.docs.unshift({ id: uid(0xd0, 900 + state.docs.length), docType, number, documentDate: '2026-11-22', issuedAt: '2026-11-22T10:00:00.000Z', currency: 'ILS', language: 'en', customerId: null, customer: { name: 'Elsewhere' }, gross: '100.00', net: '100.00', allocationNumber: null, allocationSource: null, lines: [] });
    return number;
  }

  /** The issued-document Owed for GET /v1/receivables/{id}, or undefined. */
  /** A payment on an issued invoice's own Owed: it lowers what is owed, and the server issues the receipt for it. */
  private settleIssued(receivableId: string, body: { amount: string; method: string; issue?: boolean }) {
    const state = [...(this.issuing?.values() ?? [])].find((s) => s.owed.has(receivableId))!;
    const owed = state.owed.get(receivableId)!;
    owed.outstanding -= toMinor(body.amount);
    const made = payment(this.serial++, { customerId: owed.customerId, amount: body.amount, mine: true });
    Object.assign(made, { unallocated: '0.00' });
    this.payments.unshift(made);
    const original = state.docs.find((d) => d.id === owed.docId)!;
    let document: { id: string; number: number; docType: string; gross: string } | null = null;
    if (body.issue !== false) {
      // as the server: a transaction invoice is settled by a tax invoice/receipt, a tax invoice by a receipt
      const docType = original.docType === 'PAYMENT_REQUEST' ? 'TAX_INVOICE_RECEIPT' : 'RECEIPT';
      document = { id: uid(0xd0, state.docs.length + 1), number: state.docs.filter((d) => d.docType === docType).length + 1, docType, gross: toDecimal(toMinor(body.amount)) };
      state.docs.unshift({ ...original, ...document, receivableId: null, originalId: original.id, paymentDetails: { method: body.method } });
    }
    return json({ receivable: this.issuedOwed(receivableId), payment: made, issue: { status: document ? 'issued' : 'not_requested', reason: null, document } }, 201);
  }

  private issuedOwed(receivableId: string) {
    for (const state of this.issuing?.values() ?? []) {
      const owed = state.owed.get(receivableId);
      if (owed) {
        const credited = owed.credited ?? 0;
        return { id: receivableId, customerId: owed.customerId, origin: 'ISSUED_DOCUMENT', originId: owed.docId ?? null, currency: 'ILS', gross: toDecimal(owed.gross), outstanding: toDecimal(owed.outstanding), paid: toDecimal(owed.gross - owed.outstanding - credited), credited: toDecimal(credited), status: owed.outstanding === 0 ? 'PAID' : 'OPEN', version: 1 };
      }
    }
    return undefined;
  }

  /** MUT-1975: `/v1/me` names quotes (the world's `extraFeatures`), so the rules list QUOTE and the quote routes answer. */
  private quotesOn(): boolean {
    return this.extraFeatures.includes('quotes');
  }

  /** MUT-2171: the delivery note's switch as the rules and the settings carry it (absent while the feature is off). */
  /** MUT-2171: the types a business type issues: the quote while quotes are on, the delivery note unless its switch hides it. */
  private issuesOf(base: string[]): string[] {
    return [...base, ...(this.quotesOn() ? ['QUOTE'] : []), ...(this.docTypes && this.docTypes.offer !== 'HIDDEN' ? ['DELIVERY_NOTE'] : [])];
  }

  private documentTypeSettings() {
    return this.docTypes ? [{ type: 'DELIVERY_NOTE', enabled: this.docTypes.offer !== 'HIDDEN', source: this.docTypes.source ?? 'INFERRED', offer: this.docTypes.offer }] : undefined;
  }

  /** MUT-1868: what GET /v1/issuing/rules answers while the foreign-currency feature is on (MUT-1975: or quotes are). */
  private foreignRules() {
    const foreign = Object.keys(this.foreign?.rates ?? {});
    return {
      country: 'IL',
      live: true,
      rulesVersion: 'qa',
      rules: {
        currency: { base: 'ILS', issuing: ['ILS', ...foreign], foreign, rateSource: 'BOI' },
        languages: { available: ['he', 'ar', 'en'], default: 'he' },
        taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
        vat: { perLineExemption: true },
        documentTypes: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', ...(this.quotesOn() ? ['QUOTE'] : []), ...(this.docTypes && this.docTypes.offer !== 'HIDDEN' ? ['DELIVERY_NOTE'] : [])].map((type) => ({ type, vatBearing: type !== 'RECEIPT' && type !== 'DELIVERY_NOTE', takesPayment: type === 'RECEIPT' || type === 'TAX_INVOICE_RECEIPT', hasDueDate: type === 'TAX_INVOICE' || type === 'PAYMENT_REQUEST', hasValidUntil: type === 'QUOTE', needsCustomer: type !== 'RECEIPT', pricesOptional: type === 'DELIVERY_NOTE', hasUnit: type === 'DELIVERY_NOTE', hasExitTime: type === 'DELIVERY_NOTE' })),
        // MUT-1975 (ADR-627): while quotes are on, each business type issues them and converts them into its quoteTargets (the server's il/dealers.ts).
        dealerTypes: this.quotesOn() || this.docTypes
          ? [
              ...(['LICENSED', 'COMPANY', 'NONPROFIT'] as const).map((value) => ({ value, labelKey: `IL.${value}`, issues: this.issuesOf(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'PAYMENT_REQUEST']), exemptFromVat: false, defaultType: 'TAX_INVOICE', entryTypes: { owed: ['TAX_INVOICE', 'PAYMENT_REQUEST'], received: ['TAX_INVOICE_RECEIPT', 'RECEIPT'] }, quoteTargets: ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'] })),
              { value: 'EXEMPT', labelKey: 'IL.EXEMPT', issues: this.issuesOf(['RECEIPT', 'PAYMENT_REQUEST']), exemptFromVat: true, defaultType: 'RECEIPT', entryTypes: { owed: ['PAYMENT_REQUEST'], received: ['RECEIPT'] }, quoteTargets: ['PAYMENT_REQUEST', 'RECEIPT'] },
            ]
          : [],
        clearance: null,
        ...(this.docTypes ? { documentTypeSettings: this.documentTypeSettings() } : {}),
        vatTreatments: [
          { value: 'STANDARD', legendKey: null },
          { value: 'ZERO_RATED_EXPORT', legendKey: 'IL.ZERO_RATED_EXPORT' },
        ],
      },
    };
  }

  /** MUT-1868: the document's VAT treatment: the request's, else 0% export for a client abroad. */
  private treatmentOf(body: Record<string, Json>): 'STANDARD' | 'ZERO_RATED_EXPORT' {
    if (!this.foreign) return 'STANDARD';
    if (body.vatTreatment === 'STANDARD' || body.vatTreatment === 'ZERO_RATED_EXPORT') return body.vatTreatment;
    const country = this.customers.find((c) => c.id === body.customerId)?.country ?? null;
    return country && country !== 'IL' ? 'ZERO_RATED_EXPORT' : 'STANDARD';
  }

  /** MUT-1868: the shekel equivalent a foreign-currency document freezes (the official rate, or the person's own), as the server's preview and issue answer it. */
  private foreignFacts(body: Record<string, Json>, totals: { net: string; vat: string; gross: string }) {
    const treatment = this.treatmentOf(body);
    const currency = String(body.currency ?? 'ILS');
    if (currency === 'ILS') return { facts: { vatTreatment: treatment, fx: null } };
    // MUT-1955: a quote (and a delivery note) carries no shekel figures and reads no rate, as the server.
    if (body.docType === 'QUOTE' || body.docType === 'DELIVERY_NOTE') return { facts: { vatTreatment: treatment, fx: null } };
    const official = this.foreign?.rates[currency];
    const own = (body.fxRateOverride as { rate?: string } | undefined)?.rate;
    if (!own && !official) return { error: json({ error: { code: 'VALIDATION_FAILED', message: 'No official rate', details: { reason: 'FX_RATE_UNAVAILABLE' } } }, 422) };
    const rate = own ?? official!;
    const netBase = Math.round(toMinor(totals.net) * Number(rate));
    const vatBase = Math.round(netBase * (treatment === 'ZERO_RATED_EXPORT' ? 0 : 0.18));
    const proposed = own && official ? { rate: `${official}0000`, rateDate: this.foreign!.rateDate, source: 'BOI' } : null;
    const fx = { baseCurrency: 'ILS', rate: `${rate}0000`, rateDate: own ? String(body.documentDate) : this.foreign!.rateDate, source: own ? 'ISSUER' : 'BOI', proposed, netBase: toDecimal(netBase), vatBase: toDecimal(vatBase), grossBase: toDecimal(netBase + vatBase) };
    return { facts: { vatTreatment: treatment, fx } };
  }

  /** The server's preview math for the QA: lines at 18% VAT, prices before VAT unless the document says they include it. */
  private composeDoc(body: Record<string, Json>) {
    // MUT-1868: a client abroad is 0% export unless the document says VAT.
    const exempt = body.docType === 'RECEIPT' || body.docType === 'DELIVERY_NOTE' || this.treatmentOf(body) === 'ZERO_RATED_EXPORT';
    const lines = ((body.lines ?? []) as Record<string, string>[]).map((l, index) => {
      const net = Math.round(Number(l.quantity) * toMinor(l.unitPrice ?? '0')) - (l.discount ? toMinor(l.discount) : 0);
      return { index, description: l.description, kind: l.kind, quantity: l.quantity, unitPrice: l.unitPrice ?? '0.00', unit: l.unit ?? null, discount: l.discount ?? '0.00', net: toDecimal(net), pricesIncludeVat: !!body.pricesIncludeVat, vatRateBasisPoints: exempt ? 0 : 1800, vat: '0.00' };
    });
    const sum = lines.reduce((acc, l) => acc + toMinor(l.net), 0);
    const net = body.pricesIncludeVat && !exempt ? Math.round(sum / 1.18) : sum;
    const vat = exempt ? 0 : Math.round(net * 0.18);
    return { subtotal: toDecimal(net), discount: '0.00', net: toDecimal(net), vatRateBasisPoints: exempt ? 0 : 1800, vat: toDecimal(vat), gross: toDecimal(net + vat), pricesIncludeVat: !!body.pricesIncludeVat, lines };
  }

  private closeAnswer(body: { password?: string } | null) {
    if (body?.password !== this.currentPassword) return json({ error: { code: 'CURRENT_PASSWORD_WRONG', message: 'Current password is wrong' } }, 403);
    const now = new Date();
    this.closure = { requestedAt: now.toISOString(), deleteAfter: new Date(now.getTime() + 30 * 86_400_000).toISOString() };
    return json({ closure: this.closure, subscriptionsEnded: 0, subscriptionsCancelled: 0 });
  }

  private changePasswordAnswer(body: { currentPassword?: string; newPassword?: string } | null) {
    if (body?.currentPassword !== this.currentPassword) return json({ error: { code: 'CURRENT_PASSWORD_WRONG', message: 'Current password is wrong' } }, 403);
    this.currentPassword = body.newPassword ?? this.currentPassword;
    return { status: 204, body: '' };
  }

  /** The two public setup routes (MUT-235): the check names the account only for a valid link; a redeem uses it up. */
  private setupAnswer(e: Logged) {
    const link = this.setupLink ?? { state: 'invalid' as const };
    const email = link.email ?? 'nour@office.ps';
    const claim = 'claim' in link ? link.claim : undefined;
    if (e.path === '/v1/account-setup/check') {
      if (link.state !== 'valid') return json(claim && link.state !== 'invalid' ? { state: link.state, purpose: 'SETUP', provisioned: true } : { state: link.state });
      const named = claim ? { claim: { accountantName: claim.accountantName, businessName: claim.businessName, codeLocked: (claim.triesLeft ?? 5) <= 0 } } : {};
      return json({ state: 'valid', email, locale: link.locale ?? 'en', purpose: link.purpose ?? 'SETUP', expiresAt: '2026-10-19T09:00:00.000Z', termsVersion: this.termsVersion, ...(link.termsAccepted ? { termsAccepted: true } : {}), ...named });
    }
    if (link.state !== 'valid') return json({ error: { code: 'SETUP_LINK_UNUSABLE', message: 'Ask for a new link', details: { state: link.state } } }, 410);
    // MUT-765: the claim code on its own route, and again with the password; the fifth wrong one locks it
    if (e.path === '/v1/account-setup/claim-code' && !claim) return json({ error: { code: 'CONFLICT', message: 'No code', details: { reason: 'NO_CLAIM_CODE' } } }, 409);
    if (claim) {
      const refused = this.claimCodeRefusal(claim, (e.body as { claimCode?: string } | null)?.claimCode);
      if (refused) return refused;
      if (e.path === '/v1/account-setup/claim-code') return json({ ok: true, ...(claim.marketingEmail === undefined ? {} : { marketingEmail: claim.marketingEmail }) });
    }
    // MUT-324: the real server checks the version after the link state
    if (!link.termsAccepted && (e.body as { acceptedTermsVersion?: string } | null)?.acceptedTermsVersion !== this.termsVersion) {
      return json({ error: { code: 'TERMS_VERSION_STALE', message: 'changed', details: { current: this.termsVersion } } }, 409);
    }
    this.markSetupLink('used');
    return json({ email });
  }

  /** MUT-765: null when the code is right; the refusal otherwise, counting a wrong one. */
  private claimCodeRefusal(claim: NonNullable<StubSetupLink['claim']>, typed: string | undefined) {
    const locked = () => json({ error: { code: 'CLAIM_CODE_LOCKED', message: 'Ask your accountant for a new code' } }, 403);
    if ((claim.triesLeft ?? 5) <= 0) return locked();
    if (!typed) return json({ error: { code: 'VALIDATION_FAILED', message: 'claimCode', details: { fields: ['claimCode'] } } }, 422);
    if (typed.replace(/\s+/g, '') === claim.code) return null;
    claim.triesLeft = (claim.triesLeft ?? 5) - 1;
    if (claim.triesLeft <= 0) return locked();
    return json({ error: { code: 'CLAIM_CODE_WRONG', message: 'Wrong code', details: { triesLeft: claim.triesLeft } } }, 403);
  }

  private nextId(kind: number) {
    this.serial += 1;
    return uid(kind, this.serial);
  }

  /** MUT-561: MUT-559's owner routes, as the server answers them (one invite per address, the limit, never yourself). */
  /** MUT-561 + MUT-314: a ticket (what the period holds), and the stream that answers it with an attachment. */
  private periodDownloadAnswer(e: Logged, id: string | undefined, q: (key: string) => string | undefined) {
    // MUT-1333: the receipts library's zip is a ticket of its own on the same stream.
    if (e.method === 'POST' && id === 'stream') {
      const zipTicket = new URLSearchParams(e.raw?.toString() ?? '').get('ticket') ?? '';
      if (zipTicket.startsWith('qa-zip-issued-')) return this.issuedZipStreamAnswer(zipTicket);
      if (zipTicket.startsWith('qa-zip-')) return this.zipStreamAnswer(zipTicket);
    }
    if (!this.periodDownloads) return notFound();
    // MUT-1173: the Documents zip prepared in the background: preparing with the issued documents done so far, then ready with a signed link.
    if (e.method === 'POST' && id === 'documents-job') {
      this.documentsJobReads = 0;
      return json({ status: 'preparing' });
    }
    if (e.method === 'GET' && id === 'documents-job') {
      this.documentsJobReads += 1;
      if (this.documentsJobReads <= (this.documentsBackground?.polls ?? 2)) return json({ status: 'preparing', progress: { done: 120 * this.documentsJobReads, total: 480 } });
      return json({ status: 'ready', file: { url: `${STORAGE}/documents/period.zip`, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), filename: 'mtb3a-documents.zip' } });
    }
    if (e.method === 'GET' && id === 'ticket') {
      const type = q('type');
      if (type === 'vat-detailed' && this.vatDetailed && q('from') === this.vatDetailed.from && q('to') === this.vatDetailed.to) {
        const vatId = '514713288';
        const month = this.vatDetailed.from.replace('-', '');
        return json({ type, ticket: `qa-ticket-vat-detailed-${month}`, expiresAt: new Date(Date.now() + 120_000).toISOString(), filename: `PCN874-${vatId}-${month}.txt`, estimate: { expenses: 2, income: 0, receipts: 0, receiptBytes: 0, issued: 3 }, vatDetailed: { period: this.vatDetailed.key, sales: 3, inputs: 2, excluded: 1 } });
      }
      if (type !== 'report' && type !== 'receipts' && type !== 'documents') return json({ error: { code: 'VALIDATION_FAILED', message: 'type', details: [{ path: ['type'] }] } }, 422);
      const ticket = `qa-ticket-${type}-${q('from')}-${q('to')}`;
      const filename = type === 'report' ? `mtb3a-${q('from')}-${q('to')}.xlsx` : `mtb3a-${type}-${q('from')}-${q('to')}.zip`;
      return json({ type, ticket, expiresAt: new Date(Date.now() + 120_000).toISOString(), filename, estimate: { expenses: 84, income: 12, receipts: 29, receiptBytes: 12_900_000, issued: 0 }, ...(type === 'documents' && this.documentsBackground ? { background: true } : {}) });
    }
    if (e.method === 'POST' && id === 'stream') {
      const ticket = new URLSearchParams(String(e.body ?? '')).get('ticket') ?? (e.body as { ticket?: string } | null)?.ticket ?? '';
      const report = ticket.startsWith('qa-ticket-report');
      if (ticket.startsWith('qa-ticket-vat-detailed-')) {
        const month = ticket.slice('qa-ticket-vat-detailed-'.length);
        return { status: 200, contentType: 'text/plain; charset=us-ascii', headers: { 'Content-Disposition': `attachment; filename="PCN874-514713288-${month}.txt"`, 'X-Excluded-Expenses': '1' }, body: `O514713288${month}\r\nX514713288\r\n` };
      }
      const filename = report ? 'mtb3a-report.xlsx' : 'mtb3a-documents.zip';
      return { status: 200, contentType: report ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/zip', headers: { 'Content-Disposition': `attachment; filename="${filename}"` }, body: 'PK qa' };
    }
    return notFound();
  }

  /** MUT-561 slice B: MUT-560's owner routes, as the server answers them (the PIN rule, the limit, whole months). */
  private shareLinksAnswer(e: Logged, profile: StubProfile, linkId?: string) {
    if (!this.shareLinks) return notFound();
    if (!profile.owned) return json({ error: { code: 'READ_ONLY_PROFILE', message: 'Not an owner', details: { reason: 'NOT_OWNER' } } }, 403);
    const list = this.shareLinks.get(profile.id) ?? [];
    this.shareLinks.set(profile.id, list);
    const live = () => list.filter((l) => l.status === 'active' || l.status === 'locked').length;
    if (e.method === 'GET' && !linkId) return json({ items: list, limit: SHARE_LINK_LIMIT });
    if (e.method === 'DELETE' && linkId) {
      const link = list.find((l) => l.id === linkId && (l.status === 'active' || l.status === 'locked'));
      if (!link) return notFound();
      link.status = 'revoked';
      link.endedAt = new Date().toISOString();
      return { status: 204, body: '' };
    }
    if (e.method === 'POST' && !linkId) {
      const body = (e.body ?? {}) as { period?: StubShareLink['period']; expiresInDays?: number; pin?: string };
      const pin = String(body.pin ?? '').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String((d.codePointAt(0) ?? 0) % 16));
      if (!/^\d{4,8}$/.test(pin)) return json({ error: { code: 'VALIDATION_FAILED', message: 'PIN', details: { reason: 'PIN_FORMAT', field: 'pin' } } }, 422);
      if (live() >= SHARE_LINK_LIMIT) return json({ error: { code: 'CONFLICT', message: 'limit', details: { reason: 'SHARE_LINK_LIMIT', limit: SHARE_LINK_LIMIT } } }, 409);
      const now = new Date();
      const today = todayInJerusalem();
      const period = body.period ?? 'LAST_1_MONTH';
      const months = { LAST_1_MONTH: 1, LAST_2_MONTHS: 2, LAST_3_MONTHS: 3, WHOLE_PROFILE: 0 }[period];
      const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
      const from = months ? new Date(Date.UTC(y, m - 1 - months, 1)).toISOString().slice(0, 10) : null;
      const to = months ? new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10) : today;
      const id = this.nextId(0x5b);
      const link: StubShareLink = { id, period, from, to, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + (body.expiresInDays ?? 7) * 86_400_000).toISOString(), lastOpenedAt: null, status: 'active', endedAt: null, viewers: 0, maxViewers: 3, createdByName: 'Nour Haddad' };
      list.push(link);
      const url = `http://127.0.0.1:${process.env.QA_PORTAL_PORT ?? 5175}/share#qaShareToken${id.slice(0, 8)}abcdefghijklmnopqrstuvwxyz`;
      return json({ id, url, period, from, to, expiresAt: link.expiresAt, createdAt: link.createdAt }, 201);
    }
    return notFound();
  }

  private accountantsAnswer(e: Logged, profile: StubProfile, grantId?: string) {
    const grants = this.accountants?.get(profile.id);
    if (!this.accountants) return notFound();
    if (!profile.owned) return json({ error: { code: 'READ_ONLY_PROFILE', message: 'Not an owner', details: { reason: 'NOT_OWNER' } } }, 403);
    const list = grants ?? [];
    if (!grants) this.accountants.set(profile.id, list);
    if (e.method === 'GET' && !grantId) return json({ items: list, limit: ACCOUNTANT_LIMIT });
    if (e.method === 'DELETE' && grantId) {
      const index = list.findIndex((g) => g.id === grantId && g.status !== 'expired');
      if (index < 0) return notFound();
      list.splice(index, 1);
      return { status: 204, body: '' };
    }
    if (e.method === 'POST' && !grantId) {
      const email = String((e.body as { email?: unknown } | null)?.email ?? '').trim().toLowerCase();
      const refuse = (status: number, code: string, details: unknown) => json({ error: { code, message: code, details } }, status);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return refuse(422, 'VALIDATION_FAILED', [{ path: ['email'] }]);
      if (email === 'nour@office.ps') return refuse(422, 'VALIDATION_FAILED', { reason: 'SELF_INVITE' });
      if (email.endsWith('@mailinator.com')) return refuse(422, 'VALIDATION_FAILED', { reason: 'INVITE_ADDRESS_REFUSED' });
      const had = this.askedAgain(e, email);
      if (had) return had;
      const existing = list.find((g) => g.email === email);
      if (existing && existing.status !== 'expired') return refuse(409, 'CONFLICT', { reason: 'ALREADY_INVITED' });
      if (list.filter((g) => g.status !== 'expired').length >= ACCOUNTANT_LIMIT) return refuse(409, 'CONFLICT', { reason: 'ACCOUNTANT_LIMIT', limit: ACCOUNTANT_LIMIT });
      if (existing) list.splice(list.indexOf(existing), 1);
      const now = new Date();
      const grant: StubGrant = { id: this.nextId(0x56), email, name: null, status: 'pending', invitedAt: now.toISOString(), expiresAt: new Date(now.getTime() + INVITE_TTL_DAYS * 86_400_000).toISOString(), acceptedAt: null, lastViewedAt: null };
      list.push(grant);
      return json(grant, 201);
    }
    return notFound();
  }

  private profileAnswer(e: Logged, id?: string, sub?: string, subId?: string) {
    const state = this.profiles.find((p) => p.stub.id === id);
    if (e.method === 'POST' && !id) {
      const body = e.body as { name: string; type: 'BUSINESS' | 'PERSONAL'; defaultCurrency?: Currency; issuesInvoicesElsewhere?: boolean; customersPayByTransfer?: boolean | null; transferAccount?: { bankCode?: string | null; bankName?: string | null; branchCode?: string | null; accountNumber?: string | null; holderName?: string | null; iban?: string | null } };
      // MUT-1296: as the server, true needs a Business profile (422 there; the portal never sends it otherwise).
      const stub: StubProfile = { id: this.nextId(0x7), name: body.name, type: body.type, owned: true, writerOfRecord: null, ...(body.type === 'BUSINESS' && body.issuesInvoicesElsewhere ? { issuesInvoicesElsewhere: true } : {}), ...(this.businessDetails && body.type === 'BUSINESS' ? { customersPayByTransfer: body.customersPayByTransfer ?? null } : {}) };
      // MUT-1578: the transfer account of a create is its printed BANK account.
      const transfer = this.businessDetails ? body.transferAccount : undefined;
      if (transfer?.accountNumber) this.accounts.push({ id: this.nextId(0xa), kind: 'BANK', label: null, tail: transfer.accountNumber.slice(-4), bankCode: transfer.bankCode ?? null, isDefault: true, archived: false, onDocuments: true, bankName: transfer.bankName ?? null, branchCode: transfer.branchCode ?? null, accountNumber: transfer.accountNumber, holderName: transfer.holderName ?? null, iban: transfer.iban ?? null });
      this.profiles.unshift({ stub, defaultCurrency: body.defaultCurrency ?? 'ILS', version: 1 });
      this.identity?.create(stub.id, (e.body as { taxIdentity?: Parameters<IdentityStub['create']>[1] }).taxIdentity);
      return json(this.me().profiles[0], 201);
    }
    if (!state) return notFound();
    if (sub === 'accountants') return this.accountantsAnswer(e, state.stub, subId);
    if (sub === 'share-links') return this.shareLinksAnswer(e, state.stub, subId);
    if (sub === 'owner-invites' || sub === 'handover') return this.ownerInvitesOnProfile(e, state, sub, subId);
    if (e.method === 'DELETE' && sub === 'owners' && subId) {
      // MUT-373: yourself leaves; anyone else is removed (the spec seeds who may do which).
      if (subId === QA_USER_ID) {
        this.profiles = this.profiles.filter((p) => p !== state);
        return json({ result: 'left' });
      }
      const owners = state.stub.owners ?? [];
      if (!owners.some((o) => o.userId === subId)) return notFound();
      state.stub = { ...state.stub, owners: owners.filter((o) => o.userId !== subId) };
      return json({ result: 'removed' });
    }
    if (e.method === 'GET' && sub === 'type-change') {
      const to = e.query.get('to');
      return json({ uncategorizedExpenses: this.uncategorized, deletedCategories: 6, preset: to === 'BUSINESS' ? 'general' : 'personal' });
    }
    if (e.method === 'PATCH') {
      if (e.headers['if-match'] !== String(state.version)) return conflict('VERSION_MISMATCH');
      const body = e.body as { name?: string; defaultCurrency?: Currency; type?: 'BUSINESS' | 'PERSONAL'; issuesInvoicesElsewhere?: boolean; billTermDays?: number; customersPayByTransfer?: boolean | null; address?: { line1: string; city: string; postalCode?: string; country: string } };
      // MUT-1964: the profile's address (Business details), and the printed copy the server writes with it.
      if (body.address && this.oneIdentity) {
        this.addresses.set(id!, { line1: body.address.line1, city: body.address.city, postalCode: null, country: body.address.country });
        const issuer = this.issuing?.get(id!)?.issuer;
        if (issuer) this.issuing!.get(id!)!.issuer = { ...issuer, address: body.address.line1, city: body.address.city };
      }
      const typeChanged = body.type !== undefined && body.type !== state.stub.type;
      const nextType = body.type ?? state.stub.type;
      // MUT-1296: only a Business profile issues elsewhere (409 NOT_BUSINESS); leaving Business clears it.
      if (body.issuesInvoicesElsewhere === true && nextType !== 'BUSINESS') return conflict('NOT_BUSINESS');
      const elsewhere = nextType === 'BUSINESS' && (body.issuesInvoicesElsewhere ?? state.stub.issuesInvoicesElsewhere === true);
      state.stub = { ...state.stub, name: body.name ?? state.stub.name, type: nextType, issuesInvoicesElsewhere: elsewhere, ...(body.billTermDays !== undefined ? { billTermDays: body.billTermDays } : {}), ...(body.customersPayByTransfer !== undefined ? { customersPayByTransfer: body.customersPayByTransfer } : {}) };
      state.defaultCurrency = body.defaultCurrency ?? state.defaultCurrency;
      state.version += 1;
      const profile = this.me().profiles.find((p) => p.id === id);
      return json({ profile, typeChange: typeChanged ? { uncategorizedExpenses: this.uncategorized, deletedCategories: 6, preset: body.type === 'BUSINESS' ? 'general' : 'personal' } : null });
    }
    return undefined;
  }

  /** MUT-1964: the printed copy the server takes from Business details and the profile's address (flag on); nothing otherwise. */
  private ownersCopy(profileId: string): Record<string, Json> {
    if (!this.oneIdentity || !this.identity) return {};
    const i = this.identity.identityOf(profileId);
    const company = i.businessType === 'COMPANY' || i.businessType === 'NONPROFIT' || i.businessType === 'PARTNERSHIP';
    const vatId = company ? i.companyNumber : (i.vatFileNumber ?? i.idNumber);
    const a = this.addresses.get(profileId);
    return { ...(i.legalName ? { legalName: i.legalName } : {}), ...(vatId ? { vatId } : {}), ...(i.businessType ? { dealerType: i.businessType === 'PARTNERSHIP' ? 'LICENSED' : i.businessType } : {}), ...(a ? { address: a.line1, city: a.city } : {}) };
  }

  /** MUT-1964: the setup's `identity` block as the server composes it (a dealer's ID as its last 4, never the number). */
  private identityBlock(profileId: string) {
    const i = this.identity!.identityOf(profileId);
    const gaps = this.identity!.gapsOf(profileId);
    const company = i.businessType === 'COMPANY' || i.businessType === 'NONPROFIT' || i.businessType === 'PARTNERSHIP';
    const number = company ? (i.companyNumber ? { kind: 'companyNumber', value: i.companyNumber, last4: i.companyNumber.slice(-4) } : null) : i.vatFileNumber ? { kind: 'vatFileNumber', value: i.vatFileNumber, last4: i.vatFileNumber.slice(-4) } : i.idNumber ? { kind: 'idNumber', value: null, last4: i.idNumber.slice(-4) } : null;
    const a = this.addresses.get(profileId);
    return { legalName: i.legalName, businessType: i.businessType, number, address: a ? { line1: a.line1, city: a.city } : null, gaps, addressMissing: !a, complete: gaps.length === 0 && !!a };
  }

  /** MUT-373: the creator removed the signed-in person from this profile, elsewhere. */
  removedElsewhere(profileId: string) {
    this.profiles = this.profiles.filter((p) => p.stub.id !== profileId);
    this.gone.add(profileId);
  }

  /** Bump a profile's version as if it were edited on another device. */
  editedElsewhere(profileId: string, change: { name?: string } = {}) {
    const state = this.profiles.find((p) => p.stub.id === profileId);
    if (!state) throw new Error(`no profile ${profileId}`);
    state.version += 1;
    if (change.name) state.stub = { ...state.stub, name: change.name };
  }

  /** MUT-1457: projects as MUT-1456's server answers them (kind, no customer, archive, entries, figures per currency). */
  private projectsV2Answer(e: Logged, id?: string, sub?: string) {
    const q = (key: string) => e.query.get(key) ?? undefined;
    const body = (e.body ?? {}) as { name?: string; customerId?: string; startOn?: string | null; endOn?: string | null; expenseIds?: string[]; receivableIds?: string[]; paymentIds?: string[] };
    if (!id) {
      if (e.method === 'GET') {
        const kind = q('kind') ?? 'matters';
        return page(
          this.projects.filter(
            (p) =>
              (kind === 'all' || (kind === 'no-customer' ? p.customerId === null : p.customerId !== null)) &&
              (!q('status') || p.status === q('status')) &&
              (!q('customerId') || p.customerId === q('customerId')),
          ),
        );
      }
      if (e.method === 'POST') {
        const name = (body.name ?? '').trim();
        if (this.projects.some((p) => p.status === 'ACTIVE' && p.customerId === (body.customerId ?? null) && p.name.toLowerCase() === name.toLowerCase())) return apiError(409, 'CONFLICT', { reason: 'PROJECT_NAME_TAKEN' }) as never;
        const created = project(this.projects.length + 900, body.customerId ?? null, name, 'ILS', { startOn: body.startOn ?? null, endOn: body.endOn ?? null });
        this.projects.push(created);
        return json(created, 201);
      }
      return undefined;
    }
    const found = this.projects.find((p) => p.id === id);
    if (!found) return notFound();
    if (sub === 'summary') return json(this.projectFigures(found));
    if (sub === 'archive' || sub === 'unarchive') {
      found.status = sub === 'archive' ? 'ARCHIVED' : 'ACTIVE';
      found.archivedAt = sub === 'archive' ? STAMP : null;
      found.version += 1;
      return json(found);
    }
    if (sub === 'entries') {
      const ids = { expense: body.expenseIds ?? [], receivable: body.receivableIds ?? [], payment: body.paymentIds ?? [] };
      const rows = [
        ...ids.expense.map((x) => ({ kind: 'expense' as const, row: this.expenses.find((r) => r.id === x) })),
        ...ids.receivable.map((x) => ({ kind: 'receivable' as const, row: this.receivables.find((r) => r.id === x) })),
        ...ids.payment.map((x) => ({ kind: 'payment' as const, row: this.payments.find((r) => r.id === x) })),
      ].filter((r): r is { kind: 'expense' | 'receivable' | 'payment'; row: NonNullable<typeof r.row> } => Boolean(r.row));
      if (e.method === 'DELETE') {
        for (const { row } of rows) if ((row as { projectId?: string | null }).projectId === id) (row as { projectId?: string | null }).projectId = null;
        return json({ removed: rows.length });
      }
      const moved: Array<{ kind: string; id: string; fromProjectId: string | null }> = [];
      let added = 0;
      for (const { kind, row } of rows) {
        const r = row as { id: string; projectId?: string | null };
        if (r.projectId === id) continue;
        if (r.projectId) moved.push({ kind, id: r.id, fromProjectId: r.projectId });
        r.projectId = id;
        added += 1;
      }
      return json({ added, moved });
    }
    if (e.method === 'GET') return json(found);
    if (e.method === 'PATCH') {
      Object.assign(found, { ...(body.name !== undefined ? { name: body.name } : {}), ...(body.startOn !== undefined ? { startOn: body.startOn } : {}), ...(body.endOn !== undefined ? { endOn: body.endOn } : {}) });
      found.version += 1;
      return json(found);
    }
    if (e.method === 'DELETE') {
      this.projects.splice(this.projects.indexOf(found), 1);
      return { status: 204, contentType: 'application/json', body: '' };
    }
    return undefined;
  }

  /** Figures per currency, never summed: income (billed Owed + Received), expenses, left (with income only), owed. */
  private projectFigures(found: { id: string; currency: Currency }) {
    const cents = (v: string) => Math.round(Number(v) * 100);
    const money = (n: number) => (n / 100).toFixed(2);
    const by = new Map<string, { income: number | null; expenses: number; owed: number }>();
    const slot = (c: string) => by.get(c) ?? by.set(c, { income: null, expenses: 0, owed: 0 }).get(c)!;
    for (const x of this.expenses.filter((r) => r.projectId === found.id)) slot(x.currency).expenses += cents(x.amount);
    for (const r of this.receivables.filter((r) => r.projectId === found.id)) {
      const b = slot(r.currency);
      b.income = (b.income ?? 0) + cents(r.gross);
      b.owed += cents(r.gross) - cents(r.paid ?? '0');
    }
    for (const p of this.payments.filter((r) => (r as { projectId?: string | null }).projectId === found.id)) {
      const b = slot(p.currency);
      b.income = (b.income ?? 0) + cents(p.amount);
    }
    return {
      projectId: found.id, currency: found.currency, kind: 'NONE', agreed: null, monthly: null, posted: '0.00', paid: '0.00', credited: '0.00', outstanding: '0.00', overdue: '0.00', dueToday: '0.00', notYetDue: '0.00',
      pending: { count: 0, amount: '0.00' }, status: 'ACTIVE', proposal: null, contingency: null, asOf: '2026-10-15',
      byCurrency: [...by].sort(([a], [b]) => a.localeCompare(b)).map(([currency, v]) => ({ currency, income: v.income === null ? null : money(v.income), expenses: money(v.expenses), left: v.income === null ? null : money(v.income - v.expenses), owed: money(v.owed) })),
    };
  }

  private receivableAnswer(e: Logged, id?: string, sub?: string) {
    const q = (key: string) => e.query.get(key) ?? undefined;
    if (e.method === 'GET' && !id) {
      const status = q('status');
      const closed = (r: StubReceivable) => r.status === 'PAID' || r.status === 'VOID';
      return page(
        this.receivables.filter(
          (r) =>
            (!status || (status === 'OPEN' ? !closed(r) : closed(r))) &&
            (!q('customerId') || r.customerId === q('customerId')) &&
            (!q('projectId') || r.projectId === q('projectId')) &&
            (!q('currency') || r.currency === q('currency')) &&
            (!q('origin') || r.origin === q('origin')),
        ),
      );
    }
    // MUT-85 / MUT-1025: one payment for several Owed entries of one client.
    if (e.method === 'POST' && id === 'settle' && !sub) return this.settleBatch(e.body as SettleBatchBody);
    // MUT-1662: the Written off bucket, as the server totals it per currency.
    if (e.method === 'GET' && id === 'written-off' && !sub) return this.writtenOffBucket();
    if (e.method === 'POST' && sub === 'settle-and-issue' && id && this.issuedOwed(id)) return this.settleIssued(id, e.body as { amount: string; method: string; issue?: boolean });
    const found = this.receivables.find((r) => r.id === id);
    if (!found) return notFound();
    if (e.method === 'GET' && !sub) return json(found);
    if (e.method === 'GET' && sub === 'credits') return json({ receivable: found, credits: this.credits.get(found.id) ?? [] });
    if (e.method === 'POST' && sub === 'credits') return this.credit(found, e.body as { amount: string; reason: string });
    if (e.method === 'POST' && sub === 'write-off') return this.writeOff(found, e.body as { date?: string; reason?: string });
    if (e.method === 'POST' && sub === 'undo-write-off') return this.undoWriteOff(found);
    if (e.method === 'POST' && (sub === 'settle' || sub === 'settle-and-issue')) {
      const body = e.body as { amount: string; paidAt: string; method: 'CASH' | 'BANK'; issue?: boolean; withholding?: StubWithholding };
      const paid = toMinor(found.paid) + toMinor(body.amount);
      found.paid = toDecimal(paid);
      found.outstanding = toDecimal(toMinor(found.gross) - paid);
      found.status = found.outstanding === '0.00' ? 'PAID' : 'PARTIALLY_PAID';
      found.version += 1;
      const made = payment(this.serial++, {
        customerId: found.customerId,
        amount: body.amount,
        currency: found.currency as Currency,
        receivedOn: body.paidAt,
        method: body.method,
        allocations: [allocation(this.serial++, { receivableId: found.id, projectId: found.projectId ?? uid(0xa, 0), amount: body.amount, left: found.outstanding })],
        mine: true,
      });
      // MUT-1322: the part withheld at source, of the amount (half up), as the server keeps it on the payment.
      Object.assign(made, withheldOf(body.amount, body.withholding));
      this.payments.unshift(made);
      // MUT-661: settle-and-issue also answers what happened to the payment's document (the fake issues no real document).
      const offerAfterSaving = (e.body as { offerAfterSaving?: boolean }).offerAfterSaving;
      if (sub === 'settle-and-issue') {
        const preference = this.preferenceOf(found.customerId);
        // MUT-1957: the rule's default (no `issue` sent) issues, except transaction invoice first with no request, which offers.
        const issues = body.issue === true || (body.issue === undefined && (preference !== 'PAYMENT_REQUEST_FIRST' || this.openRequests.has(found.id)));
        const issue = !issues ? { status: 'not_requested', reason: null, document: null } : { status: 'issued', reason: null, document: { id: uid(0xd, this.serial++), number: 1, docType: 'TAX_INVOICE_RECEIPT', gross: body.amount } };
        const next = this.nextAfter(found.customerId, { issued: issues ? (issue.document as Json) : null, notAsked: body.issue === false, offerAfterSaving });
        this.queueDue(next, made.id, found.customerId, body.amount, found.currency as Currency, body.paidAt);
        return json({ receivable: found, payment: made, issue, ...(next ? { next } : {}) }, 201);
      }
      const next = this.nextAfter(found.customerId, { issued: null, notAsked: true, offerAfterSaving });
      this.queueDue(next, made.id, found.customerId, body.amount, found.currency as Currency, body.paidAt);
      return json({ receivable: found, payment: made, ...(next ? { next } : {}) }, 201);
    }
    return undefined;
  }

  /**
   * MUT-85 (ADR-372) as the server answers it: every allocation an Owed (ADJUSTMENT) of that client in that currency,
   * none more than it owes (422, nothing written), then ONE payment with one allocation each. The fake profile issues
   * nothing, so `issues` is empty (invoicing off), as the server says for such a profile.
   */
  /** MUT-1322: GET /v1/summaries/withholding in miniature: what each client withheld, from the payments in the range. */
  private withholdingAnswer(q: (key: string) => string | undefined) {
    const from = q('from') ?? `${new Date().getFullYear()}-01-01`;
    const to = q('to') ?? `${from.slice(0, 4)}-12-31`;
    const rows = new Map<string, { customerId: string | null; customerName: string | null; currency: string; withheld: number; settled: number; payments: number; items: Json[] }>();
    for (const p of this.payments as Array<Record<string, unknown>>) {
      const withheld = toMinor(String(p.withheld ?? '0.00'));
      const on = String(p.receivedOn);
      if (withheld <= 0 || p.status === 'REVERSED' || on < from || on > to) continue;
      const customerId = (p.customerId as string | null) ?? null;
      const key = `${customerId}-${String(p.currency)}`;
      const row = rows.get(key) ?? { customerId, customerName: this.customers.find((c) => c.id === customerId)?.name ?? null, currency: String(p.currency), withheld: 0, settled: 0, payments: 0, items: [] };
      row.withheld += withheld;
      row.settled += toMinor(String(p.amount));
      row.payments += 1;
      row.items.push({ paymentId: p.id, number: p.number, receivedOn: on, method: p.method, amount: p.amount, withheld: p.withheld } as Json);
      rows.set(key, row);
    }
    const all = [...rows.values()];
    const totals = [...new Set(all.map((r) => r.currency))].map((currency) => {
      const mine = all.filter((r) => r.currency === currency);
      return { currency, withheld: toDecimal(mine.reduce((sum, r) => sum + r.withheld, 0)), settled: toDecimal(mine.reduce((sum, r) => sum + r.settled, 0)) };
    });
    return json({ from, to, totals, rows: all.map((r) => ({ ...r, withheld: toDecimal(r.withheld), settled: toDecimal(r.settled) })) });
  }

  /** MUT-2786: on a firm whose money MTB3A owns, Malafat's installments and retainer charges are paid here too. */
  private readonly payable = (r: StubReceivable) => r.origin === 'ADJUSTMENT' || (r.origin !== 'ISSUED_DOCUMENT' && this.profiles.some((p) => p.stub.moneyInMtb3a));

  private settleBatch(body: SettleBatchBody) {
    const touched = body.allocations.map((a) => ({ a, r: this.receivables.find((r) => r.id === a.receivableId) }));
    if (touched.some(({ r }) => !r || !this.payable(r) || r.customerId !== body.customerId || r.currency !== body.currency)) return notFound();
    const over = touched.find(({ a, r }) => toMinor(a.amount) > toMinor(r!.outstanding));
    if (over) return json({ error: { code: 'VALIDATION_FAILED', message: 'VALIDATION_FAILED', details: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', receivableId: over.r!.id, outstanding: over.r!.outstanding } } }, 422);
    const allocations = touched.map(({ a, r }) => {
      const found = r!;
      const paid = toMinor(found.paid) + toMinor(a.amount);
      found.paid = toDecimal(paid);
      found.outstanding = toDecimal(toMinor(found.gross) - paid - toMinor(found.credited));
      found.status = found.outstanding === '0.00' ? 'PAID' : 'PARTIALLY_PAID';
      found.version += 1;
      return allocation(this.serial++, { receivableId: found.id, projectId: found.projectId ?? uid(0xa, 0), amount: a.amount, left: found.outstanding });
    });
    const made = payment(this.serial++, {
      customerId: body.customerId,
      amount: toDecimal(body.allocations.reduce((sum, a) => sum + toMinor(a.amount), 0)),
      currency: body.currency as Currency,
      receivedOn: body.paidAt,
      method: body.method,
      allocations,
      mine: true,
    });
    this.payments.unshift(made);
    return json({ payment: made, receivables: touched.map(({ r }) => r), issues: [] }, 201);
  }

  /** What a step leaves waiting (an offer not taken, a Later) is in To issue, as `documentsDue` derives it. */
  private queueDue(next: Json | null, paymentId: string, customerId: string | null, amount: string, currency: Currency, date: string) {
    if (!next || !this.issuing) return;
    // MUT-1956 (S3a): a Received with no client waits under No client, an item the issue form asks a customer for.
    if (!customerId) {
      if (next.state === 'NEEDS_CUSTOMER') this.due.items.push({ kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: paymentId, number: `PAY-${paymentId.slice(-4)}` }, customerId: null, amount, currency, date, issuable: false, reason: 'NEEDS_CUSTOMER' });
      return;
    }
    const waiting = next.state === 'OFFER' || (next.state === 'WAITS' && next.place === 'TO_ISSUE');
    if (waiting) this.due.items.push({ kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: paymentId, number: `PAY-${paymentId.slice(-4)}` }, customerId, amount, currency, date });
  }

  private preferenceOf(customerId: string | null): string {
    return this.customers.find((c) => c.id === customerId)?.documentsPreference ?? 'ON_PAYMENT';
  }

  /**
   * MUT-1957 (ADR-558): the server's `next` for money recorded, as server/src/issuing/next-step.ts answers it, by the
   * client's documents preference. Null while invoicing is off (the server answers none). `issued` is the document the step
   * issued, `notAsked` a Later (or a plain settle), `offerAfterSaving` the person's setting.
   */
  private nextAfter(customerId: string | null, step: { issued: Json | null; notAsked: boolean; offerAfterSaving?: boolean }): Json | null {
    if (!this.issuing) return null;
    const none = { document: null, offers: [], place: null, why: null, reason: null, canSkip: null };
    if (!customerId) return { ...none, state: 'NEEDS_CUSTOMER', canSkip: true };
    if (this.preferenceOf(customerId) === 'NO_DOCUMENT') return { ...none, state: 'WAITS', place: 'WITHOUT_DOCUMENT', why: 'NO_DOCUMENT' };
    if (step.issued) return { ...none, state: 'ISSUED', document: { id: step.issued.id, docType: step.issued.docType, number: step.issued.number, documentDate: todayInJerusalem() } };
    if (step.notAsked) return { ...none, state: 'WAITS', place: 'TO_ISSUE', why: 'LATER' };
    if (step.offerAfterSaving === false) return { ...none, state: 'WAITS', place: 'TO_ISSUE', why: 'OFFER_OFF' };
    return { ...none, state: 'OFFER', offers: [{ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, skipCustomer: false }] };
  }

  private income(body: Json, elsewhere = false) {
    const b = body as { kind: 'received' | 'owed'; amount: string; currency: Currency; occurredOn: string; customerId?: string; projectId?: string; title?: string; dueDate?: string; method?: 'CASH' | 'BANK'; notes?: string };
    const n = this.serial++;
    if (b.kind === 'owed') {
      // As the server: a matter names its client when none was sent (MUT-318)
      const customerId = b.customerId ?? this.projects.find((p) => p.id === b.projectId)?.customerId ?? '';
      const made = receivable(n, { customerId, projectId: b.projectId ?? null, gross: b.amount, currency: b.currency, // as the server: with no due date it falls on the 15th of the next month
        dueDate: b.dueDate ?? new Date(Date.UTC(Number(b.occurredOn.slice(0, 4)), Number(b.occurredOn.slice(5, 7)), 15)).toISOString().slice(0, 10), postingDate: b.occurredOn, title: b.title ?? null, status: b.occurredOn > todayInJerusalem() ? 'PENDING' : 'DUE' });
      this.receivables.unshift(made);
      return json({ id: made.id, kind: 'owed', amount: b.amount, currency: b.currency, occurredOn: b.occurredOn, customerId, projectId: b.projectId ?? null, title: b.title ?? null, notes: b.notes ?? null, dueDate: made.dueDate, status: 'open' }, 201);
    }
    const made = payment(n, { customerId: b.customerId ?? null, amount: b.amount, currency: b.currency, receivedOn: b.occurredOn, method: b.method, mine: true });
    this.payments.unshift(made);
    if ((body as { cheque?: Json }).cheque) this.chequesFake?.record((body as { cheque: Json }).cheque, { id: made.id, amount: b.amount, currency: b.currency, customerId: b.customerId ?? null });
    // As the server (issuing/next-step-store.ts): no next step where the profile issues its invoices elsewhere.
    const next = elsewhere ? null : this.nextAfter(b.customerId ?? null, { issued: null, notAsked: false, offerAfterSaving: (body as { offerAfterSaving?: boolean }).offerAfterSaving });
    this.queueDue(next, made.id, b.customerId ?? null, b.amount, b.currency, b.occurredOn);
    return json({ id: made.id, kind: 'received', amount: b.amount, currency: b.currency, occurredOn: b.occurredOn, customerId: b.customerId ?? null, projectId: null, title: null, notes: b.notes ?? null, dueDate: null, status: 'unallocated', ...(next ? { next } : {}) }, 201);
  }

  /** MUT-224: GET one payment; PATCH its received date with If-Match (MUT-223), allocations untouched. */
  private paymentAnswer(e: Logged, id: string, sub?: string) {
    const found = this.payments.find((p) => p.id === id);
    if (!found) return notFound();
    if (e.method === 'POST' && sub === 'reverse') return this.reverse(found, (e.body as { reason: string }).reason);
    if (e.method === 'POST' && sub === 'apply') return this.applyPayment(found, e.body as { allocations: { receivableId: string; amount: string }[]; issue?: boolean });
    if (e.method === 'GET') return json(found);
    // MUT-2763: tax withheld set on a payment already recorded. The server reverses it and records it again; the fake keeps the one row.
    if (e.method === 'PUT' && sub === 'withholding') {
      if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
      const body = e.body as { amount?: string; withholding: StubWithholding | null };
      const original = { ...found, status: 'REVERSED' };
      if (body.amount) found.amount = body.amount;
      Object.assign(found, withheldOf(found.amount, body.withholding ?? undefined), { version: found.version + 1 });
      return json({ original, replacement: found }, 201);
    }
    // MUT-1956 (S1): the issue form's «Add the client to the income» writes the chosen client to a no-client Received.
    if (e.method === 'PUT' && sub === 'client') {
      if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
      if (found.customerId) return conflict('ALREADY_LINKED');
      const customerId = (e.body as { customerId: string }).customerId;
      found.customerId = customerId;
      found.version += 1;
      for (const d of this.due.items) if (d.entry.id === id) Object.assign(d, { customerId, issuable: true, reason: null });
      return json(found);
    }
    if (e.method === 'PATCH') {
      if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
      found.receivedOn = (e.body as { receivedOn: string }).receivedOn;
      found.version += 1;
      return json(found);
    }
    return undefined;
  }

  /**
   * MUT-1015 as the server answers it: each allocation an Owed (ADJUSTMENT) of the payment's client in its currency,
   * none more than it owes, together no more than the payment still holds (422, nothing written); the rest stays
   * unallocated. The fake profile issues nothing, so `issues` is empty.
   */
  private applyPayment(found: StubPayment, body: { allocations: { receivableId: string; amount: string }[] }) {
    const touched = body.allocations.map((a) => ({ a, r: this.receivables.find((r) => r.id === a.receivableId) }));
    if (found.status !== 'POSTED' || touched.some(({ r }) => !r || !this.payable(r) || r.customerId !== found.customerId || r.currency !== found.currency)) return notFound();
    const total = touched.reduce((sum, { a }) => sum + toMinor(a.amount), 0);
    const over = touched.find(({ a, r }) => toMinor(a.amount) > toMinor(r!.outstanding));
    if (over || total > toMinor(found.unallocated)) {
      return json({ error: { code: 'VALIDATION_FAILED', message: 'VALIDATION_FAILED', details: { reason: over ? 'ALLOCATION_EXCEEDS_OUTSTANDING' : 'ALLOCATION_EXCEEDS_UNALLOCATED' } } }, 422);
    }
    const made = touched.map(({ a, r }) => {
      const entry = r!;
      const paid = toMinor(entry.paid) + toMinor(a.amount);
      entry.paid = toDecimal(paid);
      entry.outstanding = toDecimal(toMinor(entry.gross) - paid - toMinor(entry.credited));
      entry.status = entry.outstanding === '0.00' ? 'PAID' : 'PARTIALLY_PAID';
      entry.version += 1;
      return allocation(this.serial++, { receivableId: entry.id, projectId: entry.projectId ?? uid(0xa, 0), amount: a.amount, left: entry.outstanding });
    });
    found.allocations = [...found.allocations, ...made];
    const allocated = toMinor(found.allocated) + total;
    Object.assign(found, { allocated: toDecimal(allocated), unallocated: toDecimal(toMinor(found.amount) - allocated), allocationState: allocated < toMinor(found.amount) ? 'partial' : 'allocated', version: found.version + 1 });
    return json({ payment: found, receivables: touched.map(({ r }) => r), issues: [] }, 201);
  }

  /** MUT-453: as the server: whole and final; every Owed it paid is owed again. */
  private reverse(found: StubPayment, reason: string) {
    if (found.status === 'REVERSED') return conflict('ALREADY_REVERSED');
    for (const a of found.allocations) {
      const r = this.receivables.find((x) => x.id === a.receivableId);
      if (!r) continue;
      r.paid = toDecimal(toMinor(r.paid) - toMinor(a.amount));
      r.outstanding = toDecimal(toMinor(r.gross) - toMinor(r.paid) - toMinor(r.credited));
      r.status = r.outstanding === '0.00' ? 'PAID' : toMinor(r.paid) > 0 ? 'PARTIALLY_PAID' : 'DUE';
      r.version += 1;
    }
    Object.assign(found, { status: 'REVERSED', reversedAt: STAMP, reversalReason: reason, allocated: '0.00', unallocated: found.amount, allocationState: 'unallocated', version: found.version + 1 });
    return json(found);
  }

  /** MUT-453: a credit up to what is left; crediting everything left closes the entry (Cancel). */
  /** MUT-1662: what the server does: the unpaid rest leaves Owed (status PAID, outstanding 0) and is kept as `writtenOff`. */
  private writeOff(found: StubReceivable, body: { date?: string; reason?: string }) {
    if (toMinor(found.outstanding) === 0) return json({ error: { code: 'CONFLICT', message: 'Nothing is outstanding', details: { reason: 'NOTHING_OUTSTANDING' } } }, 409);
    found.writtenOff = { amount: found.outstanding, date: body.date ?? todayInJerusalem(), reason: body.reason ?? null };
    found.outstanding = '0.00';
    found.status = 'PAID';
    found.version += 1;
    return json({ receivable: found, taxInvoice: null }, 200);
  }

  private undoWriteOff(found: StubReceivable) {
    if (!found.writtenOff) return json({ error: { code: 'CONFLICT', message: 'Nothing is written off', details: { reason: 'NOT_WRITTEN_OFF' } } }, 409);
    const reopened = found.writtenOff.amount;
    found.outstanding = reopened;
    found.writtenOff = null;
    found.status = 'DUE';
    found.version += 1;
    return json({ receivable: found, reopened }, 200);
  }

  private writtenOffBucket() {
    const rows = this.receivables.filter((r) => r.writtenOff);
    const byCurrency = new Map<string, { minor: number; count: number }>();
    for (const r of rows) {
      const t = byCurrency.get(r.currency) ?? { minor: 0, count: 0 };
      byCurrency.set(r.currency, { minor: t.minor + toMinor(r.writtenOff!.amount), count: t.count + 1 });
    }
    return json({
      currencies: [...byCurrency].map(([currency, t]) => ({ currency, totalMinor: String(t.minor), total: toDecimal(t.minor), count: t.count, categories: [] })),
      items: rows.map((r) => ({ id: r.id, number: `CHG-${r.id.slice(-4)}`, customerId: r.customerId, amount: r.writtenOff!.amount, currency: r.currency, date: r.writtenOff!.date, reason: r.writtenOff!.reason, taxInvoiceNumber: null, version: r.version })),
      nextCursor: null,
    });
  }

  private credit(found: StubReceivable, body: { amount: string; reason: string }) {
    if (toMinor(found.outstanding) === 0) return json({ error: { code: 'VALIDATION_FAILED', message: 'Nothing is outstanding', details: { reason: 'RECEIVABLE_NOT_OPEN' } } }, 422);
    if (toMinor(body.amount) > toMinor(found.outstanding)) {
      return json({ error: { code: 'VALIDATION_FAILED', message: 'The credit exceeds what is outstanding', details: { reason: 'CREDIT_EXCEEDS_OUTSTANDING', outstanding: found.outstanding } } }, 422);
    }
    found.credited = toDecimal(toMinor(found.credited) + toMinor(body.amount));
    found.outstanding = toDecimal(toMinor(found.gross) - toMinor(found.paid) - toMinor(found.credited));
    if (found.outstanding === '0.00') found.status = 'PAID';
    found.version += 1;
    const made = { id: uid(0x9, this.serial++), receivableId: found.id, amount: body.amount, net: body.amount, vat: '0.00', reason: body.reason, effectiveDate: todayInJerusalem(), createdAt: STAMP };
    this.credits.set(found.id, [made, ...(this.credits.get(found.id) ?? [])]);
    return json({ receivable: found, credit: made }, 201);
  }

  /** MUT-224: PATCH /v1/income/{id} moves an Owed entry's postingDate (its due date stays). */
  private redateIncome(e: Logged, id: string) {
    const found = this.receivables.find((r) => r.id === id);
    if (!found) return notFound();
    if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
    found.postingDate = (e.body as { occurredOn: string }).occurredOn;
    found.version += 1;
    return json({ id: found.id, kind: 'owed', amount: found.gross, currency: found.currency, occurredOn: found.postingDate, customerId: found.customerId, projectId: found.projectId, title: found.title, notes: null, dueDate: found.dueDate, status: found.status === 'PAID' ? 'settled' : 'open', version: found.version });
  }

  /** MUT-224: an Owed entry or a payment re-dated on another device: its version moves on. */
  redatedElsewhere(id: string, date: string) {
    const r = this.receivables.find((x) => x.id === id);
    if (r) {
      r.postingDate = date;
      r.version += 1;
      return;
    }
    const p = this.payments.find((x) => x.id === id);
    if (!p) throw new Error(`no receivable or payment ${id}`);
    p.receivedOn = date;
    p.version += 1;
  }

  /**
   * MUT-254: the server's resolve + touch, minimally: the typed vendor's own exact key, created on first sight.
   * MUT-303: a new expense also teaches its currency, and its VAT when it carries one (`learn`).
   */
  private linkVendor(name: string | null, categoryId: string | null, learn?: { currency?: string; vat?: VendorVatStub | null }): string | null {
    const key = vendorKey(name);
    if (!name || !key) return null;
    let vendor = this.vendors.find((v) => v.keys.has(key));
    if (!vendor) {
      vendor = { id: this.nextId(0xa), name: name.trim(), keys: new Set([key]), lastCategoryId: null, lastCurrency: null, lastVat: null, lastUsed: 0 };
      this.vendors.push(vendor);
    }
    vendor.lastUsed = ++this.serial;
    if (categoryId) vendor.lastCategoryId = categoryId;
    if (learn?.currency) vendor.lastCurrency = learn.currency;
    if (learn?.vat) vendor.lastVat = learn.vat;
    return vendor.id;
  }

  /** MUT-303 (D6): a To-review receipt's vendor defaults, matched by the read name (the stub has no registration index). */
  private receiptVendorDefaults(found: StubLibraryReceipt, profileId: string | undefined) {
    const read = (found.suggested as { vendorName?: { value?: string } } | null)?.vendorName?.value ?? null;
    const key = vendorKey(read);
    const vendor = key ? this.vendors.find((v) => v.keys.has(key)) : undefined;
    if (found.expenseId || !vendor) return null;
    const firm = this.profiles.find((p) => p.stub.id === profileId)?.stub.firm ?? false;
    // MUT-775: the vendor's last category (the server gives it only for a registration-no. match; the fake's match on
    // the read name stands in for it, and a vendor seeded without a category gives none).
    return { vendorId: vendor.id, currency: vendor.lastCurrency, vat: firm ? vendor.lastVat : null, categoryId: vendor.lastCategoryId };
  }

  /**
   * GET /v1/vendors: names containing the query (no fuzzy matching here), else the most recently used. MUT-1031: with `on`,
   * `amountMinor` or `currency` the answer says `ranking: context` (the order stays the recent one here) and each vendor
   * carries its suggested category and usual amount; `limit` is honoured.
   */
  private vendorAnswer(e: Logged) {
    const q = (e.query.get('q') ?? '').trim().toLowerCase();
    const limit = Number(e.query.get('limit') ?? '50');
    const ranked = ['on', 'amountMinor', 'currency'].some((k) => e.query.has(k));
    const items = this.vendors
      .filter((v) => !q || v.name.toLowerCase().includes(q))
      .sort((a, b) => b.lastUsed - a.lastUsed)
      .slice(0, limit)
      .map((v) => ({ id: v.id, name: v.name, matchedName: v.name, exact: v.keys.has(q.replace(/\s+/g, ' ')), registrationNo: v.registrationNo ?? null, phone: v.phone ?? null, email: v.email ?? null, lastCategoryId: v.lastCategoryId, lastCurrency: v.lastCurrency, lastVat: v.lastVat, suggestedCategoryId: v.lastCategoryId, usualAmount: v.usual ? { amount: v.usual.amount, amountMinor: v.usual.amount.replace('.', ''), currency: v.usual.currency } : null }));
    return json({ items, ranking: ranked ? 'context' : 'recent' });
  }

  /** GET /v1/vendors/{vendorId} (MUT-2251): the vendor page's details; 404 for a vendor the profile does not have. */
  private vendorDetailAnswer(id: string) {
    const v = this.vendors.find((x) => x.id === id);
    if (!v) return notFound();
    return json({ id: v.id, name: v.name, registrationNo: v.registrationNo ?? null, phone: v.phone ?? null, email: v.email ?? null, lastCategoryId: v.lastCategoryId, version: 1 });
  }

  private scheduleWire() {
    return this.schedule.map((a) => ({ paymentAccountId: a.id, kind: a.kind, label: a.label, issuer: null, tail: a.tail, expectedDay: a.expectedDay ?? 10, source: a.source ?? 'DEFAULT', state: a.state, dueOn: a.dueOn, lastAddedOn: a.lastAddedOn ?? null, readId: a.readId ?? null }));
  }

  /** MUT-2090: `/v1/bank-statements/{reads,schedule}` while statements are on. */
  private statementScheduleAnswer(e: Logged, id?: string, sub?: string) {
    if (id === 'schedule' && e.method === 'GET') return json({ accounts: this.scheduleWire() });
    if (id === 'reads' && !sub && e.method === 'GET') return json({ items: [] });
    if (id === 'reads' && !sub && e.method === 'POST') return json({ id: 'a0000000-0000-4000-8000-0000000000f1', status: 'PENDING', version: 1, failReason: null, pagesTotal: null, pagesDone: 0, expiresAt: '2026-12-25T00:00:00.000Z', createdAt: STAMP, reading: null, targets: [] }, 202);
    if (id === 'reads' && sub && e.method === 'GET') return json({ id: sub, status: 'PENDING', version: 1, failReason: null, pagesTotal: null, pagesDone: 0, expiresAt: '2026-12-25T00:00:00.000Z', createdAt: STAMP, reading: null, targets: [] });
    return notFound();
  }

  private paymentAccountAnswer(e: Logged, id?: string) {
    // MUT-1578 (ADR-488): only the account printed on invoices carries its branch, number, holder and IBAN.
    const wire = (a: Required<StubPaymentAccount>) => ({ ...(this.businessDetails ? a : { ...a, onDocuments: undefined, bankName: undefined, branchCode: undefined, accountNumber: undefined, holderName: undefined, iban: undefined }), currency: 'ILS', version: 1, createdAt: STAMP, updatedAt: STAMP });
    const refuse = (reason: string, field?: string) => json({ error: { code: 'VALIDATION_FAILED', message: reason, details: { reason, ...(field ? { field } : {}) } } }, 422);
    type Write = { kind?: 'CARD' | 'BANK'; tail?: string; label?: string | null; bankCode?: string | null; isDefault?: boolean; archived?: boolean; bankName?: string | null; branchCode?: string | null; accountNumber?: string | null; holderName?: string | null; iban?: string | null; onDocuments?: boolean };
    /** The transfer fields' checks (the server's), or the refusal. */
    const transferRefusal = (b: Write, target: { tail: string }) => {
      if (b.branchCode && !/^\d{1,3}$/.test(b.branchCode)) return refuse('BANK_DETAILS_INVALID', 'branchCode');
      if (b.accountNumber) {
        if (!/^\d{4,9}$/.test(b.accountNumber)) return refuse('BANK_DETAILS_INVALID', 'accountNumber');
        if (!b.accountNumber.endsWith(target.tail)) return refuse('TAIL_MISMATCH', 'accountNumber');
      }
      return null;
    };
    const unprint = () => {
      for (const a of this.accounts) if (a.onDocuments) Object.assign(a, { onDocuments: false, branchCode: null, accountNumber: null, holderName: null, iban: null });
    };
    if (!id && e.method === 'GET') return json({ items: this.accounts.filter((a) => (!a.archived || e.query.get('includeArchived') === 'true') && (!e.query.get('kind') || a.kind === e.query.get('kind'))).map(wire) });
    if (!id && e.method === 'POST') {
      const b = e.body as Write & { kind: 'CARD' | 'BANK' };
      const tail = b.tail ?? b.accountNumber?.slice(-4) ?? '';
      if (!/^\d{4}$/.test(tail)) return refuse(/^\d{5,}$/.test(tail) ? 'LOOKS_LIKE_ACCOUNT_NUMBER' : 'TAIL_INVALID');
      if (/\d{5,}/.test((b.label ?? '').replace(/[\s.-]/g, ''))) return refuse('LOOKS_LIKE_ACCOUNT_NUMBER');
      if (this.accounts.some((a) => a.kind === b.kind && a.tail === tail && !a.archived)) return json({ error: { code: 'CONFLICT', message: 'DUPLICATE_ACCOUNT', details: { reason: 'DUPLICATE_ACCOUNT' } } }, 409);
      const refused = transferRefusal(b, { tail });
      if (refused) return refused;
      const first = !this.accounts.some((a) => a.kind === b.kind && !a.archived);
      const printed = b.onDocuments === true;
      if (printed) unprint();
      const made: Required<StubPaymentAccount> = { id: this.nextId(0xa), kind: b.kind, label: b.label ?? null, tail, bankCode: b.bankCode ?? null, isDefault: first || b.isDefault === true, archived: false, onDocuments: printed, bankName: b.bankName ?? null, branchCode: printed ? (b.branchCode ?? null) : null, accountNumber: printed ? (b.accountNumber ?? null) : null, holderName: printed ? (b.holderName ?? null) : null, iban: printed ? (b.iban ?? null) : null };
      if (made.isDefault) for (const a of this.accounts) if (a.kind === b.kind) a.isDefault = false;
      this.accounts.push(made);
      return json(wire(made), 201);
    }
    const found = this.accounts.find((a) => a.id === id);
    if (!found) return notFound();
    if (e.method === 'PATCH') {
      const b = e.body as Write;
      const refused = transferRefusal(b, found);
      if (refused) return refused;
      if (b.label !== undefined) found.label = b.label;
      if (b.bankCode !== undefined) found.bankCode = b.bankCode;
      if (b.bankName !== undefined) found.bankName = b.bankName;
      if (b.isDefault) for (const a of this.accounts) if (a.kind === found.kind) a.isDefault = a === found;
      if (b.onDocuments === true) {
        // ADR-488: the earlier printed account keeps only its last 4 digits.
        if (!found.onDocuments) unprint();
        found.onDocuments = true;
      }
      if (found.onDocuments) {
        if (b.branchCode !== undefined) found.branchCode = b.branchCode;
        if (b.accountNumber !== undefined) found.accountNumber = b.accountNumber;
        if (b.holderName !== undefined) found.holderName = b.holderName;
        if (b.iban !== undefined) found.iban = b.iban;
      }
      if (b.archived !== undefined) {
        found.archived = b.archived;
        if (b.archived) Object.assign(found, { isDefault: false, onDocuments: false, branchCode: null, accountNumber: null, holderName: null, iban: null });
      }
      return json(wire(found));
    }
    return notFound();
  }

  /** MUT-2539: GET /v1/summaries/expenses in miniature: spent in the range (this month by default), by currency, narrowed as asked. */
  private expenseTotals(q: (key: string) => string | undefined) {
    const from = q('from') ?? `${this.today.slice(0, 7)}-01`;
    const to = q('to') ?? this.today;
    const mine = this.expenses.filter((x) => x.occurredOn >= from && x.occurredOn <= to && (!q('vendorId') || x.vendorId === q('vendorId')) && (!q('categoryId') || x.categoryId === q('categoryId')) && (!q('projectId') || x.projectId === q('projectId')));
    const currencies = [...new Set(mine.map((x) => x.currency))].map((currency) => {
      const rows = mine.filter((x) => x.currency === currency);
      return { currency, total: toDecimal(rows.reduce((n, x) => n + toMinor(x.amount), 0)), count: rows.length, byCategory: [], byCustomer: [] };
    });
    return { from, to, currencies };
  }

  private expenseAnswer(e: Logged, id?: string, sub?: string, subId?: string, action?: string) {
    const q = (key: string) => e.query.get(key) ?? undefined;
    // MUT-1423: the paid expenses a bill payment posted that have no receipt yet (the server's needs-receipt list, MUT-1448).
    if (id === 'needs-receipt' && e.method === 'GET') {
      const items = this.expenses.filter((x) => (x.postedBy?.billPaymentId && !x.receipts.some((r) => r.status === 'READY')) || (x as { backing?: { awaiting?: string } }).backing?.awaiting === 'NEEDS_RECEIPT');
      const groups = items.length > 0 ? [{ statementMonth: items[0]!.occurredOn.slice(0, 7), items: items.map(listed) }] : [];
      // MUT-1402: the server's real totals, per currency, beside the first page (`counts`).
      const byCurrency = [...items.reduce((m, x) => m.set(x.currency, (m.get(x.currency) ?? 0) + 1), new Map<string, number>())]
        .map(([currency, count]) => ({ currency: currency as Currency, count }))
        .sort((a, b) => b.count - a.count || a.currency.localeCompare(b.currency));
      return json({ groups, needsInvoice: null, nextCursor: null, counts: { receipts: items.length, invoices: 0, byCurrency } });
    }
    if (!id) {
      if (e.method === 'GET') {
        const groupId = q('groupId');
        const group = groupId ? this.groups.find((g) => g.id === groupId) : undefined;
        if (groupId && !group) return notFound();
        const rows = this.expenses
          .filter((x) => !x.profileId || x.profileId === e.headers['x-mutaba3a-profile'])
          .filter((x) => (!q('categoryId') || x.categoryId === q('categoryId')) && (!q('customerId') || x.customerId === q('customerId')))
          .filter((x) => !q('projectId') || x.projectId === q('projectId'))
          // MUT-2251 / MUT-2252: a vendor's page and a payment account's page list their own expenses.
          .filter((x) => (!q('vendorId') || x.vendorId === q('vendorId')) && (!q('paymentAccountId') || (x as { paymentAccountId?: string }).paymentAccountId === q('paymentAccountId')))
          .filter((x) => (!q('from') || x.occurredOn >= q('from')!) && (!q('to') || x.occurredOn <= q('to')!))
          .filter((x) => !q('q') || `${x.vendor ?? ''} ${x.title ?? ''}`.toLowerCase().includes(q('q')!.toLowerCase()))
          // MUT-2387: `receipt=with` leaves out an expense whose `backing` names no document.
          .filter((x) => q('receipt') !== 'with' || (x as { backing?: { documents: unknown[] } }).backing?.documents.length !== 0)
          .filter((x) => !group || (q('groupMembership') === 'excluded' ? this.isLeftOut(group, x) : this.isMember(group, x)))
          .sort((a, b) => (a.occurredOn === b.occurredOn ? (a.id < b.id ? 1 : -1) : a.occurredOn < b.occurredOn ? 1 : -1))
          .map(listed);
        // Group members come back in pages of two, so the portal's every-page loop is exercised (eng R7)
        return group ? paged(rows, 2, q('cursor')) : page(rows);
      }
      if (e.method === 'POST') {
        const b = e.body as Json;
        const made = { ...expense(this.serial++, { amount: String(b.amount), currency: b.currency as Currency }), ...b, id: this.nextId(0x9), receipts: [] as StubReceipt[] } as StubExpense;
        delete (made as { vendorDetails?: unknown }).vendorDetails;
        const vatIn = (b.vat as VendorVatStub | null | undefined) ?? null;
        made.vat = splitExpenseVat(made.amount, made.currency as Currency, vatIn);
        stampAllocationNumber(made);
        made.vendorId = this.linkVendor(made.vendor, made.categoryId, { currency: made.currency, vat: vatIn });
        this.expenses.unshift(made);
        // MUT-1424: an expense paid by cheque carries its cheque (the cheque's amount is the expense's).
        if (b.cheque) this.chequesFake?.recordIssued(b.cheque as Json, { amount: made.amount, currency: made.currency, vendor: made.vendor ?? null, expenseId: made.id });
        return json(listed(made), 201);
      }
      return undefined;
    }
    const found = this.expenses.find((x) => x.id === id && (!x.profileId || x.profileId === e.headers['x-mutaba3a-profile']));
    if (!found) return notFound();
    if (sub === 'allocation-check' && e.method === 'POST') {
      // MUT-574 phase 2: the same check from the expense's own supplier number, date, amount and VAT; the expense keeps the answer.
      if (!found.allocationNumber) return json({ error: { code: 'VALIDATION_FAILED', message: 'No number', details: { reason: 'ALLOCATION_NUMBER_MISSING' } } }, 422);
      const registered = this.vendorRegistration(found.vendor);
      const expected: AllocationCheckBody['expected'] = { ...(registered ? { supplierTaxId: registered } : {}), occurredOn: found.occurredOn, currency: found.currency, ...(found.currency === 'ILS' ? { amountMinor: String(toMinor(found.amount)), ...(found.vat ? { netMinor: String(toMinor(found.vat.net)), vatMinor: String(toMinor(found.vat.vat)) } : {}) } : {}) };
      const answered = this.allocationCheckAnswer(e.headers['x-mutaba3a-profile'], { allocationNumber: found.allocationNumber, expected });
      if (answered.status !== 200) return answered;
      const result = JSON.parse(answered.body) as { status: 'checked' | 'mismatch' | 'couldnt_check'; reason: string | null; mismatches: { field: string }[] };
      found.allocationCheck = { status: result.status, reason: result.reason, fields: result.mismatches.map((m) => m.field), checkedAt: STAMP };
      return answered;
    }
    if (sub === 'make-bill' && e.method === 'POST') {
      if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
      const b = this.billsFake.makeBill(found, String((e.body as { dueDate: string }).dueDate));
      return b;
    }
    if (sub === 'move-preview' && e.method === 'GET') return this.expenseMoveAnswer(found, e.headers['x-mutaba3a-profile'], e.query.get('profileId') ?? '', null);
    if (sub === 'move' && e.method === 'POST') {
      const b = e.body as { profileId: string; expectedVersion: number };
      return this.expenseMoveAnswer(found, e.headers['x-mutaba3a-profile'], b.profileId, b.expectedVersion);
    }
    if (!sub) {
      if (e.method === 'GET') return json((found as { paidWith?: string }).paidWith === 'CHEQUE' ? { ...found, cheque: this.chequesFake?.chequeOfExpense(found.id) ?? null } : found);
      if (e.method === 'PATCH') {
        if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
        // MUT-302 (D4): vat absent keeps the treatment and rate (re-split on a new amount); null clears; an object sets it.
        const sentVat = (e.body as { vat?: { treatment: string; rateBasisPoints: number } | null }).vat;
        const keptVat = found.vat ? { treatment: found.vat.treatment, rateBasisPoints: found.vat.rateBasisPoints } : null;
        Object.assign(found, e.body, { version: found.version + 1 });
        found.vat = splitExpenseVat(found.amount, found.currency as Currency, sentVat === undefined ? keptVat : sentVat);
        stampAllocationNumber(found);
        // MUT-574: an edit of the number, supplier, date, amount or VAT clears the kept check.
        if (['allocationNumber', 'vendor', 'occurredOn', 'amount', 'vat'].some((k) => k in (e.body as object))) found.allocationCheck = null;
        const patch = e.body as { vendor?: string | null; categoryId?: string | null };
        if (patch.vendor !== undefined || patch.categoryId !== undefined) found.vendorId = this.linkVendor(found.vendor, found.categoryId);
        return json(listed(found));
      }
      if (e.method === 'DELETE') {
        this.expenses.splice(this.expenses.indexOf(found), 1);
        return { status: 204, body: '' };
      }
      return undefined;
    }
    if (sub === 'receipts') {
      if (e.method === 'POST' && !subId) {
        const b = e.body as { filename: string; mimeType: string; sizeBytes: number };
        const made: StubReceipt = { id: this.nextId(0x6), expenseId: found.id, filename: b.filename, mimeType: b.mimeType, sizeBytes: b.sizeBytes, status: 'PENDING_UPLOAD', uploadedByUserId: '99999999-9999-4999-8999-999999999999', createdAt: STAMP, completedAt: null };
        found.receipts.push(made);
        return json({ receipt: made, upload: { url: `${STORAGE}/upload/${made.id}`, method: 'PUT', headers: { 'Content-Type': b.mimeType }, expiresAt: '2026-10-15T12:15:00Z' } }, 201);
      }
      const receipt = found.receipts.find((r) => r.id === subId);
      if (!receipt) return notFound();
      if (e.method === 'POST' && action === 'complete') {
        receipt.status = 'READY';
        receipt.completedAt = STAMP;
        return json(receipt);
      }
      if (e.method === 'GET' && action === 'download') return json({ url: `${STORAGE}/${encodeURIComponent(receipt.filename)}`, expiresAt: '2026-10-15T12:15:00Z', filename: receipt.filename, mimeType: receipt.mimeType });
      if (e.method === 'DELETE') {
        found.receipts.splice(found.receipts.indexOf(receipt), 1);
        return { status: 204, body: '' };
      }
    }
    return undefined;
  }

  private mark(group: StubGroup, expenseId: string): Mark | undefined {
    return this.marks.get(`${group.id}:${expenseId}`);
  }

  private inWindow(group: StubGroup, day: string) {
    return day >= group.startOn && day <= group.windowEnd;
  }

  /** The API's rule (MUT-267 D4): in the window and not left out, or kept. */
  private isMember(group: StubGroup, x: StubExpense) {
    const mark = this.mark(group, x.id);
    return mark === 'included' || (this.inWindow(group, x.occurredOn) && mark !== 'excluded');
  }

  /** Left out = an excluded mark on an expense dated inside the window (22A). */
  private isLeftOut(group: StubGroup, x: StubExpense) {
    return this.mark(group, x.id) === 'excluded' && this.inWindow(group, x.occurredOn);
  }

  private members(group: StubGroup) {
    return this.expenses.filter((x) => this.isMember(group, x));
  }

  private totals(group: StubGroup) {
    const byCurrency = new Map<string, { currency: string; minor: number; count: number }>();
    for (const x of this.members(group)) {
      const t = byCurrency.get(x.currency) ?? { currency: x.currency, minor: 0, count: 0 };
      t.minor += minorOf(x.amount, x.currency);
      t.count += 1;
      byCurrency.set(x.currency, t);
    }
    // Alphabetical by currency, as the API orders them
    return [...byCurrency.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1)).map((t) => ({ currency: t.currency, total: decimalOf(t.minor, t.currency), count: t.count }));
  }

  private listedGroup(group: StubGroup) {
    const currencies = this.totals(group);
    return { ...group, currencies, memberCount: currencies.reduce((n, c) => n + c.count, 0) };
  }

  /** The summary as the API builds it: series zero-filled per currency, sparse before/after buckets (6A). */
  private groupSummary(group: StubGroup) {
    const seriesFrom = group.startOn;
    const seriesTo = group.endOn ?? (this.today < group.startOn ? group.startOn : this.today < group.windowEnd ? this.today : group.windowEnd);
    const currencies = this.totals(group).map(({ currency, total, count }) => {
      const rows = this.members(group).filter((x) => x.currency === currency);
      const buckets = new Map<string, { date: string; position: string; minor: number; count: number }>();
      for (let day = seriesFrom; day <= seriesTo; day = addDays(day, 1)) buckets.set(day, { date: day, position: 'in', minor: 0, count: 0 });
      const categories = new Map<string | null, { minor: number; count: number }>();
      for (const x of rows) {
        const position = x.occurredOn < seriesFrom ? 'before' : x.occurredOn > seriesTo ? 'after' : 'in';
        const b = buckets.get(x.occurredOn) ?? { date: x.occurredOn, position, minor: 0, count: 0 };
        b.minor += minorOf(x.amount, currency);
        b.count += 1;
        buckets.set(x.occurredOn, b);
        const c = categories.get(x.categoryId) ?? { minor: 0, count: 0 };
        c.minor += minorOf(x.amount, currency);
        c.count += 1;
        categories.set(x.categoryId, c);
      }
      return {
        currency,
        total,
        count,
        byCategory: [...categories.entries()].map(([categoryId, c]) => ({ categoryId, total: decimalOf(c.minor, currency), count: c.count })),
        byCustomer: [],
        byDay: [...buckets.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map((b) => ({ date: b.date, position: b.position, total: decimalOf(b.minor, currency), count: b.count })),
      };
    });
    return { groupId: group.id, seriesFrom, seriesTo, currencies };
  }

  private groupAnswer(e: Logged, id?: string, sub?: string, subId?: string) {
    if (!id) {
      if (e.method === 'GET') {
        const expenseId = e.query.get('expenseId');
        const groups = [...this.groups].sort((a, b) => (a.startOn < b.startOn ? 1 : -1));
        const expense = expenseId ? this.expenses.find((x) => x.id === expenseId) : undefined;
        return json({ items: groups.filter((g) => !expenseId || (expense && this.isMember(g, expense))).map((g) => this.listedGroup(g)) });
      }
      if (e.method === 'POST') {
        const b = e.body as { name: string; startOn: string; endOn?: string; notes?: string };
        const made = { ...expenseGroup(this.serial++, b), id: this.nextId(0xb) };
        this.groups.push(made);
        return json(this.listedGroup(made), 201);
      }
      return undefined;
    }
    const group = this.groups.find((g) => g.id === id);
    if (!group) return notFound();
    if (!sub) {
      if (e.method === 'GET') return json({ ...this.listedGroup(group), excludedCount: this.expenses.filter((x) => this.isLeftOut(group, x)).length });
      if (e.method === 'PATCH') {
        if (e.headers['if-match'] !== String(group.version)) return conflict('VERSION_MISMATCH');
        const b = e.body as { name?: string; startOn?: string; endOn?: string | null; notes?: string | null };
        Object.assign(group, b, { version: group.version + 1 });
        group.windowEnd = group.endOn ?? addDays(group.startOn, 365);
        return json(this.listedGroup(group));
      }
      if (e.method === 'DELETE') {
        this.groups.splice(this.groups.indexOf(group), 1);
        return { status: 204, body: '' };
      }
      return undefined;
    }
    if (sub === 'summary' && e.method === 'GET') return json(this.groupSummary(group));
    if (sub === 'expenses' && subId) {
      if (!this.expenses.some((x) => x.id === subId)) return notFound();
      const key = `${group.id}:${subId}`;
      if (e.method === 'PUT') {
        const mode = (e.body as { mode: Mark }).mode;
        this.marks.set(key, mode);
        return json({ groupId: group.id, expenseId: subId, mode, updatedAt: STAMP });
      }
      if (e.method === 'DELETE') {
        this.marks.delete(key);
        return { status: 204, body: '' };
      }
    }
    return undefined;
  }

  /** The mark the portal left on an expense for a group, for assertions. */
  markOf(groupId: string, expenseId: string): Mark | undefined {
    return this.marks.get(`${groupId}:${expenseId}`);
  }

  private conversionAnswer(e: Logged, id?: string) {
    if (!id) {
      if (e.method === 'GET') return page(this.conversions.filter((c) => !e.query.get('currency') || c.currency === e.query.get('currency') || c.toCurrency === e.query.get('currency')));
      if (e.method === 'POST') {
        const b = e.body as { amount: string; currency: Currency; toAmount: string; toCurrency: Currency; occurredOn: string; notes?: string };
        const made = { ...conversion(this.serial++, b), id: this.nextId(0x8) };
        this.conversions.unshift(made);
        return json(made, 201);
      }
      return undefined;
    }
    const found = this.conversions.find((c) => c.id === id);
    if (!found) return notFound();
    if (e.method === 'GET') return json(found);
    if (e.method === 'PATCH') {
      if (e.headers['if-match'] !== String(found.version)) return conflict('VERSION_MISMATCH');
      Object.assign(found, e.body, { version: found.version + 1 });
      return json(found);
    }
    if (e.method === 'DELETE') {
      this.conversions.splice(this.conversions.indexOf(found), 1);
      return { status: 204, body: '' };
    }
    return undefined;
  }
}

/** An expense as lists and writes return it: the receipts belong to the detail read only. */
function listed(item: StubExpense) {
  const copy: Partial<StubExpense> & { firstReceipt?: { id: string; kind: string } | null } = { ...item };
  delete copy.receipts;
  // MUT-2251: the list names the first ready receipt (its kind is a plain RECEIPT here), as the server's list does.
  const ready = item.receipts.find((r) => r.status === 'READY');
  copy.firstReceipt = ready ? { id: ready.id, kind: 'RECEIPT' } : null;
  return copy;
}

/** MUT-1384: a support thread the QA server holds. */
export interface SupportSeedThread {
  id: string;
  category: 'signin' | 'money' | 'tax_authority' | 'security' | 'how_to' | 'billing' | 'idea' | 'other';
  status: 'open' | 'waiting_on_person' | 'closed';
  replyBy: string;
  unread: boolean;
  createdAt: string;
  lastMessageAt: string;
  messages: { id: string; from: 'you' | 'staff' | 'system'; staffName: string | null; fromTeam: boolean; body: string; createdAt: string }[];
}

function json(body: unknown, status = 200) {
  return { status, contentType: 'application/json', body: JSON.stringify(body) };
}
function page(items: unknown[]) {
  return json({ items, nextCursor: null });
}
/** A cursor list in pages of `size`; the cursor is the next index. */
function paged(items: unknown[], size: number, cursor?: string) {
  const start = cursor ? Number(cursor) : 0;
  const end = start + size;
  return json({ items: items.slice(start, end), nextCursor: end < items.length ? String(end) : null });
}
function notFound() {
  return json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
}
function conflict(reason: string) {
  return json({ error: { code: 'CONFLICT', message: 'Changed elsewhere', details: { reason } } }, 409);
}

/** A server refusal in the API's error envelope. */
/** MUT-1472: a card or bank account, as GET /v1/payment-accounts answers it. */
export interface StubPaymentAccount {
  id: string;
  kind: 'CARD' | 'BANK';
  label: string | null;
  tail: string;
  bankCode?: string | null;
  isDefault?: boolean;
  archived?: boolean;
  /** MUT-1578 (ADR-488): the printed account's details; only the account marked `onDocuments` ever holds a number. */
  onDocuments?: boolean;
  bankName?: string | null;
  branchCode?: string | null;
  accountNumber?: string | null;
  holderName?: string | null;
  iban?: string | null;
}

export function apiError(status: number, code: string, details: Json = {}): OnceAnswer {
  return { status, body: { error: { code, message: code, details } } };
}
