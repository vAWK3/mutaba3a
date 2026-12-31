import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { runAccountPurge } from '../accounts/purge-run.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, issuingHarness, JOB, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';
import { FakeMakhzan, HOOK_SECRET, sha256 } from './helpers/makhzan.js';
import { get, harness as operatorHarness, operator, post, read as opRead } from './helpers/operator-harness.js';

/**
 * MUT-2496 (ADR-822): every change of a business paper reaches Makhzan by the job, never by the request. The real
 * clients run against the stand-in for Makhzan's API.
 */
const MINUTE = 60_000;
const NAME = 'nihul-sfarim-of-zanzibar.pdf';
const EICAR = new TextEncoder().encode('%PDF-1.4 X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4 ${text}`);
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

async function world({ on = true, configured = true } = {}) {
  const makhzan = new FakeMakhzan();
  const storage = new MemoryAttachmentStorage();
  const lines: string[] = [];
  const h: AccountantHarness = issuingHarness({
    store: new MemoryLedgerStore(), businessPapers: true, attachments: storage, attachmentUrlTtlSeconds: 600,
    ...(configured ? { makhzan: { client: makhzan.client, webhookSecret: HOOK_SECRET, papers: makhzan.papers } } : {}),
    logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }),
  });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const org = await businessOf(h, owner, 'Barmajiyat');
  const as = owner.on(org);
  const turn = (enabled: boolean) => h.store.paperCopies.setSwitch({ organizationId: org, enabled, at: h.now(), audit: [] });
  if (on) await turn(true);
  const upload = async (kind: string, bytes: Uint8Array, scan = true) => {
    const started = await read(await h.app.request(`/v1/business-papers/${kind}/upload`, json({ filename: NAME, mimeType: 'application/pdf', sizeBytes: bytes.byteLength }, as)));
    storage.put(keyOf(started.upload.url), { sizeBytes: bytes.byteLength, contentType: 'application/pdf' }, bytes);
    expect((await h.app.request(`/v1/business-papers/files/${started.fileId}/complete`, { method: 'POST', headers: as })).status).toBe(200);
    if (scan) await scanAll(h.store, storage);
    return started.fileId as string;
  };
  const save = async (kind: string, bytes: Uint8Array, scan = true) => {
    const res = await h.app.request(`/v1/business-papers/${kind}`, json({ attachmentId: await upload(kind, bytes, scan), issuedOn: '2026-04-01' }, as, 'PUT'));
    expect([200, 201]).toContain(res.status);
    return read(res);
  };
  const job = async () => read(await h.app.request('/jobs/v1/makhzan/papers', { method: 'POST', headers: JOB }));
  const later = (ms: number) => h.setNow(new Date(h.now().getTime() + ms));
  const papers = () => h.store.paperCopies.papersOf(org);
  const counts = async () => (await h.store.paperCopies.overview()).find((o) => o.organizationId === org);
  const puts = () => makhzan.calls.filter((c) => c.method === 'PUT');
  return { h, makhzan, storage, lines, owner, org, as, turn, save, job, later, papers, counts, puts };
}
const DONE = { arrived: 0, waiting: 0, failed: 0, erased: 0 };

