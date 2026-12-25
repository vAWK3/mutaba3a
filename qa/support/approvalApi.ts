import type { Page, Request, Route } from '@playwright/test';
import { OFFICE_A, meBody, openSignedInPortal, type StubProfile } from './portal';
import { category, type StubNotification } from './portalApi';
import { waitingBody, waitingItem } from './waitingStub';

/**
 * MUT-307 (firm-books §5): an in-memory API for expense approval: a firm's expenses with their approval state, the
 * To approve queue (GET /v1/expenses?approval=PENDING), a decision, a submitter's resubmit (PATCH), the owner's switch
 * and the members list (names on the queue); MUT-312 adds the month close (GET/POST /v1/close, reopen) and answers
 * PERIOD_CLOSED to an expense write in a closed month. It answers as the server does (a reason to reject, NOT_PENDING,
 * the version check, PENDING_EXPENSES) and logs every /v1 call. Nothing reaches a real server.
 */

export const FIRM = OFFICE_A;
export const RANA_ID = '11111111-aaaa-4aaa-8aaa-000000000001';
export const SAMI_ID = '11111111-aaaa-4aaa-8aaa-000000000002';

/** The expense drawer requires a category, so every row carries this one and the list answers it. */
const CATEGORY = category(1, 'Office');

type Approval = 'APPROVED' | 'PENDING' | 'REJECTED';
type Role = 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';

export interface StubApprovalExpense {
  id: string;
  title: string;
  amount: string;
  occurredOn: string;
  createdByUserId: string;
  approval: Approval;
  rejectionReason: string | null;
  version: number;
}

export function approvalExpense(n: number, over: Partial<StubApprovalExpense> = {}): StubApprovalExpense {
  return { id: `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`, title: `Expense ${n}`, amount: '10.00', occurredOn: '2026-11-0' + Math.min(n, 9), createdByUserId: SAMI_ID, approval: 'PENDING', rejectionReason: null, version: 1, ...over };
}

const STAMP = '2026-11-20T09:00:00.000Z';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

export class ApprovalApi {
  readonly log: Logged[] = [];
  expenses: StubApprovalExpense[];
  requireApproval: boolean;
  closedThrough: string | null;
  /** The last month that has ended, as the server would read it today (QA's fixed date). */
  readonly lastEnded: string;

  /** MUT-313: the VAT summary the server would answer for the period asked (`summary`), and its rows by `<currency>:<side>`. */
  vat: { summary: Record<string, unknown>; rows: Record<string, Record<string, unknown>[]> } | null;

  constructor(private readonly options: { viewer?: Role; expenses?: StubApprovalExpense[]; requireApproval?: boolean; closedThrough?: string | null; lastEnded?: string; vat?: ApprovalApi['vat']; bell?: StubNotification[] } = {}) {
    this.vat = options.vat ?? null;
    this.expenses = (options.expenses ?? []).map((e) => ({ ...e }));
    this.requireApproval = options.requireApproval ?? true;
    this.closedThrough = options.closedThrough ?? null;
    this.lastEnded = options.lastEnded ?? '2026-10';
  }

  private next(): string | null {
    if (!this.closedThrough) return this.lastEnded;
    const [y, m] = this.closedThrough.split('-').map(Number) as [number, number];
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    return next <= this.lastEnded ? next : null;
  }

  private closedDate(date: string): boolean {
    return this.closedThrough !== null && date.slice(0, 7) <= this.closedThrough;
  }

  calls(method: string, path: string): Logged[] {
    return this.log.filter((call) => call.method === method && call.path === path);
  }

