import type { Page, Request, Route } from '@playwright/test';
import { waitingBody, waitingItem } from './waitingStub';
import { OFFICE_A, customer, meBody, openSignedInPortal, type StubProfile } from './portal';

/**
 * MUT-509 (epic MUT-1294): an in-memory API for Income › Invoices over MUT-507's routes: the counts, the list (To
 * review with each day's walk-in total, Registered, All), one item and its file, uploads (start, PUT, complete), PATCH
 * with If-Match, approve (items and daily totals), discard and move to Receipts. An uploaded file is read after two
 * list polls. The originals are a small drawing served from a storage host the page never leaves. Nothing reaches a
 * real server.
 */

export const PROFILE = OFFICE_A;
export const INVOICES = `/p/${PROFILE}/owed/invoices`;
const STORAGE = 'https://storage.qa.test';
const STAMP = '2026-12-03T09:00:00.000Z';
const CLIENT = customer(0);
export const CLIENT_NAME = CLIENT.name;
const RCV = 'b0000000-0000-4000-8000-000000000001';

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

type Fields = {
  number: string | null; documentDate: string | null; dueDate: string | null; currency: string | null; netMinor: string | null; vatMinor: string | null; grossMinor: string | null;
  vatRateBasisPoints: number | null; docType: string | null; billedToName: string | null; billedToRegistrationNo: string | null;
};
type Item = Record<string, unknown> & { id: string; status: string; version: number; filename: string; reading: string | null; fields: Fields; suggestion: { action: string; candidates: { entryKind: string; entryId: string }[] } | null; dailyGroup: string | null; billToYou: boolean };

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
}

export interface InvoicesOptions {
  /** `sample`: the ux.md nine (attach, tax invoice/receipt attach, new client, three walk-ins, a Z report, a duplicate, a bill). */
  seed?: 'sample' | 'empty' | 'registered';
  /** The inbox off for this person (no feature, the counts 404). */
  off?: boolean;
  /** Starter at its scan cap: the upload start answers 409 PLAN_LIMIT. */
  planLimit?: boolean;
  /** Uploaded files are read with no number (to fill in the table). */
  readWithoutNumber?: boolean;
  /** An uploaded file can't be read. */
  readFails?: boolean;
  /** MUT-1296: the profile issues its invoices in another system (Income opens on Invoices, Home leads with them). */
  issuesElsewhere?: boolean;
  /** MUT-1297: the copies address (`invoice_copies` in /v1/me and /v1/invoice-copies); `emailed` adds two emailed copies. */
  copies?: 'on' | 'emailed';
  /** MUT-2539: the new navigation (`portal_nav`), where the copies address is a card of Business. */
  nav?: boolean;
}

export const COPIES_ADDRESS = 'inv-7k2m9q4xwd3p@mtb3a.cloud';
export const COPIES_NEW_ADDRESS = 'inv-a2b3c4d5e6f7@mtb3a.cloud';
const EMAILED = 'm0000000-0000-4000-8000-000000003390';

const fields = (over: Partial<Fields> = {}): Fields => ({
  number: '3381', documentDate: '2026-12-03', dueDate: '2027-01-02', currency: 'ILS', netMinor: '100000', vatMinor: '18000', grossMinor: '118000',
  vatRateBasisPoints: 1800, docType: 'TAX_INVOICE', billedToName: CLIENT_NAME, billedToRegistrationNo: null, ...over,
});

function item(id: string, over: Partial<Item> = {}, f: Partial<Fields> = {}): Item {
  return {
    id, status: 'TO_REVIEW', version: 1, filename: `${f.number ?? id}.pdf`, mimeType: 'application/pdf', sizeBytes: 1000, uploadBatchId: null, source: 'upload', createdAt: STAMP,
    scanStatus: 'CLEAN', reading: 'done', readFailReason: null, editedFields: [], issuer: { name: 'Nour Studio', registrationNo: '514000000' }, billToYou: false, rateUnusual: false,
    suggestion: { action: 'add', candidates: [] }, matchedCustomer: null, duplicateOf: null, dailyGroup: null, outcome: null, approvedAt: null, discardedAt: null,
    ...over, fields: fields(f),
  } as Item;
}

