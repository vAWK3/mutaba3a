import type { Page, Request, Route } from '@playwright/test';
import { OFFICE_A, meBody, openSignedInPortal, type StubProfile } from './portal';

/**
 * MUT-1796 (epic MUT-1402): Needs receipt with the VAT line (MUT-1795's routes), in memory. The seed is ux.md §8's: a
 * VAT-registered business filing every two months, seven expenses with no receipt in Nov-Dec 2026 whose VAT adds up to
 * ₪779 (Nazareth Paper's ₪360 is the biggest), and two outside the period. Attach (start, PUT, complete) and No receipt
 * take a row off and the figure follows; Later and its Undo are the server preference. Nothing reaches a real server.
 */

export const PROFILE = OFFICE_A;
export const ADDRESS = 'receipts-nour@in.example.test';
const STORAGE_ORIGIN = 'https://storage.googleapis.com';
const CATEGORY = 'c0000000-0000-4000-8000-00000000000a';
const STAMP = '2026-12-17T09:00:00.000Z';
export const PERIOD = { key: '2026-11', start: '2026-11-01', end: '2026-12-31' };

interface Row {
  id: string;
  title: string;
  occurredOn: string;
  amountMinor: number;
  vatMinor: number;
}

/** The period's seven (VAT adds up to 77 900 agorot) and the two before it. */
export const ROWS: Row[] = [
  { id: 'e0000000-0000-4000-8000-000000000001', title: 'Nazareth Paper', occurredOn: '2026-12-05', amountMinor: 236000, vatMinor: 36000 },
  { id: 'e0000000-0000-4000-8000-000000000002', title: 'Partner', occurredOn: '2026-12-10', amountMinor: 12900, vatMinor: 2000 },
  { id: 'e0000000-0000-4000-8000-000000000003', title: 'Paz Yellow', occurredOn: '2026-12-03', amountMinor: 31000, vatMinor: 5000 },
  { id: 'e0000000-0000-4000-8000-000000000004', title: 'Office Depot', occurredOn: '2026-11-28', amountMinor: 64200, vatMinor: 9800 },
  { id: 'e0000000-0000-4000-8000-000000000005', title: 'ACE', occurredOn: '2026-11-21', amountMinor: 118000, vatMinor: 18000 },
  { id: 'e0000000-0000-4000-8000-000000000006', title: 'Bezeq', occurredOn: '2026-11-15', amountMinor: 38900, vatMinor: 5200 },
  { id: 'e0000000-0000-4000-8000-000000000007', title: 'Cellcom', occurredOn: '2026-11-02', amountMinor: 9900, vatMinor: 1900 },
  { id: 'e0000000-0000-4000-8000-000000000008', title: 'HOT', occurredOn: '2026-10-18', amountMinor: 24900, vatMinor: 3800 },
  { id: 'e0000000-0000-4000-8000-000000000009', title: 'Super-Pharm', occurredOn: '2026-10-09', amountMinor: 8790, vatMinor: 1300 },
];

export interface VatAtRiskOptions {
  /** Only the first n rows of the period are on the list (default all seven). */
  inPeriod?: number;
  /** MUT-1795 RATE_MISSING: the amounts are null and the line says the count only. */
  countOnly?: boolean;
  /** The profile is not VAT-registered (NOT_REGISTERED): no line. */
  exempt?: boolean;
  /** The signed-in person reads only (an accountant on the client's books). */
  readOnly?: boolean;
  /** The profile's receipts address is on (Email in). */
  address?: boolean;
}

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string) => json({ error: { code, message: code, details: null, requestId: 'qa' } }, status);
const money = (minor: number) => (minor / 100).toFixed(2);

export class VatAtRiskApi {
  readonly log: Logged[] = [];
  private off = new Set<string>();
  private later = false;
  private serial = 0;

  constructor(readonly options: VatAtRiskOptions = {}) {
    const keep = new Set(ROWS.slice(0, 7).slice(0, options.inPeriod ?? 7).map((r) => r.id));
    for (const r of ROWS.slice(0, 7)) if (!keep.has(r.id)) this.off.add(r.id);
  }

  calls(method: string, pattern: RegExp): Logged[] {
    return this.log.filter((c) => c.method === method && pattern.test(c.path));
  }

  private listed() {
    return ROWS.filter((r) => !this.off.has(r.id));
  }

  private inPeriod() {
    return this.listed().filter((r) => r.occurredOn >= PERIOD.start && r.occurredOn <= PERIOD.end);
  }

  async open(page: Page, path: string, language: 'en' | 'ar' = 'en') {
    const profiles: StubProfile[] = [{ id: PROFILE, name: 'Rana Studio', type: 'BUSINESS', owned: true, writerOfRecord: null }];
    await page.route(`${STORAGE_ORIGIN}/**`, (route) => route.fulfill({ status: 200, body: '' }));
    return openSignedInPortal(page, { profiles, language, path, handle: (route, request, url) => this.handle(route, request, url, profiles, language) });
  }