  private profiles(): StubProfile[] {
    return [{ id: FIRM, name: 'Haddad & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role: this.options.viewer ?? 'BOOKKEEPER', requireApproval: this.requireApproval, closedThroughMonth: this.closedThrough }];
  }

  async open(page: Page, path: string, language: 'en' | 'ar' = 'en') {
    return openSignedInPortal(page, { profiles: this.profiles(), language, path, handle: (route, request, url) => this.handle(route, request, url) });
  }

  private wire(e: StubApprovalExpense) {
    return {
      id: e.id, occurredOn: e.occurredOn, occurredTime: null, amount: e.amount, currency: 'ILS', title: e.title, vendor: null, vendorId: null, categoryId: CATEGORY.id, customerId: null, projectId: null, notes: null,
      createdByUserId: e.createdByUserId, madeIn: 'MTB3A', captureSource: null, vat: null, allocationNumber: null, allocationNumberMissing: false, postedBy: null,
      approval: e.approval, rejectionReason: e.rejectionReason, decidedAt: e.approval === 'PENDING' ? null : STAMP, version: e.version, createdAt: STAMP, updatedAt: STAMP,
    };
  }

  private visible(): StubApprovalExpense[] {
    // A submitter reads only their own rows (MUT-305); everyone else reads the firm's.
    return this.options.viewer === 'SUBMITTER' ? this.expenses.filter((e) => e.createdByUserId === SAMI_ID) : this.expenses;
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
    const answer = this.answer(method, path, body, url, request.headers()['if-match'] ?? '');
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private answer(method: string, path: string, body: Record<string, unknown> | null, url: URL, ifMatch: string) {
    // MUT-2525: the bell (BUSINESS_HOME) with the approval rows a test seeds.
    const bell = this.options.bell;
    if (bell && method === 'GET' && path === '/v1/me') {
      const me = meBody(this.profiles());
      return json({ ...me, user: { ...me.user, features: [...me.user.features, 'business_home'] }, notificationsUnread: bell.some((n) => !n.read) });
    }
    if (bell && method === 'GET' && path === '/v1/me/notifications') return json({ items: bell });
    const readMark = bell && method === 'POST' ? /^\/v1\/me\/notifications\/([^/]+)\/read$/.exec(path) : null;
    // MUT-2619: "Mark all read".
    if (bell && method === 'POST' && path === '/v1/me/notifications/read-all') {
      for (const row of bell) row.read = true;
      return { status: 204, body: '' };
    }
    if (readMark) {
      const row = bell!.find((n) => n.id === decodeURIComponent(readMark[1]!));
      if (row) row.read = true;
      return { status: 204, body: '' };
    }
    if (method === 'GET' && path === '/v1/waiting') {
      const waits = this.options.viewer !== 'SUBMITTER' ? this.expenses.filter((e) => e.approval === 'PENDING') : [];
      const items = waits.map((e) => waitingItem('expense_approval', e.id, { action: 'APPROVE', opens: { kind: 'EXPENSE', id: e.id }, party: e.vendor ?? e.title, currency: e.currency }));
      return json(waitingBody(items.length ? [{ source: 'expense_approval', filter: 'APPROVE', items }] : []));
    }
    if (method === 'GET' && path === '/v1/expense-categories') return json({ items: [{ ...CATEGORY, expenseCount: this.expenses.length }] });
    if (method === 'GET' && path === '/v1/expenses') {
      const state = url.searchParams.get('approval');
      const rows = this.visible().filter((e) => !state || e.approval === state).sort((a, b) => (a.occurredOn < b.occurredOn ? 1 : -1));
      return json({ items: rows.map((e) => this.wire(e)), nextCursor: null });
    }
    if (method === 'GET' && path === '/v1/members') {
      return json({ managedInMalafat: false, items: [
        { name: 'Rana Haddad', role: 'OWNER', malafatRole: null, pending: false, you: this.options.viewer === 'OWNER', kind: 'member', userId: RANA_ID, invitationId: null, expiresAt: null },
        { name: 'Sami Khoury', role: 'SUBMITTER', malafatRole: null, pending: false, you: false, kind: 'member', userId: SAMI_ID, invitationId: null, expiresAt: null },
      ] });
    }
    if (method === 'PUT' && path === '/v1/firm/approval') {
      if (this.options.viewer !== 'OWNER') return error(403, 'ROLE_NOT_PERMITTED', { action: 'firm:approval', role: this.options.viewer });
      this.requireApproval = body?.requireApproval === true;
      return json({ requireApproval: this.requireApproval });
    }
    // MUT-313: Firm › VAT. Owners and bookkeepers read it; a submitter has no summaries.
    if (method === 'GET' && path === '/v1/summaries/vat' && this.vat) {
      if (this.options.viewer === 'SUBMITTER') return error(403, 'ROLE_NOT_PERMITTED', { domain: 'summaries', role: 'SUBMITTER' });
      return json({ from: url.searchParams.get('from'), to: url.searchParams.get('to'), closed: false, waitingApprovalCount: 0, ...this.vat.summary });
    }
    if (method === 'GET' && path === '/v1/summaries/vat/rows' && this.vat) {
      const key = `${url.searchParams.get('currency')}:${url.searchParams.get('side')}`;
      return json({ items: this.vat.rows[key] ?? [], nextCursor: null });
    }
    if (method === 'GET' && path === '/v1/close') {
      const next = this.next();
      const waiting = next ? this.expenses.filter((e) => e.approval === 'PENDING' && e.occurredOn.slice(0, 7) <= next && !this.closedDate(e.occurredOn)) : [];
      return json({ closedThrough: this.closedThrough, next, lastEnded: this.lastEnded, pending: { count: waiting.length, more: false, ids: waiting.map((e) => e.id) } });
    }
    if (method === 'POST' && path === '/v1/close') {
      const month = String(body?.month ?? '');
      if (month !== this.next()) return error(409, 'CONFLICT', { reason: 'NOT_NEXT', closedThrough: this.closedThrough });
      const waiting = this.expenses.filter((e) => e.approval === 'PENDING' && e.occurredOn.slice(0, 7) <= month && !this.closedDate(e.occurredOn));
      if (waiting.length) return error(409, 'CONFLICT', { reason: 'PENDING_EXPENSES', count: waiting.length, ids: waiting.map((e) => e.id) });
      this.closedThrough = month;
      return json({ closedThrough: month });
    }
    if (method === 'POST' && path === '/v1/close/reopen') {
      if (this.options.viewer !== 'OWNER') return error(403, 'ROLE_NOT_PERMITTED', { action: 'close:reopen', role: this.options.viewer });
      if (body?.month !== this.closedThrough || !String(body?.reason ?? '').trim()) return error(409, 'CONFLICT', { reason: 'NOT_LATEST' });
      const [y, m] = String(body.month).split('-').map(Number) as [number, number];
      this.closedThrough = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
      return json({ closedThrough: this.closedThrough });
    }
    const one = /^\/v1\/expenses\/([^/]+)(\/decision)?$/.exec(path);
    if (!one) return null;
    const e = this.visible().find((x) => x.id === one[1]);
    if (!e) return error(404, 'NOT_FOUND');
    if (method === 'GET' && !one[2]) return json({ ...this.wire(e), receipts: [] });
    // MUT-312: any write on a row dated in a closed month.
    if (this.closedDate(e.occurredOn)) return error(409, 'PERIOD_CLOSED', { month: e.occurredOn.slice(0, 7), closedThrough: this.closedThrough });
    const version = Number(ifMatch.replace(/"/g, ''));
    if (version !== e.version) return error(409, 'CONFLICT', { reason: 'VERSION_MISMATCH', currentVersion: e.version });
    if (method === 'POST' && one[2]) {
      if (this.options.viewer === 'SUBMITTER') return error(403, 'ROLE_NOT_PERMITTED', { action: 'expenses:approve', role: 'SUBMITTER' });
      if (e.approval !== 'PENDING') return error(409, 'CONFLICT', { reason: 'NOT_PENDING' });
      const reason = String(body?.reason ?? '').trim();
      if (body?.decision === 'REJECTED' && !reason) return error(422, 'VALIDATION_FAILED', { field: 'reason', reason: 'REASON_REQUIRED' });
      e.approval = body?.decision === 'REJECTED' ? 'REJECTED' : 'APPROVED';
      e.rejectionReason = e.approval === 'REJECTED' ? reason : null;
      e.version += 1;
      return json(this.wire(e));
    }
    if (method === 'PATCH' && !one[2]) {
      if (typeof body?.title === 'string') e.title = body.title;
      // DR9: the submitter's save of a rejected row resubmits it.
      if (this.options.viewer === 'SUBMITTER' && e.approval === 'REJECTED') {
        e.approval = 'PENDING';
        e.rejectionReason = null;
      }
      e.version += 1;
      return json(this.wire(e));
    }
    return null;
  }
}
