import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import pino from 'pino';
import { ADMIN, JOB_TOKEN, connect, harness, json, person, read, rpc, tool, toolError, type Harness, type Loose, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-1391 (epic MUT-432, ADR-746): Claude sends a statement in one call; it waits in To review for its sender only, a
 * profile per line, and Confirm lands each line in its profile. Through the real /mcp and the real routes.
 */
let seq = 0;
const key = () => `mut1391-key-${++seq}`;
const on = (p: Person, profileId: string) => ({ ...p.cookie, 'x-mutaba3a-profile': profileId });
const idem = (headers: Record<string, string>) => ({ ...headers, 'idempotency-key': key() });

class PassThroughPush {
  target: ReturnType<typeof createPushService> | null = null;
  enabled = true;
  notifyUser: ReturnType<typeof createPushService>['notifyUser'] = (...a) => this.target!.notifyUser(...a);
  sendTest: ReturnType<typeof createPushService>['sendTest'] = (...a) => this.target!.sendTest(...a);
}

function reviewHarness(options: { agentReviews?: boolean } = {}) {
  const events = memoryServerEvents();
  const sender = new FakePushSender();
  const push = new PassThroughPush();
  const attachments = new MemoryAttachmentStorage();
  const h = harness({
    attachments,
    receiptsLibrary: true,
    app: {
      receiptReading: { ocr: { read: async () => { throw new Error('nothing is read'); } }, dispatcher: { enqueue: async () => undefined } },
      bankStatements: { dispatcher: { enqueue: async () => undefined } },
      receiptReadVerifier: { verify: async () => true },
      reviewInbox: true,
      agentReviews: options.agentReviews ?? true,
      serverEvents: events,
      push,
    },
  });
  push.target = createPushService({ store: h.store, sender, logger: pino({ level: 'silent' }) });
  return { h, events, sender, attachments };
}

async function business(h: Harness, p: Person, name: string): Promise<string> {
  const res = await h.app.request('/v1/profiles', json({ name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, idem(p.cookie)));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)).id as string;
}

async function expense(h: Harness, p: Person, profileId: string, body: Record<string, unknown>): Promise<string> {
  const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-09-20', currency: 'ILS', amount: '30.00', ...body }, idem(on(p, profileId))));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)).id as string;
}

const line = (vendor: string, amount = '12.00', over: Record<string, unknown> = {}) => ({ vendor, amount, currency: 'ILS', occurredOn: '2026-10-22', ...over });
const send = (h: Harness, bearer: Record<string, string>, lines: unknown[], over: Record<string, unknown> = {}) => tool(h, bearer, 'send_for_review', { lines, idempotencyKey: key(), ...over });
const getRead = async (h: Harness, headers: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}`, { headers });
const rowOf = (doc: Loose, description: string) => doc.reading.transactions.find((t: Loose) => t.description === description);
const put = (h: Harness, headers: Record<string, string>, doc: Loose, choices: unknown[]) => h.app.request(`/v1/bank-statements/reads/${doc.id}/choices`, json({ choices }, { ...headers, 'if-match': String(doc.version) }, 'PUT'));
const confirm = (h: Harness, headers: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: idem(headers) });
const undo = (h: Harness, headers: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm/undo`, { method: 'POST', headers: idem(headers) });
const expensesOf = async (h: Harness, p: Person, profileId: string) => (await read(await h.app.request('/v1/expenses', { headers: on(p, profileId) }))).items as Loose[];
const reviewOf = async (h: Harness, p: Person, profileId: string) => (await read(await h.app.request('/v1/review', { headers: on(p, profileId) }))).items as Loose[];
const countsOf = async (h: Harness, p: Person, profileId: string) => read(await h.app.request('/v1/review/counts', { headers: on(p, profileId) }));
const sweep = (h: Harness) => h.app.request('/jobs/v1/bank-statements/read', { method: 'POST', headers: { authorization: 'Bearer x', 'x-job-token': JOB_TOKEN } });