const walkIn = (id: string, day: string, gross: string, f: Partial<Fields> = {}) =>
  item(id, { filename: `${id}.png`, mimeType: 'image/png', dailyGroup: `daily:${day}:ILS`, suggestion: { action: 'daily', candidates: [] } }, { number: id, documentDate: day, dueDate: null, docType: 'RECEIPT', grossMinor: gross, netMinor: null, vatMinor: null, billedToName: null, ...f });

function sample(): Item[] {
  return [
    item('a0000000-0000-4000-8000-000000003381', { suggestion: { action: 'attach', candidates: [{ entryKind: 'OWED', entryId: RCV }] }, matchedCustomer: { id: CLIENT.id, name: CLIENT_NAME } }, { number: '3381' }),
    item('a0000000-0000-4000-8000-000000003382', { suggestion: { action: 'add', candidates: [] } }, { number: '3382', docType: 'INVOICE_RECEIPT', dueDate: null, billedToName: CLIENT_NAME }),
    item('a0000000-0000-4000-8000-000000003383', { suggestion: { action: 'add', candidates: [] } }, { number: '3383', billedToName: 'Sahar Bakery' }),
    walkIn('w0000000-0000-4000-8000-000000000001', '2026-12-03', '12000'),
    walkIn('w0000000-0000-4000-8000-000000000002', '2026-12-03', '20050'),
    walkIn('w0000000-0000-4000-8000-000000000003', '2026-12-03', '12500'),
    walkIn('z0000000-0000-4000-8000-000000000118', '2026-12-02', '310000', { number: 'Z-118', docType: 'DAILY_SUMMARY' }),
    item('d0000000-0000-4000-8000-000000003375', { suggestion: { action: 'duplicate', candidates: [{ entryKind: 'OWED', entryId: RCV }] } }, { number: '3375' }),
    item('e0000000-0000-4000-8000-0000000000b7', { billToYou: true, suggestion: { action: 'move_to_receipts', candidates: [] }, issuer: { name: 'Bezeq', registrationNo: '520031931' } }, { number: 'B-77' }),
  ];
}

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="560"><rect width="420" height="560" fill="#fff"/><text x="40" y="80" font-size="28">Tax invoice</text><text x="40" y="130" font-size="20">Total 1,180.00</text></svg>`;

export class IncomeInvoicesApi {
  readonly log: Logged[] = [];
  private items: Item[];
  private polls = new Map<string, number>();
  private uploads = 0;

  constructor(readonly options: InvoicesOptions = {}) {
    const seed = options.seed ?? 'sample';
    this.items = seed === 'sample' ? sample() : seed === 'registered' ? [item('r0000000-0000-4000-8000-000000004001', { status: 'APPROVED', suggestion: null, outcome: { action: 'add', receivableId: RCV, customerId: CLIENT.id }, approvedAt: STAMP }, { number: '4001' })] : [];
    if (options.copies === 'emailed') {
      this.items.unshift(item(EMAILED, { source: 'email' }, { number: '3390', billedToName: 'Nujoum Trading' }));
      this.copyEmails = [
        { id: 'e1000000-0000-4000-8000-000000000001', receivedAt: '2026-12-06T08:40:00.000Z', subject: 'Invoice 3390', outcome: 'to_review', items: [{ id: EMAILED, status: 'TO_REVIEW', number: '3390', client: 'Nujoum Trading', duplicateOf: null }], notAdded: 0, heldUntil: null },
        { id: 'e1000000-0000-4000-8000-000000000002', receivedAt: '2026-12-06T08:10:00.000Z', subject: null, outcome: 'not_accepted', items: [], notAdded: 0, heldUntil: null },
      ];
    }
  }

  private copies = { address: COPIES_ADDRESS, enabled: true };
  private copyEmails: unknown[] = [];

  calls(method: string, pattern: RegExp): Logged[] {
    return this.log.filter((c) => c.method === method && pattern.test(c.path));
  }

  async open(page: Page, path = INVOICES, language: 'en' | 'ar' = 'en') {
    const profiles: StubProfile[] = [{ id: PROFILE, name: 'Nour Studio', type: 'BUSINESS', owned: true, writerOfRecord: null, ...(this.options.issuesElsewhere ? { issuesInvoicesElsewhere: true } : {}) }];
    await page.route(`${STORAGE}/**`, async (route) => {
      if (route.request().method() === 'PUT') return route.fulfill({ status: 200, body: '' });
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: DRAWING });
    });
    return openSignedInPortal(page, {
      profiles,
      language,
      path,
      handle: (route, request, url) => this.handle(route, request, url, () => {
        const me = meBody(profiles, language);
        me.user.features = this.options.off ? [] : this.options.copies ? ['invoice_inbox', 'invoice_copies'] : ['invoice_inbox'];
        if (this.options.nav) me.user.features.push('portal_nav');
        return me;
      }),
    });
  }

  private async handle(route: Route, request: Request, url: URL, me: () => unknown): Promise<boolean> {
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    const method = request.method();
    this.log.push({ method, path: url.pathname, body, headers: request.headers() });
    if (method === 'GET' && url.pathname === '/v1/me') {
      await route.fulfill(json(me()));
      return true;
    }
    const answer = this.answer(method, url, body, request.headers());
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private find(id: string) {
    return this.items.find((i) => i.id === id);
  }

  /** An uploaded item is read on its third look. */
  private advance(it: Item) {
    if (it.reading !== 'pending') return;
    const seen = (this.polls.get(it.id) ?? 0) + 1;
    this.polls.set(it.id, seen);
    if (seen < 3) return;
    if (this.options.readFails) {
      it.reading = 'failed';
      it.readFailReason = 'UNREADABLE';
      it.suggestion = null;
      return;
    }
    const n = String(3400 + this.uploads);
    it.reading = 'done';
    it.fields = fields({ number: this.options.readWithoutNumber ? null : n, billedToName: CLIENT_NAME });
    it.matchedCustomer = { id: CLIENT.id, name: CLIENT_NAME };
    it.suggestion = { action: 'add', candidates: [] };
  }

  private dailyGroups(list: Item[]) {
    const days = new Map<string, Item[]>();
    for (const it of list) if (it.dailyGroup) days.set(it.dailyGroup, [...(days.get(it.dailyGroup) ?? []), it]);
    return [...days].map(([key, its]) => {
      const [, date, currency] = key.split(':');
      const total = its.reduce((sum, it) => sum + BigInt(it.fields.grossMinor ?? '0'), 0n);
      return { key, date, currency, count: its.length, totalMinor: String(total), complete: its.every((it) => it.fields.grossMinor !== null) };
    });
  }

  private answer(method: string, url: URL, body: Record<string, unknown> | null, headers: Record<string, string>) {
    const path = url.pathname;
    const key = `${method} ${path}`;
    if (key === 'GET /v1/receipts/counts') return json({ toReview: 0, filed: 0 });
    // MUT-2542: the same invoices as Waiting for you and To review list them.
    const waiting = this.waitingAnswer(key, body);
    if (waiting) return waiting;
    // Bank statements are off for this stub; unanswered, Home read {} as the needs-receipt page and crashed.
    if (path.startsWith('/v1/bank-statements') || key === 'GET /v1/expenses/needs-receipt') return error(404, 'NOT_FOUND');
    if (key === 'GET /v1/customers') return json({ items: [CLIENT], nextCursor: null });
    if (key === `GET /v1/receivables/${RCV}`) {
      return json({ id: RCV, customerId: CLIENT.id, projectId: null, agreementId: null, origin: 'ADJUSTMENT', originId: null, currency: 'ILS', net: '1000.00', vat: '180.00', gross: '1180.00', paid: '0.00', credited: '0.00', outstanding: '1180.00', vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, dueDate: '2027-01-02', postingDate: '2026-12-03', postedAt: STAMP, status: 'OPEN', version: 1 });
    }
    if (path.startsWith('/v1/invoice-copies')) return this.copiesAnswer(key);
    if (!path.startsWith('/v1/income-invoices')) return null;
    if (this.options.off) return error(404, 'NOT_FOUND');

    if (key === 'GET /v1/income-invoices/counts') {
      return json({ toReview: this.items.filter((i) => i.status === 'TO_REVIEW').length, reading: this.items.filter((i) => i.reading === 'pending').length });
    }
    if (key === 'GET /v1/income-invoices') {
      const status = url.searchParams.get('status') ?? 'TO_REVIEW';
      const list = this.items.filter((i) => (status === 'ALL' ? ['TO_REVIEW', 'APPROVED', 'MOVED'].includes(i.status) : i.status === status));
      list.forEach((i) => this.advance(i));
      return json({ items: list, nextCursor: null, dailyGroups: status === 'TO_REVIEW' ? this.dailyGroups(list) : [] });
    }
    if (key === 'POST /v1/income-invoices/uploads') {
      if (this.options.planLimit) return error(409, 'PLAN_LIMIT', { limit: 'scans', plan: 'starter', used: 12, cap: 12, nextPlan: 'solo', canUpgrade: true });
      const files = (body?.files as { filename: string; mimeType: string }[]) ?? [];
      const created = files.map((f) => {
        this.uploads += 1;
        const it = item(`u0000000-0000-4000-8000-${String(this.uploads).padStart(12, '0')}`, { status: 'PENDING_UPLOAD', reading: null, filename: f.filename, mimeType: f.mimeType, suggestion: null }, { number: null });
        this.items.unshift(it);
        return { invoice: it, upload: { url: `${STORAGE}/put/${it.id}`, method: 'PUT', headers: { 'Content-Type': f.mimeType }, expiresAt: '2099-01-01T00:00:00Z' } };
      });
      return json({ items: created }, 201);
    }
    if (key === 'POST /v1/income-invoices/uploads/complete') {
      const results = ((body?.ids as string[]) ?? []).map((id) => {
        const it = this.find(id)!;
        it.status = 'TO_REVIEW';
        it.reading = 'pending';
        return { id, status: 'ready', reason: null, duplicateOf: null, invoice: it };
      });
      return json({ results });
    }
    if (key === 'POST /v1/income-invoices/approve') return json(this.approve(body));
    const one = /^\/v1\/income-invoices\/([^/]+)(\/file|\/discard|\/move-to-receipts)?$/.exec(path);
    if (!one) return null;
    const [, id, tail] = one;
    const it = this.find(id!);
    if (!it) return error(404, 'NOT_FOUND');
    if (method === 'GET' && !tail) {
      this.advance(it);
      return json(it);
    }
    if (method === 'GET' && tail === '/file') return json({ url: `${STORAGE}/file/${it.id}`, expiresAt: '2099-01-01T00:00:00Z' });
    if (method === 'PATCH') {
      if (String(it.version) !== headers['if-match']) return error(409, 'CONFLICT', { reason: 'VERSION_MISMATCH', currentVersion: it.version });
      it.fields = { ...it.fields, ...(body as Partial<Fields>) };
      it.editedFields = [...new Set([...(it.editedFields as string[]), ...Object.keys(body ?? {})])];
      it.version += 1;
      return json(it);
    }
    if (method === 'POST' && tail === '/discard') {
      it.status = 'DISCARDED';
      return json(it);
    }
    if (method === 'POST' && tail === '/move-to-receipts') {
      if (!it.billToYou) return error(409, 'CONFLICT', { reason: 'NOT_BILL_TO_YOU' });
      it.status = 'MOVED';
      it.outcome = { action: 'moved', receiptId: 'f0000000-0000-4000-8000-000000000001' };
      return json({ invoice: it, receiptId: 'f0000000-0000-4000-8000-000000000001' });
    }
    return null;
  }

  private waitingAnswer(key: string, body: Record<string, unknown> | null) {
    if (this.options.off) return null;
    const open = this.items.filter((i) => i.status === 'TO_REVIEW' && i.reading !== 'pending');
    // Confirms in the list: read, billed to someone, and nothing to decide.
    const clean = (i: Item) => ['add', 'attach'].includes(i.suggestion?.action ?? '') && !!i.fields.billedToName;
    if (key === 'GET /v1/waiting') {
      const rows = open.map((i) => waitingItem('invoice_copy', i.id, { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `invoice:${i.id}`, params: { source: i.source === 'email' ? 'EMAIL' : 'UPLOAD', kind: 'INVOICE_COPY', direction: 'IN' } }, party: i.fields.billedToName, amountMinor: i.fields.grossMinor, currency: i.fields.currency }));
      return json(waitingBody(rows.length > 0 ? [{ source: 'invoice_copy', filter: 'CHECK', items: rows }] : []));
    }
    if (key === 'GET /v1/review') {
      const items = open.map((i) => ({
        id: `invoice:${i.id}`, source: i.source === 'email' ? 'EMAIL' : 'UPLOAD', kind: 'INVOICE_COPY', direction: 'IN', profileId: PROFILE,
        read: { party: i.fields.billedToName, amountMinor: i.fields.grossMinor, currency: i.fields.currency, date: i.fields.documentDate }, readState: 'READ', missing: clean(i) ? [] : ['PARTY'], alsoIn: null, rows: null,
        expiresOn: null, arrivedAt: STAMP, opens: { kind: 'INVOICE_COPY', id: i.id }, documentKind: null, version: i.version,
      }));
      return json({ items, nextCursor: null });
    }
    if (key === 'GET /v1/review/counts') return json({ total: open.length, unknownDirection: 0, byDirection: { IN: open.length, OUT: 0 } });
    if (key === 'POST /v1/review/confirm') {
      const ids = ((body?.items as { id: string }[]) ?? []).map((i) => i.id);
      for (const id of ids) {
        const it = this.find(id.replace(/^invoice:/, ''));
        if (it) Object.assign(it, { status: 'APPROVED', approvedAt: STAMP });
      }
      return json({ results: ids.map((id) => ({ id, status: 'confirmed', reason: null, entry: { kind: 'OWED', id: RCV } })), confirmed: ids.length });
    }
    return null;
  }

  /** MUT-1297: the address, on or off, replace, and Recent emails. */
  private copiesAnswer(key: string) {
    if (!this.options.copies) return error(404, 'NOT_FOUND');
    const view = () => json({ ...this.copies, lastReceivedAt: this.copyEmails.length > 0 ? '2026-12-06T08:40:00.000Z' : null });
    if (key === 'GET /v1/invoice-copies') return view();
    if (key === 'GET /v1/invoice-copies/emails') return json({ emails: this.copyEmails });
    const last = this.log.at(-1);
    if (key === 'PUT /v1/invoice-copies/enabled') {
      this.copies.enabled = Boolean(last?.body?.enabled);
      return view();
    }
    if (key === 'POST /v1/invoice-copies/replace') {
      this.copies = { address: COPIES_NEW_ADDRESS, enabled: true };
      return view();
    }
    return error(404, 'NOT_FOUND');
  }

  private approve(body: Record<string, unknown> | null) {
    const results: unknown[] = [];
    const refuse = (id: string, reason: string, details: object = {}) => results.push({ id, status: 'refused', reason, outcome: null, entry: null, differenceMinor: null, outstandingMinor: null, details });
    for (const req of (body?.items as { id: string; action: string; fields?: Partial<Fields>; allowDuplicate?: boolean; entryId?: string }[]) ?? []) {
      const it = this.find(req.id);
      if (!it || it.status !== 'TO_REVIEW') {
        refuse(req.id, 'NOT_REVIEWABLE');
        continue;
      }
      if (req.action === 'skip') {
        results.push({ id: req.id, status: 'skipped', reason: null, outcome: null, entry: null, differenceMinor: null, outstandingMinor: null });
        continue;
      }
      const merged = { ...it.fields, ...(req.fields ?? {}) };
      if (!merged.number) {
        refuse(req.id, 'FIELD_MISSING', { field: 'number' });
        continue;
      }
      if (it.suggestion?.action === 'duplicate' && req.action === 'add' && !req.allowDuplicate) {
        refuse(req.id, 'DOCUMENT_NUMBER_EXISTS', { entry: { kind: 'OWED', id: RCV } });
        continue;
      }
      it.fields = merged;
      it.status = 'APPROVED';
      it.approvedAt = STAMP;
      it.outcome = req.action === 'attach' ? { action: 'attach', receivableId: req.entryId ?? RCV } : { action: 'add', receivableId: `c0000000-0000-4000-8000-${it.id.slice(-12)}`, customerId: CLIENT.id };
      results.push({ id: req.id, status: 'approved', reason: null, outcome: it.outcome, entry: { kind: 'OWED', id: RCV }, differenceMinor: null, outstandingMinor: null });
    }
    for (const day of (body?.dailyTotals as { ids: string[] }[]) ?? []) {
      const outcome = { action: 'daily', receivableId: `r0000000-0000-4000-8000-${day.ids[0]!.slice(-12)}`, paymentId: `p0000000-0000-4000-8000-${day.ids[0]!.slice(-12)}` };
      for (const id of day.ids) {
        const it = this.find(id)!;
        it.status = 'APPROVED';
        it.outcome = outcome;
        results.push({ id, status: 'approved', reason: null, outcome, entry: { kind: 'RECEIVED', id: outcome.paymentId }, differenceMinor: null, outstandingMinor: null });
      }
    }
    return { results, approved: results.filter((r) => (r as { status: string }).status === 'approved').length };
  }
}
