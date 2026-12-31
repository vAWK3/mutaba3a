import { describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { RUN_STALE_AFTER_MS } from '../books-check/run.js';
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
    cheques: true,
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
    expect(before).toEqual({ access: 'full', window: 'M3', nextPlan: null, run: null, running: false, newestRun: null, findings: [], dismissed: [] });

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
    expect(detail.checks).toEqual([
      {
        rule: 'R5',
        findingId: latest.findings[0].id,
        confidence: 'EXACT',
        action: 'FILE_ONTO',
        candidates: [expect.objectContaining({ expenseId, amountMatch: 'exact' })],
        // MUT-1219: the finding's receipts, this receipt's role, and the other side.
        receiptIds: [receiptId],
        role: null,
        subjects: { receipts: {}, expenses: { [expenseId]: expect.objectContaining({ id: expenseId }) } },
      },
    ]);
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

  // MUT-1788: the newest run in any status, so a failed or abandoned check is never silent.
  describe('newestRun (MUT-1788)', () => {
    const latestOf = async (h: Harness, p: Awaited<ReturnType<typeof personOn>>) => read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    const start = (h: Harness, p: Awaited<ReturnType<typeof personOn>>, trigger: 'BATCH' | 'ON_DEMAND') =>
      h.store.booksCheck.startRun({ organizationId: p.profileId, trigger, uploadBatchId: null, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: h.clock.now }, new Date(0));

    it('a FAILED newest run is returned with a reason while `run` still holds the last DONE report', async () => {
      const h = harness();
      const p = await personOn(h, 'SOLO');
      await seedMatch(h, p);
      const { run: done } = await read(await run(h, p.as()));
      h.clock.now = new Date(h.clock.now.getTime() + 60_000);
      const failed = await start(h, p, 'ON_DEMAND');
      h.clock.now = new Date(h.clock.now.getTime() + 5_000);
      await h.store.booksCheck.failRun(failed.run.id, h.clock.now);
      expect(await latestOf(h, p)).toMatchObject({
        running: false,
        run: { id: done.id, status: 'DONE' },
        newestRun: { id: failed.run.id, status: 'FAILED', trigger: 'ON_DEMAND', finishedAt: h.clock.now.toISOString(), failure: { reason: 'ERROR' } },
      });
    });

    it('RUNNING carries startedAt and the trigger (after a batch upload, or on demand)', async () => {
      const h = harness();
      const p = await personOn(h, 'SOLO');
      const going = await start(h, p, 'BATCH');
      expect(await latestOf(h, p)).toMatchObject({ running: true, newestRun: { id: going.run.id, status: 'RUNNING', trigger: 'BATCH', startedAt: h.clock.now.toISOString(), finishedAt: null, failure: null } });
    });

    it('a run abandoned past the stale limit reads FAILED (STALE), not RUNNING', async () => {
      const h = harness();
      const p = await personOn(h, 'SOLO');
      const going = await start(h, p, 'ON_DEMAND');
      h.clock.now = new Date(h.clock.now.getTime() + RUN_STALE_AFTER_MS - 1_000);
      expect(await latestOf(h, p)).toMatchObject({ running: true, newestRun: { status: 'RUNNING', failure: null } });
      h.clock.now = new Date(h.clock.now.getTime() + 2_000);
      expect(await latestOf(h, p)).toMatchObject({ running: false, newestRun: { id: going.run.id, status: 'FAILED', finishedAt: null, failure: { reason: 'STALE' } } });
    });

    it('a DONE newest run carries no failure', async () => {
      const h = harness();
      const p = await personOn(h, 'SOLO');
      const { run: done } = await read(await run(h, p.as()));
      expect(await latestOf(h, p)).toMatchObject({ newestRun: { id: done.id, status: 'DONE', failure: null } });
    });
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
    expect(logged).not.toMatch(/42\.00|(?<![\w-])4200(?![\w-])/);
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
    await h.store.booksCheck.finishRun(run.id, [finding], { byRule: { R1: 0, R2: 0, R3: 2, R4: 0, R5: 1, R6: 0, R7: 0, R8: 0, R9: 0, R10: 0, R11: 0, R12: 0, R13: 0, R14: 0, R15: 0, R16: 0, R17: 0, R18: 0, R19: 0, R20: 0, R21: 0, R22: 0, R23: 0, R24: 0, R25: 0, R26: 0, R27: 0 }, exact: 0, suggested: 3, fxSkipped: 0 }, h.clock.now);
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
    expect((await read(again)).error).toMatchObject({ code: 'BOOKS_CHECK_STALE', details: { reason: 'NOT_OPEN' } });
    expect((await read(await h.app.request(`/v1/receipts/${receiptId}`, { headers: p.as() }))).filingStatus).toBe('FILED');
    expect(await read(await post(h, p.as(), `/v1/books-check/findings/${r5.id}/undo`))).toEqual({ undone: true });
    expect((await read(await h.app.request(`/v1/receipts/${receiptId}`, { headers: p.as() }))).filingStatus).toBe('TO_REVIEW');

    const next = (await read(await run(h, p.as()))).run;
    const fix = await read(await post(h, p.as(), `/v1/books-check/runs/${next.id}/fix-all`));
    expect(fix.applied.map((a: Loose) => a.finding.rule)).toEqual(['R5']);
    expect(fix.skipped).toEqual([]);
    expect(await read(await post(h, p.as(), `/v1/books-check/fix-alls/${fix.fixAll.id}/undo`))).toEqual({ undone: [fix.applied[0].finding.id], notUndone: [] });
  });

  it('MUT-1062: dismiss lists the finding under `dismissed`, Restore brings it back; a second Restore is 409; counts access sees none', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { receiptId } = await seedMatch(h, p);
    await run(h, p.as());
    const latest = await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    expect(latest.dismissed).toEqual([]);
    const r5 = latest.findings.find((f: Loose) => f.rule === 'R5');
    expect((await post(h, p.as(), `/v1/books-check/findings/${r5.id}/dismiss`)).status).toBe(200);
    const after = await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    expect(after.findings.some((f: Loose) => f.id === r5.id)).toBe(false);
    expect(after.dismissed.map((f: Loose) => f.id)).toEqual([r5.id]);
    expect(after.subjects.receipts[receiptId]).toBeDefined();
    const restored = await read(await post(h, p.as(), `/v1/books-check/findings/${r5.id}/restore`));
    expect(restored.finding).toMatchObject({ id: r5.id, status: 'OPEN' });
    const back = await read(await h.app.request('/v1/books-check/latest', { headers: p.as() }));
    expect(back.findings.some((f: Loose) => f.id === r5.id)).toBe(true);
    expect(back.dismissed).toEqual([]);
    const twice = await post(h, p.as(), `/v1/books-check/findings/${r5.id}/restore`);
    expect(twice.status).toBe(409);
    expect((await read(twice)).error.code).toBe('BOOKS_CHECK_STALE');
    const q = await personOn(h, null);
    await seedMatch(h, q);
    await run(h, q.as());
    expect((await read(await h.app.request('/v1/books-check/latest', { headers: q.as() }))).dismissed).toBeUndefined();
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

describe('MUT-1219 the report and receipt checks carry what the views draw', () => {
  const post = (h: Harness, headers: Record<string, string>, path: string, body?: unknown, key = `key-mut1219-${++seq}`) =>
    h.app.request(path, { method: 'POST', headers: { ...headers, 'idempotency-key': key, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

  /** A To-review receipt with this file name and what was read. */
  async function upload(h: Harness, p: Awaited<ReturnType<typeof personOn>>, filename: string, read: Record<string, string>) {
    const field = (value: string) => ({ value, source: 'ocr', confidence: 0.9 });
    const suggested = { readerVersion: 'phone-1.0', ...Object.fromEntries(Object.entries(read).map(([k, v]) => [k, field(v)])) };
    const started = await (await h.app.request('/v1/receipts/uploads', json({ filename, mimeType: 'application/pdf', sizeBytes: 1000, suggested }, p.as(idem())))).json() as Loose;
    h.storage.put(keyOf(started.upload.url), { sizeBytes: 1000, contentType: 'application/pdf' });
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: p.as() })).status).toBe(200);
    return started.receipt.id as string;
  }

  /** Netlify's invoice and its receipt, one number, nothing typed for them: an R2 pair with no expense to file onto. */
  async function seedPair(h: Harness, p: Awaited<ReturnType<typeof personOn>>) {
    const read = { vendorName: 'Netlify', totalMinor: '1900', currency: 'USD', date: '2026-11-20', documentNumber: 'UESWCH-00020' };
    const invoice = await upload(h, p, 'Invoice-UESWCH-00020.pdf', read);
    const receipt = await upload(h, p, 'Receipt-2741-7744.pdf', read);
    await run(h, p.as());
    const latest = await read_(h, p, '/v1/books-check/latest');
    const pair = latest.findings.find((f: Loose) => f.rule === 'R2');
    expect(pair).toMatchObject({ action: 'FILE_TOGETHER', actionArgs: { expenseId: null } });
    return { invoice, receipt, pair };
  }

  const read_ = async (h: Harness, p: Awaited<ReturnType<typeof personOn>>, path: string) => read(await h.app.request(path, { headers: p.as() }));
  const approveBody = (extra: Record<string, unknown> = {}) => ({ occurredOn: '2026-11-20', amount: '19.00', currency: 'USD', vendor: 'Netlify', ...extra });

  it('AC1–3: the report names every record once in `subjects`; a deleted expense drops out with its finding (MUT-2089)', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    expect((await read_(h, p, '/v1/books-check/latest')).subjects).toBeUndefined();
    const { expenseId, receiptId } = await seedMatch(h, p);
    await run(h, p.as());
    const latest = await read_(h, p, '/v1/books-check/latest');
    expect(latest.subjects).toEqual({
      receipts: {
        [receiptId]: { id: receiptId, vendorName: VENDOR, totalMinor: '4200', currency: 'ILS', date: '2026-11-20', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: null, mimeType: 'application/pdf', hasPreview: true },
      },
      expenses: {
        [expenseId]: { id: expenseId, vendorName: VENDOR, amountMinor: '4200', currency: 'ILS', occurredOn: '2026-11-21', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false },
      },
    });
    const expense = (await h.store.expenses.getById(p.profileId, expenseId))!;
    await h.store.expenses.softDelete(p.profileId, expense.id, h.clock.now, 'unlink');
    const after = await read_(h, p, '/v1/books-check/latest');
    // MUT-2089: a finding whose record went is left out (never a row with no record); the next run resolves it.
    expect(after.findings.map((f: Loose) => f.rule)).not.toContain('R5');
    expect(after.subjects.expenses).toEqual({});
  });

  it('AC1: counts access never carries subjects, in the report or on a receipt', async () => {
    const h = harness();
    const p = await personOn(h, null);
    const { receiptId } = await seedMatch(h, p);
    await run(h, p.as());
    expect((await read_(h, p, '/v1/books-check/latest')).subjects).toBeUndefined();
    expect((await read_(h, p, `/v1/receipts/${receiptId}`)).checks).toEqual([{ rule: 'R5' }]);
  });

  it('AC7, AC9: a receipt’s checks carry its finding’s receipts, its role and the other side, in the detail and the library page', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { expenseId, receiptId } = await seedMatch(h, p);
    const { invoice, receipt, pair } = await seedPair(h, p);
    const r5 = (await read_(h, p, `/v1/receipts/${receiptId}`)).checks;
    expect(r5).toEqual([expect.objectContaining({ rule: 'R5', receiptIds: [receiptId], role: null, subjects: { receipts: {}, expenses: { [expenseId]: expect.objectContaining({ id: expenseId, amountMinor: '4200' }) } } })]);
    const ofInvoice = (await read_(h, p, `/v1/receipts/${invoice}`)).checks.find((c: Loose) => c.rule === 'R2');
    expect(ofInvoice).toMatchObject({ findingId: pair.id, receiptIds: pair.receiptIds, role: 'invoice' });
    expect(Object.keys(ofInvoice.subjects.receipts)).toEqual([receipt]);
    expect(ofInvoice.subjects.receipts[receipt]).toMatchObject({ kind: 'receipt', documentNumber: 'UESWCH-00020', totalMinor: '1900', currency: 'USD' });
    const page = await read_(h, p, '/v1/receipts?filingStatus=TO_REVIEW');
    const ofReceipt = page.items.find((i: Loose) => i.id === receipt).checks.find((c: Loose) => c.rule === 'R2');
    expect(ofReceipt).toMatchObject({ role: 'receipt', subjects: { receipts: { [invoice]: expect.objectContaining({ kind: 'invoice' }) } } });
    expect(page.items.find((i: Loose) => i.id === receiptId).checks).toEqual(r5);
  });

  it('AC9: R1 copies: the kept file is the original, the other the copy', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const first = await upload(h, p, 'aws.pdf', { vendorName: 'AWS', totalMinor: '2999', currency: 'USD', date: '2026-11-02' });
    const second = await upload(h, p, 'aws (1).pdf', { vendorName: 'AWS', totalMinor: '2999', currency: 'USD', date: '2026-11-02' });
    for (const id of [first, second]) await h.store.expenseReceipts.setContentHash(id, 'a'.repeat(64));
    await run(h, p.as());
    const r1 = (await read_(h, p, '/v1/books-check/latest')).findings.find((f: Loose) => f.rule === 'R1');
    const keep = r1.actionArgs.keepReceiptId as string;
    const copy = keep === first ? second : first;
    expect((await read_(h, p, `/v1/receipts/${keep}`)).checks.find((c: Loose) => c.rule === 'R1')).toMatchObject({ role: 'original', receiptIds: r1.receiptIds });
    expect((await read_(h, p, `/v1/receipts/${copy}`)).checks.find((c: Loose) => c.rule === 'R1')).toMatchObject({ role: 'copy', subjects: { receipts: { [keep]: expect.objectContaining({ id: keep }) } } });
  });

  it('AC8: apply files a SUGGESTED match onto the candidate picked; Undo takes it back; a non-candidate is 422', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { receiptId } = await seedMatch(h, p);
    const other = await read(await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-19', amount: '42.00', currency: 'ILS', vendor: VENDOR }, p.as(idem()))));
    await run(h, p.as());
    const r5 = (await read_(h, p, '/v1/books-check/latest')).findings.find((f: Loose) => f.rule === 'R5');
    expect(r5.confidence).toBe('SUGGESTED');
    expect(r5.candidates.map((c: Loose) => c.expenseId)).toContain(other.id);
    const second = r5.candidates.find((c: Loose) => c.expenseId !== r5.actionArgs.expenseId).expenseId as string;

    const notOne = await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, { expenseId: '0b0e5c2a-1d47-4d8f-9a3e-2f6c1b7d9e10' });
    expect(notOne.status).toBe(422);
    expect((await read(notOne)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'NOT_A_CANDIDATE' } });
    expect((await read_(h, p, `/v1/receipts/${receiptId}`)).filingStatus).toBe('TO_REVIEW');

    const applied = await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, { expenseId: second }, 'pick-second');
    expect(applied.status).toBe(200);
    const body = await read(applied);
    expect(body).toEqual({ finding: expect.objectContaining({ id: r5.id, status: 'APPLIED', actionArgs: r5.actionArgs }), affected: { receipts: [receiptId], expenses: [second] } });
    expect(await read_(h, p, `/v1/receipts/${receiptId}`)).toMatchObject({ filingStatus: 'FILED', expenseId: second });
    // The key covers the body: the same key with another pick is refused, the same body replays.
    expect((await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, { expenseId: r5.actionArgs.expenseId }, 'pick-second')).status).toBe(422);
    expect(await read(await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, { expenseId: second }, 'pick-second'))).toEqual(body);

    expect(await read(await post(h, p.as(), `/v1/books-check/findings/${r5.id}/undo`))).toEqual({ undone: true });
    expect(await read_(h, p, `/v1/receipts/${receiptId}`)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null });
  });

  it('AC8: an EXACT match takes its own expense as the pick and nothing else; another action takes no pick', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { expenseId } = await seedMatch(h, p);
    await run(h, p.as());
    const findings = (await read_(h, p, '/v1/books-check/latest')).findings;
    const r5 = findings.find((f: Loose) => f.rule === 'R5');
    const r7 = findings.find((f: Loose) => f.rule === 'R7');
    expect(r5.confidence).toBe('EXACT');
    expect((await post(h, p.as(), `/v1/books-check/findings/${r7.id}/apply`, { expenseId })).status).toBe(422);
    expect((await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, { expenseId: r7.actionArgs.expenseId === expenseId ? '0b0e5c2a-1d47-4d8f-9a3e-2f6c1b7d9e10' : r7.actionArgs.expenseId })).status).toBe(422);
    const ok = await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, { expenseId });
    expect(ok.status).toBe(200);
    expect((await read(ok)).affected.expenses).toEqual([expenseId]);
    expect((await post(h, p.as(), `/v1/books-check/findings/${r5.id}/apply`, { bogus: 1 })).status).toBe(422);
  });

  it('AC10: approve with fileWith files the pair onto the new expense in one step; Undo unfiles the other and keeps the approve', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { invoice, receipt, pair } = await seedPair(h, p);
    const approved = await h.app.request(`/v1/receipts/${invoice}/approve`, json(approveBody({ fileWith: [receipt] }), p.as(idem())));
    expect(approved.status).toBe(201);
    const body = await read(approved);
    expect(body.receipt).toMatchObject({ id: invoice, filingStatus: 'FILED', expenseId: body.expense.id });
    expect(body.filedWith).toEqual([expect.objectContaining({ id: receipt, filingStatus: 'FILED', expenseId: body.expense.id, approved: null })]);
    expect((await read_(h, p, `/v1/expenses/${body.expense.id}`)).receipts.map((r: Loose) => r.id).sort()).toEqual([invoice, receipt].sort());
    expect((await read_(h, p, '/v1/books-check/latest')).findings.map((f: Loose) => f.id)).not.toContain(pair.id);
    expect((await h.store.booksCheck.getFinding(p.profileId, pair.id))?.status).toBe('APPLIED');

    expect(await read(await post(h, p.as(), `/v1/books-check/findings/${pair.id}/undo`))).toEqual({ undone: true });
    expect(await read_(h, p, `/v1/receipts/${receipt}`)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null });
    expect(await read_(h, p, `/v1/receipts/${invoice}`)).toMatchObject({ filingStatus: 'FILED', expenseId: body.expense.id });
  });

  it('MUT-2410: a pair paid by cheque records one cheque; a refused cheque or a stale finding records nothing', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { invoice, receipt } = await seedPair(h, p);
    const cheque = { number: '000123', bankCode: '12', branch: '600', account: '987654321' };
    const approve = (over: object) => h.app.request(`/v1/receipts/${invoice}/approve`, json(approveBody({ fileWith: [receipt], paidWith: 'CHEQUE', ...over }), p.as(idem())));
    const on = approveBody({}).occurredOn as string;
    const cheques = async () => (await h.store.cheques.list(p.profileId, {}, { limit: 10, cursor: null })).items;
    const before = (await h.store.expenses.list(p.profileId, {}, { limit: 50, cursor: null })).items.length;
    expect((await approve({ cheque: { ...cheque, maturityOn: '2039-01-01' } })).status).toBe(422);
    vi.spyOn(h.store.expenseReceipts, 'fileAsExpenseWithPair').mockResolvedValueOnce({ kind: 'finding_stale' });
    // The refusal marks the finding stale; kept open here, so the same pair can be approved below.
    vi.spyOn(h.store.booksCheck, 'setFindingStatus').mockResolvedValueOnce(true);
    expect((await approve({ cheque: { ...cheque, maturityOn: on } })).status).toBe(409);
    expect(await cheques()).toEqual([]);
    expect((await h.store.expenses.list(p.profileId, {}, { limit: 50, cursor: null })).items).toHaveLength(before);
    const done = await approve({ cheque: { ...cheque, maturityOn: on } });
    expect(done.status).toBe(201);
    const { expense } = await read(done);
    expect(await cheques()).toEqual([expect.objectContaining({ expenseId: expense.id, direction: 'ISSUED' })]);
  });

  it('AC10: receipts no open pair names together are 422 NOT_IN_PAIR; a record changed since the check is 409 STALE; neither writes', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { invoice, receipt, pair } = await seedPair(h, p);
    const { receiptId: unrelated } = await seedMatch(h, p);
    const approve = (id: string, fileWith: unknown) => h.app.request(`/v1/receipts/${id}/approve`, json(approveBody({ fileWith }), p.as(idem())));
    for (const fileWith of [[unrelated], [invoice], [receipt, receipt]]) {
      const refused = await approve(invoice, fileWith);
      expect(refused.status).toBe(422);
      expect((await read(refused)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'NOT_IN_PAIR' } });
    }
    expect((await approve(unrelated, [receipt])).status).toBe(422);
    expect((await approve(invoice, [])).status).toBe(422);
    expect((await read_(h, p, `/v1/receipts/${invoice}`)).filingStatus).toBe('TO_REVIEW');

    // The receipt was read again since the check: its version moved.
    const r = (await h.store.expenseReceipts.getById(p.profileId, receipt))!;
    await h.store.expenseReceipts.setSuggested(p.profileId, receipt, r.version, { readerVersion: 'phone-1.1', time: { value: '10:00', source: 'ocr', confidence: 0.9 } });
    const stale = await approve(invoice, [receipt]);
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.code).toBe('BOOKS_CHECK_STALE');
    expect((await h.store.booksCheck.getFinding(p.profileId, pair.id))?.status).toBe('STALE');
    expect((await read_(h, p, `/v1/receipts/${invoice}`)).filingStatus).toBe('TO_REVIEW');
    expect((await read_(h, p, `/v1/receipts/${receipt}`)).filingStatus).toBe('TO_REVIEW');
    // Without fileWith, approve is as it always was.
    expect((await h.app.request(`/v1/receipts/${invoice}/approve`, json(approveBody(), p.as(idem())))).status).toBe(201);
  });

  it('AC10: counts access is 403 PLAN_REQUIRED; with BOOKS_CHECK off fileWith is 422', async () => {
    const h = harness();
    const p = await personOn(h, null);
    const read = { vendorName: 'Netlify', totalMinor: '1900', currency: 'USD', date: '2026-11-20', documentNumber: 'UESWCH-00020' };
    const invoice = await upload(h, p, 'Invoice-UESWCH-00020.pdf', read);
    const receipt = await upload(h, p, 'Receipt-2741-7744.pdf', read);
    await run(h, p.as());
    const refused = await h.app.request(`/v1/receipts/${invoice}/approve`, json(approveBody({ fileWith: [receipt] }), p.as(idem())));
    expect(refused.status).toBe(403);
    expect((await refused.json() as Loose).error).toMatchObject({ code: 'PLAN_REQUIRED', details: { feature: 'booksCheck' } });
    const off = harness({ booksCheck: false });
    const q = await personOn(off, 'SOLO');
    const a = await upload(off, q, 'a.pdf', read);
    const b = await upload(off, q, 'b.pdf', read);
    expect((await off.app.request(`/v1/receipts/${a}/approve`, json(approveBody({ fileWith: [b] }), q.as(idem())))).status).toBe(422);
  });

  it('MUT-2091: apply takes receipts out of a same-number group (`excludeReceiptIds`); those stay To review', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const doc = { vendorName: 'Netlify', totalMinor: '1900', currency: 'USD', date: '2026-11-20', documentNumber: 'UESWCH-00020' };
    const invoice = await upload(h, p, 'Invoice-UESWCH-00020.pdf', doc);
    const receipt = await upload(h, p, 'Receipt-2741-7744.pdf', doc);
    const copy = await upload(h, p, 'Receipt-UESWCH-00020-b.pdf', doc);
    expect((await h.app.request(`/v1/receipts/${invoice}/approve`, json(approveBody(), p.as(idem())))).status).toBe(201);
    await run(h, p.as());
    const group = (await read_(h, p, '/v1/books-check/latest')).findings.find((f: Loose) => f.rule === 'R2');
    expect(group).toMatchObject({ action: 'FILE_TOGETHER' });
    expect(group.actionArgs.expenseId).toEqual(expect.any(String));
    // Leaving no receipt to file is refused; so is an id that isn't in the group.
    const none = await post(h, p.as(), `/v1/books-check/findings/${group.id}/apply`, { excludeReceiptIds: [invoice, receipt, copy] });
    expect(none.status).toBe(422);
    expect((await read(none)).error.details.reason).toBe('NOTHING_LEFT');
    const stranger = await post(h, p.as(), `/v1/books-check/findings/${group.id}/apply`, { excludeReceiptIds: [group.actionArgs.expenseId] });
    expect(stranger.status).toBe(422);
    expect((await read(stranger)).error.details.reason).toBe('NOT_IN_GROUP');
    const applied = await post(h, p.as(), `/v1/books-check/findings/${group.id}/apply`, { excludeReceiptIds: [copy] });
    expect(applied.status).toBe(200);
    expect((await read_(h, p, `/v1/receipts/${receipt}`)).filingStatus).toBe('FILED');
    expect((await read_(h, p, `/v1/receipts/${copy}`)).filingStatus).toBe('TO_REVIEW');
  });

  it('MUT-2091: `excludeReceiptIds` is refused on any action but a same-number group', async () => {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { receiptId } = await seedMatch(h, p);
    await run(h, p.as());
    const match = (await read_(h, p, '/v1/books-check/latest')).findings.find((f: Loose) => f.rule === 'R5');
    const refused = await post(h, p.as(), `/v1/books-check/findings/${match.id}/apply`, { excludeReceiptIds: [receiptId] });
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('NOT_A_GROUP');
  });
});