/** Rana with a studio and an office, vendor history in each, and Claude connected. */
async function setup(options: Parameters<typeof reviewHarness>[0] = {}) {
  const ctx = reviewHarness(options);
  const p = await person(ctx.h);
  const studio = await business(ctx.h, p, 'Rana Studio');
  const office = await business(ctx.h, p, 'Haddad Office');
  await expense(ctx.h, p, studio, { vendor: 'Carmel Print' });
  await expense(ctx.h, p, p.personalId, { vendor: 'كافيه أروما' });
  const { bearer } = await connect(ctx.h, p);
  return { ...ctx, p, studio, office, bearer };
}

/** Suggested ×2 (studio, personal), one to decide, one already in the office, one credit. */
const STATEMENT = [line('Carmel Print', '120.00'), line('كافيه أروما', '18.00'), line('חנות חדשה', '55.50'), line('Bezeq', '129.90'), line('Refund Shop', '-40.00')];

describe('send_for_review (MUT-1391)', () => {
  it('holds the lines as one review with a profile suggested per line, and writes no expense', async () => {
    const { h, p, studio, office, bearer } = await setup();
    await expense(h, p, office, { vendor: 'Bezeq', amount: '129.90', occurredOn: '2026-10-22' });
    const out = await send(h, bearer, STATEMENT);
    expect(out).toMatchObject({ status: 'waiting', counts: { suggested: 2, toDecide: 1, alreadyInBooks: 1, skipped: 1 }, replayed: false });
    expect(out.reviewUrl).toContain(`/review?item=claude:${out.reviewId}`);
    expect(new Date(out.expiresAt).getTime() - h.now().getTime()).toBe(7 * 86_400_000);
    expect(await expensesOf(h, p, studio)).toHaveLength(1);

    const doc = await read(await getRead(h, on(p, office), out.reviewId));
    expect(doc).toMatchObject({ source: 'agent', status: 'DONE', hasFile: false, accountSuggestion: null });
    expect(rowOf(doc, 'Carmel Print')).toMatchObject({ profileId: studio, suggestedProfileId: studio, amountMinor: '-12000', suggestion: { choice: 'EXPENSE' } });
    expect(rowOf(doc, 'كافيه أروما').profileId).toBe(p.personalId);
    expect(rowOf(doc, 'חנות חדשה')).toMatchObject({ profileId: null, suggestedProfileId: null });
    // Already in the office's books: it names that profile and links the entry; never its amount.
    expect(rowOf(doc, 'Bezeq')).toMatchObject({ profileId: office, suggestion: { choice: 'LINK', reason: 'match' } });
    expect(rowOf(doc, 'Refund Shop').suggestion).toEqual({ choice: 'SKIP', reason: 'refund' });
  });

  it('replays the same key, returns the same review for the same lines in any order, and a new one for other lines', async () => {
    const { h, bearer } = await setup();
    const idempotencyKey = key();
    const first = await send(h, bearer, STATEMENT, { idempotencyKey });
    expect(await send(h, bearer, STATEMENT, { idempotencyKey })).toMatchObject({ reviewId: first.reviewId, replayed: true });
    expect((await send(h, bearer, [...STATEMENT].reverse())).reviewId).toBe(first.reviewId);
    expect((await send(h, bearer, STATEMENT.slice(1))).reviewId).not.toBe(first.reviewId);
    const { reviews } = await tool(h, bearer, 'list_reviews');
    expect(reviews).toHaveLength(2);
    expect(reviews.find((r: Loose) => r.reviewId === first.reviewId)).toMatchObject({ lines: 5, expiresAt: first.expiresAt });
  });

  it('takes 500 lines and refuses 501, a zero amount and a bad date, naming the line', async () => {
    const { h, bearer } = await setup();
    const many = (n: number) => Array.from({ length: n }, (_, i) => line(`Shop ${i}`, '1.00'));
    expect((await send(h, bearer, many(500))).counts.toDecide).toBe(500);
    expect(await toolError(h, bearer, 'send_for_review', { lines: many(501), idempotencyKey: key() })).toContain('500');
    expect(await toolError(h, bearer, 'send_for_review', { lines: [line('A'), line('B', '0')], idempotencyKey: key() })).toContain('lines[1]');
    expect(await toolError(h, bearer, 'send_for_review', { lines: [line('A', '1.00', { occurredOn: '2026-13-01' })], idempotencyKey: key() })).toContain('lines[0]');
  });

  it('is absent while AGENT_REVIEWS is off, with its feature name', async () => {
    const names = async (h: Harness, bearer: Record<string, string>) => ((await rpc(h, bearer, 'tools/list')).result.tools as Array<{ name: string }>).map((t) => t.name);
    const off = await setup({ agentReviews: false });
    expect(await names(off.h, off.bearer)).not.toEqual(expect.arrayContaining(['send_for_review']));
    expect((await read(await off.h.app.request('/v1/me', { headers: off.p.cookie }))).user.features).not.toContain('agent_reviews');
    const live = await setup();
    expect(await names(live.h, live.bearer)).toEqual(expect.arrayContaining(['send_for_review', 'list_reviews']));
    expect((await read(await live.h.app.request('/v1/me', { headers: live.p.cookie }))).user.features).toContain('agent_reviews');
  });

  it('checks a printed total per currency', async () => {
    const { h, p, bearer } = await setup();
    const out = await send(h, bearer, [line('A', '10.00'), line('B', '5.00', { currency: 'USD' }), line('C', '-2.00')], { printedTotal: [{ currency: 'ILS', amount: '8.00' }, { currency: 'USD', amount: '6.00' }] });
    const doc = await read(await getRead(h, on(p, p.personalId), out.reviewId));
    expect(doc.reading.checks).toEqual([expect.objectContaining({ currency: 'ILS', matches: true }), expect.objectContaining({ currency: 'USD', printedMinor: '600', readMinor: '500', matches: false })]);
  });
});

