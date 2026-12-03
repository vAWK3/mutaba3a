import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { ENGINE_VERSION } from '../books-check/types.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1060 (epic MUT-1055): the books check's routes. The switch (404 and no Me field while off), access by the payer's
 * plan (full, counts for no plan and a running trial, none for a firm's submitter), a run and its report, one run at a
 * time (202), month counts, the receipts' `checks`, and logs that carry no amount or vendor name.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const VENDOR = 'Zzsecretvendor Trading';

function harness(opts: { booksCheck?: boolean; verifier?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const lines: string[] = [];
  const clock = { now: new Date('2026-12-03T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    ...(opts.booksCheck === false ? {} : { booksCheck: { fx: null } }),
    // MUT-1061: the job's OIDC check, standing in for Google's (the token is the word "google").
    ...(opts.verifier ? { receiptReadVerifier: { verify: async (header: string | undefined) => header === 'Bearer google' } } : {}),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, storage, clock, lines };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

async function signIn(h: Harness, email: string, password: string) {
  const res = await h.app.request('/v1/sessions', json({ email, password }, SAME_ORIGIN));
  return new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
}

/** A person on their personal profile; `tier` grants a paid plan, null leaves them with none. */
async function personOn(h: Harness, tier: 'SOLO' | 'BUSINESS' | null) {
  const email = `rana${++seq}@shop.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Rana', locale: 'en', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const userId = created.user.id as string;
  if (tier) expect((await h.app.request('/admin/v1/billing/grants', json({ userId, tier, reason: 'MUT-1060 test' }, admin))).status).toBe(201);
  const token = await signIn(h, email, created.password);
  const profileId = created.personalProfile.id as string;
  const as = (extra: Record<string, string> = {}) => ({ cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': profileId, ...SAME_ORIGIN, ...extra });
  return { userId, profileId, as, me: () => ({ cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN }) };
}

/** A To-review receipt read as ILS 42.00 from VENDOR on 2026-11-20, and the expense typed for it. */
async function seedMatch(h: Harness, p: Awaited<ReturnType<typeof personOn>>) {
  const expense = await read(await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-21', amount: '42.00', currency: 'ILS', vendor: VENDOR }, p.as(idem()))));
  const suggested = {
    readerVersion: 'phone-1.0',
    date: { value: '2026-11-20', source: 'ocr', confidence: 0.9 },
    totalMinor: { value: '4200', source: 'ocr', confidence: 0.9 },
    currency: { value: 'ILS', source: 'ocr', confidence: 1 },
    vendorName: { value: VENDOR, source: 'ocr', confidence: 0.9 },
  };
  const started = await read(await h.app.request('/v1/receipts/uploads', json({ filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 1000, suggested }, p.as(idem()))));
  h.storage.put(keyOf(started.upload.url), { sizeBytes: 1000, contentType: 'application/pdf' });
  expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: p.as() })).status).toBe(200);
  return { expenseId: expense.id as string, receiptId: started.receipt.id as string };
}

const run = (h: Harness, headers: Record<string, string>) => h.app.request('/v1/books-check/runs', { method: 'POST', headers });

describe('MUT-1060 the switch', () => {
  it('BOOKS_CHECK off: every route 404, no booksCheck in Me, no checks on receipts', async () => {
    const h = harness({ booksCheck: false });
    const p = await personOn(h, 'SOLO');
    const { receiptId } = await seedMatch(h, p);
    expect((await run(h, p.as())).status).toBe(404);
    expect((await h.app.request('/v1/books-check/latest', { headers: p.as() })).status).toBe(404);
    expect((await h.app.request('/v1/books-check/counts?month=2026-11', { headers: p.as() })).status).toBe(404);
    expect((await read(await h.app.request('/v1/me', { headers: p.me() }))).booksCheck).toBeUndefined();
    expect((await read(await h.app.request(`/v1/receipts/${receiptId}`, { headers: p.as() }))).checks).toBeUndefined();
  });
});

describe('MUT-1060 a paid plan: the full report', () => {
  it('runs, stores the report, and lists the match; receipts carry the finding; month counts count it', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { expenseId, receiptId } = await seedMatch(h, p);
    expect(await read(await h.app.request('/v1/me', { headers: p.me() }))).toMatchObject({ booksCheck: { access: 'full' } });

    const before = await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    expect(before).toEqual({ access: 'full', nextPlan: null, run: null, running: false, findings: [] });

    const ran = await run(h, p.as());
    expect(ran.status).toBe(201);
    const { run: done } = await read(ran);
    expect(done).toMatchObject({ trigger: 'ON_DEMAND', status: 'DONE', counts: { byRule: { R5: 1, R7: 1 }, exact: 1, suggested: 1 } });
    // R7: the expense was typed with no category, and its vendor has none to offer.

    const latest = await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    expect(latest).toMatchObject({ access: 'full', running: false, run: { id: done.id } });
    expect(latest.findings.map((f: Loose) => [f.rule, f.action])).toEqual([
      ['R5', 'FILE_ONTO'],
      ['R7', 'OPEN_EXPENSE'],
    ]);
    expect(latest.findings.slice(0, 1)).toEqual([
      expect.objectContaining({ rule: 'R5', confidence: 'EXACT', action: 'FILE_ONTO', actionArgs: { receiptId, expenseId }, receiptIds: [receiptId], expenseIds: [expenseId], subjectOn: '2026-11-20' }),
    ]);

    const detail = await read(await h.app.request(`/v1/receipts/${receiptId}`, { headers: p.as() }));
    expect(detail.checks).toEqual([{ rule: 'R5', findingId: latest.findings[0].id, confidence: 'EXACT', action: 'FILE_ONTO', candidates: [expect.objectContaining({ expenseId, amountMatch: 'exact' })] }]);
    const list = await read(await h.app.request('/v1/receipts?filingStatus=TO_REVIEW', { headers: p.as() }));
    expect(list.items[0].checks).toEqual(detail.checks);

    expect(await read(await h.app.request('/v1/books-check/counts?month=2026-11', { headers: p.as() }))).toMatchObject({ access: 'full', month: '2026-11', counts: { R5: 1, R3: 0 } });
    expect((await read(await h.app.request('/v1/books-check/counts?month=2026-10', { headers: p.as() }))).counts.R5).toBe(0);
    expect((await h.app.request('/v1/books-check/counts?month=2026-13', { headers: p.as() })).status).toBe(422);
  });

  it('a run already going is returned with 202, and no second one starts', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const going = await h.store.booksCheck.startRun({ organizationId: p.profileId, trigger: 'BATCH', uploadBatchId: null, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: h.clock.now }, new Date(0));
    const res = await run(h, p.as());
    expect(res.status).toBe(202);
    expect((await read(res)).run).toMatchObject({ id: going.run.id, status: 'RUNNING' });
    expect(await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }))).toMatchObject({ run: null, running: true });
  });

  it('logs carry ids, rules and counts, never the amount or the vendor', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    await seedMatch(h, p);
    h.lines.length = 0;
    await run(h, p.as());
    const logged = h.lines.join('\n');
    expect(logged).toContain('books_check_run');
    expect(logged).not.toMatch(/zzsecretvendor/i);
    expect(logged).not.toMatch(/42\.00|4200/);
  });
});

describe('MUT-1060 counts only: no plan, or a running trial', () => {
  it('no plan: the run happens, the report is counts per rule and the next plan, never a finding', async () => {
    const h = harness();
    const p = await personOn(h, null);
    const { receiptId } = await seedMatch(h, p);
    expect((await read(await h.app.request('/v1/me', { headers: p.me() }))).booksCheck).toEqual({ access: 'counts' });
    expect((await run(h, p.as())).status).toBe(201);
    const latest = await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    expect(latest).toMatchObject({ access: 'counts', nextPlan: 'solo', run: { counts: { byRule: { R5: 1 } } } });
    expect(latest.findings).toBeUndefined();
    expect((await read(await h.app.request(`/v1/receipts/${receiptId}`, { headers: p.as() }))).checks).toEqual([{ rule: 'R5' }]);
  });

  it('a running trial is not paid', async () => {
    const h = harness();
    const p = await personOn(h, null);
    await h.store.billing.setTrialStart(p.userId, h.clock.now);
    expect((await read(await h.app.request('/v1/me', { headers: p.me() }))).booksCheck).toEqual({ access: 'counts' });
    expect(await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }))).toMatchObject({ access: 'counts', nextPlan: 'solo' });
  });
});

describe('MUT-1060 a firm', () => {
  it('a SUBMITTER gets 403 ROLE_NOT_PERMITTED', async () => {
    const h = harness();
    const firm = await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
    await h.app.request('/admin/v1/billing/grants', json({ organizationId: firm.id, tier: 'FIRM', reason: 'MUT-1060 test' }, admin));
    const owner = await provisionUser(h.app, { email: `rana${++seq}@firm.ps`, displayName: 'Rana', organizationId: firm.id, locale: 'en' });
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [owner.user.id] }, admin, 'PATCH'))).status).toBe(200);
    const email = `omar${++seq}@firm.ps`;
    const created = await provisionUser(h.app, { email, displayName: 'Omar', organizationId: firm.id, locale: 'en' });
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${created.user.id}/role`, json({ role: 'SUBMITTER' }, admin, 'PUT'))).status).toBe(200);
    const token = await signIn(h, email, created.password);
    const omar = { cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': firm.id, ...SAME_ORIGIN };
    const refused = await h.app.request('/v1/books-check/latest', { headers: omar });
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.code).toBe('ROLE_NOT_PERMITTED');
    expect((await run(h, omar)).status).toBe(403);
  });
});