  private async handle(route: Route, request: Request, url: URL, profiles: StubProfile[], language: 'en' | 'ar' | 'he'): Promise<boolean> {
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    const method = request.method();
    this.log.push({ method, path: url.pathname, body });
    const answer = this.answer(method, url.pathname, body, profiles, language);
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private risk() {
    const rows = this.inPeriod();
    if (this.options.exempt) return { state: 'NOT_REGISTERED', period: null, count: 0, vatMinor: null, recordedMinor: null, estimatedMinor: null, unknownCount: 0, fx: [], later: false };
    if (rows.length === 0) return { state: 'OK', period: PERIOD, count: 0, vatMinor: '0', recordedMinor: '0', estimatedMinor: '0', unknownCount: 0, fx: [], later: this.later };
    if (this.options.countOnly) return { state: 'RATE_MISSING', period: PERIOD, count: rows.length, vatMinor: null, recordedMinor: null, estimatedMinor: null, unknownCount: 0, fx: [], later: this.later };
    const total = rows.reduce((sum, r) => sum + r.vatMinor, 0);
    return { state: 'OK', period: PERIOD, count: rows.length, vatMinor: String(total), recordedMinor: String(total), estimatedMinor: '0', unknownCount: 0, fx: [], later: this.later };
  }

  private answer(method: string, path: string, body: Record<string, unknown> | null, profiles: StubProfile[], language: 'en' | 'ar' | 'he') {
    const key = `${method} ${path}`;
    if (key === 'GET /v1/me' && this.options.readOnly) {
      const me = meBody(profiles, language, { off: false, dismissed: [] }) as { profiles: Array<{ access: Record<string, string> }> };
      for (const p of me.profiles) p.access = { ...p.access, expenses: 'read' };
      return json(me);
    }
    if (key === 'GET /v1/receipts/counts') return json({ toReview: 0, filed: 0 });
    if (key === 'GET /v1/expense-categories') return json({ items: [{ id: CATEGORY, name: 'Office', color: null, archived: false, version: 1, createdAt: STAMP, updatedAt: STAMP }] });
    if (key === 'GET /v1/expenses/vat-period') return json({ period: { periodKey: PERIOD.key, kind: 'BIMONTHLY', startDate: PERIOD.start, endDate: PERIOD.end } });
    if (key === 'GET /v1/receipt-email') {
      if (!this.options.address) return error(404, 'NOT_FOUND');
      return json({ address: ADDRESS, senders: [], maxSenders: 10, available: true, month: { used: 0, cap: 50, resetsOn: '2027-01-01' }, lastReceivedAt: null, gmailConfirmations: [], introSeen: true, enabled: true });
    }
    if (key === 'GET /v1/expenses/needs-receipt') {
      const items = this.listed().map((r) => ({ id: r.id, occurredOn: r.occurredOn, title: r.title, vendor: null, amount: money(r.amountMinor), currency: 'ILS', categoryId: CATEGORY }));
      return json({ groups: items.length ? [{ statementMonth: '2026-12', items }] : [], needsInvoice: null, nextCursor: null, counts: { receipts: items.length, invoices: 0, byCurrency: items.length ? [{ currency: 'ILS', count: items.length }] : [] } });
    }
    if (key === 'GET /v1/expenses/vat-at-risk') return json(this.risk());
    if (key === 'POST /v1/expenses/vat-at-risk/later') {
      this.later = true;
      return json({ periodKey: body?.periodKey, later: true });
    }
    if (key === 'DELETE /v1/expenses/vat-at-risk/later') {
      this.later = false;
      return json({ periodKey: body?.periodKey, later: false });
    }
    const waive = /^\/v1\/expenses\/([^/]+)\/receipt-waived$/.exec(path);
    if (waive && method === 'POST') {
      if (body?.waived) this.off.add(waive[1]!);
      return json({ id: waive[1], receiptWaived: Boolean(body?.waived), version: 2 });
    }
    if (key === 'POST /v1/receipts/uploads') {
      const id = `f1000000-0000-4000-8000-00000000000${++this.serial}`;
      return json({ receipt: { id, filename: body?.filename, mimeType: body?.mimeType, sizeBytes: body?.sizeBytes, status: 'PENDING_UPLOAD' }, upload: { url: `${STORAGE_ORIGIN}/qa-bucket/upload/${id}`, method: 'PUT', headers: { 'Content-Type': String(body?.mimeType) }, expiresAt: '2026-12-17T12:00:00Z' } }, 201);
    }
    const library = /^\/v1\/receipts\/([^/]+)\/complete$/.exec(path);
    if (library && method === 'POST') return json({ id: library[1], filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: 9, status: 'READY', completedAt: STAMP });
    const start = /^\/v1\/expenses\/([^/]+)\/receipts$/.exec(path);
    if (start && method === 'POST') {
      const id = `f0000000-0000-4000-8000-00000000000${++this.serial}`;
      return json({ receipt: { id, expenseId: start[1], filename: body?.filename, mimeType: body?.mimeType, sizeBytes: body?.sizeBytes, status: 'PENDING_UPLOAD' }, upload: { url: `${STORAGE_ORIGIN}/qa-bucket/upload/${id}`, method: 'PUT', headers: { 'Content-Type': String(body?.mimeType) }, expiresAt: '2026-12-17T12:00:00Z' } }, 201);
    }
    const complete = /^\/v1\/expenses\/([^/]+)\/receipts\/([^/]+)\/complete$/.exec(path);
    if (complete && method === 'POST') {
      this.off.add(complete[1]!);
      return json({ id: complete[2], expenseId: complete[1], filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: 9, status: 'READY', completedAt: STAMP });
    }
    return null;
  }
}