describe('the sender only (MUT-1391)', () => {
  it('a co-owner of the profile it lives in finds it nowhere: 404 on every route, no To review row, no statement', async () => {
    const { h, p, studio, bearer } = await setup();
    const co = await person(h);
    expect((await h.app.request(`/admin/v1/users/${co.userId}/memberships`, json({ organizationId: studio, role: 'OWNER' }, ADMIN))).status).toBe(201);
    const out = await send(h, bearer, [line('Carmel Print', '120.00')]);
    const theirs = on(co, studio);
    expect((await getRead(h, on(p, studio), out.reviewId)).status).toBe(200);
    expect((await getRead(h, theirs, out.reviewId)).status).toBe(404);
    expect((await put(h, theirs, { id: out.reviewId, version: 1 }, [{ rowKey: 'x', choice: 'SKIP' }])).status).toBe(404);
    expect((await confirm(h, theirs, out.reviewId)).status).toBe(404);
    expect((await undo(h, theirs, out.reviewId)).status).toBe(404);
    expect((await h.app.request(`/v1/bank-statements/reads/${out.reviewId}`, { method: 'DELETE', headers: theirs })).status).toBe(404);
    expect((await reviewOf(h, co, studio)).filter((i) => i.kind === 'BATCH')).toEqual([]);
    expect((await countsOf(h, co, studio)).fromClaude).toBeUndefined();
    // Nor is it a statement, to anyone.
    for (const headers of [theirs, on(p, studio)]) expect((await read(await h.app.request('/v1/bank-statements/reads', { headers }))).items).toEqual([]);
  });
});

