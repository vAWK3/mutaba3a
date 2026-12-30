import type { Page, Request, Route } from '@playwright/test';
import { OFFICE_A, meBody, openSignedInPortal, type StubProfile } from './portal';
import { waitingBody } from './waitingStub';

const STAMP = '2026-10-01T09:00:00.000Z';

/**
 * MUT-1075 (MUT-1072/1073's routes): an in-memory API for receipts by email: GET /v1/receipt-email and its arrivals, add,
 * resend, move, remove and the public verify, plus the receipts library's counts and list (two receipts, one from an
 * email). It answers the way the server does for the cases the flows need (an address on another account, the month's
 * cap, held mail, Starter) and logs every /v1 call. Nothing reaches a real server.
 */

export const PROFILE = OFFICE_A;
export const ADDRESS = 'receipts@mtb3a.cloud';
const SENDER_ID = (n: number) => `5555555${n}-5555-4555-8555-555555555555`;
const RECEIPT_ID = (n: number) => `6666666${n}-6666-4666-8666-666666666666`;

export interface Sender {
  id: string;
  email: string;
  profileId: string;
  status: 'pending' | 'expired' | 'verified' | 'paused';
  pausedReason: 'no_access' | 'read_only' | null;
  verifiedAt: string | null;
  isAccountEmail: boolean;
  mine: boolean;
  addedBy: { name: string } | null;
}

export interface Arrival {
  id: string;
  receivedAt: string;
  subject: string | null;
  outcome: 'to_review' | 'duplicate' | 'held' | 'hold_ended' | 'no_receipt' | 'not_a_purchase' | 'processing';
  mode: 'manual' | 'auto';
  profileId: string;
  receiptIds: string[];
  ignored: number;
  releasesOn: string | null;
}

export interface ReceiptEmailOptions {
  /** Starter: the feature is on but the plan doesn't include it. */
  starter?: boolean;
  /** ADR-811: GET /v1/billing says nobody can pay now. Absent: not answered here. */
  paymentsClosed?: boolean;
  /** The feature is off for this person: every route answers 404. */
  off?: boolean;
  used?: number;
  cap?: number;
  lastReceivedAt?: string | null;
  /** The first-run card was dismissed already. */
  introSeen?: boolean;
  /** MUT-1141: the account switched receipts by email off. */
  disabled?: boolean;
  /** The receipts library has nothing to review. */
  emptyList?: boolean;
  senders?: Sender[];
  arrivals?: Arrival[];
  /** What the verify link answers. */
  verify?: 'confirmed' | 'already' | 'expired' | 'in_use' | 'dead';
  /** Addresses that belong to another account (an add answers 409 SENDER_TAKEN). */
  taken?: string[];
}

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export const accountEmail = (): Sender => ({ id: SENDER_ID(1), email: 'nour@office.ps', profileId: PROFILE, status: 'verified', pausedReason: null, verifiedAt: STAMP, isAccountEmail: true, mine: true, addedBy: null });
export const verifiedSender = (n: number, email: string): Sender => ({ id: SENDER_ID(n), email, profileId: PROFILE, status: 'verified', pausedReason: null, verifiedAt: STAMP, isAccountEmail: false, mine: true, addedBy: null });
export const arrival = (n: number, over: Partial<Arrival> = {}): Arrival => ({ id: `7777777${n}-7777-4777-8777-777777777777`, receivedAt: '2026-12-02T10:00:00.000Z', subject: `Order ${n}`, outcome: 'to_review', mode: 'manual', profileId: PROFILE, receiptIds: [], ignored: 0, releasesOn: null, ...over });

export class ReceiptEmailApi {
  readonly log: Logged[] = [];
  senders: Sender[];
  introSeen: boolean;
  enabled: boolean;
  private serial = 2;

  constructor(readonly options: ReceiptEmailOptions = {}) {
    this.introSeen = options.introSeen ?? false;
    this.enabled = !options.disabled;
    this.senders = (options.senders ?? [accountEmail()]).map((s) => ({ ...s }));
  }

