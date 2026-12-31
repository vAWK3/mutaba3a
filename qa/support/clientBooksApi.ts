import { randomUUID } from 'node:crypto';
import type { Page, Request, Route } from '@playwright/test';
import type { RequestsStub } from './requestsStub';
import { OFFICE_A, QA_TERMS_VERSION, QA_USER_ID, meBody, office, openSignedInPortal, type StubProfile, type StubRoles } from './portal';
import { STORAGE, category } from './portalApi';
import type { MessagesStub } from './messagesStub';
import type { ConversationsStub } from './conversationsStub';
import type { ReviewsStub } from './reviewsStub';
import { waitingBody } from './waitingStub';
import { paymentsClosedAsReleased } from './releaseSwitches';

/**
 * MUT-562: an in-memory API for the accountant's side of sharing (MUT-559/560/575's routes): the Client books desk,
 * a client's feed, totals and receipts, the accept-invite routes and a share link's visitor routes. It answers the way
 * the server does and logs every /v1 call, so a spec asserts what the portal sent. Nothing reaches a real server.
 */

export const STUDIO = '55555555-5555-4555-8555-555555555555';
export const BAKERY = '66666666-6666-4666-8666-666666666666';
export const RENT = '77777777-7777-4777-8777-777777777777';
export const RENT_RECEIPT = '88888888-8888-4888-8888-888888888888';
/** MUT-1551: the office profile an accountant's set-up creates in the stub. */
export const OFFICE_PROFILE = '22222222-2222-4222-8222-222222222222';
export const LINK_TOKEN = 't'.repeat(43);
export const INVITE_TOKEN = 'k'.repeat(43);
export const PIN = '4821';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
/** A money date `days` back, in this month when possible (the desk opens on this month). */
const thisMonthDay = (day: number) => {
  const now = new Date();
  const d = Math.min(day, now.getDate());
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** A one-pixel PNG, the receipt's bytes. */
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** MUT-783 (MUT-782): a client's VAT state as GET /v1/clients/vat-periods lists it. */
export interface StubVat {
  chosenKind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY' | 'NONE' | null;
  period: {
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
  } | null;
  /** MUT-1323: the latest ended period whose detailed VAT report (PCN874) the desk offers; absent = not offered. */
  vatDetailed?: { key: string; from: string; to: string };
}

/** MUT-762 (desk v2): an issued invoice as GET /v1/issued-documents lists it. */
export interface StubInvoice {
  id: string;
  number: number;
  customer: string;
  documentDate: string;
  currency: 'ILS' | 'USD' | 'EUR';
  net: string;
  vat: string;
  gross: string;
  line: string;
}

/** MUT-1451: a library receipt as GET /v1/receipts lists it (`undated` = no invoice date; `thumb` = a server-made preview exists). */
export interface StubDocReceipt {
  id: string;
  filename: string;
  mimeType: string;
  day: number;
  undated?: boolean;
  unfiled?: boolean;
}
/** MUT-1451: an invoice issued elsewhere as GET /v1/issuing/external-invoices lists it. */
export interface StubDocElsewhere {
  id: string;
  number: string;
  day: number;
}

export interface StubClient {
  profileId: string;
  name: string;
  ownerName: string | null;
  status: 'active' | 'ended';
  entriesThisMonth: number | null;
  lastActivityAt: string | null;
  /** MUT-762 (desk v2): contact, the last filed period and the counts since it; all absent = none / zero. */
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  contactPhone?: string | null;
  lastFiled?: { periodKey: string; kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY'; year: number; firstMonth: number; lastMonth: number; endDate: string } | null;
  invoicesSince?: number;
  receiptsSince?: number;
  receiptsCantClaim?: number;
  /** MUT-1451: the receipts library and the invoices issued elsewhere the gallery reads; absent = both answer empty. */
  documents?: { receipts: StubDocReceipt[]; elsewhere?: StubDocElsewhere[] };
  /** The issued invoices the owner's `invoicing` feature lets the accountant read; absent = the read answers 404. */
  invoices?: StubInvoice[];
  /** MUT-1408 (CLIENT_IDENTITY on): the accountant's number for this client and its tax identity as the desk row carries them; `idNumber` is the full number the digest lookup finds. */
  clientNumber?: number | null;
  identity?: { legalName: string | null; tradeName: string | null; businessType: string | null; companyNumber: string | null; idLast4: string | null; withholdingFileNumber: string | null; changedByClient?: string[] } | null;
  idNumber?: string;
  /** MUT-1728: the grant's write level as the client rows publish it while ACCOUNTANT_WRITE is on; absent = the flag is off (read-only book as before). */
  canWrite?: boolean;
  /** MUT-799: a firm client's payables as GET /v1/summaries/payables answers; absent = 409 (not a firm). */
  payables?: { currency: string; outstanding: string; overdue: string }[];
  /** MUT-2071: the books band as GET /v1/summaries/books answers (`business_terms` on); absent = 409 (not a business). */
  books?: { vatExempt?: boolean; currencies: { currency: string; receivables: string; billedWithoutTaxInvoice: string; payables: string; outputVat: string; inputVat: string; inputVatWithTaxInvoice: string }[] };
  /** MUT-1652 (D10): the Without receipt totals per currency and the Needs receipt count the desk row carries; never rows. */
  withoutReceipt?: Array<{ currency: string; total: string; count: number; categories: Array<{ categoryId: string | null; totalMinor: string; count: number; share: number }> }>;
  needsReceiptCount?: number;
  /** MUT-1730 (ACCOUNTANT_OFFICE on): the office customer this client is billed as and what it owes the office, as the desk row carries them. */
  customerId?: string | null;
  officeOwed?: { currency: string; balance: string }[] | null;
}

export const RANA: StubClient = { profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', status: 'active', entriesThisMonth: 23, lastActivityAt: ago(0), ownerEmail: 'rana@studio.example', invoicesSince: 4, receiptsSince: 23 };
export const LINA: StubClient = { profileId: BAKERY, name: 'Bakery', ownerName: 'Lina Sabbagh', status: 'ended', entriesThisMonth: null, lastActivityAt: null };

/** MUT-768 (accountant channel): an account the accountant created for a customer, as GET /v1/accountant/customers lists it. */
export interface StubCustomer {
  userId: string;
  profileId: string;
  name: string;
  email: string;
  displayName: string;
  state: 'awaiting_claim' | 'link_expired' | 'code_locked' | 'claimed';
  /** MUT-2337: what the accountant recorded about marketing email; the list answers null once claimed. */
  marketingEmail?: boolean;
  paid: boolean;
  /** The Stripe webhook is slow: after Checkout the list says paid only from this moment (ms since epoch). */
  paidAt?: number;
  /** MUT-1353: the trial this accountant gave (the desk row's `trial`), as the server answers it. */
  trial?: { phase: 'pilot' | 'after'; tier: 'SOLO' | 'BUSINESS' | 'FIRM'; startDay: string; days: number; maxDays: number; changeable: boolean } | null;
}

/** MUT-1353: Asia/Jerusalem calendar days, as the server counts a trial's days (day 1 = the first day). */
export function jerusalemDay(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
export function addDaysTo(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}
function trialView(trial: NonNullable<StubCustomer['trial']>) {
  const lastDay = addDaysTo(trial.startDay, trial.days - 1);
  return { phase: trial.phase, tier: trial.tier, startDay: trial.startDay, lastDay, endsAt: `${lastDay}T21:59:59.000Z`, days: trial.days };
}

export const CAFE_USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** Never the signed-in person's own profile (OFFICE_A): its reads would skip `clientRead`. */
export const CAFE = '12121212-1212-4212-8212-121212121212';
export const CARD_USER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
export const CARD_PROFILE = '33333333-3333-4333-8333-333333333333';
export const NEW_CODE = '135790';
export const FIRST_CODE = '481702';

/** The plans on sale (GET /v1/billing `plans`): list prices in minor units, as MUT-701 set them. */
const PLANS = [
  { plan: 'solo', catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } }, limits: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100 } },
  { plan: 'business', catalog: { ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } }, limits: { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 } },
  { plan: 'firm', catalog: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, limits: { businesses: 6, partners: 2, documentsPerMonth: 1000, scansPerMonth: 2000 } },
];