describe('To review (MUT-1391)', () => {
  it('is one row and one count in every profile it touches, gone after Confirm', async () => {
    const { h, p, studio, office, bearer } = await setup();
    const out = await send(h, bearer, [line('Carmel Print', '120.00'), line('Carmel Print', '80.00'), line('كافيه أروما', '18.00')]);
    for (const profileId of [studio, p.personalId]) {
      expect((await reviewOf(h, p, profileId)).filter((i) => i.kind === 'BATCH')).toEqual([expect.objectContaining({ id: `claude:${out.reviewId}`, source: 'CLAUDE', rows: 3, missing: [], profileId, opens: { kind: 'STATEMENT', id: out.reviewId } })]);
      expect(await countsOf(h, p, profileId)).toMatchObject({ total: 1, fromClaude: { reviewId: out.reviewId, reviews: 1, rows: 3 } });
    }
    expect((await countsOf(h, p, office)).fromClaude).toBeUndefined();
    // Never confirmed from the list.
    const bulk = await read(await h.app.request('/v1/review/confirm', json({ items: [{ id: `claude:${out.reviewId}`, version: 1 }] }, idem(on(p, studio)))));
    expect(bulk.results[0]).toMatchObject({ status: 'refused', reason: 'REVIEW_ITEM_OPENS_ONLY' });
    expect((await confirm(h, on(p, office), out.reviewId)).status).toBe(200);
    for (const profileId of [studio, p.personalId]) expect((await countsOf(h, p, profileId)).fromClaude).toBeUndefined();
  });

  it('follows a row to the profile the person picks, and says a profile is missing until then', async () => {
    const { h, p, office, bearer } = await setup();
    const out = await send(h, bearer, [line('חנות חדשה', '55.50')]);
    expect((await reviewOf(h, p, p.personalId)).find((i) => i.kind === 'BATCH').missing).toEqual(['PROFILE']);
    const doc = await read(await getRead(h, on(p, office), out.reviewId));
    const saved = await put(h, on(p, office), doc, [{ rowKey: doc.reading.transactions[0].rowKey, targetProfileId: office }]);
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect((await reviewOf(h, p, office)).find((i) => i.kind === 'BATCH').missing).toEqual([]);
  });
});

describe('Confirm and Undo (MUT-1391)', () => {
  it('refuses while a row has no profile, then lands each row in its own with captureSource mcp, and Undo takes all of it back', async () => {
    const { h, p, studio, office, bearer, events } = await setup();
    const here = on(p, office);
    const out = await send(h, bearer, [line('Carmel Print', '120.00', { description: 'Order 7' }), line('كافيه أروما', '18.00'), line('חנות חדשה', '55.50'), line('Refund Shop', '-40.00')]);
    const refused = await confirm(h, here, out.reviewId);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('TARGET_REQUIRED');

    let doc = await read(await getRead(h, here, out.reviewId));
    const noProfile = await put(h, here, doc, [{ rowKey: rowOf(doc, 'חנות חדשה').rowKey, choice: 'EXPENSE' }]);
    expect((await read(noProfile)).error.details.reason).toBe('TARGET_REQUIRED');
    doc = await read(await put(h, here, doc, [{ rowKey: rowOf(doc, 'חנות חדשה').rowKey, targetProfileId: office }, { rowKey: rowOf(doc, 'كافيه أروما').rowKey, targetProfileId: studio }]));
    const done = await confirm(h, here, out.reviewId);
    expect(done.status, await done.clone().text()).toBe(200);
    expect((await read(done)).counts).toMatchObject({ addedExpense: 3, addedIncome: 0, skipped: 1 });
    expect(await expensesOf(h, p, studio)).toEqual(expect.arrayContaining([
      expect.objectContaining({ vendor: 'Carmel Print', amount: '120.00', captureSource: 'mcp', notes: 'Order 7' }),
      expect.objectContaining({ vendor: 'كافيه أروما', amount: '18.00', captureSource: 'mcp' }),
    ]));
    expect(await expensesOf(h, p, office)).toEqual([expect.objectContaining({ vendor: 'חנות חדשה', amount: '55.50', captureSource: 'mcp' })]);
    expect(events.events).toContainEqual({ name: 'claude_review_confirmed', properties: { rows: 3, profiles: 2, changed_from_suggestion: 1 } });
    // No scan is metered: nothing was read. The office's log names no other profile.
    const log = await (h.store as MemoryLedgerStore).audit.listByOrganization(office, 100);
    expect(JSON.stringify(log.filter((r) => r.action.startsWith('bank_statement')))).not.toContain(studio);

    expect((await undo(h, here, out.reviewId)).status).toBe(200);
    expect(await expensesOf(h, p, office)).toHaveLength(0);
    expect(await expensesOf(h, p, studio)).toHaveLength(1);
    expect(events.events.map((e) => e.name)).toContain('claude_review_undone');
    expect((await countsOf(h, p, office)).fromClaude).toBeDefined();
  });

  it('a closed month in one of three profiles refuses all of it', async () => {
    const { h, p, studio, office, bearer } = await setup();
    const out = await send(h, bearer, [line('Carmel Print', '120.00'), line('كافيه أروما', '18.00'), line('חנות חדשה', '55.50')]);
    const doc = await read(await getRead(h, on(p, office), out.reviewId));
    await put(h, on(p, office), doc, [{ rowKey: rowOf(doc, 'חנות חדשה').rowKey, targetProfileId: office }]);
    (h.store as unknown as { orgs: Map<string, { closedThroughMonth?: string | null }> }).orgs.get(office)!.closedThroughMonth = '2026-10';
    const res = await confirm(h, on(p, studio), out.reviewId);
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('PERIOD_CLOSED');
    expect(await expensesOf(h, p, studio)).toHaveLength(1);
    expect(await expensesOf(h, p, p.personalId)).toHaveLength(1);
  });

  it('attaches the receipt Claude uploaded, moving it to the profile its line goes to', async () => {
    const { h, p, studio, bearer, attachments } = await setup();
    const bytes = new TextEncoder().encode('%PDF-1.4\n%%EOF');
    const started = await tool(h, bearer, 'start_receipt_upload', { profileId: p.personalId, target: { kind: 'to_review' }, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, idempotencyKey: key() });
    const receipt = (await h.store.expenseReceipts.getById(p.personalId, started.receiptId))!;
    await attachments.write(receipt.storageKey, bytes, 'application/pdf');
    await tool(h, bearer, 'complete_receipt_upload', { profileId: p.personalId, receiptId: started.receiptId });
    const out = await send(h, bearer, [line('Carmel Print', '120.00', { receiptUploadId: started.receiptId })]);
    const done = await confirm(h, on(p, studio), out.reviewId);
    expect(done.status, await done.clone().text()).toBe(200);
    const made = (await expensesOf(h, p, studio)).find((e) => e.captureSource === 'mcp')!;
    expect(await h.store.expenseReceipts.getById(studio, started.receiptId)).toMatchObject({ filingStatus: 'FILED', expenseId: made.id });
    expect(await toolError(h, bearer, 'send_for_review', { lines: [line('Other', '1.00', { receiptUploadId: started.receiptId })], idempotencyKey: key() })).toContain('already on an expense');
  });
});

