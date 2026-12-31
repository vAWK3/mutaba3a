import type { Page, Request, Route } from '@playwright/test';
import { OFFICE_A, OFFICE_B, openSignedInPortal, type StubProfile, meBody } from './portal';
import { category } from './portalApi';
import { waitingBody, waitingItem } from './waitingStub';

/**
 * MUT-793/794 (epic MUT-790): an in-memory API for bank statements over MUT-791/792/1135's routes: the list, one read
 * with its rows (a suggestion each), the choices, Confirm, Undo, Needs receipt and No receipt, and the library's counts.
 * A read uploaded here is PENDING for two polls, then DONE with the seeded rows. Nothing reaches a real server.
 */

export const PROFILE = OFFICE_A;
export const READ_ID = 'a0000000-0000-4000-8000-000000000001';
export const UPLOADED_ID = 'a0000000-0000-4000-8000-000000000002';
/** MUT-1496: a confirmed statement kept with its file. */
export const ARCHIVED_ID = 'a0000000-0000-4000-8000-000000000009';
/** MUT-1358: the second profile the person writes expenses in (with `split`). */
export const OTHER_PROFILE = OFFICE_B;
const CATEGORY = 'c0000000-0000-4000-8000-00000000000a';
const OTHER_CATEGORY = 'c0000000-0000-4000-8000-00000000000b';
const EXPENSE = 'e0000000-0000-4000-8000-000000000001';
/** MUT-1831: a To-review receipt PAPER SHOP may be (with `receipt`). */
export const RECEIPT_ID = 'f0000000-0000-4000-8000-000000000001';
/** MUT-2558: two payments of the same amount recorded before the statement (with `payments`). */
export const PAYMENT_A = 'a1000000-0000-4000-8000-000000000001';
export const PAYMENT_B = 'a1000000-0000-4000-8000-000000000002';
const STAMP = '2026-12-03T09:00:00.000Z';

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

type Choice = { choice: string | null; categoryId: string | null; customerId: string | null; link: { kind: 'expense' | 'receipt' | 'payment'; id: string } | null; description: string | null; occurredOn: string | null; sign: 'IN' | 'OUT' | null; targetProfileId: string | null; updatedAt: string };

const row = (n: number, description: string, minor: string, suggestion: Record<string, unknown>, matches: unknown[] = []) => ({
  page: 1, date: `2026-11-0${n}`, description, category: null, amountMinor: minor, currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey: `row${n}`, suggestion, matches,
});

export interface StatementsOptions {
  /** The server has statements off: every /v1/bank-statements call answers 404. */
  off?: boolean;
  /** Entries a statement made that still need a receipt. */
  needs?: number;
  /** MUT-1486/1646: the VAT period GET /v1/expenses/vat-period answers (the owner's, or an accountant's with a grant); null = files no VAT. */
  vatPeriod?: { periodKey: string; kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY'; startDate: string; endDate: string } | null;
  /** MUT-1646: the profile is a client's, shared with the signed-in accountant (not owned, read-only). */
  shared?: boolean;
  /** MUT-1358: a second profile to write in (`targets` has two), and SUPER-PHARM's vendor was filed only there. */
  split?: boolean;
  /** MUT-1496: a second, confirmed statement with its file in the list (the archive); Open file and Delete work on it. */
  archive?: boolean;
  /** MUT-1829: the statement AI read SUPER-PHARM's vendor and category and PAPER SHOP's link (suggestion.vendor and suggestion.ai). */
  ai?: boolean;
  /** MUT-1831: PAPER SHOP also matches a To-review receipt (listed after the expense); Confirm counts it when chosen. */
  receipt?: boolean;
  /** MUT-2550: the new navigation (`portal_nav`), and the confirmed statement's rows with their records. */
  nav?: boolean;
  /** MUT-2558: money in: a deposit already recorded, one that two payments fit, a refund, and a row another statement probably brought. */
  payments?: boolean;
}

const CONFIRMED_ROWS = [
  { rowKey: 'r1', date: '2026-10-03', description: 'SUPER-PHARM', amountMinor: '-4200', currency: 'ILS', outcome: 'expense', record: { kind: 'expense', id: 'e0000000-0000-4000-8000-000000000001', profileId: PROFILE, date: '2026-10-03', name: 'Super-Pharm', amountMinor: '4200', currency: 'ILS' } },
  { rowKey: 'r2', date: '2026-10-05', description: 'CARD FEE', amountMinor: '-1400', currency: 'ILS', outcome: 'skip', record: null },
];

export class StatementsApi {
  readonly log: Logged[] = [];
  private choices = new Map<string, Choice>();
  private status: 'DONE' | 'REVIEW' | 'CONFIRMED' = 'DONE';
  private version = 3;
  private uploaded = false;
  private polls = 0;
  private needs: { id: string; title: string }[];
  private waived = new Set<string>();
  private archived = true;

