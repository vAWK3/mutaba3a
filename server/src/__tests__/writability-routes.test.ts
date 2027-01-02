import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { buildRouteAccessIndex, type RouteAccess } from '../auth/middleware.js';
import { SCOPES } from '../auth/scopes.js';
import { STORE_ACCESS, type MethodAccess } from '../auth/store-guard.js';
import { domainOfScope, matrixRow, sessionAccessFor, type Access } from '../auth/writability.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { WAITING_SECTIONS } from '../waiting/profile-sources.js';
import { provisionUser } from './helpers/provision.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-39: the writability matrix (hosted-portal.md §5) as route behaviour.
 * Expectations are derived from the matrix plus each route's declared
 * `security` and tagged `requireScope`, so a new route is covered the moment
 * it exists.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const PLACEHOLDER = '00000000-0000-4000-8000-0000000000aa';
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

interface Call {
  repo: string;
  method: string;
  args: unknown[];
}

/** The base store, recording every repository call that reaches it. */
function recording(base: MemoryLedgerStore): { store: LedgerStore; calls: Call[] } {
  const calls: Call[] = [];
  const store = new Proxy(base, {
    get(target, repo) {
      const value: unknown = Reflect.get(target, repo, target);
      if (typeof value === 'function') return value.bind(target);
      if (typeof repo !== 'string' || typeof value !== 'object' || value === null) return value;
      return new Proxy(value, {
        get(r, method) {
          const fn: unknown = Reflect.get(r, method, r);
          if (typeof method !== 'string' || typeof fn !== 'function') return fn;
          return (...args: unknown[]) => {
            calls.push({ repo, method, args });
            return (fn as (...a: unknown[]) => unknown).apply(r, args);
          };
        },
      });
    },
  });
  return { store, calls };
}