describe('a line’s receipt and the books by their numbers (MUT-2764)', () => {
  it('links the expense whose paper carries the number of the line’s receipt, in any of the person’s profiles', async () => {
    const { h, p, office, bearer, attachments } = await setup();
    const field = { value: '47820', source: 'ocr' as const, confidence: 0.95 };
    const filed = await expense(h, p, office, { vendor: 'Static Sites', amount: '74.00', currency: 'USD', occurredOn: '2026-10-21' });
    const paper = await h.store.expenseReceipts.create({ organizationId: office, expenseId: filed, filename: 'i.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-21', uploadedByUserId: p.userId, requestId: 'req', suggested: { readerVersion: 't', documentNumber: field } }, new Date());
    await h.store.expenseReceipts.complete(office, paper.id, new Date());

    const bytes = new TextEncoder().encode('%PDF-1.4\n%%EOF');
    const started = await tool(h, bearer, 'start_receipt_upload', { profileId: p.personalId, target: { kind: 'to_review' }, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, idempotencyKey: key() });
    const receipt = (await h.store.expenseReceipts.getById(p.personalId, started.receiptId))!;
    await attachments.write(receipt.storageKey, bytes, 'application/pdf');
    await tool(h, bearer, 'complete_receipt_upload', { profileId: p.personalId, receiptId: started.receiptId });
    // The reading, as the reader would have left it (nothing is read in this harness).
    const stored = (h.store as unknown as { expReceipts: Map<string, { suggested: unknown }> }).expReceipts.get(started.receiptId)!;
    stored.suggested = { readerVersion: 't', documentNumber: field };

    const out = await send(h, bearer, [line('Static Sites', '270.00', { receiptUploadId: started.receiptId })]);
    const doc = await read(await getRead(h, on(p, office), out.reviewId));
    expect(doc.reading.transactions[0]).toMatchObject({ suggestion: { choice: 'LINK', link: { kind: 'expense', id: filed } }, matches: [{ sameNumber: { kind: 'DOCUMENT', value: '47820' } }] });
  });
});