export const CAFE_CUSTOMER: StubCustomer = { userId: CAFE_USER, profileId: CAFE, name: 'Café Nour', email: 'samer@cafenour.ps', displayName: 'Samer Haddad', state: 'awaiting_claim', paid: false };
export const CARD_CUSTOMER: StubCustomer = { userId: CARD_USER, profileId: CARD_PROFILE, name: 'Dar Al-Salam', email: 'layla@daralsalam.ps', displayName: 'Layla Mansour', state: 'claimed', paid: false };

export interface Logged {
  method: string;
  path: string;
  query: URLSearchParams;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
}

type InviteAnswer = 'ok' | 'gone' | 'mismatch' | 'already';
type UnlockAnswer = 'ok' | 'wrong' | 'locked' | 'limit' | 'gone';

/** MUT-1552 (ADR-512 d4): the person works in an accountant office; the desk rows carry `managerUserId`, the members route lists the team. */
export interface StubOffice {
  role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';
  members: Array<{ userId: string; name: string; role: 'OWNER' | 'BOOKKEEPER' }>;
  /** Client profile id -> the manager's user id (absent / null: the partners). */
  managers: Record<string, string | null>;
  /** MUT-2574: the staff an owner lets open clients' payroll, by user id. Shared by reference, so an owner's stub and a staff member's agree. */
  payrollStaff?: Set<string>;
}

export interface ClientBooksOptions {
  signedIn?: boolean;
  /** MUT-1552: turns the office desk on (see StubOffice). */
  office?: StubOffice;
  /** MUT-1551: ACCOUNTANT_OFFICE is on but the person has no office yet (`office: null` in /v1/me); PUT /v1/accountant-office sets one up. */
  officeSetup?: boolean;
  clients?: StubClient[];
  /** MUT-783: each client's VAT state by profile id, which turns the feature on (absent: vat-periods answers 404). */
  vat?: Record<string, StubVat>;
  /** The accept-invite page: what accept answers. */
  invite?: InviteAnswer;
  /** The share link: what unlock answers; `expireView` makes the first view read answer 401 (the 8 hours ended). */
  unlock?: UnlockAnswer;
  checkLocked?: boolean;
  expireView?: boolean;
  /** A client read answers 404 from now on (the owner stopped sharing). */
  revoked?: boolean;
  /** signup answers 409 ACCOUNT_EXISTS. */
  accountExists?: boolean;
  /** MUT-768: the accountant's customers. Absent = the feature is off and every accountant route answers 404. */
  customers?: StubCustomer[];
  /** MUT-768 follow-up: GET /v1/billing carries the plans on sale and Israel's VAT, as a configured server does. */
  prices?: boolean;
  /** MUT-2630: plans are bought per business, so the desk takes no card. */
  perBusiness?: boolean;
  /** MUT-1353 (ADR-469): what a set-up may give (the desk list's `trialPolicy`); absent = trials are off. */
  trialPolicy?: { phase: 'pilot' | 'after'; maxDays: number };
  /** MUT-565: the person already reads the three free client books (/v1/me carries `clientBooks`, billing is configured). */
  freeBooksUsed?: boolean;
  /** ADR-811: GET /v1/billing says nobody can pay now. */
  paymentsClosed?: boolean;
  /** MUT-314: the Documents zip ticket answers too large. */
  zipTooLarge?: boolean;
  /** MUT-1173: the Documents zip ticket says `background: true`; the job answers preparing with numbers, then ready (set `documentsJobPolls` to ask for more preparing answers first). */
  documentsBackground?: boolean;
  documentsJobPolls?: number;
  /** MUT-578: the stream refuses every form post as the server does (303 to its returnTo with #download-error=UNAVAILABLE). */
  refuseStream?: boolean;
  /**
   * MUT-787: the account's roles on /v1/me. The default is an operator-approved accountant (`accountant: true`), as every
   * desk spec assumes; a client-book grant alone (`accountant: false`) opens no desk, corner or plan offer.
   */
  roles?: StubRoles;
  /** MUT-982/983/984: the accountant message routes (qa/support/messagesStub.ts); absent = the switch is off and they answer 404. */
  messages?: MessagesStub;
  /** MUT-1712: the conversation routes (qa/support/conversationsStub.ts); pair with `features: ['accountant_threads']` and `businessProfile`. */
  conversations?: ConversationsStub;
  /** MUT-2002: the accountant-request routes (qa/support/requestsStub.ts); pair with `features: ['accountant_requests']`. Absent = the switch is off and they answer 404. */
  requests?: RequestsStub;
  /** MUT-1712: the person's own profile is a Business one (the conversation door never shows on a Personal profile). */
  businessProfile?: boolean;
  /** MUT-996 (epic MUT-989): the operator-granted features on /v1/me's `user.features` (`payroll` names the Payroll part and the desk's payslip column). */
  features?: string[];
  /** MUT-2270 (epic MUT-2250): the review desk (qa/support/reviewsStub.ts); /v1/me then carries `reviewer` and the routes answer. Absent = not a reviewer (404). */
  reviews?: ReviewsStub;
  /** MUT-2271: the signed-in person is an operator (`user.operator`), for the console's Reviews tab. */
  operator?: boolean;
  /** MUT-996: another stub's routes (qa/support/payrollApi.ts) answered before this one's; null = not theirs. */
  extend?: (method: string, path: string, url: URL, body: Record<string, unknown> | null) => { status: number; contentType?: string; body: string } | null;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

/** MUT-2540: the accountant's desk is a row of the profile switcher. */
export async function openClientBooks(page: Page): Promise<void> {
  await page.locator('#hp-profile-chip').click();
  await page.getByRole('dialog', { name: 'Switch' }).getByRole('button', { name: /Accounting office$/ }).click();
}

export class ClientBooksApi {
  readonly log: Logged[] = [];
  signedIn: boolean;
  clients: StubClient[];
  /** MUT-1552: the office's state; a manager write changes it, as the server would. */
  office: StubOffice | null;
  /** MUT-1551: the office's name once set up. */
  officeName = 'Dar Accounting';
  revoked: boolean;
  /** MUT-768: null while the feature is off. A spec changes a state to play "the customer claimed meanwhile". */
  customers: StubCustomer[] | null;
  attemptsLeft = 4;
  /** MUT-783: the desk's VAT state per client profile; null while the feature is off. */
  vat: Record<string, StubVat> | null;
  /** expireView: every view read after the first unlock answers 401 (the 8 hours ended) until the PIN is entered again. */
  private viewExpired: boolean;
  /** MUT-565: set by the Checkout stub; /v1/me reports the plan ACTIVE from the next read. */
  planActive = false;
  /** MUT-762: the person's own phone, as PUT /v1/me/phone left it. */
  ownPhone: string | null = null;
  /** MUT-787: /v1/me's `user.roles`; a spec changes `accountant` to play the operator clearing (or giving) the approval. */
  roles: StubRoles;
  /** MUT-314: every stream form post, as the stream received it. */
  readonly streamed: Record<string, string>[] = [];
  private lastBody: string | null = null;
  private unlocks = 0;