  constructor(readonly options: StatementsOptions = {}) {
    this.needs = Array.from({ length: options.needs ?? 0 }, (_, i) => ({ id: `e0000000-0000-4000-8000-0000000001${i}0`.slice(0, 36), title: ['SUPER-PHARM', 'PAPER SHOP', 'GAS STATION'][i] ?? `Entry ${i}` }));
  }

  calls(method: string, pattern: RegExp): Logged[] {
    return this.log.filter((c) => c.method === method && pattern.test(c.path));
  }

  async open(page: Page, path: string, language: 'en' | 'ar' = 'en') {
    const profiles: StubProfile[] = [{ id: PROFILE, name: 'Nour Studio', type: 'BUSINESS', owned: !this.options.shared, writerOfRecord: null }];
    if (this.options.split) profiles.push({ id: OTHER_PROFILE, name: 'Nour Home', type: 'PERSONAL', owned: true, writerOfRecord: null });
    return openSignedInPortal(page, {
      profiles,
      language,
      path,
      handle: async (route, request, url) => {
        if (this.options.nav && url.pathname === '/v1/me') {
          const me = meBody(profiles, language);
          me.user.features = ['portal_nav'];
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) });
          return true;
        }
        const rows = url.pathname === `/v1/bank-statements/reads/${ARCHIVED_ID}/rows`;
        if (this.options.nav && rows) {
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: CONFIRMED_ROWS }) });
          return true;
        }
        if (this.options.nav && request.method() === 'GET' && url.pathname === `/v1/bank-statements/reads/${ARCHIVED_ID}`) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ id: ARCHIVED_ID, status: 'CONFIRMED', failReason: null, pagesTotal: 2, pagesDone: 2, expiresAt: null, createdAt: STAMP, version: 4, source: 'upload', hasFile: true, paymentAccountId: null, paymentAccount: null, accountSuggestion: null, targets: [], reading: { kind: 'bank', accountTail: '0377', statementDate: '2026-10-31', currency: 'ILS', transactions: [], undecided: [], unreadable: [], checks: [] } }),
          });
          return true;
        }
        return this.handle(route, request, url);
      },
    });
  }

  private async handle(route: Route, request: Request, url: URL): Promise<boolean> {
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    const method = request.method();
    this.log.push({ method, path: url.pathname, body });
    const answer = this.answer(method, url.pathname, body);
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private choiceOf(key: string) {
    return this.choices.get(key) ?? null;
  }

  /** MUT-2558: a confirmed statement names the payment of each money-in row. */
  private moneyInReading() {
    const pay = (id: string, vendor: string, occurredOn: string) => ({ kind: 'payment', id, score: 1, daysApart: 0, reasons: ['currency', 'amount', 'date'], vendorMatch: 'unknown', occurredOn, vendor });
    const chosen = this.choiceOf('row2')?.link?.id;
    const transactions = [
      row(1, 'TRANSFER CEDAR', '120000', { choice: 'LINK', reason: 'match', link: { kind: 'payment', id: PAYMENT_A } }, [pay(PAYMENT_A, 'Cedar Studio', '2026-11-01')]),
      row(2, 'DEPOSIT', '50000', { choice: 'SKIP', reason: 'choose' }, [pay(PAYMENT_B, 'Olive House', '2026-11-02'), pay('a1000000-0000-4000-8000-000000000003', 'Fig Bakery', '2026-11-03')]),
      row(3, 'LMORE ONLINE', '8990', { choice: 'EXPENSE', reason: 'refund', refundOf: { kind: 'expense', id: EXPENSE } }, [{ kind: 'expense', id: EXPENSE, score: 0.7, daysApart: 1, reasons: ['amount'], vendorMatch: 'different', occurredOn: '2026-11-02', vendor: 'Lamps & More' }]),
      row(4, 'BAKERY', '-1200', { choice: 'SKIP', reason: 'dup', statementMonth: '2026-10', probable: true }),
    ].map((t) => ({ ...t, choice: this.choiceOf(t.rowKey), suggestedProfileId: null }));
    const payment = (id: string, customerName: string, receivedOn: string) => ({ id, linked: true, receivedOn, customerName, reversed: false });
    if (this.status === 'CONFIRMED') {
      Object.assign(transactions[0]!, { payment: payment(PAYMENT_A, 'Cedar Studio', '2026-11-01') });
      Object.assign(transactions[1]!, { payment: chosen ? payment(chosen, 'Olive House', '2026-11-02') : null });
      Object.assign(transactions[2]!, { payment: null });
    }
    return { kind: 'bank', accountTail: '4821', statementDate: '2026-12-02', currency: 'ILS', transactions, unreadable: [], undecided: [], checks: [] };
  }

  private reading() {
    if (this.options.payments) return this.moneyInReading();
    const ai = this.options.ai;
    const transactions = [
      row(1, ai ? 'PAYPAL *ADOBE 4029357733' : 'SUPER-PHARM', '-4500', { choice: 'EXPENSE', reason: null, categoryId: CATEGORY, ...(ai ? { vendor: 'Adobe', ai: ['vendor', 'category'] } : {}) }),
      row(2, 'PAPER SHOP', '-900', { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: EXPENSE }, ...(ai ? { ai: ['link'] } : {}) }, [
        { kind: 'expense', id: EXPENSE, score: 0.9, daysApart: 0, reasons: ['amount'], vendorMatch: 'similar', occurredOn: '2026-11-02', vendor: 'Paper Shop' },
        ...(this.options.receipt ? [{ kind: 'receipt', id: RECEIPT_ID, score: 0.8, daysApart: 1, reasons: ['amount'], vendorMatch: 'unknown', occurredOn: '2026-11-01', vendor: 'Paper Shop' }] : []),
      ]),
      row(3, 'ISRACARD', '-10000', { choice: 'SKIP', reason: 'cardTotal' }),
    ].map((t) => ({ ...t, choice: this.choiceOf(t.rowKey), suggestedProfileId: this.options.split && t.rowKey === 'row1' ? OTHER_PROFILE : null }));
    const undecided = [{ page: 2, date: '2026-11-06', description: 'TRANSFER X', amountMinor: '7000', currency: 'ILS', rowKey: 'u1', suggestion: { choice: 'SKIP', reason: 'sign' }, matches: [], choice: this.choiceOf('u1'), suggestedProfileId: null }];
    return { kind: 'card', accountTail: '4821', statementDate: '2026-12-02', currency: 'ILS', transactions, unreadable: [{ page: 2, text: '12/11 ?? ??', reason: 'amount_unreadable' }], undecided, checks: [] };
  }

  private read(id: string) {
    const pending = id === UPLOADED_ID && this.polls < 2;
    if (pending) this.polls += 1;
    return {
      id, status: pending ? 'PENDING' : this.status, version: this.version, failReason: null, pagesTotal: 2, pagesDone: pending ? this.polls : 2,
      expiresAt: '2026-12-10T00:00:00.000Z', createdAt: STAMP, reading: pending ? null : this.reading(),
      targets: this.options.split ? [{ id: PROFILE, name: 'Nour Studio' }, { id: OTHER_PROFILE, name: 'Nour Home' }] : [{ id: PROFILE, name: 'Nour Studio' }],
    };
  }

  private answer(method: string, path: string, body: Record<string, unknown> | null) {
    const key = `${method} ${path}`;
    if (path.startsWith('/v1/bank-statements') && this.options.off) return error(404, 'NOT_FOUND');
    if (key === 'GET /v1/receipts/counts') return json({ toReview: 0, filed: 0 });
    if (key === 'GET /v1/expense-categories') {
      return json({ items: [{ ...category(1, 'Groceries'), id: CATEGORY }, { ...category(2, 'Travel'), id: OTHER_CATEGORY }] });
    }
    if (key === 'GET /v1/bank-statements/reads') {
      const item = (id: string) => ({ id, status: this.status, failReason: null, pagesTotal: 2, pagesDone: 2, kind: 'card', accountTail: '4821', statementDate: '2026-12-02', rows: 4, paymentAccountId: null, expiresAt: this.status === 'CONFIRMED' ? null : '2026-12-10T00:00:00.000Z', createdAt: STAMP, periodFrom: '2026-11-03', periodTo: '2026-12-01', total: '-421530', currency: 'ILS', hasFile: true });
      const kept = { id: ARCHIVED_ID, status: 'CONFIRMED', failReason: null, pagesTotal: 2, pagesDone: 2, kind: 'bank', accountTail: '0377', statementDate: '2026-10-31', rows: 0, paymentAccountId: null, expiresAt: null, createdAt: STAMP, periodFrom: '2026-10-01', periodTo: '2026-10-31', total: '184000', currency: 'USD', hasFile: true };
      const items = [...(this.uploaded ? [item(UPLOADED_ID)] : []), item(READ_ID), ...(this.options.archive && this.archived ? [kept] : [])];
      return json({ items });
    }
    if (method === 'GET' && path === `/v1/bank-statements/reads/${ARCHIVED_ID}/file`) return json({ url: 'http://localhost/qa-statement.pdf', expiresAt: '2099-01-01T00:00:00.000Z', mimeType: 'application/pdf' });
    if (method === 'GET' && path === `/v1/bank-statements/reads/${ARCHIVED_ID}/thumbnail`) return error(404, 'NOT_FOUND', { reason: 'THUMBNAIL_UNAVAILABLE' });
    if (method === 'DELETE' && path === `/v1/bank-statements/reads/${ARCHIVED_ID}`) {
      this.archived = false;
      return { status: 204, contentType: 'application/json', body: '' };
    }
    if (key === 'POST /v1/bank-statements/reads') {
      const again = this.uploaded;
      this.uploaded = true;
      return json(this.read(UPLOADED_ID), again ? 200 : 202);
    }
    const one = /^\/v1\/bank-statements\/reads\/([^/]+)(\/choices|\/confirm|\/confirm\/undo)?$/.exec(path);
    if (one) {
      const [, id, tail] = one;
      if (method === 'GET' && !tail) return json(this.read(id!));
      if (method === 'PUT' && tail === '/choices') {
        for (const c of (body?.choices as Array<Record<string, unknown>>) ?? []) {
          const target = c.targetProfileId && c.targetProfileId !== PROFILE ? String(c.targetProfileId) : null;
          if (c.choice === null || (c.choice === undefined && !target)) this.choices.delete(String(c.rowKey));
          // MUT-1358: a profile alone keeps no choice of its own; the server works the row out again for that profile.
          else this.choices.set(String(c.rowKey), { choice: c.choice === undefined ? null : String(c.choice), categoryId: (c.categoryId as string) ?? null, customerId: (c.customerId as string) ?? null, link: (c.linkTo as Choice['link']) ?? null, description: (c.description as string) ?? null, occurredOn: (c.occurredOn as string) ?? null, sign: (c.sign as 'IN' | 'OUT') ?? null, targetProfileId: target, updatedAt: STAMP });
        }
        this.status = 'REVIEW';
        this.version += 1;
        return json(this.read(id!));
      }
      if (method === 'POST' && tail === '/confirm') {
        this.status = 'CONFIRMED';
        this.version += 1;
        this.needs = this.needs.length > 0 ? this.needs : [{ id: EXPENSE.replace(/1$/, '9'), title: 'SUPER-PHARM' }];
        const moved = [...this.choices.values()].some((c) => c.targetProfileId);
        // MUT-1358: with a row moved, SUPER-PHARM's expense went to the other profile.
        const profiles = moved ? [{ profileId: PROFILE, addedExpense: 0, addedIncome: 0, linked: 1, skipped: 2 }, { profileId: OTHER_PROFILE, addedExpense: 1, addedIncome: 0, linked: 0, skipped: 0 }] : undefined;
        if (this.options.payments) return json({ readId: id, confirmId: 'c0000000-0000-4000-8000-0000000000c1', status: 'CONFIRMED', statementMonth: '2026-11', counts: { addedExpense: 1, addedIncome: 0, linked: this.choices.get('row2')?.choice === 'LINK' ? 2 : 1, skipped: this.choices.get('row2')?.choice === 'LINK' ? 1 : 2, duplicates: 1 } });
        const receipts = this.choices.get('row2')?.link?.kind === 'receipt' ? 1 : 0;
        return json({ readId: id, confirmId: 'c0000000-0000-4000-8000-0000000000c1', status: 'CONFIRMED', statementMonth: '2026-11', counts: { addedExpense: 1, addedIncome: moved ? 0 : 1, linked: 1, skipped: 2, duplicates: 0, ...(receipts ? { linkedReceipts: receipts } : {}), ...(profiles ? { profiles } : {}) } });
      }
      if (method === 'POST' && tail === '/confirm/undo') {
        this.status = 'REVIEW';
        this.version += 1;
        this.needs = [];
        return json(this.read(id!));
      }
    }
    if (key === 'GET /v1/waiting' || key === 'GET /v1/waiting/needs_receipt') {
      const items = this.needs.filter((n) => !this.waived.has(n.id)).map((n) => waitingItem('needs_receipt', n.id, { action: 'ATTACH', opens: { kind: 'EXPENSE', id: n.id }, party: n.title, amountMinor: '4500', currency: 'ILS', at: '2026-11-03T00:00:00.000Z' }));
      if (path !== '/v1/waiting') return json({ source: 'needs_receipt', count: items.length, items, older: { before: '2025-12-31', count: 0, items: [] }, notForInvoiceAllowed: null });
      return json(waitingBody(items.length ? [{ source: 'needs_receipt', filter: 'DOCUMENTS', items }] : []));
    }
    if (key === 'GET /v1/expenses/vat-period') return json({ period: this.options.vatPeriod ?? null });
    if (key === 'GET /v1/expenses/needs-receipt') {
      const items = this.needs.filter((n) => !this.waived.has(n.id)).map((n) => ({ id: n.id, occurredOn: '2026-11-03', title: n.title, vendor: null, amount: '45.00', currency: 'ILS', categoryId: CATEGORY }));
      // MUT-1402: the server's real totals per currency come beside the first page.
      return json({ groups: items.length > 0 ? [{ statementMonth: '2026-11', items }] : [], needsInvoice: null, nextCursor: null, counts: { receipts: items.length, invoices: 0, byCurrency: items.length > 0 ? [{ currency: 'ILS', count: items.length }] : [] } });
    }
    const waive = /^\/v1\/expenses\/([^/]+)\/receipt-waived$/.exec(path);
    if (waive && method === 'POST') {
      if (body?.waived) this.waived.add(waive[1]!);
      else this.waived.delete(waive[1]!);
      return json({ id: waive[1], receiptWaived: Boolean(body?.waived), version: 2 });
    }
    return null;
  }
}
