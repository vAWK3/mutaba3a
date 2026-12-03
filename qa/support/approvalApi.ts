import type { Page, Request, Route } from '@playwright/test';
import { OFFICE_A, openSignedInPortal, type StubProfile } from './portal';

/**
 * MUT-307 (firm-books §5): an in-memory API for expense approval: a firm's expenses with their approval state, the
 * To approve queue (GET /v1/expenses?approval=PENDING), a decision, a submitter's resubmit (PATCH), the owner's switch
 * and the members list (names on the queue). It answers as the server does (a reason to reject, NOT_PENDING, the
 * version check) and logs every /v1 call. Nothing reaches a real server.
 */

export const FIRM = OFFICE_A;
export const RANA_ID = '11111111-aaaa-4aaa-8aaa-000000000001';
export const SAMI_ID = '11111111-aaaa-4aaa-8aaa-000000000002';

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

  constructor(private readonly options: { viewer?: Role; expenses?: StubApprovalExpense[]; requireApproval?: boolean } = {}) {
    this.expenses = (options.expenses ?? []).map((e) => ({ ...e }));
    this.requireApproval = options.requireApproval ?? true;
  }

  calls(method: string, path: string): Logged[] {
    return this.log.filter((call) => call.method === method && call.path === path);
  }

  private profiles(): StubProfile[] {
    return [{ id: FIRM, name: 'Haddad & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role: this.options.viewer ?? 'BOOKKEEPER', requireApproval: this.requireApproval }];
  }

  async open(page: Page, path: string, language: 'en' | 'ar' = 'en') {
    return openSignedInPortal(page, { profiles: this.profiles(), language, path, handle: (route, request, url) => this.handle(route, request, url) });
  }

  private wire(e: StubApprovalExpense) {
    return {
      id: e.id, occurredOn: e.occurredOn, occurredTime: null, amount: e.amount, currency: 'ILS', title: e.title, vendor: null, vendorId: null, categoryId: null, customerId: null, projectId: null, notes: null,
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
    const one = /^\/v1\/expenses\/([^/]+)(\/decision)?$/.exec(path);
    if (!one) return null;
    const e = this.visible().find((x) => x.id === one[1]);
    if (!e) return error(404, 'NOT_FOUND');
    if (method === 'GET' && !one[2]) return json({ ...this.wire(e), receipts: [] });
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