  constructor(private readonly options: ClientBooksOptions = {}) {
    this.signedIn = options.signedIn ?? true;
    this.roles = { ...(options.roles ?? { business: false, accountant: true }) };
    this.clients = options.clients ?? [RANA, LINA];
    this.office = options.office ? { ...options.office, managers: { ...options.office.managers } } : null;
    this.revoked = options.revoked ?? false;
    this.viewExpired = options.expireView ?? false;
    this.customers = options.customers ? options.customers.map((c) => ({ ...c })) : null;
    this.vat = options.vat ? Object.fromEntries(Object.entries(options.vat).map(([id, v]) => [id, { ...v, period: v.period ? { ...v.period } : null }])) : null;
    // A customer's profile is a client book the accountant reads.
    for (const c of this.customers ?? []) if (!this.clients.some((k) => k.profileId === c.profileId)) this.clients.push({ profileId: c.profileId, name: c.name, ownerName: c.displayName, status: 'active', entriesThisMonth: 0, lastActivityAt: null });
  }

  calls(method: string, path: string): Logged[] {
    return this.log.filter((call) => call.method === method && call.path === path);
  }

  private payrollClosed(): boolean {
    return this.office !== null && this.office.role !== 'OWNER' && this.office.payrollStaff !== undefined && !this.office.payrollStaff.has(QA_USER_ID);
  }

  private profiles(): StubProfile[] {
    const own: StubProfile = this.options.businessProfile ? office(OFFICE_A, 'Sami Khoury') : { ...office(OFFICE_A, 'Sami Khoury'), type: 'PERSONAL' };
    return this.office ? [own, { ...office(OFFICE_PROFILE, this.officeName), firm: true, accountantOffice: true, role: this.office.role, owned: this.office.role === 'OWNER' }] : [own];
  }

  private me(language: 'en' | 'ar' | 'he') {
    const plan = { state: this.planActive ? 'ACTIVE' : 'NONE', source: this.planActive ? 'STRIPE' : null, until: null, cancelAtPeriodEnd: false };
    const base = meBody(this.profiles(), language, undefined, undefined, this.roles);
    return {
      ...base,
      user: { ...base.user, phone: this.ownPhone, ...(this.options.features ? { features: this.payrollClosed() ? this.options.features.filter((f) => f !== 'payroll' && f !== 'form_101') : this.options.features } : {}), ...(this.options.operator ? { operator: true } : {}) },
      ...(this.office ? { office: { profileId: OFFICE_PROFILE, role: this.office.role } } : this.options.officeSetup ? { office: null } : {}),
      clients: this.clients.map((c) => this.clientRow(c)),
      ...(this.options.conversations ? { accountantUnread: this.options.conversations.unreadByProfile() } : {}),
      ...(this.options.reviews ? { reviewer: { open: this.options.reviews.openCount() } } : {}),
      ...(this.options.freeBooksUsed ? { clientBooks: { count: 3, freeLimit: 3, cap: this.planActive ? 50 : 3, readable: 3, plan } } : {}),
    };
  }

  private jobReads = 0;

  private ticket(type: string) {
    // MUT-1323: the detailed VAT report's ticket says what the file holds.
    if (type === 'vat-detailed') return json({ type, ticket: `${type}-ticket-${this.log.length}`, expiresAt: new Date(Date.now() + 120_000).toISOString(), filename: 'PCN874-514713288-202610.txt', estimate: { expenses: 2, income: 0, receipts: 0, receiptBytes: 0, issued: 3 }, vatDetailed: { period: '2026-M10', sales: 3, inputs: 2, excluded: 1 } });
    return json({ type, ticket: `${type}-ticket-${this.log.length}`, expiresAt: new Date(Date.now() + 120_000).toISOString(), filename: type === 'report' ? 'period.xlsx' : 'documents.zip', estimate: { expenses: 9, income: 3, receipts: 11, receiptBytes: 4 * 1024 * 1024, issued: 0 }, ...(type === 'documents' && this.options.documentsBackground ? { background: true } : {}) });
  }