describe('expiry and the push (MUT-1391)', () => {
  const at = (h: Harness, iso: string) => h.setNow(new Date(iso));

  async function withPhone() {
    const ctx = await setup();
    const res = await ctx.h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'rana-phone' }, ctx.p.cookie));
    if (res.status >= 300) {
      // Push devices belong to a phone session; the browser cookie has none.
      const session = await ctx.h.store.sessions.create({ userId: ctx.p.userId, tokenDigest: 'd'.repeat(64), kind: 'device', at: ctx.h.now(), idleExpiresAt: new Date('2027-01-01'), absoluteExpiresAt: new Date('2027-01-01'), userAgent: null });
      await ctx.h.store.pushDevices.register({ userId: ctx.p.userId, sessionId: session.id, platform: 'ios', token: 'rana-phone', environment: 'production', at: ctx.h.now() });
    }
    return ctx;
  }

  it('deletes an unconfirmed review after 7 days, and says so once', async () => {
    const { h, p, bearer, events } = await setup();
    const out = await send(h, bearer, STATEMENT);
    at(h, '2026-11-01T09:00:01Z');
    expect((await getRead(h, on(p, p.personalId), out.reviewId)).status).toBe(404);
    expect(await read(await sweep(h))).toMatchObject({ status: 'swept', expired: 1 });
    expect(events.events.filter((e) => e.name === 'claude_review_expired')).toHaveLength(1);
    expect((await tool(h, (await connect(h, p)).bearer, 'list_reviews')).reviews).toEqual([]);
  });

  it('pushes once, 15 minutes later, with the count only; never when it was opened', async () => {
    const { h, bearer, sender } = await withPhone();
    const out = await send(h, bearer, STATEMENT);
    at(h, '2026-10-25T09:14:00Z');
    await sweep(h);
    expect(sender.deliveries).toEqual([]);
    at(h, '2026-10-25T09:15:00Z');
    await sweep(h);
    await sweep(h);
    expect(sender.deliveries).toHaveLength(1);
    expect(sender.deliveries[0]).toMatchObject({ body: 'Claude sent 5 rows to review', data: { kind: 'claude_review', reviewId: out.reviewId } });
    expect(JSON.stringify(sender.deliveries[0])).not.toContain('Carmel');

    const opened = await withPhone();
    const seen = await send(opened.h, opened.bearer, STATEMENT);
    await getRead(opened.h, on(opened.p, opened.studio), seen.reviewId);
    at(opened.h, '2026-10-25T10:00:00Z');
    await sweep(opened.h);
    expect(opened.sender.deliveries).toEqual([]);
  });

  it('waits through 21:00 to 08:30, and a spent cap or reminders off means none', async () => {
    const { h, p, sender } = await withPhone();
    at(h, '2026-10-25T18:50:00Z'); // 20:50 in Jerusalem
    await send(h, (await connect(h, p)).bearer, STATEMENT);
    at(h, '2026-10-25T19:06:00Z');
    await sweep(h);
    at(h, '2026-10-26T06:29:00Z');
    await sweep(h);
    expect(sender.deliveries).toEqual([]);
    at(h, '2026-10-26T06:30:00Z');
    await sweep(h);
    expect(sender.deliveries).toHaveLength(1);
    // The day's one push is spent: the next review has none, that day or later.
    await send(h, (await connect(h, p)).bearer, STATEMENT.slice(1));
    at(h, '2026-10-26T08:00:00Z');
    await sweep(h);
    at(h, '2026-10-28T08:00:00Z');
    await sweep(h);
    expect(sender.deliveries).toHaveLength(1);

    const quiet = await withPhone();
    await quiet.h.store.reminders.updatePrefs({ userId: quiet.p.userId, patch: { kinds: { receipts: false } }, at: quiet.h.now() });
    await send(quiet.h, quiet.bearer, STATEMENT);
    at(quiet.h, '2026-10-25T10:00:00Z');
    await sweep(quiet.h);
    expect(quiet.sender.deliveries).toEqual([]);
  });
});