describe('MUT-1061 a batch', () => {
  async function uploadInBatch(h: Harness, p: Awaited<ReturnType<typeof personOn>>, batchId: string) {
    const started = await read(await h.app.request('/v1/receipts/uploads', json({ filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 1000, batchId }, p.as(idem()))));
    h.storage.put(keyOf(started.upload.url), { sizeBytes: 1000, contentType: 'application/pdf' });
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: p.as() })).status).toBe(200);
    return started.receipt.id as string;
  }

  it('GET /v1/books-check/batches/{id}: reading until its run is done, then N matched · M need you, counts only', async () => {
    const h = harness();
    const p = await personOn(h, null);
    const batchId = '5f0c9a3e-8b1d-4c2e-9f6a-7d3b2e1c0a99';
    const ids = [await uploadInBatch(h, p, batchId), await uploadInBatch(h, p, batchId), await uploadInBatch(h, p, batchId)];
    const url = `/v1/books-check/batches/${batchId}`;
    expect(await read(await h.app.request(url, { headers: p.as() }))).toEqual({ state: 'reading', total: 3, matched: 0, needYou: 0 });
    const { run } = await h.store.booksCheck.startRun({ organizationId: p.profileId, trigger: 'BATCH', uploadBatchId: batchId, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: h.clock.now }, new Date(0));
    const finding = { rule: 'R5' as const, confidence: 'SUGGESTED' as const, subjectKey: `R5:r:${ids[0]}:e:x`, dataFingerprint: 'f'.repeat(64), subjectOn: null, refs: { receiptIds: [ids[0]!], expenseIds: [], candidates: [] }, action: 'FILE_ONTO' as const, actionArgs: {} };
    await h.store.booksCheck.finishRun(run.id, [finding], { byRule: { R1: 0, R2: 0, R3: 2, R4: 0, R5: 1, R6: 0, R7: 0 }, exact: 0, suggested: 3, fxSkipped: 0 }, h.clock.now);
    expect(await read(await h.app.request(url, { headers: p.as() }))).toEqual({ state: 'done', total: 3, matched: 1, needYou: 2 });
    expect((await h.app.request('/v1/books-check/batches/0b0e5c2a-1d47-4d8f-9a3e-2f6c1b7d9e10', { headers: p.as() })).status).toBe(404);
  });

  it('the job takes Google OIDC only; a run already done answers none; off, it is 404', async () => {
    const h = harness({ verifier: true });
    const p = await personOn(h, 'SOLO');
    const job = (auth: string, runId: string) => h.app.request('/jobs/v1/books-check/run', json({ runId }, { authorization: auth }));
    const { run } = await h.store.booksCheck.startRun({ organizationId: p.profileId, trigger: 'BATCH', uploadBatchId: '5f0c9a3e-8b1d-4c2e-9f6a-7d3b2e1c0a98', engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: h.clock.now }, new Date(0));
    expect((await job('Bearer nope', run.id)).status).toBe(401);
    const ran = await job('Bearer google', run.id);
    expect(ran.status).toBe(200);
    expect(await read(ran)).toEqual({ status: 'done' });
    expect(await read(await job('Bearer google', run.id))).toEqual({ status: 'none' });
    expect((await h.store.booksCheck.getRun(run.id))?.status).toBe('DONE');
    const off = harness({ booksCheck: false, verifier: true });
    expect((await off.app.request('/jobs/v1/books-check/run', json({ runId: run.id }, { authorization: 'Bearer google' }))).status).toBe(404);
  });
});