  /** GET /v1/clients: the book with its activity, contact, last filed period and the counts since it. */
  private deskRow(c: StubClient) {
    const ended = c.status === 'ended';
    return {
      ...this.clientRow(c),
      entriesThisMonth: c.entriesThisMonth,
      lastActivityAt: c.lastActivityAt,
      ownerEmail: ended ? null : (c.ownerEmail ?? null),
      ownerPhone: ended ? null : (c.ownerPhone ?? null),
      contactPhone: ended ? null : (c.contactPhone ?? null),
      lastFiled: ended ? null : (c.lastFiled ?? null),
      invoicesSince: ended ? null : (c.invoicesSince ?? 0),
      receiptsSince: ended ? null : (c.receiptsSince ?? 0),
      receiptsCantClaim: ended ? null : (c.receiptsCantClaim ?? 0),
      ...(c.customerId === undefined ? {} : { customerId: c.customerId, officeOwed: c.officeOwed ?? null }),
      ...(c.withoutReceipt === undefined ? {} : { withoutReceipt: ended ? null : c.withoutReceipt }),
      ...(c.needsReceiptCount === undefined ? {} : { needsReceiptCount: ended ? null : c.needsReceiptCount }),
      ...(c.identity === undefined ? {} : { clientNumber: c.clientNumber ?? null, identity: c.identity === null ? null : { changedByClient: [], ...c.identity } }),
    };
  }

  private clientRow(c: StubClient) {
    const ended = c.status === 'ended';
    return { profileId: c.profileId, name: c.name, ownerName: c.ownerName, sharedSince: ago(25), profileType: 'business', status: c.status, endedReason: ended ? 'revoked' : null, endedAt: ended ? ago(5) : null, ...(c.canWrite === undefined ? {} : { canWrite: c.canWrite }) };
  }

