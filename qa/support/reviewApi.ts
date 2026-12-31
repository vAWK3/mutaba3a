import type { Page, Route } from '@playwright/test';
import { waitingBody, waitingItem } from './waitingStub';
import { OFFICE_A, meBody, openSignedInPortal, type StubProfile } from './portal';

/**
 * MUT-1630 (epic MUT-1402): an in-memory API for To review: the list, the counts, confirm and route. A confirmed item
 * leaves the list; a route to the other direction becomes another record. Nothing reaches a real server.
 */

export const PROFILE = OFFICE_A;
export const REVIEW = `/p/${PROFILE}/review`;
const STAMP = '2026-12-03T09:00:00.000Z';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const uuid = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${String(n).repeat(12)}`;

type Item = Record<string, unknown> & { id: string; direction: string; version: number; missing: string[] };

export const PARTIES = ['Al-Quds Stationery', 'Shufersal', 'Pharma Plus', 'Haddad Café'] as const;
export const CLAUDE_PARTY = 'Nablus Garage';
/** MUT-2236: the suppliers of the expenses Claude added that wait for the person (the `agent` option). */
export const AGENT_PARTIES = ['Al-Rawda Café', 'Super-Pharm', 'Electric Co'] as const;
/** MUT-1799: the supplier whose credit note the `creditNote` option adds. */
export const CREDIT_PARTY = 'Alpha Print';
/** MUT-1365: the other profile that already holds the second receipt's file. */
export const ALSO_IN = { profileId: '00000000-0000-4000-8000-0000000000bb', profileName: 'Personal' } as const;

function receipt(n: number, party: string, over: Record<string, unknown> = {}): Item {
  return {
    id: `receipt:${uuid(n)}`, source: 'SCAN', kind: 'RECEIPT', direction: 'OUT', profileId: PROFILE,
    read: { party, amountMinor: String(1000 * n), currency: 'ILS', date: '2026-12-0' + n }, readState: 'READ', missing: [], alsoIn: null, rows: null,
    expiresOn: null, arrivedAt: STAMP, opens: { kind: 'RECEIPT', id: uuid(n) }, documentKind: null, version: 1, ...over,
  } as Item;
}

/** MUT-1809: the bill a credit note names, and the credit made from it (in memory, like the server's two writes). */
export const CREDIT_BILL = uuid(7);
const BILL = CREDIT_BILL;
const CREDIT = uuid(8);
const APPLICATION = uuid(9);
const CREDIT_RECEIPT = uuid(6);
/** MUT-1826: a second open bill of the same supplier, for "Other bill…" (the `otherBill` option). */
export const OTHER_BILL = uuid(5);

/** MUT-2117: the findings and the card account the reconcile option plays. */
export const FINDING_R20 = uuid(2).replace(/^2/, 'a');
export const FINDING_R13 = uuid(3).replace(/^3/, 'b');
export const FINDING_R21 = uuid(4).replace(/^4/, 'c');
export const CARD_ACCOUNT = uuid(1);

/** MUT-1391: the review Claude sent (the `claudeRows` option), and the row it suggested no profile for. */
export const CLAUDE_ROWS = uuid(5).replace(/^5/, 'd');
export const CLAUDE_ROW_TO_DECIDE = 'Office Depot';

export interface Logged { method: string; path: string; body: Record<string, unknown> | null }

export class ReviewApi {
  readonly log: Logged[] = [];
  private readonly removed = new Map<string, { item: Item; finding: { id: string } }>();
  items: Item[] = [receipt(1, PARTIES[0]), receipt(2, PARTIES[1]), receipt(3, PARTIES[2]), receipt(4, PARTIES[3], { direction: 'UNKNOWN', missing: ['DIRECTION'], source: 'EMAIL' })];
  /** MUT-1648: `claude` adds an expense Claude logged (MCP capture): an unsorted entry that files from the drawer. */
  /** MUT-1809: `credits` turns on supplier credits (the server switch, bills on the profile) and adds the credit note with a bill it names. */
  private credit: { exists: boolean; applied: boolean; appliedMinor: number; liveApplication: boolean} = { exists: false, applied: false, appliedMinor: 0, liveApplication: false };
  /** MUT-1826: `askSupplier` makes the scan's read lack the supplier (the drawer asks for it first); `otherBill` adds a second open bill of the supplier. */
  constructor(private readonly options: { off?: boolean; claude?: boolean; alsoIn?: boolean; creditNote?: boolean; credits?: boolean; askSupplier?: boolean; otherBill?: boolean; reconcile?: boolean; statement?: boolean; agent?: boolean; nav?: boolean; claudeRows?: 'open' | 'closed-month' | 'gone'; day?: boolean } = {}) {
    // MUT-2793: two walk-in receipts of one day with no name on them: one day row in To review.
    if (options.day) {
      this.items = [1, 2].map((n) => ({
        id: `invoice:${uuid(n)}`, source: 'POS', kind: 'INVOICE_COPY', direction: 'IN', profileId: PROFILE,
        read: { party: null, amountMinor: String(n * 10000), currency: 'ILS', date: '2026-12-03' }, readState: 'READ', missing: ['PARTY'], alsoIn: null, rows: null,
        expiresOn: null, arrivedAt: STAMP, opens: { kind: 'INVOICE_COPY', id: uuid(n) }, documentKind: null, version: 1,
        paper: { docType: 'RECEIPT', number: `204${n}` },
        dayTotal: { date: '2026-12-03', currency: 'ILS', vatRateBasisPoints: 1800, count: 2, totalMinor: '30000', complete: true, ids: [uuid(1), uuid(2)] },
      }) as Item);
    }
    // MUT-1391: a card statement Claude sent: one row of To review, and its three rows behind it.
    if (options.claudeRows) this.items.push({ id: `claude:${CLAUDE_ROWS}`, source: 'CLAUDE', kind: 'BATCH', direction: 'UNKNOWN', profileId: PROFILE, read: { party: null, amountMinor: null, currency: null, date: null }, readState: 'READ', missing: ['PROFILE'], alsoIn: null, rows: 3, expiresOn: '2026-12-10', arrivedAt: STAMP, opens: { kind: 'STATEMENT', id: CLAUDE_ROWS }, documentKind: null, version: 1 } as Item);
    if (options.credits) options = { ...options, creditNote: true };
    // MUT-1799: a supplier's credit note the reader recognised: its row opens, never confirms.
    if (options.creditNote) this.items.push(receipt(6, CREDIT_PARTY, { kind: 'CREDIT_NOTE', documentKind: 'CREDIT_NOTE', read: { party: CREDIT_PARTY, amountMinor: '23400', currency: 'ILS', date: '2026-12-03' } }));
    // MUT-2117: BOOKS_RECONCILE_ENABLED on: the second receipt's expense is paid on a card the statement names (R20), the third is a cheque
    // with no photo that cleared with no bank row (R13, R21), the first has nothing to say.
    if (options.reconcile) {
      this.items[1] = { ...this.items[1]!, findings: [{ id: FINDING_R20, rule: 'R20', action: 'SET_FIELD', actionArgs: { expenseId: uuid(3), field: 'paidWith', value: 'CARD', paymentAccountId: CARD_ACCOUNT } }] } as Item;
      this.items[2] = { ...this.items[2]!, findings: [{ id: FINDING_R13, rule: 'R13', action: 'ADD_CHEQUE_IMAGE', actionArgs: { chequeId: uuid(4) } }, { id: FINDING_R21, rule: 'R21', action: 'REVIEW_CHEQUE', actionArgs: { chequeId: uuid(4) } }] } as Item;
    }
    // MUT-2135: a statement read waiting: it holds both directions, so it counts in the total only. MUT-2090: the server sends no party for it, only its linked account.
    if (options.statement) this.items.push({ id: `statement:${uuid(5)}`, source: 'STATEMENT', kind: 'STATEMENT', direction: 'UNKNOWN', profileId: PROFILE, read: { party: null, amountMinor: null, currency: 'ILS', date: null }, account: { kind: 'CARD', label: 'Isracard', tail: '4821' }, readState: 'READ', missing: [], alsoIn: null, rows: 12, expiresOn: '2026-12-16', arrivedAt: STAMP, opens: { kind: 'STATEMENT', id: uuid(5) }, documentKind: null, version: 1 } as Item);
    if (options.alsoIn) this.items[1] = { ...this.items[1]!, alsoIn: ALSO_IN } as Item;
    // MUT-2236 (ADR-708): three expenses Claude added through MCP, waiting for the person: their own group, Confirm, Confirm all, Delete.
    if (options.agent) {
      AGENT_PARTIES.forEach((party, n) => {
        const id = uuid(n + 1).replace(/^./, 'e');
        this.items.push({
          id: `expense:${id}`, source: 'CLAUDE', kind: 'ENTRY', direction: 'OUT', profileId: PROFILE,
          read: { party, amountMinor: String(8600 + n * 100), currency: 'ILS', date: '2026-12-1' + (n + 2) }, readState: 'READ', missing: [], alsoIn: null, rows: null,
          expiresOn: null, arrivedAt: STAMP, opens: { kind: 'EXPENSE', id }, documentKind: null, categoryId: null, version: 1,
        } as Item);
      });
    }
    if (options.claude) {
      this.items.push({
        id: `inbox:${uuid(5)}`, source: 'CLAUDE', kind: 'ENTRY', direction: 'OUT', profileId: PROFILE,
        read: { party: CLAUDE_PARTY, amountMinor: '18000', currency: 'ILS', date: '2026-12-05' }, readState: 'READ', missing: [], alsoIn: null, rows: null,
        expiresOn: null, arrivedAt: STAMP, opens: { kind: 'INBOX_ENTRY', id: uuid(5) }, documentKind: null, version: 1,
      } as Item);
    }
  }

  calls(method: string, path: RegExp) {
    return this.log.filter((c) => c.method === method && path.test(c.path));
  }

  async open(page: Page, path = REVIEW) {
    const profiles: StubProfile[] = [{ id: PROFILE, name: 'Nour Studio', type: 'BUSINESS', owned: true, writerOfRecord: null, ...(this.options.credits ? { bills: true } : {}) }];
    return openSignedInPortal(page, {
      profiles,
      path,
      handle: async (route, request, url) => {
        let body: Record<string, unknown> | null = null;
        try { body = request.postDataJSON() as Record<string, unknown> | null; } catch { body = null; }
        const method = request.method();
        if (url.pathname.startsWith('/v1/review') || url.pathname.startsWith('/v1/expenses/') || url.pathname.startsWith('/v1/books-check') || url.pathname.startsWith('/v1/inbox') || url.pathname.startsWith('/v1/supplier-credits') || url.pathname.startsWith('/v1/income-invoices') || url.pathname.startsWith('/v1/receipts') || url.pathname === '/v1/me') this.log.push({ method, path: url.pathname, body });
        if (method === 'GET' && url.pathname === '/v1/me') {
          const me = meBody(profiles, 'en');
          me.user.features = this.options.off ? [] : this.options.credits ? ['review_inbox', 'supplier_credits'] : ['review_inbox'];
          // MUT-2542: the sidebar, where To review is the Check filter of Waiting for you
          if (this.options.nav) me.user.features = [...me.user.features, 'portal_nav'];
          await route.fulfill(json(me));
          return true;
        }
        const answer = this.answer(method, url, body);
        if (!answer) return false;
        await (route as Route).fulfill(answer);
        return true;
      },
    });
  }

  private counts() {
    const rows = this.items.filter((i) => i.kind !== 'STATEMENT' && i.kind !== 'BATCH');
    const sent = this.items.filter((i) => i.kind === 'BATCH');
    const fromAgent = this.items.filter((i) => (i.opens as { kind: string }).kind === 'EXPENSE').length;
    return { total: this.items.length, unknownDirection: rows.filter((i) => i.direction === 'UNKNOWN').length, byDirection: { IN: rows.filter((i) => i.direction === 'IN').length, OUT: rows.filter((i) => i.direction === 'OUT').length }, fromAgent, ...(sent.length > 0 ? { fromClaude: { reviewId: CLAUDE_ROWS, reviews: sent.length, rows: 3, sentAt: STAMP } } : {}) };
  }

  /** MUT-1391: the rows as the statement routes answer them: two with a suggested profile, one the person decides. */
  private decided: string | null = null;
  private undone: Item[] = [];
  private claudeRead() {
    const row = (rowKey: string, description: string, minor: string, suggested: string | null) => ({
      page: 1, date: '2026-11-0' + rowKey, description, category: null, amountMinor: minor, currency: 'ILS', original: null, installment: null, balanceMinor: null, rowKey,
      suggestion: { choice: 'EXPENSE', reason: null }, matches: [], choice: null, suggestedProfileId: suggested, profileId: suggested ?? this.decided,
    });
    return {
      id: CLAUDE_ROWS, source: 'agent', status: this.decided ? 'REVIEW' : 'DONE', version: this.decided ? 2 : 1, failReason: null, pagesTotal: 1, pagesDone: 1, expiresAt: '2026-12-10T09:00:00.000Z', createdAt: STAMP,
      periodFrom: null, periodTo: null, total: null, currency: null, hasFile: false, paymentAccountId: null, paymentAccount: null, accountSuggestion: null, targets: [{ id: PROFILE, name: 'Nour Studio' }],
      reading: { kind: 'unknown', accountTail: null, statementDate: null, currency: 'ILS', unreadable: [], undecided: [], checks: [], transactions: [row('1', 'Canva', '-5490', PROFILE), row('2', 'Bezeq', '-12990', PROFILE), row('3', CLAUDE_ROW_TO_DECIDE, '-8800', null)] },
    };
  }

  private answerClaudeRows(method: string, url: URL, body: Record<string, unknown> | null) {
    const base = `/v1/bank-statements/reads/${CLAUDE_ROWS}`;
    if (!url.pathname.startsWith(base)) return null;
    const refuse = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);
    if (this.options.claudeRows === 'gone') return refuse(404, 'NOT_FOUND');
    if (method === 'GET') return json(this.claudeRead());
    if (method === 'PUT') {
      this.decided = (body?.choices as Array<{ targetProfileId?: string }>)[0]?.targetProfileId ?? null;
      return json(this.claudeRead());
    }
    if (this.options.claudeRows === 'closed-month') return refuse(409, 'PERIOD_CLOSED', { month: '2026-11', closedThrough: '2026-11' });
    this.items = this.items.filter((i) => i.kind !== 'BATCH');
    return json({ readId: CLAUDE_ROWS, confirmId: uuid(6), status: 'CONFIRMED', statementMonth: '2026-11', counts: { addedExpense: 3, addedIncome: 0, linked: 0, skipped: 0, duplicates: 0, profiles: [{ profileId: PROFILE, addedExpense: 3, addedIncome: 0, linked: 0, skipped: 0 }] } });
  }

  private creditBody() {
    const { applied: made, appliedMinor, liveApplication } = this.credit;
    const decimal = (minor: number) => (minor / 100).toFixed(2);
    return {
      id: CREDIT, vendorId: uuid(3), vendor: CREDIT_PARTY, currency: 'ILS', amount: '234.00', applied: decimal(appliedMinor), left: decimal(23400 - appliedMinor), issueDate: '2026-12-03', reference: 'CN-1043', referencedNumber: 'INV-4471',
      status: appliedMinor >= 23400 ? 'APPLIED' : 'OPEN', receiptId: CREDIT_RECEIPT, version: 2, createdAt: STAMP, updatedAt: STAMP,
      applications: made ? [{ id: APPLICATION, target: { kind: 'bill', id: BILL }, amount: decimal(this.credit.appliedMinor || 23400), appliedOn: '2026-12-03', createdAt: STAMP, reversedAt: liveApplication ? null : STAMP }] : [],
    };
  }

  private billBody() {
    const credited = this.credit.liveApplication ? this.credit.appliedMinor : 0;
    const decimal = (minor: number) => (minor / 100).toFixed(2);
    return {
      id: BILL, vendorId: uuid(3), vendor: CREDIT_PARTY, currency: 'ILS', amount: '1170.00', vat: null, issueDate: '2026-11-20', dueDate: '2026-12-30', status: 'OPEN', paymentState: 'UNPAID', paid: '0.00', credited: decimal(credited), outstanding: decimal(117000 - credited),
      overdue: false, daysOverdue: 0, title: null, reference: 'INV-4471', notes: null, categoryId: null, receiptIds: [], createdByUserId: null, version: 1, createdAt: STAMP, updatedAt: STAMP,
    };
  }

  private otherBillBody() {
    return { ...this.billBody(), id: OTHER_BILL, amount: '500.00', outstanding: '500.00', credited: '0.00', reference: 'INV-5000', dueDate: '2027-01-15' };
  }

  /** MUT-1809: the supplier-credit and bill routes, only while `credits` is on. */
  private answerCredits(method: string, url: URL, body: Record<string, unknown> | null) {
    const path = url.pathname;
    if (method === 'GET' && path === '/v1/supplier-credits/suggest') {
      const vendor = this.options.askSupplier ? url.searchParams.get('vendor') : CREDIT_PARTY;
      const inPart = this.credit.exists && this.credit.appliedMinor > 0 && this.credit.appliedMinor < 23400;
      const bill = { target: { kind: 'bill', id: BILL }, matchedBy: 'reference', left: '1170.00', vendor: CREDIT_PARTY, reference: 'INV-4471', date: '2026-11-20', amount: '1170.00', title: null };
      return json({
        read: { vendor, vendorId: null, currency: 'ILS', amount: ((23400 - this.credit.appliedMinor) / 100).toFixed(2), issueDate: '2026-12-03', reference: 'CN-1043', referencedNumber: 'INV-4471' },
        creditId: inPart ? CREDIT : null,
        creditVersion: inPart ? 3 : null,
        // Once part is applied the credit's own bill has less to give; the note names it no more.
        suggestions: vendor ? (inPart ? [] : [bill]) : [],
      });
    }
    if (method === 'POST' && path === '/v1/supplier-credits') {
      const part = body?.apply ? Math.round(Number((body.apply as { amount: string }).amount) * 100) : 0;
      this.credit = { exists: true, applied: Boolean(body?.apply), appliedMinor: part, liveApplication: Boolean(body?.apply) };
      // Applied in part, the credit note stays in To review with what is left on it (MUT-1826).
      this.items = part > 0 && part < 23400 ? this.items.map((i) => ((i.opens as { id: string }).id === CREDIT_RECEIPT ? { ...i, creditLeft: { amountMinor: String(23400 - part), currency: 'ILS' } } : i)) : this.items.filter((i) => (i.opens as { id: string }).id !== CREDIT_RECEIPT);
      return json(this.creditBody(), 201);
    }
    if (method === 'POST' && path === `/v1/supplier-credits/${CREDIT}/keep`) {
      this.items = this.items.filter((i) => (i.opens as { id: string }).id !== CREDIT_RECEIPT);
      return json(this.creditBody());
    }
    if (method === 'POST' && path === `/v1/supplier-credits/${CREDIT}/applications/${APPLICATION}/reverse`) {
      this.credit = { ...this.credit, appliedMinor: 0, liveApplication: false };
      return json(this.creditBody());
    }
    if (method === 'GET' && path === '/v1/supplier-credits') return json({ items: this.credit.exists && this.credit.appliedMinor < 23400 ? [this.creditBody()] : [], nextCursor: null });
    if (method === 'POST' && path === `/v1/supplier-credits/${CREDIT}/applications`) {
      const more = Math.round(Number((body as { amount: string }).amount) * 100);
      const total = this.credit.appliedMinor + more;
      this.credit = { exists: true, applied: true, appliedMinor: total, liveApplication: true };
      if (total >= 23400) this.items = this.items.filter((i) => (i.opens as { id: string }).id !== CREDIT_RECEIPT);
      return json(this.creditBody(), 201);
    }
    if (method === 'GET' && path === '/v1/bills') return json({ items: [this.billBody(), ...(this.options.otherBill ? [this.otherBillBody()] : [])], nextCursor: null });
    if (method === 'GET' && path === `/v1/bills/${BILL}`) {
      const left = this.credit.exists && this.credit.appliedMinor < 23400 ? [{ currency: 'ILS', amount: ((23400 - this.credit.appliedMinor) / 100).toFixed(2) }] : [];
      const line = { id: APPLICATION, creditId: CREDIT, reference: 'CN-1043', issueDate: '2026-12-03', amount: '234.00', receiptId: CREDIT_RECEIPT };
      return json({ ...this.billBody(), payments: [], receipts: [], credits: this.credit.liveApplication ? [line] : [], creditLeft: left });
    }
    if (method === 'GET' && path === '/v1/summaries/payables') return json({ asOf: '2026-12-12', currencies: [{ currency: 'ILS', outstanding: '1170.00', overdue: '0.00', openBills: 1, overdueBills: 0, aging: { notDue: '1170.00', days1To30: '0.00', days31To60: '0.00', days60Plus: '0.00' } }] });
    return null;
  }

  private answer(method: string, url: URL, body: Record<string, unknown> | null) {
    // MUT-2793: the day's one Confirm, and its Undo.
    if (this.options.day && method === 'POST' && url.pathname === '/v1/income-invoices/approve') {
      const ids = (body?.dailyTotals as Array<{ ids: string[] }>)[0]!.ids;
      const taken = this.items.filter((i) => ids.includes((i.opens as { id: string }).id));
      this.undone = taken;
      this.items = this.items.filter((i) => !taken.includes(i));
      return json({ results: ids.map((id) => ({ id, status: 'approved', reason: null, outcome: { action: 'daily', receivableId: uuid(7) }, entry: { kind: 'OWED', id: uuid(7) } })), approved: ids.length });
    }
    if (this.options.day && method === 'POST' && url.pathname === `/v1/income-invoices/daily-totals/${uuid(7)}/undo`) {
      this.items = [...this.undone, ...this.items];
      return json({ invoices: [] });
    }
    if (this.options.claudeRows) {
      const sent = this.answerClaudeRows(method, url, body);
      if (sent) return sent;
    }
    if (this.options.credits) {
      const credits = this.answerCredits(method, url, body);
      if (credits) return credits;
    }
    if (this.options.reconcile) {
      if (method === 'GET' && url.pathname === '/v1/payment-accounts') return json({ items: [{ id: CARD_ACCOUNT, kind: 'CARD', label: 'Isracard', tail: '4821', bankCode: null, currency: 'ILS', isDefault: true, archived: false, version: 1, createdAt: STAMP, updatedAt: STAMP }] });
      const finding = url.pathname.match(/^\/v1\/books-check\/findings\/([^/]+)\/(apply|dismiss|restore|undo)$/);
      if (method === 'POST' && finding) {
        const item = this.items.find((i) => ((i.findings ?? []) as { id: string }[]).some((f) => f.id === finding[1]));
        if (finding[2] === 'apply' || finding[2] === 'dismiss') {
          if (item) this.removed.set(finding[1]!, { item, finding: ((item.findings ?? []) as { id: string }[]).find((f) => f.id === finding[1])! });
          if (item) item.findings = ((item.findings ?? []) as { id: string }[]).filter((f) => f.id !== finding[1]);
        } else if (finding[2] === 'restore' || finding[2] === 'undo') {
          const back = this.removed.get(finding[1]!);
          if (back) back.item.findings = [...((back.item.findings ?? []) as unknown[]), back.finding];
        }
        return json(finding[2] === 'undo' ? { undone: true, finding: { id: finding[1] } } : { finding: { id: finding[1] }, affected: {} });
      }
      if (method === 'POST' && url.pathname === '/v1/books-check/runs') {
        return json({ run: { id: uuid(9), status: 'DONE' } }, 201);
      }
    }
    if (this.options.nav && method === 'GET' && url.pathname === '/v1/waiting') {
      const rows = this.items.map((i) => {
        const read = i.read as { party: string | null; amountMinor: string | null; currency: string | null };
        return waitingItem('review', i.id, { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: i.id, params: { source: String(i.source), kind: String(i.kind), direction: i.direction } }, party: read.party, amountMinor: read.amountMinor, currency: read.currency, at: STAMP });
      });
      return json(waitingBody(rows.length > 0 ? [{ source: 'review', filter: 'CHECK', items: rows }] : []));
    }
    const receiptGone = url.pathname.match(/^\/v1\/receipts\/([^/]+)$/);
    if (this.options.nav && method === 'DELETE' && receiptGone) {
      this.items = this.items.filter((i) => (i.opens as { id: string }).id !== receiptGone[1]);
      return { status: 204, contentType: 'application/json', body: '' };
    }
    if (method === 'GET' && url.pathname === '/v1/review/counts') return json(this.counts());
    if (method === 'GET' && url.pathname === '/v1/review') {
      const want = url.searchParams.get('direction');
      const kind = url.searchParams.get('kind');
      const limit = Number(url.searchParams.get('limit') ?? 50);
      // A statement holds both directions: it answers no direction filter, only its own kind.
      const rows = this.items.filter((i) => (!want || (i.direction === want && i.kind !== 'STATEMENT')) && (!kind || i.kind === kind));
      return json({ items: rows.slice(0, limit), nextCursor: null });
    }
    if (method === 'POST' && url.pathname === '/v1/review/confirm') {
      const ids = ((body?.items ?? []) as { id: string }[]).map((i) => i.id);
      this.items = this.items.filter((i) => !ids.includes(i.id));
      return json({ results: ids.map((id) => ({ id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: uuid(9) } })), confirmed: ids.length });
    }
    // MUT-2236: Delete on an expense Claude added that still waits.
    const gone = url.pathname.match(/^\/v1\/expenses\/([^/]+)$/);
    if (method === 'DELETE' && gone) {
      this.items = this.items.filter((i) => (i.opens as { id: string }).id !== gone[1]);
      return { status: 204, contentType: 'application/json', body: '' };
    }
    const filed = url.pathname.match(/^\/v1\/inbox\/([^/]+)\/file-as-(expense|income)$/);
    if (method === 'POST' && filed) {
      this.items = this.items.filter((i) => (i.opens as { id: string }).id !== filed[1]);
      return json({ id: uuid(8) }, 201);
    }
    const kindEdit = url.pathname.match(/^\/v1\/receipts\/([^/]+)$/);
    if (method === 'PATCH' && kindEdit && typeof body?.documentKind === 'string') {
      const at = this.items.findIndex((i) => (i.opens as { id: string }).id === kindEdit[1]);
      const next = body.documentKind as string;
      const kind = next === 'CREDIT_NOTE' || next === 'BILL' || next === 'TAX_INVOICE' ? next : 'RECEIPT';
      this.items[at] = { ...this.items[at]!, kind, documentKind: next, version: (this.items[at]!.version as number) + 1 } as Item;
      return json({ id: kindEdit[1], documentKind: next });
    }
    const route = url.pathname.match(/^\/v1\/review\/(.+)\/route$/);
    if (method === 'POST' && route) {
      const id = decodeURIComponent(route[1]!);
      const at = this.items.findIndex((i) => i.id === id);
      const direction = (body?.direction as string | undefined) ?? 'OUT';
      const moved = { ...this.items[at]!, direction, missing: [], version: 2 } as Item;
      this.items[at] = moved;
      return json(moved);
    }
    if (method === 'GET' && /^\/v1\/receipts\/[^/]+$/.test(url.pathname)) return json({ id: url.pathname.split('/').pop(), filename: 'receipt.png', mimeType: 'image/png', reading: 'done', status: 'to_review' }, 404);
    if (method === 'GET' && url.pathname === '/v1/receipts/counts') return json({ toReview: 0, filed: 0 });
    return null;
  }
}