function harness(extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  const base = new MemoryLedgerStore();
  const { store, calls } = recording(base);
  const clock = { now: new Date('2026-10-20T09:00:00Z') };
  const app = createApp({
    // MUT-1751: the entitlements read mounted, so it is walked too.
    entitlementsApi: true,
    // MUT-2856: money rights on, so the firm key's route refuses a session itself instead of answering 404 first.
    malafatMoneyRights: true,
    // MUT-1443: cheques mounted, so their routes are walked too.
    cheques: true,
    // Supplier credits mounted, so their routes are walked too.
    supplierCredits: true,
    // MUT-1795: the VAT at risk mounted, so its routes are walked too.
    vatAtRisk: true,
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: new MemoryAttachmentStorage(),
    // The whole surface, the receipts library included (MUT-389: on wherever RECEIPTS_LIBRARY is set).
    receiptsLibrary: true,
    // MUT-314: period downloads (their mint is a session read).
    periodDownloads: true,
    // MUT-1060: the books check's two session reads (latest, counts).
    booksCheck: { fx: null },
    // MUT-1489: To review's two session reads (list, counts).
    reviewInbox: true,
    // MUT-507: the invoice inbox (INVOICE_INBOX, mounted on the OCR reader): a Business profile's, so refused on these firms.
    receiptReading: { ocr: { read: async () => Promise.reject(new Error('not read here')) }, dispatcher: { enqueue: async () => undefined } },
    invoiceInbox: { dispatcher: { enqueue: async () => undefined }, forAll: true },
    invoiceCopies: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
    ...extra,
  });
  return { app, base, calls, clock };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
let ik = 0;
const idem = () => ({ 'idempotency-key': `key-${++ik}-${Math.random().toString(36).slice(2, 8)}` });

async function firm(h: Harness, opts: { malafat: boolean }) {
  const org = await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const key = await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)));
  const auth = { authorization: `Bearer ${key.secret}` };
  if (opts.malafat) {
    await h.base.integrations.connect({ organizationId: org.id, provider: 'MALAFAT', externalTenantId: `tenant-${seq}`, displayName: org.name, connectedByApiKeyId: key.apiKey.id, at: h.clock.now });
  }
  await h.app.request('/v1/settings/vat', json({ rateBasisPoints: 1800, effectiveFrom: '2025-01-01' }, auth, 'PUT'));
  const customer = await read(await h.app.request('/v1/customers', json({ name: `Haddad ${seq}` }, { ...auth, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Sale', currency: 'ILS' }, { ...auth, ...idem() })));
  const fixed = {
    projectId: project.id,
    amount: '1000.00',
    pricingBasis: 'VAT_EXCLUSIVE',
    vatTreatment: 'EXEMPT',
    agreementDate: '2026-10-01',
    paymentTerms: 'EOM',
    installments: [{ label: 'I1', amount: '1000.00', trigger: { type: 'DATE', date: '2026-10-25' } }],
  };
  const preview = await read(await h.app.request('/v1/agreements/preview', json(fixed, auth)));
  const agreement = (await read(await h.app.request('/v1/agreements', json({ ...fixed, previewToken: preview.previewToken }, { ...auth, ...idem() })))).agreement;
  const retained = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Retainer', currency: 'ILS' }, { ...auth, ...idem() })));
  const terms = { projectId: retained.id, monthlyAmount: '2000.00', pricingBasis: 'VAT_INCLUSIVE', startMonth: '2026-11', billingDay: 1, paymentTerms: 'EOM_15' };
  const retainerPreview = await read(await h.app.request('/v1/retainers/preview', json(terms, auth)));
  const retainer = (await read(await h.app.request('/v1/retainers', json({ ...terms, previewToken: retainerPreview.previewToken }, { ...auth, ...idem() })))).agreement;
  if (!agreement?.id || !retainer?.id) throw new Error('fixture: the agreement or the retainer was not created');
  return { org: org as { id: string }, auth, customer, project, agreement, retainer };
}

async function partner(h: Harness, organizationIds: string[]) {
  const [first, ...rest] = organizationIds;
  const email = `partner${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Nour Haddad', organizationId: first });
  for (const organizationId of rest) await h.app.request(`/admin/v1/users/${created.user.id}/memberships`, json({ organizationId }, admin));
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = (profile: string, extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profile, ...SAME_ORIGIN, ...extra });
  return Object.assign(as, { userId: created.user.id as string });
}

// ---- the inventory, read the way authenticate() reads it -------------------

interface Operation extends RouteAccess {
  key: string;
  method: string;
  path: string;
}

const INVENTORY: Operation[] = (() => {
  const { app } = harness();
  return [...buildRouteAccessIndex(app.openAPIRegistry.definitions, app.routes)]
    .filter(([key]) => key.split(' ')[1]!.startsWith('/v1/'))
    .map(([key, access]) => ({ key, method: key.split(' ')[0]!, path: key.split(' ')[1]!, ...access }));
})();
const SCOPED = INVENTORY.filter((op) => op.scopes.length > 0);
// MUT-1882: /v1/people/* is dark (404) without the payroll vault this harness leaves out; its session refusal is routes-people-directory.test.ts's.
const KEY_ONLY = SCOPED.filter((op) => op.principals.has('apiKey') && !op.principals.has('session') && !op.path.startsWith('/v1/people/'));
const SESSION_READS = SCOPED.filter((op) => op.principals.has('session') && op.method === 'GET');
/** Reads that write by design: the first category list seeds a preset (MUT-42 D2). */
const SEEDING_READS = new Set(['GET /v1/expense-categories']);

const grants = (access: Access, scope: string) => access === 'read-write' || (access === 'read' && scope.endsWith(':read'));
const malafatWrite = (op: Operation) =>
  op.scopes
    .filter((s) => s.endsWith(':write'))
    .map(domainOfScope)
    .find((d) => d !== undefined && matrixRow(d).writerOfRecord === 'MALAFAT');
const bigintSafe = (value: unknown) => JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
const accessOf = (c: Call): MethodAccess | undefined => (STORE_ACCESS as Record<string, Record<string, MethodAccess>>)[c.repo]?.[c.method];
const isWrite = (a: MethodAccess | undefined) => typeof a === 'object' && 'write' in a;
const writes = (calls: Call[]) => calls.filter((c) => isWrite(accessOf(c))).map((c) => `${c.repo}.${c.method}`);

/** Reads that refuse a request without these query parameters (MUT-478: a statement is in one currency). */
const REQUIRED_QUERY: Record<string, string> = { '/v1/customers/:customerId/statement': '?currency=ILS', '/v1/period-downloads/ticket': '?type=report&from=2026-10&to=2026-10', '/v1/period-downloads/documents-job': '?from=2026-10&to=2026-10', '/v1/issuing/uniform-file': '?from=2026-10-01&to=2026-10-31', '/v1/books-check/counts': '?month=2026-10', '/v1/summaries/vat': '?from=2026-10-01&to=2026-10-31', '/v1/summaries/books': '?from=2026-10-01&to=2026-10-31', '/v1/summaries/vat/rows': '?from=2026-10-01&to=2026-10-31&currency=ILS&side=output' };

function send(h: Harness, op: Operation, headers: Record<string, string>, ids: Record<string, string> = {}) {
  const path = op.path.replace(/:([A-Za-z]+)/g, (_m, name: string) => ids[name] ?? PLACEHOLDER) + (REQUIRED_QUERY[op.path] ?? '');
  return h.app.request(path, {
    method: op.method,
    headers: { 'content-type': 'application/json', 'idempotency-key': `w-${++ik}`, 'if-match': '1', ...headers },
    ...(op.method === 'GET' || op.method === 'DELETE' ? {} : { body: '{}' }),
  });
}


describe('every route sits inside the matrix', () => {
  it('reads a non-trivial inventory', () => {
    expect(KEY_ONLY.length).toBeGreaterThan(30);
    // The portal's 20 ledger reads (MUT-38), 5 expense reads (MUT-42), 2 conversion reads (MUT-161), 3 expense-group reads (MUT-267)
    // and 4 receipts-library reads (MUT-255), the streak (MUT-339), the vendor typeahead (MUT-254), Reports' activity (MUT-175)
    // the customer statement (MUT-478), the period totals (MUT-483), one profile's feed (MUT-575) and the period
    // download's mint (MUT-314), an expense's move preview (MUT-589), and the 5 issuing reads (MUT-568) the PDF view (MUT-640), the business lookup (MUT-642),
    // the invoicing setup and its logo (MUT-646), the styles list (MUT-570), the Tax Authority connection's status (MUT-571),
    // the invoices issued elsewhere and their files (MUT-647), and every client's balance (MUT-664), and the issuing rules read (MUT-743), and the 5 bills reads (MUT-308: bills, a bill, bill payments, a bill payment, payables), and the books check's 3 (MUT-1060: latest, counts; MUT-1061: a batch's summary), and the VAT summary's two (MUT-313), and the invoice inbox's 4 (MUT-507: list, counts, an item, its file), and the original email behind a receipt (MUT-1143), and the copies address and its recent emails (MUT-1297), and Needs receipt, mounted whatever BANK_STATEMENTS says since MUT-1448, and MUT-1472's payment accounts (list, one) and a vendor's last payment, and To review's two (MUT-1489: list, counts), and the VAT period (MUT-1486), and MUT-1443's cheques (list, one), and the signature and stamp images (MUT-1633), and MUT-1651's Without receipt and Without document buckets, and MUT-1483's To confirm (cheque intakes) and MUT-1800's three supplier-credit reads (list, one, suggest), and MUT-1662's Written off list, and MUT-1599's internal notes, and MUT-1990's Suppliers list, and MUT-201's operations lookup.
    // MUT-2071: the books balances (GET /v1/summaries/books), a read; MUT-1975: one quote read; MUT-1883: the business brand; MUT-1795: the VAT at risk.
    // MUT-2176: GET /v1/issuing/paper-matches is one more session read.
    // Two reads merged on 2026-12-18 without this count (it read 115 on mac-main); MUT-2012: the business papers' three reads (list, history, file; dark here, 404); MUT-2008: the repeat schedules' three reads (list, one, issue-start); MUT-2007: the saved items' list (dark here, 404).
    // MUT-2057: the cheque return reasons (pack data) make 123.
    // MUT-2274: the business's ways to pay and a customer's (dark here, 404) make 125.
    // MUT-2219 gaps: a document's repeat (GET /v1/issued-documents/{documentId}/repeat) makes 126.
    // MUT-2217 gaps: the order number suggestion (GET /v1/issuing/order-ref-suggestion; dark here, 404) makes 127.
    // MUT-2251 entity homes: one supplier (GET /v1/vendors/{vendorId}) makes 128.
    // MUT-1322: withholding tax per client (GET /v1/summaries/withholding) makes 129.
    // MUT-2322: the collections reads (policy, the list; dark here, 404) and a customer's collections make 132.
    // MUT-2323: an evidence file (GET /v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}/file) makes 133.
    // MUT-2386: the income amounts read.
    // MUT-1751: the profile's entitlements (GET /v1/entitlements) make 135.
    // MUT-1274: the day close's three reads (the X, the list, one Z) make 138.
    // MUT-1640: the documents zip job's status (dark here, 404) makes 139.
    // MUT-1515..1517: the budget reads (dark here, 404) make 147.
    // MUT-2452: Pay yourself's two reads, the list and one (dark here, 404), make 149.
    // MUT-2551: the Suppliers list (GET /v1/suppliers/overview) makes 150.
    // MUT-2550: a confirmed statement's rows (GET /v1/bank-statements/reads/{readId}/rows) make 151.
    // MUT-2547: Unassigned and its count make 153.
    // MUT-2545: the quotes page, a quote's rounds and an unsent quote make 156.
    // MUT-2400: the accountant's custom document types (GET /v1/business-papers/types; dark here, 404) make 157.
    // MUT-2767: one section of Waiting for you, whole (GET /v1/waiting/{source}), makes 159.
    // MUT-2560: payments that may be the same money (GET /v1/payments/lookalikes) make 160.
    // MUT-2817: each month's five steps (GET /v1/books/months) make 161.
    // MUT-2799: the documents without an allocation number (GET /v1/issued-documents/without-allocation) make 162.
    // MUT-2829: what to ask before a receipt is issued (GET /v1/issuing/recorded-money) makes 163, and what became of an issue whose answer was lost (GET /v1/issuing/requests/{idempotencyKey}) makes 164.
    // MUT-2891: the names and the logo every member reads (GET /v1/business-brand/names, /logo) make 166.
    expect(SESSION_READS.length).toBe(166);
  });

  it.each(SCOPED.map((op) => [op.key, op] as const))('%s: each scope is a matrix row, granted by every principal it declares', (_key, op) => {
    for (const scope of op.scopes) {
      const domain = domainOfScope(scope);
      expect(domain, scope).toBeDefined();
      const row = matrixRow(domain!);
      // MUT-65: a session's access to the three profile-dependent domains depends on the profile, not a single matrix row — granted if either profile state grants it.
      if (op.principals.has('session')) {
        const grantedToSession = grants(sessionAccessFor(domain!, null), scope) || grants(sessionAccessFor(domain!, 'MALAFAT'), scope);
        expect(grantedToSession, `session ${scope}`).toBe(true);
      }
      if (op.principals.has('apiKey')) expect(grants(row.apiKey, scope), `apiKey ${scope}`).toBe(true);
    }
  });
});

describe('a session on a key-only operation (hosted-portal.md §5 layer 2)', () => {
  let h: Harness;
  let a: Awaited<ReturnType<typeof firm>>;
  let b: Awaited<ReturnType<typeof firm>>;
  let c: Awaited<ReturnType<typeof firm>>;
  let as: Awaited<ReturnType<typeof partner>>;

  beforeAll(async () => {
    h = harness();
    a = await firm(h, { malafat: true });
    b = await firm(h, { malafat: false });
    c = await firm(h, { malafat: true }); // not a member
    as = await partner(h, [a.org.id, b.org.id]);
  });

  it.each(KEY_ONLY.map((op) => [op.key, op] as const))('%s', async (_key, op) => {
    const domain = malafatWrite(op);
    for (const [profile, writer] of [
      [a.org.id, 'MALAFAT'],
      [b.org.id, null],
      [c.org.id, null], // a non-member's writer of record is never revealed
    ] as const) {
      h.calls.length = 0;
      const res = await send(h, op, as(profile));
      const body = await read(res);
      expect(res.status, profile).toBe(403);
      if (domain) {
        expect(body.error.code).toBe('READ_ONLY_PROFILE');
        expect(body.error.details).toEqual({ domain, writerOfRecord: writer });
      } else {
        expect(body.error.code).toBe('PRINCIPAL_NOT_ACCEPTED');
        expect(body.error.details).toBeUndefined();
      }
      expect(writes(h.calls)).toEqual([]);
    }
  });

  /** MUT-339: the streak is personal-profile only, so on this firm it is 409 NOT_PERSONAL (its 200: streak-routes.test.ts). */
  // MUT-568: issuing is switched off (404) on a profile whose owner lacks `invoicing`, as on this operator firm (its 200: routes-issuing.test.ts); MUT-1651's Without document is gated the same way.
  // MUT-2560: the lookalikes need the amount and day they compare with, so sent bare it is a 422 too.
  // MUT-642: the business lookup needs ?number=, so sent bare it is a 422 before anything else; so does the supplier-credits suggestion (a receiptId or creditId, MUT-1800).
  // MUT-507: the invoice inbox and (MUT-1297) its copies address are a Business profile's (403 PROFILE_KIND_NOT_ALLOWED on a firm; their 200: routes-income-invoices and routes-invoice-copies tests).
  const okOn = (op: { path: string }) => (op.path === '/v1/expenses/streak' ? 409 : /^\/v1\/(issuer|issuing|issued-documents|documents-due|income\/without-document|income\/amounts|business-papers|repeat-schedules|saved-items|own-withdrawals|budgets|profile\/fiscal-year|pay-methods|collections|quotes|period-downloads\/documents-job)/.test(op.path) ? 404 : op.path === '/v1/business-brand/logo' ? 404 : op.path === '/v1/business-lookup' || op.path === '/v1/payments/lookalikes' || op.path === '/v1/supplier-credits/suggest' ? 422 : op.path.startsWith('/v1/income-invoices') || op.path.startsWith('/v1/invoice-copies') ? 403 : 200);

  it.each(SESSION_READS.filter((op) => !op.path.includes(':')).map((op) => [op.key, op] as const))('%s answers 200 to a session (a read row)', async (_key, op) => {
    expect((await send(h, op, as(a.org.id))).status).toBe(okOn(op));
  });
});

describe('the acceptance criteria’s entity writes, refused with nothing written', () => {
  let h: Harness;
  let a: Awaited<ReturnType<typeof firm>>;
  let as: Awaited<ReturnType<typeof partner>>;
  let receivableId: string;
  let installmentId: string;

  beforeAll(async () => {
    h = harness();
    a = await firm(h, { malafat: true });
    const detail = await read(await h.app.request(`/v1/agreements/${a.agreement.id}`, { headers: a.auth }));
    installmentId = detail.installments[0].id;
    h.clock.now = new Date('2026-10-26T09:00:00Z');
    receivableId = (await read(await h.app.request('/v1/receivables', { headers: a.auth }))).items[0].id;
    as = await partner(h, [a.org.id]);
    // MUT-712: money on a Malafat firm is the role's; a Submitter holds none of it, so these stay refused.
    await reroleMember(h.base, as.userId, a.org.id, 'SUBMITTER');
  });

  const cases: Array<[label: string, path: () => string, body: () => unknown, domain: string]> = [
    ['income: an agreement', () => '/v1/agreements', () => ({ projectId: a.project.id, amount: '500.00', previewToken: 'x' }), 'agreements'],
    ['income: posting an installment', () => `/v1/installments/${installmentId}/trigger`, () => ({}), 'agreements'],
    ['receivable: a credit', () => `/v1/receivables/${receivableId}/credits`, () => ({ amount: '10.00', reason: 'Goodwill' }), 'payments'],
    ['payment: recording one', () => '/v1/payments', () => ({ customerId: a.customer.id, currency: 'ILS', amount: '100.00', receivedOn: '2026-10-26' }), 'payments'],
    ['customer: creating one', () => '/v1/customers', () => ({ name: 'New client' }), 'customers'],
    // MUT-65
    ['project: creating one', () => '/v1/projects', () => ({ customerId: a.customer.id, name: 'New matter', currency: 'ILS' }), 'projects'],
    ['income: Owed, with client', () => '/v1/income', () => ({ kind: 'owed', amount: '50.00', currency: 'ILS', occurredOn: '2026-10-26', customerId: a.customer.id }), 'capture'],
    ['receivable: settle', () => `/v1/receivables/${receivableId}/settle`, () => ({}), 'payments'],
  ];

  it.each(cases)('%s → 403 READ_ONLY_PROFILE', async (_label, path, body, domain) => {
    h.calls.length = 0;
    const res = await h.app.request(path(), json(body(), { ...as(a.org.id), ...idem() }));
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { domain, writerOfRecord: 'MALAFAT' } });
    expect(writes(h.calls)).toEqual([]);
  });

  // MUT-642: PATCH /v1/customers/{id} opened to sessions; a Malafat-fed profile still refuses it.
  it('customer: updating one (VAT number) → 403 READ_ONLY_PROFILE', async () => {
    h.calls.length = 0;
    const res = await h.app.request(`/v1/customers/${a.customer.id}`, json({ taxId: '516123452' }, { ...as(a.org.id), 'if-match': '1' }, 'PATCH'));
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { domain: 'customers', writerOfRecord: 'MALAFAT' } });
    expect(writes(h.calls)).toEqual([]);
  });

  // MUT-61's one intended change to this table: Received is no longer refused by the matrix (the capture row admits
  // it), but a Malafat-fed profile's client rule still refuses this body before anything is written.
  it('income: Received by a Submitter → 403 READ_ONLY_PROFILE by role, nothing written (MUT-712; MUT-61 had a 422 here)', async () => {
    h.calls.length = 0;
    const res = await h.app.request('/v1/income', json({ kind: 'received', amount: '50.00', currency: 'ILS', occurredOn: '2026-10-26' }, { ...as(a.org.id), ...idem() }));
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { domain: 'capture', role: 'SUBMITTER' } });
    expect(writes(h.calls)).toEqual([]);
  });
});

describe('the escape hatch', () => {
  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sources(full);
      return full.endsWith('.ts') ? [full] : [];
    });
  }
  /** One entry per matching line of code (comments are not call sites). */
  const callSites = (pattern: RegExp) =>
    sources(SRC)
      .flatMap((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && pattern.test(line))
          .map(() => relative(SRC, file)),
      )
      .sort();

  it('unguarded() is called only by lazyPostingOf', () => {
    expect(callSites(/(?<!function )\bunguarded\(/)).toEqual(['auth/middleware.ts']);
  });

  it('lazyPostingOf() is called only by the session-reachable reads that post', () => {
    expect(callSites(/(?<!function )\blazyPostingOf\(/)).toEqual([
      'routes/agreements.ts',
      'routes/agreements.ts',
      'routes/customers.ts',
      // MUT-664: GET /v1/customer-balances.
      'routes/customers.ts',
      // MUT-2612: GET /v1/matters bills what is due, as the summaries do.
      'routes/matters.ts',
      // MUT-1452: POST /v1/close bills what is due before it closes the month.
      'routes/month-close.ts',
      // MUT-718: a person's allocation-engine write (create, allocate, correct) bills due items first, as SYSTEM, as a session read does.
      'routes/payments.ts',
      'routes/receivables.ts',
      'routes/records-export.ts',
      'routes/retainers.ts',
      // MUT-665: POST /v1/customers/{id}/statement/pdf (a read; an accountant prints it too).
      'routes/statements.ts',
      'routes/summaries.ts',
      'routes/summaries.ts',
      'routes/summaries.ts',
      'routes/summaries.ts',
      // MUT-483: GET /v1/summaries/period.
      'routes/summaries.ts',
    ]);
  });
});

describe('lazy posting on a person-level read (MUT-447 review)', () => {
  it('is SYSTEM for a signed-in person with no selected profile, and refused with neither', async () => {
    const { lazyPostingOf } = await import('../auth/middleware.js');
    const { MemoryLedgerStore } = await import('../repositories/memory.js');
    const store = new MemoryLedgerStore();
    const context = (vars: Record<string, unknown>) => ({ get: (key: string) => vars[key] }) as Parameters<typeof lazyPostingOf>[0];
    expect(lazyPostingOf(context({ identity: { user: { id: 'u' } }, requestId: 'r' }), store).actor).toEqual({ actorType: 'SYSTEM', actorId: null, requestId: 'r' });
    expect(() => lazyPostingOf(context({ requestId: 'r' }), store)).toThrow(/does not accept this kind of credential/);
  });
});

describe('lazy posting during a session read is a system act (ADR-037 decision 8)', () => {
  const LAZY: Array<[route: string, path: (f: Awaited<ReturnType<typeof firm>>) => string, posts: { installment: number; charge: number }]> = [
    ['GET /v1/summaries/organization', () => '/v1/summaries/organization', { installment: 1, charge: 1 }],
    ['GET /v1/summaries/period', () => '/v1/summaries/period', { installment: 1, charge: 1 }],
    ['GET /v1/summaries/customers/{customerId}', (f) => `/v1/summaries/customers/${f.customer.id}`, { installment: 1, charge: 1 }],
    ['GET /v1/customers/{customerId}/statement', (f) => `/v1/customers/${f.customer.id}/statement?currency=ILS`, { installment: 1, charge: 1 }],
    ['GET /v1/customer-balances', () => '/v1/customer-balances', { installment: 1, charge: 1 }],
    ['GET /v1/summaries/projects/{projectId}', (f) => `/v1/summaries/projects/${f.project.id}`, { installment: 1, charge: 1 }],
    ['GET /v1/matters', () => '/v1/matters', { installment: 1, charge: 1 }],
    ['GET /v1/receivables', () => '/v1/receivables', { installment: 1, charge: 1 }],
    ['GET /v1/agreements', () => '/v1/agreements', { installment: 1, charge: 1 }],
    ['GET /v1/agreements/{agreementId}', (f) => `/v1/agreements/${f.agreement.id}`, { installment: 1, charge: 1 }],
    ['GET /v1/retainers/{agreementId}/charges', (f) => `/v1/retainers/${f.retainer.id}/charges`, { installment: 0, charge: 1 }],
  ];

  it('no other session read posts anything', async () => {
    const h = harness();
    const f = await firm(h, { malafat: true });
    h.clock.now = new Date('2026-11-02T09:00:00Z');
    const as = await partner(h, [f.org.id]);
    const lazy = new Set(LAZY.map(([route]) => route));
    const others = SESSION_READS.filter((op) => !lazy.has(op.key.replace(/:([A-Za-z]+)/g, '{$1}')));
    expect(others).toHaveLength(SESSION_READS.length - LAZY.length);
    for (const op of others) {
      h.calls.length = 0;
      await send(h, op, as(f.org.id), { customerId: f.customer.id, projectId: f.project.id, agreementId: f.agreement.id });
      expect(writes(h.calls), op.key).toEqual(SEEDING_READS.has(op.key) ? ['expenseCategories.seed'] : []);
    }
  });

  it.each(LAZY)('%s posts what fell due once, as SYSTEM, on a Malafat-fed profile', async (_route, path, posts) => {
    const h = harness();
    const f = await firm(h, { malafat: true });
    h.clock.now = new Date('2026-11-02T09:00:00Z');
    const as = await partner(h, [f.org.id]);

    for (let i = 0; i < 2; i++) expect((await h.app.request(path(f), { headers: as(f.org.id) })).status).toBe(200);

    const rows = (await h.base.audit.list(f.org.id, {}, { limit: 500, cursor: null })).items;
    const posted = rows.filter((e) => e.action === 'installment.posted' || e.action === 'retainer.charged');
    expect(posted.filter((e) => e.action === 'installment.posted')).toHaveLength(posts.installment);
    expect(posted.filter((e) => e.action === 'retainer.charged')).toHaveLength(posts.charge);
    for (const e of posted) expect(e).toMatchObject({ actorType: 'SYSTEM', actorId: null });
    // The person's own two acts (MUT-235: setting their password through the link, then signing in); the reads add none.
    expect(rows.filter((e) => e.actorType === 'USER').map((e) => e.action).sort()).toEqual(['user.password_set', 'user.signed_in']);
  });
});

describe('switching profiles never leaks one profile’s figures into another (asserted at the query layer)', () => {
  let h: Harness;
  let a: Awaited<ReturnType<typeof firm>>;
  let b: Awaited<ReturnType<typeof firm>>;
  let as: Awaited<ReturnType<typeof partner>>;

  beforeAll(async () => {
    h = harness();
    a = await firm(h, { malafat: true });
    b = await firm(h, { malafat: false });
    h.clock.now = new Date('2026-11-02T09:00:00Z');
    as = await partner(h, [a.org.id, b.org.id]);
  });

  it('lists each profile’s own customers, and customers.list only ever receives the header’s organization', async () => {
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ] as const) {
      h.calls.length = 0;
      const page = await read(await h.app.request('/v1/customers', { headers: as(mine.org.id) }));
      expect(page.items.map((x: Loose) => x.id)).toEqual([mine.customer.id]);
      const lists = h.calls.filter((call) => call.repo === 'customers' && call.method === 'list');
      expect(lists.length).toBeGreaterThan(0);
      for (const call of lists) expect(call.args[0]).toBe(mine.org.id);
      expect((await h.app.request(`/v1/customers/${theirs.customer.id}`, { headers: as(mine.org.id) })).status).toBe(404);
    }
  });

  it.each(SESSION_READS.map((op) => [op.key, op] as const))(
    '%s: the other profile’s organization id never reaches the store',
    async (_key, op) => {
      for (const [mine, theirs] of [
        [a, b],
        [b, a],
      ] as const) {
        h.calls.length = 0;
        const ids = { customerId: mine.customer.id, projectId: mine.project.id, agreementId: op.path.startsWith('/v1/retainers') ? mine.retainer.id : mine.agreement.id };
        const res = await send(h, op, as(mine.org.id), ids);
        // MUT-339: the streak refuses a firm profile with 409 NOT_PERSONAL, before any store read. MUT-589: the move
        // preview needs ?profileId= (the target, which it reads by design), so sent bare it is a 422 before any read.
        // MUT-2323: the evidence file's {currency} placeholder is a 422 before any read.
        // MUT-507: the invoice inbox is a business's own, so a firm gets 403 PROFILE_KIND_NOT_ALLOWED before any read.
        // MUT-2767: the placeholder is no section name, so /v1/waiting/:source is a 422 before any read (the walk below names real ones).
        expect([200, 404, ...(op.path === '/v1/expenses/streak' ? [409] : []), ...(op.path.endsWith('/move-preview') || op.path.endsWith('/convert-start') || op.path.endsWith('/issue-start') || op.path === '/v1/business-lookup' || op.path === '/v1/payments/lookalikes' || op.path === '/v1/supplier-credits/suggest' || op.path.includes('/collections/') ? [422] : []), ...(op.path.startsWith('/v1/income-invoices') || op.path.startsWith('/v1/invoice-copies') ? [403] : []), ...(op.path.startsWith('/v1/business-papers/') ? [422] : []), ...(op.path === '/v1/waiting/:source' ? [422] : [])], op.key).toContain(res.status);
        const leaked = h.calls.filter((call) => bigintSafe(call.args).includes(theirs.org.id)).map((call) => `${call.repo}.${call.method}`);
        expect(leaked).toEqual([]);
      }
    },
  );

  it('MUT-1170: a documents mint writes nothing, and the other profile’s organization id never reaches the store', async () => {
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ] as const) {
      h.calls.length = 0;
      const res = await h.app.request('/v1/period-downloads/ticket?type=documents&from=2026-10&to=2026-10', { headers: as(mine.org.id) });
      expect(res.status).toBe(200);
      expect(writes(h.calls)).toEqual([]);
      expect(h.calls.filter((call) => bigintSafe(call.args).includes(theirs.org.id)).map((call) => `${call.repo}.${call.method}`)).toEqual([]);
    }
  });
});

// MUT-2767: the section reads with a real section name. To issue and To attach open only where the person may issue and
// invoicing is on, and which of the two follows where the business issues, so the walk above can't reach them.
describe('a section of Waiting for you reads the header’s profile, never the other one', () => {
  it('GET /v1/waiting/:source, for every section', async () => {
    const h = harness({ invoicingForAll: true });
    const a = await firm(h, { malafat: false });
    const b = await firm(h, { malafat: false });
    h.clock.now = new Date('2026-11-02T09:00:00Z');
    const as = await partner(h, [a.org.id, b.org.id]);
    // An operator's firm has no owner, and invoicing goes by the owner: seat one, the way reroleMember re-roles.
    const orgs = (h.base as unknown as { orgs: Map<string, object> }).orgs;
    for (const id of [a.org.id, b.org.id]) orgs.set(id, { ...orgs.get(id), ownerUserId: as.userId });
    const answers = async (source: string, mine: string, theirs: string) => {
      h.calls.length = 0;
      const res = await h.app.request(`/v1/waiting/${source}`, { headers: as(mine) });
      expect(h.calls.filter((call) => bigintSafe(call.args).includes(mine)).length).toBeGreaterThan(0);
      expect(h.calls.filter((call) => bigintSafe(call.args).includes(theirs)).map((call) => `${call.repo}.${call.method}`)).toEqual([]);
      return res.status;
    };
    for (const [mine, theirs] of [
      [a.org.id, b.org.id],
      [b.org.id, a.org.id],
    ] as const) {
      expect(await answers('needs_receipt', mine, theirs)).toBe(200);
      expect(await answers('to_issue', mine, theirs)).toBe(200);
      const organization = (await h.base.organizations.getById(mine))!;
      const switched = await h.base.organizations.updateOwned(mine, as.userId, organization.version, { issuesInvoicesElsewhere: true }, null, h.clock.now, { actorId: as.userId, requestId: null, fields: ['issuesInvoicesElsewhere'], preset: null });
      expect(switched.kind).toBe('updated');
      expect(await answers('to_attach', mine, theirs)).toBe(200);
    }
    expect([...WAITING_SECTIONS]).toEqual(['to_issue', 'to_attach', 'needs_receipt']);
  });
});