  async open(page: Page, path: string, language: 'en' | 'ar' | 'he' = 'en') {
    await page.context().route(`${STORAGE}/**`, (route) => route.fulfill({ status: 200, headers: { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' }, body: PNG_1PX }));
    // MUT-1173: the ready Documents zip's signed link saves a file (registered after the generic one, so it wins).
    await page.context().route(`${STORAGE}/documents/**`, (route) => route.fulfill({ status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="documents.zip"', 'Access-Control-Allow-Origin': '*' }, body: 'PK qa' }));
    return openSignedInPortal(page, { profiles: this.profiles(), language, path, mode: this.signedIn ? 'remote' : null, handle: (route, request, url) => this.handle(route, request, url, language) });
  }

  private async handle(route: Route, request: Request, url: URL, language: 'en' | 'ar' | 'he'): Promise<boolean> {
    const method = request.method();
    const path = url.pathname;
    let body: Record<string, unknown> | null = null;
    this.lastBody = request.postData();
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    this.log.push({ method, path, query: url.searchParams, body, headers: request.headers() });
    const answer = this.answer(method, path, url, body, request.headers(), language);
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private answer(method: string, path: string, url: URL, body: Record<string, unknown> | null, headers: Record<string, string>, language: 'en' | 'ar' | 'he') {
    const key = `${method} ${path}`;
    // MUT-2574: payroll doesn't exist for staff an owner has not let in
    if (this.payrollClosed() && /^\/v1\/clients\/[^/]+\/payroll/.test(path)) return error(404, 'NOT_FOUND');
    if (this.payrollClosed() && key === 'GET /v1/clients/payroll/month-status') return json({ month: '2026-11', items: [] });
    if (key !== 'GET /v1/me') {
      const extended = this.options.extend?.(method, path, url, body);
      if (extended) return extended;
    }
    if (key === 'GET /v1/me') return this.signedIn ? json(this.me(language)) : error(401, 'UNAUTHENTICATED');
    if (key === 'GET /v1/billing') {
      const priced = this.options.prices ? { plans: PLANS, vatRate: { country: 'IL', percent: 18 }, vatRates: [{ country: 'IL', percent: 18 }] } : {};
      if (!this.options.freeBooksUsed) return json({ ...(this.options.prices ? { configured: true, ...priced } : { configured: false }), ...(this.options.perBusiness ? { planRefusal: 'BILLED_PER_BUSINESS' } : {}) });
      return json({ configured: true, ...((this.options.paymentsClosed ?? paymentsClosedAsReleased()) ? { paymentsOpen: false } : {}), ...priced, countries: { consumer: ['IL'], consumerEverywhere: false, customTaxId: [] }, accountantPlan: { state: 'NONE', source: null, until: null, cancelAtPeriodEnd: false, interval: null, currency: null, catalog: { ILS: { month: 9900 }, USD: { month: 2900 } } } });
    }
    if (key === 'POST /v1/billing/checkout-session') {
      // Stripe's side is not driven here: the spec opens the success return itself
      this.planActive = true;
      return json({ url: 'https://checkout.stripe.com/c/pay/qa' });
    }
    if (key === 'POST /v1/period-downloads/stream') {
      const posted = Object.fromEntries(new URLSearchParams(String(this.lastBody ?? '')));
      this.streamed.push(posted);
      if (this.options.refuseStream && posted.returnTo) return { status: 303, headers: { Location: `${posted.returnTo}#download-error=UNAVAILABLE`, 'Cache-Control': 'no-store' }, body: '' };
      return { status: 200, headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="period.xlsx"' }, body: 'PK' };
    }
    if (key === 'POST /v1/share-links/download-ticket') return this.ticket(String(body?.type));
    // The accountant invite
    if (key === 'POST /v1/accountant-invites/check') return json({ profileName: 'Studio', ownerName: 'Rana Haddad', maskedEmail: 's***@khoury-cpa.com', expired: false, expiresAt: new Date(Date.now() + 11 * DAY).toISOString(), termsVersion: QA_TERMS_VERSION });
    if (key === 'POST /v1/accountant-invites/accept') return this.accept();
    if (key === 'POST /v1/accountant-invites/signup') {
      if (this.options.accountExists) return error(409, 'CONFLICT', { reason: 'ACCOUNT_EXISTS' });
      if (!this.clients.some((c) => c.profileId === STUDIO)) this.clients = [RANA, ...this.clients];
      return json({ email: 'sami@khoury-cpa.com', status: 'ACTIVE', client: this.clientRow(RANA) }, 201);
    }
    if (key === 'POST /v1/sessions') {
      this.signedIn = true;
      return json(this.me(language));
    }
    // MUT-2002: accountant client requests (the desk's Invites, the client's accept); 404 while no stub is mounted (ACCOUNTANT_REQUESTS off)
    if (path.startsWith('/v1/clients/requests') || path.startsWith('/v1/clients/invites/') || path.startsWith('/v1/me/accountant-requests') || (this.options.requests && /^\/v1\/profiles\/[\w-]+\/accountants$/.test(path))) {
      return this.options.requests?.answer(method, path, body) ?? error(404, 'NOT_FOUND');
    }
    // MUT-2542: nothing waits unless a spec brings its own answer (`extend`)
    if (key === 'GET /v1/clients/waiting' || key === 'GET /v1/waiting') return json(waitingBody([]));
    if (key === 'GET /v1/operator/signup-reviews' && this.options.operator) return json({ data: [], nextCursor: null, stepUpUntil: null });
    // MUT-1385: the layout counts the support queue
    if (key === 'GET /v1/operator/support/threads' && this.options.operator) return json({ threads: [], nextCursor: null });
    // MUT-527: the console's layout reads your own account (the no-passkey banner); the server always answers it
    if (method === 'GET' && this.options.operator && /^\/v1\/operator\/accounts\/[\w-]+$/.test(path)) return json({ account: { passkeyCount: 1 } });
    // MUT-2270/2271: the review desk; 404 while no stub is mounted (not a reviewer, or the desk off)
    if (path.startsWith('/v1/reviews') || path.startsWith('/v1/operator/review')) {
      return this.options.reviews?.answer(method, path, url, body) ?? error(404, 'NOT_FOUND');
    }
    // MUT-1712: accountant-client conversations; 404 while no stub is mounted (ACCOUNTANT_THREADS off)
    if (path.startsWith('/v1/threads') || path.startsWith('/v1/me/accountant-message-blocks') || path === '/v1/clients/threads' || path === '/v1/inquiries' || /^\/v1\/clients\/[\w-]+\/(threads|inquiries)/.test(path)) {
      return this.options.conversations?.answer(method, path, url, body) ?? error(404, 'NOT_FOUND');
    }
    // MUT-984: the email's mute page (public); 404 while no stub is mounted
    if (key === 'POST /v1/mail-preferences/accountant-messages') return this.options.messages ? this.options.messages.byLink(body) : error(404, 'NOT_FOUND');
    // MUT-982/983/984: accountant messages; 404 while no stub is mounted (ACCOUNTANT_MESSAGES off)
    if (path.startsWith('/v1/clients/message') || path.startsWith('/v1/me/accountant-message') || path === '/v1/clients/messages' || path.startsWith('/v1/clients/messages/')) {
      const stub = this.options.messages;
      if (!stub) return error(404, 'NOT_FOUND');
      if (method === 'PUT') stub.noteMute(body?.muted === true);
      const active = this.clients.filter((c) => c.status === 'active').map((c) => c.profileId);
      return stub.answer(method, path, body, headers, active) ?? stub.more(method, path, url.searchParams.get('state')) ?? error(404, 'NOT_FOUND');
    }
    // MUT-768: the accountant's customers
    if (path.startsWith('/v1/accountant/customers')) return this.customerRoute(method, path, body);
    // MUT-783: the desk's VAT periods
    // MUT-1850: Makhzan is off unless a spec brings its own answers (`extend`, documentRequestsStub.ts).
    if (/^\/v1\/clients\/([\w-]+\/)?document-requests/.test(path)) return error(404, 'NOT_FOUND');
    if (path.startsWith('/v1/clients/') && path.includes('vat-period')) return this.vatRoute(method, path, body);
    // MUT-1412, MUT-1631: the desk's client-number ranges; saved: true keeps the "keep or edit" row off the desk
    if (key === 'GET /v1/clients/numbering') {
      const ranges = { COMPANY: { start: 100, end: 199 }, LICENSED: { start: 200, end: 299 }, EXEMPT: { start: 300, end: 399 }, PARTNERSHIP: { start: 400, end: 499 }, NONPROFIT: { start: 500, end: 599 }, OTHER: { start: 600, end: 699 } };
      return json({ ranges, saved: true, defaults: ranges });
    }
    // The desk
    if (this.options.officeSetup && key === 'PUT /v1/accountant-office') {
      this.officeName = (body?.name as string | undefined) ?? 'Sami Khoury';
      this.office = { role: 'OWNER', members: [{ userId: QA_USER_ID, name: 'Nour Haddad', role: 'OWNER' }], managers: {} };
      return json({ office: { profileId: OFFICE_PROFILE, role: 'OWNER' } });
    }
    if (this.office && key === 'GET /v1/members') return json({ managedInMalafat: false, items: this.office.members.map((m) => ({ name: m.name, role: m.role, malafatRole: null, pending: false, you: m.userId === QA_USER_ID, kind: 'member', userId: m.userId, ...(this.office?.role === 'OWNER' && this.office.payrollStaff && m.role === 'BOOKKEEPER' ? { clientPayroll: this.office.payrollStaff.has(m.userId) } : {}) })) });
    const scopePath = /^\/v1\/accountant-office\/members\/([0-9a-f-]{36})\/scope$/.exec(path);
    if (this.office?.payrollStaff && method === 'PUT' && scopePath) {
      if (body?.payroll === true) this.office.payrollStaff.add(scopePath[1]!);
      else this.office.payrollStaff.delete(scopePath[1]!);
      return json({ userId: scopePath[1], allClients: false, payroll: body?.payroll === true });
    }
    const managerPath = /^\/v1\/clients\/([0-9a-f-]{36})\/manager$/.exec(path);
    if (this.office && method === 'PUT' && managerPath) {
      this.office.managers[managerPath[1]!] = (body?.managerUserId as string | null) ?? null;
      return json({ profileId: managerPath[1], managerUserId: this.office.managers[managerPath[1]!] });
    }
    if (this.office && key === 'POST /v1/clients/manager-reassign') {
      const { fromUserId, toUserId } = body as { fromUserId: string; toUserId: string | null };
      const moved = Object.keys(this.office.managers).filter((id) => this.office!.managers[id] === fromUserId);
      for (const id of moved) this.office.managers[id] = toUserId;
      return json({ moved: moved.length });
    }
    if (key === 'GET /v1/clients') {
      const asked = (this.log.at(-1) as { query?: URLSearchParams } | undefined)?.query?.get('idNumber');
      const found = asked ? this.clients.filter((c) => c.idNumber === asked) : this.clients;
      // MUT-1552: staff open only the clients they manage.
      const rows = this.office?.role === 'BOOKKEEPER' ? found.filter((c) => this.office!.managers[c.profileId] === QA_USER_ID) : found;
      return json({ items: rows.map((c) => ({ ...this.deskRow(c), ...(this.office ? { managerUserId: this.office.managers[c.profileId] ?? null } : {}) })) });
    }
    if (method === 'PATCH' && path.startsWith('/v1/clients/')) {
      const id = path.split('/').at(-1);
      const client = this.clients.find((c) => c.profileId === id && c.status === 'active');
      if (!client) return error(404, 'NOT_FOUND');
      client.contactPhone = (body?.contactPhone as string | null | undefined) ?? null;
      return json({ contactPhone: client.contactPhone });
    }
    if (method === 'PUT' && path === '/v1/me/phone') {
      this.ownPhone = (body?.phone as string | null | undefined) ?? null;
      return json({ phone: this.ownPhone });
    }
    // MUT-762 (Part B): a client's issued invoices, read through that client's profile; 404 where the owner has no invoicing
    if (method === 'GET' && path.startsWith('/v1/issued-documents')) {
      const client = this.clients.find((c) => c.profileId === headers['x-mutaba3a-profile']);
      if (!client?.invoices) return error(404, 'NOT_FOUND');
      const full = (i: StubInvoice) => ({ id: i.id, docType: 'TAX_INVOICE', number: i.number, displayNumber: null, documentDate: i.documentDate, currency: i.currency, net: i.net, vat: i.vat, gross: i.gross, customer: { name: i.customer }, lines: [{ index: 0, description: i.line }], settled: null });
      if (path === '/v1/issued-documents') return json({ items: client.invoices.map(full), nextCursor: null });
      const one = client.invoices.find((i) => i.id === path.split('/').at(-1));
      return one ? json(full(one)) : error(404, 'NOT_FOUND');
    }
    // MUT-799 (TD-390): a firm client's payables, read through that client's profile; 409 where the profile is not a firm
    if (method === 'GET' && path === '/v1/summaries/payables' && headers['x-mutaba3a-profile'] !== OFFICE_A) {
      const client = this.clients.find((c) => c.profileId === headers['x-mutaba3a-profile']);
      if (!client?.payables) return error(409, 'CONFLICT');
      const zero = (currency: string) => (currency === 'JOD' ? '0.000' : '0.00');
      return json({ asOf: thisMonthDay(28), currencies: client.payables.map((b) => ({ ...b, openBills: 1, overdueBills: b.overdue === zero(b.currency) ? 0 : 1, aging: { notDue: zero(b.currency), days1To30: b.overdue, days31To60: zero(b.currency), days60Plus: zero(b.currency) } })) });
    }
    // MUT-2071: a business client's books band, read through that client's profile; 409 where it is not a business
    if (method === 'GET' && path === '/v1/summaries/books' && headers['x-mutaba3a-profile'] !== OFFICE_A) {
      const client = this.clients.find((c) => c.profileId === headers['x-mutaba3a-profile']);
      if (!client?.books) return error(409, 'CONFLICT');
      return json({ from: thisMonthDay(1), to: thisMonthDay(28), vatExempt: client.books.vatExempt ?? false, currencies: client.books.currencies });
    }
    if (method === 'DELETE' && path.startsWith('/v1/clients/')) {
      const id = path.split('/').at(-1);
      this.clients = this.clients.filter((c) => c.profileId !== id);
      return { status: 204, body: '' };
    }
    // The phone reminders and mail groups on You › Notifications read these; this stub has none, so the group stays hidden (not an empty answer it would render).
    if (['GET /v1/me/reminders', 'GET /v1/me/reminders/daily-checkin', 'GET /v1/me/mail-prefs', 'GET /v1/me/get-started'].includes(key)) return error(404, 'NOT_FOUND');
    // MUT-1412: one client's registration details, as the desk's drawer reads them; opening it marks them seen
    const taxIdentity = /^\/v1\/clients\/([0-9a-f-]{36})\/tax-identity(\/seen)?$/.exec(url.pathname);
    const identified = taxIdentity ? this.clients.find((c) => c.profileId === taxIdentity[1]) : undefined;
    if (identified && method === 'POST' && taxIdentity![2]) return { status: 204, body: '' };
    if (identified && method === 'GET' && !taxIdentity![2]) {
      const { legalName = identified.name, tradeName = null, businessType = null, companyNumber = null, idLast4 = null, withholdingFileNumber = null, changedByClient = [] } = identified.identity ?? {};
      return json({ legalName, tradeName, businessType, incomeTaxTrack: null, activity: null, companyNumber, idNumber: idLast4 ? { last4: idLast4 } : null, withholdingFileNumber, vatFileNumber: null, answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 1, warnings: [], changedByClient });
    }
    const profile = headers['x-mutaba3a-profile'];
    if (profile && profile !== OFFICE_A) return this.clientRead(key, url, profile);
    // A share link's visitor
    if (path.startsWith('/v1/share-links/')) return this.visitor(key, body);
    return null;
  }

  /** MUT-783: list, choose the kind, confirm or ask for more. Off (404) when the spec gave no VAT state. */
  private vatRoute(method: string, path: string, body: Record<string, unknown> | null) {
    if (!this.vat) return error(404, 'NOT_FOUND');
    const vat = this.vat;
    const kindOf = (v: StubVat | undefined) => v?.chosenKind ?? v?.period?.kind ?? 'NONE';
    if (method === 'GET' && path === '/v1/clients/vat-periods') {
      return json({ items: this.clients.filter((c) => c.status === 'active').map((c) => ({ profileId: c.profileId, kind: kindOf(vat[c.profileId]), chosenKind: vat[c.profileId]?.chosenKind ?? null, period: vat[c.profileId]?.period ?? null, vatDetailed: vat[c.profileId]?.vatDetailed ?? null })) });
    }
    const [, , , profileId, resource, periodKey] = path.split('/');
    const entry = profileId ? vat[profileId] : undefined;
    if (!profileId || !entry) return error(404, 'NOT_FOUND');
    if (method === 'PUT' && resource === 'vat-period') {
      entry.chosenKind = body?.kind as StubVat['chosenKind'];
      return json({ kind: entry.chosenKind });
    }
    // MUT-614: the default count of Ask for missing receipts (the QA client has three expenses without a receipt)
    if (method === 'GET' && resource === 'vat-periods' && periodKey && entry.period?.periodKey === periodKey && path.endsWith('/missing-receipts')) return json({ count: 3 });
    if (method === 'POST' && resource === 'vat-periods' && periodKey && entry.period?.periodKey === periodKey) {
      if (entry.period.state === 'CONFIRMED') return error(409, 'VAT_PERIOD_STATE');
      const confirmed = body?.decision === 'CONFIRMED';
      entry.period = { ...entry.period, state: confirmed ? 'CONFIRMED' : 'MORE_NEEDED', note: confirmed ? null : ((body?.note as string | undefined) ?? null) };
      return json(entry.period);
    }
    return error(404, 'NOT_FOUND');
  }

  /**
   * MUT-768: list, create, new code (the link route), change email and the activation Checkout. A customer who has
   * claimed refuses setup (403 CUSTOMER_CLAIMED). After Checkout the list says paid only a few seconds later (a slow
   * webhook), which is what the desk's Activating wait is for.
   */
  private customerRoute(method: string, path: string, body: Record<string, unknown> | null) {
    if (!this.customers) return error(404, 'NOT_FOUND');
    const customers = this.customers;
    const linkEnds = () => new Date(Date.now() + 14 * DAY).toISOString();
    if (method === 'GET' && path === '/v1/accountant/customers') {
      const now = Date.now();
      return json({
        items: customers.map((c) => ({
          userId: c.userId,
          email: c.email,
          displayName: c.displayName,
          profile: { id: c.profileId, name: c.name },
          provisionedAt: ago(1),
          state: c.state,
          link: c.state === 'claimed' ? null : { expiresAt: linkEnds(), mailStatus: 'SENT' },
          marketingEmail: c.state === 'claimed' ? null : (c.marketingEmail ?? false),
          paid: c.paid || (c.paidAt !== undefined && now >= c.paidAt),
          trial: c.trial ? { ...trialView(c.trial), maxDays: c.trial.maxDays, changeable: c.trial.changeable } : null,
        })),
        nextBefore: null,
        trialPolicy: this.options.trialPolicy ?? null,
      });
    }
    if (method === 'POST' && path === '/v1/accountant/customers') {
      const userId = randomUUID();
      const profileId = randomUUID();
      const name = String(body?.profileName ?? '');
      const displayName = String(body?.displayName ?? '');
      const email = String(body?.email ?? '');
      // MUT-1353: a trial from the set-up (the server's checks live in its own tests; here, the shape it answers).
      const asked = body?.trial as { days: number; plan?: 'SOLO' | 'BUSINESS' | 'FIRM' } | undefined;
      const policy = this.options.trialPolicy;
      if (asked && !policy) return error(422, 'VALIDATION_FAILED', { reason: 'TRIALS_OFF' });
      const trial = asked && policy ? { phase: policy.phase, tier: asked.plan ?? 'BUSINESS', startDay: jerusalemDay(), days: asked.days, maxDays: policy.maxDays, changeable: true } : null;
      customers.push({ userId, profileId, name, email, displayName, state: 'awaiting_claim', paid: false, trial, marketingEmail: body?.marketingEmail === true });
      this.clients.push({ profileId, name, ownerName: displayName, status: 'active', entriesThisMonth: 0, lastActivityAt: null });
      return json({ status: 'created', customer: { userId, email, displayName }, profile: { id: profileId, name }, claimCode: FIRST_CODE, linkExpiresAt: linkEnds(), mailSent: true, trial: trial ? trialView(trial) : null }, 201);
    }
    const match = /^\/v1\/accountant\/customers\/([^/]+)\/(link|email|checkout-session|trial|marketing-email)$/.exec(path);
    const customer = match ? customers.find((c) => c.userId === match[1]) : undefined;
    if (!match || !customer) return error(404, 'NOT_FOUND');
    if (match[2] === 'trial') {
      // MUT-1353 (ADR-469): Change length, from the first day, up to the cap.
      const days = Number(body?.days);
      if (!customer.trial || !customer.trial.changeable) return error(404, 'NOT_FOUND');
      if (!Number.isInteger(days) || days < 1 || days > customer.trial.maxDays) return error(422, 'VALIDATION_FAILED', { reason: 'TRIAL_DAYS_RANGE', max: customer.trial.maxDays });
      customer.trial = { ...customer.trial, days };
      return json({ ...trialView(customer.trial), maxDays: customer.trial.maxDays, changeable: true });
    }
    if (match[2] === 'checkout-session') {
      // ADR-295: the accountant's Checkout is for an unclaimed customer only (404 once claimed, as the server answers).
      if (customer.state === 'claimed') return error(404, 'NOT_FOUND');
      customer.paidAt = Date.now() + 6_000;
      return json({ url: 'https://checkout.stripe.com/c/pay/qa-customer' });
    }
    if (customer.state === 'claimed') return error(403, 'CUSTOMER_CLAIMED');
    if (match[2] === 'marketing-email') {
      customer.marketingEmail = body?.on === true;
      return json({ marketingEmail: customer.marketingEmail });
    }
    if (match[2] === 'email') customer.email = String(body?.email ?? customer.email);
    return json({ claimCode: NEW_CODE, email: customer.email, linkExpiresAt: linkEnds(), mailSent: true });
  }

  private accept() {
    const answer = this.options.invite ?? 'ok';
    if (answer === 'gone') return error(404, 'NOT_FOUND');
    if (answer === 'mismatch') return error(403, 'INVITE_EMAIL_MISMATCH', { maskedEmail: 'h***@firm.com' });
    if (answer === 'already') return error(409, 'CONFLICT', { reason: 'ALREADY_HAS_ACCESS' });
    if (!this.clients.some((c) => c.profileId === STUDIO)) this.clients = [RANA, ...this.clients];
    return json(this.clientRow(RANA));
  }

  private clientRead(key: string, url: URL, profile: string) {
    const client = this.clients.find((c) => c.profileId === profile);
    if (this.revoked || !client || client.status === 'ended') {
      if (this.revoked && client) client.status = 'ended';
      return error(404, 'PROFILE_NOT_FOUND');
    }
    // MUT-1451: the documents gallery's three reads
    if (key === 'GET /v1/receipts') {
      const undated = url.searchParams.get('invoice') === 'none';
      const rows = (client.documents?.receipts ?? []).filter((r) => (r.undated ?? false) === undated);
      const items = rows.map((r) => ({ id: r.id, filename: r.filename, mimeType: r.mimeType, sizeBytes: 68, status: 'READY', receivedOn: thisMonthDay(r.day), invoiceOn: r.undated ? null : thisMonthDay(r.day), source: 'upload', filingStatus: r.unfiled ? 'TO_REVIEW' : 'FILED', hasThumbnail: false, expense: null, reading: 'done' }));
      return json({ items, nextCursor: null, matchingCount: items.length });
    }
    if (key === 'GET /v1/issuing/external-invoices') {
      return json({ items: (client.documents?.elsewhere ?? []).map((x) => ({ id: x.id, entryKind: 'OWED', entryId: x.id, number: x.number, documentDate: thisMonthDay(x.day), attachmentId: x.id, filename: `${x.number}.png`, mimeType: 'image/png', createdAt: ago(1), part: false, docType: null })) });
    }
    if (key.startsWith('GET ') && /^\/v1\/(receipts|issuing\/external-invoices)\/[^/]+\/(download|file)$/.test(url.pathname)) {
      return json({ url: `${STORAGE}/receipts/rent.png?disposition=inline`, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), filename: 'file.png', mimeType: 'image/png' });
    }
    if (key === 'GET /v1/profile-entries') {
      const kinds = url.searchParams.getAll('kinds');
      const items = clientEntries().filter((entry) => kinds.length === 0 || kinds.includes(entry.kind));
      return json({ items, nextCursor: null });
    }
    if (key === 'GET /v1/summaries/activity') {
      return json({ from: url.searchParams.get('from'), to: url.searchParams.get('to'), bucket: 'month', asOf: thisMonthDay(28), dataSince: null, earlierData: false, buckets: [], currencies: [{ currency: 'ILS', spent: '350.00', received: '3200.00', byCategory: [], byCustomer: [] }, { currency: 'USD', spent: '20.00', received: '0.00', byCategory: [], byCustomer: [] }], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } });
    }
    // MUT-1173: the Documents zip's job: preparing with the issued documents done so far, then ready with a link.
    if (key === 'POST /v1/period-downloads/documents-job') {
      this.jobReads = 0;
      return json({ status: 'preparing' });
    }
    if (key === 'GET /v1/period-downloads/documents-job') {
      this.jobReads += 1;
      if (this.jobReads <= (this.options.documentsJobPolls ?? 1)) return json({ status: 'preparing', progress: { done: 120 * this.jobReads, total: 480 } });
      return json({ status: 'ready', file: { url: `${STORAGE}/documents/period.zip`, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), filename: 'documents.zip' } });
    }
    if (key === 'GET /v1/period-downloads/ticket') {
      const type = url.searchParams.get('type')!;
      if (type === 'documents' && this.options.zipTooLarge) return error(422, 'VALIDATION_FAILED', { reason: 'PERIOD_TOO_LARGE', type, limit: 1, estimate: 2 });
      return this.ticket(type);
    }
    if (key === 'GET /v1/expense-categories') return json({ items: [{ ...category(1, 'Rent'), id: 'c0000001-0000-4000-8000-000000000000' }] });
    if (key === `GET /v1/expenses/${RENT}`) return json({ ...clientEntries()[0]!.expense, receipts: [{ id: RENT_RECEIPT, filename: 'rent.png', mimeType: 'image/png', status: 'READY', sizeBytes: 68 }] });
    if (key === `GET /v1/expenses/${RENT}/receipts/${RENT_RECEIPT}/download`) {
      const disposition = url.searchParams.get('disposition') === 'inline' ? 'inline' : 'attachment';
      return json({ url: `${STORAGE}/receipts/rent.png?disposition=${disposition}`, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
    }
    // Nothing else is readable, and nothing is writable: the server refuses writes regardless (MUT-559)
    return error(404, 'NOT_FOUND');
  }

  private visitor(key: string, body: Record<string, unknown> | null) {
    if (key === 'POST /v1/share-links/check') return this.options.checkLocked ? error(403, 'SHARE_LINK_REFUSED', { reason: 'LOCKED' }) : json({ state: 'pin' });
    if (key === 'POST /v1/share-links/unlock') {
      const answer = this.options.unlock ?? 'ok';
      if (answer === 'locked') return error(403, 'SHARE_LINK_REFUSED', { reason: 'LOCKED' });
      if (answer === 'limit') return error(403, 'SHARE_LINK_REFUSED', { reason: 'VIEWER_LIMIT' });
      if (answer === 'gone') return error(404, 'NOT_FOUND', { reason: 'SHARE_LINK_UNAVAILABLE' });
      if (body?.pin !== PIN || answer === 'wrong') return error(403, 'SHARE_LINK_REFUSED', { reason: 'PIN_WRONG', attemptsLeft: this.attemptsLeft-- });
      this.unlocks += 1;
      return json({ viewerToken: 'v'.repeat(43), viewerExpiresAt: new Date(Date.now() + 8 * 3_600_000).toISOString(), linkExpiresAt: new Date(Date.now() + 6 * DAY).toISOString(), profileName: 'Studio', ownerName: 'Rana Haddad', period: 'LAST_3_MONTHS', from: '2026-08-01', to: '2026-10-31' });
    }
    // Every read answers 401 (a dev build's first fetch can be aborted and sent again) until the second unlock
    if (this.viewExpired && this.unlocks === 1) return error(401, 'UNAUTHENTICATED', { reason: 'SHARE_VIEW_EXPIRED' });
    if (key === 'POST /v1/share-links/summary') return json({ from: '2026-08-01', to: '2026-10-31', expenses: [{ currency: 'ILS', total: '4812.40', count: 9, byCategory: [], byClient: [] }], received: [{ currency: 'ILS', total: '9600.00', count: 3 }] });
    if (key === 'POST /v1/share-links/entries') {
      const kinds = (body?.kinds as string[] | undefined) ?? ['expense', 'received'];
      return json({ items: linkEntries().filter((e) => kinds.includes(e.kind)), nextCursor: null });
    }
    if (key === 'POST /v1/share-links/expense-receipts') return json({ items: [{ filename: 'rent.png', mimeType: 'image/png', url: `${STORAGE}/receipts/rent.png?disposition=attachment`, expiresAt: new Date(Date.now() + 60_000).toISOString() }] });
    return error(404, 'NOT_FOUND');
  }
}

function clientEntries() {
  const expense = { id: RENT, occurredOn: thisMonthDay(3), amount: '350.00', currency: 'ILS', title: 'Office rent', vendor: null, vendorId: null, categoryId: 'c0000001-0000-4000-8000-000000000000', customerId: null, projectId: null, notes: null, createdByUserId: null, captureSource: null, vat: null, version: '1', createdAt: ago(2), updatedAt: ago(2), receiptCount: 1 };
  const income = { id: '99999999-0000-4000-8000-000000000001', kind: 'RECEIVED', amount: '3200.00', currency: 'ILS', occurredOn: thisMonthDay(1), customerId: null, projectId: null, title: 'Brand identity', notes: null, dueDate: null, status: 'POSTED', version: '1' };
  return [
    { kind: 'expense' as const, profileId: STUDIO, createdAt: ago(2), createdByUserId: null, expense },
    { kind: 'received' as const, profileId: STUDIO, createdAt: ago(3), createdByUserId: null, origin: 'capture', settlesOwedId: null, replacesPaymentId: null, income },
  ];
}

function linkEntries() {
  return [
    { kind: 'expense', createdAt: ago(7), expense: { key: 'AAAAAAAAAAAAAAAAAAAAAA', occurredOn: '2026-10-30', amount: '350.00', currency: 'ILS', title: 'Office rent', vendor: null, category: 'Rent', client: null, project: null, notes: null, vat: null, receiptCount: 1 } },
    { kind: 'received', createdAt: ago(9), origin: 'capture', settlesOwed: false, replacesPayment: false, income: { key: 'BBBBBBBBBBBBBBBBBBBBBB', kind: 'RECEIVED', occurredOn: '2026-10-28', amount: '3200.00', currency: 'ILS', title: 'Brand identity', notes: null, dueDate: null, status: 'POSTED', client: null, project: null } },
  ];
}