describe('MUT-1654 the period picker (ADR-497 D11)', () => {
  const byRule = { R1: 0, R2: 0, R3: 0, R4: 3, R5: 0, R6: 0, R7: 0, R8: 0, R9: 0, R10: 0, R11: 0, R12: 0, R13: 0, R14: 0, R15: 0, R16: 0, R17: 0, R18: 0, R19: 0, R20: 0, R21: 0, R22: 0, R23: 0, R24: 0, R25: 0, R26: 0, R27: 0 };
  const r4 = (id: string, on: string | null) => ({ rule: 'R4' as const, confidence: 'SUGGESTED' as const, subjectKey: `R4:e:${id}`, dataFingerprint: 'f'.repeat(64), subjectOn: on, refs: { receiptIds: [], expenseIds: [], candidates: [] }, action: 'ADD_RECEIPT' as const, actionArgs: {} });

  /** Clock 2026-12-03: this month starts 2026-12-01, 3 months back 2026-09-01, 12 months back 2025-12-01. */
  async function seeded() {
    const h = harness();
    const p = await personOn(h, 'SOLO');
    const { run } = await h.store.booksCheck.startRun({ organizationId: p.profileId, trigger: 'ON_DEMAND', uploadBatchId: null, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: h.clock.now }, new Date(0));
    // Stored as the run keeps it: the widest window; its counts are the default window's (2 of the 3 here).
    await h.store.booksCheck.finishRun(run.id, [r4('recent', '2026-12-02'), r4('autumn', '2026-09-15'), r4('old', '2026-01-10')], { byRule: { ...byRule, R4: 2 }, exact: 0, suggested: 2, fxSkipped: 0 }, h.clock.now);
    return { h, p };
  }
  const latest = async (h: Harness, p: Awaited<ReturnType<typeof personOn>>, query = '') => read(await h.app.request(`/v1/books-check/latest${query}`, { headers: p.as() }));
  const keys = (body: Loose) => (body.findings as Array<{ subjectOn: string }>).map((f) => f.subjectOn).sort();

  it('defaults to M3; MONTH and M12 filter every finding by its own day, and the counts follow', async () => {
    const { h, p } = await seeded();
    const m3 = await latest(h, p);
    expect(m3.window).toBe('M3');
    expect(keys(m3)).toEqual(['2026-09-15', '2026-12-02']);
    expect(m3.run.counts.byRule.R4).toBe(2);
    const month = await latest(h, p, '?window=MONTH');
    expect(keys(month)).toEqual(['2026-12-02']);
    expect(month.run.counts.byRule.R4).toBe(1);
    const year = await latest(h, p, '?window=M12');
    expect(keys(year)).toEqual(['2026-01-10', '2026-09-15', '2026-12-02'].sort());
    expect(year.run.counts.byRule.R4).toBe(3);
    expect((await h.app.request('/v1/books-check/latest?window=M6', { headers: p.as() })).status).toBe(422);
  });

  it('the choice is remembered per person: absent `window` follows it, an explicit M3 (Home) never moves', async () => {
    const { h, p } = await seeded();
    const patch = await h.app.request('/v1/me/books-check-window', json({ window: 'M12' }, p.me(), 'PATCH'));
    expect(patch.status).toBe(200);
    expect(await read(patch)).toEqual({ window: 'M12' });
    const remembered = await latest(h, p);
    expect(remembered.window).toBe('M12');
    expect(keys(remembered)).toHaveLength(3);
    const home = await latest(h, p, '?window=M3');
    expect(home.window).toBe('M3');
    expect(keys(home)).toEqual(['2026-09-15', '2026-12-02']);
    expect(home.run.counts.byRule.R4).toBe(2);
    expect((await h.app.request('/v1/me/books-check-window', json({ window: 'WEEK' }, p.me(), 'PATCH'))).status).toBe(422);
  });

  it('the counts-only plan gets the window\'s counts and no finding', async () => {
    const h = harness();
    const p = await personOn(h, null);
    const { run } = await h.store.booksCheck.startRun({ organizationId: p.profileId, trigger: 'ON_DEMAND', uploadBatchId: null, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: h.clock.now }, new Date(0));
    await h.store.booksCheck.finishRun(run.id, [r4('recent', '2026-12-02'), r4('old', '2026-01-10')], { byRule: { ...byRule, R4: 1 }, exact: 0, suggested: 1, fxSkipped: 0 }, h.clock.now);
    const year = await latest(h, p, '?window=M12');
    expect(year.findings).toBeUndefined();
    expect(year.run.counts.byRule.R4).toBe(2);
    expect((await latest(h, p)).run.counts.byRule.R4).toBe(1);
  });
});