  calls(method: string, path: string): Logged[] {
    return this.log.filter((call) => call.method === method && call.path === path);
  }

  private profiles(): StubProfile[] {
    return [{ id: PROFILE, name: 'Nour Studio', type: 'BUSINESS', owned: true, writerOfRecord: null }];
  }

  async open(page: Page, path: string, language: 'en' | 'ar' = 'en', signedIn = true) {
    // MUT-2670: an empty library is read as production reads it, with the sidebar and To review on.
    const me = meBody(this.profiles(), language);
    if (this.options.emptyList) me.user.features = ['portal_nav', 'review_inbox'];
    return openSignedInPortal(page, { profiles: this.profiles(), language, path, mode: signedIn ? 'remote' : null, handle: async (route, request, url) => {
      if (this.options.emptyList && request.method() === 'GET' && url.pathname === '/v1/me') {
        await route.fulfill(json(me));
        return true;
      }
      return this.handle(route, request, url);
    } });
  }

  private async handle(route: Route, request: Request, url: URL): Promise<boolean> {
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    const method = request.method();
    const path = url.pathname;
    this.log.push({ method, path, body });
    const answer = this.answer(method, path, body);
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private state() {
    const { used = 12, cap = 50, lastReceivedAt = '2026-12-02T10:00:00.000Z' } = this.options;
    return {
      address: ADDRESS,
      senders: this.senders,
      maxSenders: 10,
      available: !this.options.starter,
      month: { used, cap: this.options.starter ? 0 : cap, resetsOn: '2027-01-01' },
      lastReceivedAt,
      gmailConfirmations: [],
      introSeen: this.introSeen,
      enabled: this.enabled,
    };
  }

  private answer(method: string, path: string, body: Record<string, unknown> | null) {
    const key = `${method} ${path}`;
    if (this.options.emptyList) {
      if (key === 'GET /v1/waiting') return json(waitingBody([]));
      if (key === 'GET /v1/review') return json({ items: [], nextCursor: null });
      if (key === 'GET /v1/review/counts') return json({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } });
    }
    // MUT-1432: the empty page's guide row reads the person's prompts; none stopped here, so an empty page asks for it.
    if (key === 'GET /v1/me/prompts') return json({ prompts: {} });
    if (key === 'GET /v1/billing' && this.options.paymentsClosed) return json({ configured: true, paymentsOpen: false, subscription: null, canManage: false, trial: null, catalog: { ILS: null, USD: null }, countries: { consumer: [], consumerEverywhere: true, customTaxId: [] }, coveredProfileIds: [PROFILE] });
    // The public verify answers whether or not the feature is on for the person.
    if (key === 'POST /v1/receipt-email/verify') {
      const verify = this.options.verify ?? 'confirmed';
      if (verify === 'dead') return error(404, 'NOT_FOUND');
      return json({ state: verify, email: verify === 'confirmed' ? 'shop@example.com' : null, profileName: verify === 'confirmed' ? 'Nour Studio' : null });
    }
    // Bank statements are off for this stub (the Spent tabs then show no Statements or Needs receipt); without this answer the
    // page read {} as a statement list and crashed on the missing needs-receipt groups.
    if (path.startsWith('/v1/bank-statements') || key === 'GET /v1/expenses/needs-receipt') return error(404, 'NOT_FOUND');
    if (path.startsWith('/v1/receipt-email') && this.options.off) return error(404, 'NOT_FOUND');
    if (key === 'GET /v1/receipt-email') return json(this.state());
    if (key === 'POST /v1/receipt-email/intro-seen') {
      this.introSeen = true;
      return json({ introSeen: true });
    }
    if (key === 'PUT /v1/receipt-email/enabled') {
      this.enabled = body?.enabled !== false;
      return json({ enabled: this.enabled });
    }
    if (key === 'GET /v1/receipt-email/arrivals') return json({ arrivals: this.options.arrivals ?? [] });
    if (key === 'POST /v1/receipt-email/senders') {
      const email = String(body?.email ?? '');
      if ((this.options.taken ?? []).includes(email.toLowerCase())) return error(409, 'SENDER_TAKEN');
      const sender: Sender = { id: SENDER_ID(this.serial++), email, profileId: String(body?.profileId ?? PROFILE), status: 'pending', pausedReason: null, verifiedAt: null, isAccountEmail: false, mine: true, addedBy: null };
      this.senders.push(sender);
      return json(sender, 201);
    }
    const one = /^\/v1\/receipt-email\/senders\/([^/]+)(\/resend)?$/.exec(path);
    if (one) {
      const sender = this.senders.find((s) => s.id === one[1]);
      if (!sender) return error(404, 'NOT_FOUND');
      if (method === 'DELETE') {
        this.senders = this.senders.filter((s) => s !== sender);
        return { status: 204, body: '' };
      }
      if (method === 'POST' && one[2]) {
        sender.status = 'pending';
        return json(sender);
      }
      if (method === 'PATCH') {
        sender.profileId = String(body?.profileId ?? sender.profileId);
        return json(sender);
      }
    }
    // The receipts library: one upload and one that came by email.
    if (key === 'GET /v1/receipts/counts') return json({ toReview: this.options.emptyList ? 0 : 2, filed: 0 });
    if (key === 'GET /v1/receipts' && this.options.emptyList) return json({ items: [], nextCursor: null });
    if (key === 'GET /v1/receipts') {
      const base = { expenseId: null, billId: null, mimeType: 'application/pdf', sizeBytes: 2048, status: 'READY', filingStatus: 'TO_REVIEW', receivedOn: '2026-12-02', suggested: null, approved: null, approvedAt: null, version: 1, uploadedByUserId: null, createdAt: '2026-12-02T10:00:00.000Z', completedAt: '2026-12-02T10:00:00.000Z', uploadBatchId: null, reading: null, expense: null };
      return json({ items: [{ ...base, id: RECEIPT_ID(1), filename: 'invoice-1182.pdf', source: 'email' }, { ...base, id: RECEIPT_ID(2), filename: 'scan.pdf', source: 'upload' }], nextCursor: null });
    }
    // MUT-1143: the review page of the emailed receipt and its original email (a stand-in page for the signed PDF).
    const receipt = /^\/v1\/receipts\/(\d{8}-6666-4666-8666-666666666666)(\/download|\/original-email)?$/.exec(path);
    if (receipt && method === 'GET') {
      const emailed = receipt[1] === RECEIPT_ID(1);
      if (receipt[2] === '/original-email') return emailed ? json({ url: '/v1/qa/original-email.html', expiresAt: '2099-01-01T00:00:00.000Z', filename: 'original-email.pdf', mimeType: 'application/pdf' }) : error(404, 'NOT_FOUND');
      if (receipt[2] === '/download') return json({ url: '/v1/qa/receipt-file.html', expiresAt: '2099-01-01T00:00:00.000Z', filename: 'invoice-1182.pdf', mimeType: 'application/pdf' });
      return json({ ...this.receiptBase(), id: receipt[1], filename: emailed ? 'invoice-1182.pdf' : 'scan.pdf', source: emailed ? 'email' : 'upload', vendorDefaults: null, allocationNumberExpected: false });
    }
    if (key === 'GET /v1/qa/original-email.html') return { status: 200, contentType: 'text/html', body: '<html><body><h1>Your order</h1><p>Order 1182 · total 42</p></body></html>' };
    if (key === 'GET /v1/qa/receipt-file.html') return { status: 200, contentType: 'text/html', body: '<html><body><p>The receipt file</p></body></html>' };
    return null;
  }

  private receiptBase() {
    return { expenseId: null, billId: null, mimeType: 'application/pdf', sizeBytes: 2048, status: 'READY', filingStatus: 'TO_REVIEW', receivedOn: '2026-12-02', suggested: null, approved: null, approvedAt: null, version: 1, uploadedByUserId: null, createdAt: '2026-12-02T10:00:00.000Z', completedAt: '2026-12-02T10:00:00.000Z', uploadBatchId: null, reading: null, expense: null };
  }
}