describe('MUT-1094 fixes over HTTP', () => {
  const post = (h: Harness, headers: Record<string, string>, path: string, key = `key-mut1094-${++seq}`) => h.app.request(path, { method: 'POST', headers: { ...headers, 'idempotency-key': key } });

  it('apply files the receipt (replayed with the same key: the same answer), then 409 BOOKS_CHECK_STALE; Fix all and its Undo', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { expenseId, receiptId } = await seedMatch(h, p);
    await run(h, p.as());
    const latest = await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    const r5 = latest.findings.find((f: Loose) => f.rule === 'R5');
    const first = await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, 'same-key');
    expect(first.status).toBe(200);
    const body = await read(first);
    expect(body).toEqual({ finding: expect.objectContaining({ id: r5.id, status: 'APPLIED' }), affected: { receipts: [receiptId], expenses: [expenseId] } });
    expect(await read(await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, 'same-key'))).toEqual(body);
    const again = await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`);
    expect(again.status).toBe(409);
    expect((await read(again)).error.code).toBe('BOOKS_CHECK_STALE');
    expect((await read(await h.app.request(`/v1/receipts/${receiptId}`, { headers: p.as() }))).filingStatus).toBe('FILED');
    expect(await read(await post(h, p.as(), `/v1/books-check/findings/${r5.id}/undo`))).toEqual({ undone: true });
    expect((await read(await h.app.request(`/v1/receipts/${receiptId}`, { headers: p.as() }))).filingStatus).toBe('TO_REVIEW');

    const next = (await read(await run(h, p.as()))).run;
    const fix = await read(await post(h, p.as(), `/v1/books-check/runs/${next.id}/fix-all`));
    expect(fix.applied.map((a: Loose) => a.finding.rule)).toEqual(['R5']);
    expect(fix.skipped).toEqual([]);
    expect(await read(await post(h, p.as(), `/v1/books-check/fix-alls/${fix.fixAll.id}/undo`))).toEqual({ undone: [fix.applied[0].finding.id], notUndone: [] });
  });

  it('free plan: 403 PLAN_REQUIRED with the next plan; off: 404', async () => {
    const h = harness();
    const p = await personOn(h, null);
    await seedMatch(h, p);
    const { run: done } = await read(await run(h, p.as()));
    const refused = await post(h, p.as(), `/v1/books-check/runs/${done.id}/fix-all`);
    expect(refused.status).toBe(403);
    expect((await read(refused)).error).toMatchObject({ code: 'PLAN_REQUIRED', details: { feature: 'booksCheck', nextPlan: 'solo' } });
    const off = harness({ booksCheck: false });
    const q = await personOn(off, 'SOLO');
    expect((await post(off, q.as(), `/v1/books-check/findings/${done.id}/apply`)).status).toBe(404);
  });
});