describe('a business paper is copied to Makhzan (MUT-2496)', () => {
  it('sends nothing while the person waits, then the bytes once, and later changes without them', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    expect(w.makhzan.calls).toEqual([]);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    const [paper] = await w.papers();
    expect(w.makhzan.keptOf(w.org)).toEqual([expect.objectContaining({ fileId: paper!.paperId, revision: 1, category: 'business_paper', kind: 'books_approval', state: 'current', issuedOn: '2026-04-01', sha256: sha256(pdf('one')) })]);
    expect(await w.job()).toEqual(DONE);
    await w.h.app.request('/v1/business-papers/books_approval', json({ expiresOn: '2030-01-09' }, w.as, 'PATCH'));
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    expect(w.puts().map((c) => [c.body.meta.revision, c.body.file])).toEqual([[1, true], [2, false]]);
    expect(w.makhzan.keptOf(w.org)[0]).toMatchObject({ revision: 2, expiresOn: '2030-01-09' });
    // The original stays where it was.
    expect(w.storage.objects.size).toBe(1);
  });

  it('replaced, removed and restored within a minute: only the last state is sent', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    await w.save('books_approval', pdf('two'));
    expect((await w.h.app.request('/v1/business-papers/books_approval', { method: 'DELETE', headers: w.as })).status).toBeLessThan(300);
    expect((await w.h.app.request('/v1/business-papers/books_approval/restore', { method: 'POST', headers: w.as })).status).toBe(200);
    expect(await w.job()).toEqual({ ...DONE, arrived: 2 });
    expect(w.puts()).toHaveLength(2);
    expect(w.makhzan.keptOf(w.org).map((f) => [f.sha256, f.state, f.revision]).sort()).toEqual([[sha256(pdf('one')), 'replaced', 2], [sha256(pdf('two')), 'current', 3]].sort());
  });

  it('waits for our own scan, and never sends an infected file', async () => {
    const w = await world();
    const bytes = pdf('one');
    await w.save('books_approval', bytes, false);
    expect(await w.job()).toEqual({ ...DONE, waiting: 1 });
    await scanAll(w.h.store, w.storage);
    w.later(3 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    await w.save('owner_id', EICAR);
    expect(await w.job()).toEqual({ ...DONE, failed: 1 });
    w.later(1_000 * MINUTE);
    expect(await w.job()).toEqual(DONE);
    expect(w.puts()).toHaveLength(1);
    expect(await w.counts()).toMatchObject({ wanted: 2, arrived: 1, waiting: 0, failed: 1, codes: { INFECTED: 1 } });
  });

  it('Makhzan finds a virus: the same bytes are not sent again, whatever changes', async () => {
    const w = await world();
    w.makhzan.scan = 'infected';
    await w.save('books_approval', pdf('one'));
    expect(await w.job()).toEqual({ ...DONE, failed: 1 });
    await w.h.app.request('/v1/business-papers/books_approval', { method: 'DELETE', headers: w.as });
    expect(await w.job()).toEqual({ ...DONE, failed: 1 });
    expect(w.puts().filter((c) => c.body.file)).toHaveLength(1);
    w.makhzan.scan = 'checking';
    await w.save('owner_id', pdf('two'));
    expect(await w.job()).toEqual({ ...DONE, waiting: 1 });
    w.makhzan.keptOf(w.org)[0].scan = 'infected';
    w.later(3 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, failed: 1 });
    expect(w.puts().filter((c) => c.body.file)).toHaveLength(2);
  });

  it('arrived only when Makhzan has checked it and the bytes are the same', async () => {
    const w = await world();
    w.makhzan.scan = 'checking';
    await w.save('books_approval', pdf('one'));
    expect(await w.job()).toEqual({ ...DONE, waiting: 1 });
    expect(await w.job()).toEqual(DONE);
    w.makhzan.keptOf(w.org)[0].scan = 'clean';
    w.makhzan.wrongSha = true;
    w.later(3 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, failed: 1 });
    expect(await w.counts()).toMatchObject({ arrived: 0, failed: 1, codes: { WRONG_SHA256: 1 } });
    w.makhzan.wrongSha = false;
    w.later(60 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    expect(new Set(w.puts().map((c) => c.body.meta.revision))).toEqual(new Set([1]));
  });

  it('Makhzan down for a day: papers save and open as before, and the copy arrives when it is back', async () => {
    const w = await world();
    w.makhzan.down = 'unreachable';
    await w.save('books_approval', pdf('one'));
    for (let i = 0; i < 24; i++) {
      await w.job();
      w.later(60 * MINUTE);
    }
    expect(await w.counts()).toMatchObject({ wanted: 1, arrived: 0, waiting: 1, failed: 0, codes: { UNAVAILABLE: 1 } });
    expect((await read(await w.h.app.request('/v1/business-papers', { headers: w.as }))).items[0]).toMatchObject({ kind: 'books_approval', paper: { file: { ready: true } } });
    // Longer gaps: not a call every hour.
    expect(w.puts().length).toBeLessThan(10);
    w.makhzan.down = null;
    w.later(6 * 60 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
  });

  it('Makhzan down stops the run after three papers; the rest keep their turn', async () => {
    const w = await world();
    for (const kind of ['books_approval', 'owner_id', 'business_licence', 'incorporation_certificate', 'bank_account_approval']) await w.save(kind, pdf(kind));
    w.makhzan.down = 'unreachable';
    expect(await w.job()).toEqual({ ...DONE, waiting: 3 });
    w.makhzan.down = null;
    expect(await w.job()).toEqual({ ...DONE, arrived: 2 });
  });

  it('an answer that was lost is asked for again with the same revision, and nothing is there twice', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    w.makhzan.loseNextAnswer = true;
    expect(await w.job()).toEqual({ ...DONE, waiting: 1 });
    w.later(3 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    expect(w.puts().map((c) => c.body.meta.revision)).toEqual([1, 1]);
    expect(w.makhzan.keptOf(w.org)).toHaveLength(1);
  });

  it.each([
    [403, 'BUSINESS_STOPPED', {}, 'BUSINESS_STOPPED', 'waiting'],
    [403, 'FORBIDDEN', { reason: 'NOT_ENABLED' }, 'NOT_ENABLED', 'waiting'],
    [415, 'FILE_TYPE', {}, 'FILE_TYPE', 'failed'],
    [400, 'VALIDATION_FAILED', {}, 'VALIDATION_FAILED', 'failed'],
  ] as const)('refused with %s %s: kept, tried again, and the operator sees why', async (status, code, extra, shown, as) => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    w.makhzan.refuseFiles.push([status, code, extra]);
    expect(await w.job()).toEqual({ ...DONE, [as]: 1 });
    expect(await w.counts()).toMatchObject({ [as]: 1, codes: { [shown]: 1 } });
    w.later(6 * 60 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
  });

  it('asked to slow down, stops there and waits as long as Makhzan says', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    await w.save('owner_id', pdf('two'));
    w.makhzan.refuseFiles.push([429, 'RATE_LIMITED', {}, { 'retry-after': '600' }]);
    expect(await w.job()).toEqual({ ...DONE, waiting: 1 });
    expect(w.puts()).toHaveLength(1);
    w.later(5 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    w.later(5 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
  });

  it('one paper Makhzan can’t take doesn’t hold up the others, and a conflict goes a revision up', async () => {
    const w = await world();
    for (const [i, kind] of ['books_approval', 'owner_id', 'business_licence'].entries()) await w.save(kind, pdf(String(i)));
    w.makhzan.refuseFiles.push([503, 'INTERNAL'], [409, 'REVISION_CONFLICT']);
    expect(await w.job()).toEqual({ ...DONE, waiting: 1, arrived: 2 });
    expect(w.puts().map((c) => c.body.meta.revision).sort()).toEqual([1, 1, 1, 2]);
  });

  it('Makhzan is ahead of us (our database went back): takes the number above its own', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    await w.job();
    Object.assign(w.makhzan.keptOf(w.org)[0], { revision: 7 });
    await w.h.app.request('/v1/business-papers/books_approval', json({ expiresOn: '2031-01-01' }, w.as, 'PATCH'));
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    expect(w.makhzan.keptOf(w.org)[0]).toMatchObject({ revision: 8, expiresOn: '2031-01-01' });
  });

  it('Makhzan lost the bytes: a change without them sends them again', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    await w.job();
    w.makhzan.kept.clear();
    await w.h.app.request('/v1/business-papers/books_approval', json({ expiresOn: '2031-01-01' }, w.as, 'PATCH'));
    expect(await w.job()).toEqual({ ...DONE, arrived: 1 });
    expect(w.puts().map((c) => c.body.file)).toEqual([true, false, true]);
  });

  it('switch off half way: what waits stays, nothing goes, nothing changes here; an erasure still goes', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    await w.job();
    await w.save('books_approval', pdf('two'));
    await w.turn(false);
    await w.save('owner_id', pdf('three'));
    expect(await w.job()).toEqual(DONE);
    expect(w.puts()).toHaveLength(1);
    w.later(31 * 24 * 60 * MINUTE);
    expect((await w.h.app.request('/jobs/v1/business-papers/sweep', { method: 'POST', headers: JOB })).status).toBe(200);
    w.makhzan.down = 500;
    expect(await w.job()).toEqual({ ...DONE, waiting: 1 });
    w.makhzan.down = null;
    w.later(5 * MINUTE);
    expect(await w.job()).toEqual({ ...DONE, erased: 1 });
    expect(w.makhzan.keptOf(w.org)).toEqual([]);
    expect(await w.job()).toEqual(DONE);
  });

  it('never on: no row, no call', async () => {
    const w = await world({ on: false });
    await w.save('books_approval', pdf('one'));
    expect(await w.job()).toEqual(DONE);
    expect([w.makhzan.calls, await w.counts()]).toEqual([[], undefined]);
  });

  it('a deleted business: its files and the requests it asked for are erased, also when Makhzan was down, and repeating is safe', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    await w.job();
    await w.save('owner_id', pdf('two'));
    const other = await businessOf(w.h, await person(w.h), 'Client');
    const asked = await w.makhzan.client.createRequest(w.org, { ref: { entityType: 'x', entityId: other }, sentBy: { id: 'u', name: 'U' }, business: { name: 'B' }, language: 'ar', recipient: { name: 'R' }, items: [{ kind: 'UPLOAD', documentType: 'id_card' }] } as Loose, 'k-1');
    const id = randomUUID();
    await w.h.store.documentRequests.start({ id, organizationId: other, askingOrganizationId: w.org, byEmail: true, dueOn: null, createdByUserId: null, createdAt: w.h.now() });
    await w.h.store.documentRequests.applyReading({ id, askingOrganizationId: w.org, reading: { makhzanId: asked.id, status: 'PENDING', version: 1, dueOn: null, mailFailed: false, snapshot: { items: [] } as Loose }, at: w.h.now() });
    const at = w.h.now();
    const session = await w.h.store.sessions.create({ userId: w.owner.userId, tokenDigest: `${randomUUID()}${randomUUID()}`.replace(/-/g, ''), kind: 'cookie', at: at, idleExpiresAt: at, absoluteExpiresAt: at, userAgent: null });
    await w.h.store.users.requestClosure({ userId: w.owner.userId, at, deleteAfter: at, endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
    w.later(60 * 24 * 60 * MINUTE);
    const purged = await runAccountPurge({ store: w.h.store, stripe: null, storage: w.storage, logger: pino({ level: 'silent' }), now: w.h.now(), dryRun: false });
    expect(purged.rows[0]).toMatchObject({ outcome: 'purged' });
    expect(await w.job()).toEqual(DONE);
    w.later(5 * MINUTE);
    w.makhzan.down = 'unreachable';
    const before = await w.job();
    expect(before).toMatchObject({ erased: 0, arrived: 0 });
    expect(w.makhzan.keptOf(w.org)).toHaveLength(1);
    w.makhzan.down = null;
    w.later(5 * MINUTE);
    // Its answer is lost: the second time says the same.
    w.makhzan.loseNextAnswer = true;
    await w.job();
    w.later(15 * MINUTE);
    await w.job();
    expect([w.makhzan.keptOf(w.org), w.makhzan.requests.has(asked.id), w.makhzan.erased.has(w.org)]).toEqual([[], false, true]);
    w.later(24 * 60 * MINUTE);
    const calls = w.makhzan.calls.length;
    expect(await w.job()).toEqual(DONE);
    expect(w.makhzan.calls).toHaveLength(calls);
    // The second paper was never sent after its business was gone.
    expect(w.puts()).toHaveLength(1);
  });

  it('requests are still worked while papers fail: another job, another budget', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    expect((await w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST', headers: JOB })).status).toBe(200);
    expect(w.puts()).toHaveLength(0);
  });

  it('logs ids, counts and codes, never a name, a kind or a date', async () => {
    const w = await world();
    await w.save('books_approval', pdf('one'));
    w.makhzan.refuseFiles.push([415, 'FILE_TYPE', { message: NAME }]);
    await w.job();
    w.later(6 * 60 * MINUTE);
    w.makhzan.down = 500;
    await w.job();
    w.later(6 * 60 * MINUTE);
    w.makhzan.down = null;
    await w.job();
    const ours = w.lines.filter((l) => /paper[-_ ]cop/i.test(l));
    expect(ours.length).toBeGreaterThan(2);
    for (const line of ours) expect(line).not.toMatch(/zanzibar|books_approval|2026-04-01|"kind"/i);
  });

  it('needs the job token, and is not there without Makhzan', async () => {
    const w = await world();
    expect((await w.h.app.request('/jobs/v1/makhzan/papers', { method: 'POST' })).status).toBe(401);
    const none = await world({ configured: false });
    expect((await none.h.app.request('/jobs/v1/makhzan/papers', { method: 'POST', headers: JOB })).status).toBe(404);
  });
});

describe('the operator (MUT-2496)', () => {
  it('turns it on and off for one business, audited, and sees counts and codes only', async () => {
    const h = operatorHarness();
    const op = await operator(h);
    const made = await opRead(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const path = `/v1/operator/organizations/${made.id}/paper-copies`;
    const on = await post(h, path, op.token, { enabled: true });
    expect(on.status, await on.clone().text()).toBe(200);
    expect(await opRead(on)).toEqual({ organizationId: made.id, onSince: expect.any(String) });
    const seen = await get(h, '/v1/operator/paper-copies', op.token);
    expect(await opRead(seen)).toEqual({ businesses: [{ organizationId: made.id, on: true, wanted: 0, arrived: 0, waiting: 0, failed: 0, erasing: 0, codes: {} }], erasures: { waiting: 0, codes: {} } });
    expect(await opRead(await post(h, path, op.token, { enabled: false }))).toEqual({ organizationId: made.id, onSince: null });
    const actions = (await h.store.audit.listByOrganization(made.id, 50)).map((e) => e.action).filter((a) => a.includes('paper_copies'));
    expect(actions.sort()).toEqual(['organization.paper_copies_disabled', 'organization.paper_copies_enabled']);
    expect((await post(h, `/v1/operator/organizations/${randomUUID()}/paper-copies`, op.token, { enabled: true })).status).toBe(404);
    expect((await h.app.request('/v1/operator/paper-copies')).status).toBe(401);
  });
});
