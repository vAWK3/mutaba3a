import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, T0, type AccountantHarness } from './helpers/accountants.js';

/** MUT-1641: the documents list's status filters, counts and log over the routes, and the one send action. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567', email: 'billing@barmajiyat.example.com' };
const CONSENT = { method: 'ELECTRONIC', wordingVersion: 'v1', source: 'portal' };

function harness(options: { documentSend?: boolean; limit?: number } = {}) {
  const store = new MemoryLedgerStore();
  const transport = new MemoryMailTransport(() => T0);
  const mailer = createMailer({ transport, store, logger: pino({ level: 'silent' }), now: () => T0, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
  const h = issuingHarness({ store, mailer, documentSend: options.documentSend ?? true, ...(options.limit ? { documentSendLimiter: new SlidingWindowRateLimiter(options.limit, 3_600_000) } : {}) });
  // The harness reads its outbox (the accountant invite) from `transport`: point it at ours.
  return { ...h, transport } as typeof h;
}

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const issue = async (over: Record<string, unknown> = {}) =>
    read(await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }], ...over }, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string, issue };
}
type World = Awaited<ReturnType<typeof world>>;

const list = async (h: AccountantHarness, w: World, query: string, headers = w.on) => (await read(await h.app.request(`/v1/issued-documents?${query}`, { headers }))).items as Array<{ id: string; delivery: { to: string | null; sendCount: number } }>;
const counts = async (h: AccountantHarness, w: World, query = '', headers = w.on) => read(await h.app.request(`/v1/issued-documents/counts?${query}`, { headers }));
const sendEmail = (h: AccountantHarness, w: World, id: string, key = idem()) => h.app.request(`/v1/issued-documents/${id}/send`, json({ channel: 'EMAIL', to: 'dana@example.com', consent: CONSENT }, { ...w.on, ...key }));

describe('issued documents by status over the routes (MUT-1641)', () => {
  it('state and notSent filter the list, counts match it, delivery carries sendCount', async () => {
    const h = harness();
    const w = await world(h);
    const sent = await w.issue({ dueDate: '2026-11-30' });
    const open = await w.issue({ dueDate: '2026-11-30' });
    const receipt = await w.issue({ docType: 'RECEIPT', appliesToDocumentId: open.id, payment: { method: 'BANK', receivedOn: '2026-11-05' }, lines: [{ description: 'Part', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] });
    expect((await sendEmail(h, w, sent.id)).status).toBe(200);
    expect((await sendEmail(h, w, sent.id)).status).toBe(200);

    // One clock: both issued at the same instant, so the newest-first tie falls to the id.
    expect((await list(h, w, 'state=unpaid')).map((d) => d.id).sort()).toEqual([open.id, sent.id].sort());
    expect((await list(h, w, 'state=unpaid&notSent=true')).map((d) => d.id)).toEqual([open.id]);
    expect((await list(h, w, 'state=paid')).map((d) => d.id)).toEqual([receipt.id]);
    expect(await list(h, w, 'state=cancelled')).toEqual([]);
    expect((await list(h, w, '')).find((d) => d.id === sent.id)!.delivery).toMatchObject({ state: 'SENT', to: 'dana@example.com', sendCount: 2 });
    expect(await counts(h, w)).toEqual({ all: 3, unpaid: 2, overdue: 0, paid: 1, cancelled: 0, notSent: 2, quotes: { open: 0, partly: 0, converted: 0, expired: 0, cancelled: 0 }, months: [{ month: '2026-11', count: 3 }] });
    expect(await counts(h, w, 'notSent=true')).toEqual({ all: 2, unpaid: 1, overdue: 0, paid: 1, cancelled: 0, notSent: 2, quotes: { open: 0, partly: 0, converted: 0, expired: 0, cancelled: 0 }, months: [{ month: '2026-11', count: 2 }] });
    expect(await counts(h, w, 'docType=RECEIPT')).toMatchObject({ all: 1, paid: 1 });
  });

  it('months lists only months with documents, newest first, under the search but never the month itself (MUT-1700)', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue({ documentDate: '2026-09-14' });
    await w.issue();
    await w.issue();
    expect((await counts(h, w)).months).toEqual([{ month: '2026-11', count: 2 }, { month: '2026-09', count: 1 }]);
    // A month chosen narrows the chips, not the menu.
    expect(await counts(h, w, 'from=2026-09-01&to=2026-09-30')).toMatchObject({ all: 1, months: [{ month: '2026-11', count: 2 }, { month: '2026-09', count: 1 }] });
    expect((await counts(h, w, 'q=zzz')).months).toEqual([]);
  });

  it('overdue turns at midnight in the profile\'s timezone (Asia/Jerusalem), not the server\'s', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await w.issue({ dueDate: '2026-11-20' });
    // 23:30 in Jerusalem on the due date (21:30 UTC): not yet late.
    h.setNow(new Date('2026-11-20T21:30:00Z'));
    expect(await list(h, w, 'state=overdue')).toEqual([]);
    expect(await counts(h, w)).toMatchObject({ unpaid: 1, overdue: 0 });
    // 00:30 the next day in Jerusalem, still 20 November in UTC: late.
    h.setNow(new Date('2026-11-20T22:30:00Z'));
    expect((await list(h, w, 'state=overdue')).map((d) => d.id)).toEqual([doc.id]);
    expect(await counts(h, w)).toMatchObject({ unpaid: 1, overdue: 1 });
  });

  it('with sending off, notSent is ignored and its count is null', async () => {
    const h = harness({ documentSend: false });
    const w = await world(h);
    await w.issue();
    expect(await list(h, w, 'notSent=true')).toHaveLength(1);
    // No due date given: it falls due on its own date (5 November), before today.
    expect(await counts(h, w, 'notSent=true')).toEqual({ all: 1, unpaid: 1, overdue: 1, paid: 0, cancelled: 0, notSent: null, quotes: { open: 0, partly: 0, converted: 0, expired: 0, cancelled: 0 }, months: [{ month: '2026-11', count: 1 }] });
  });

  it('the log lists issue, send and payment with time and user; an accountant sees the state and the log, never the address', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await w.issue();
    expect((await sendEmail(h, w, doc.id)).status).toBe(200);
    await w.issue({ docType: 'RECEIPT', appliesToDocumentId: doc.id, payment: { method: 'BANK', receivedOn: '2026-11-05' }, lines: [{ description: 'Part', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] });
    const log = await read(await h.app.request(`/v1/issued-documents/${doc.id}/events`, { headers: w.on }));
    expect(log.items.map((e: { kind: string }) => e.kind)).toEqual(['ISSUED', 'SENT', 'PAYMENT']);
    expect(log.items[0]).toMatchObject({ actorUserId: w.owner.userId, number: doc.number, at: expect.any(String) });
    expect(log.items[1]).toMatchObject({ channel: 'EMAIL', to: 'dana@example.com', copyIndex: 0, actorUserId: w.owner.userId });
    expect(log.items[2]).toMatchObject({ amount: '100.00', actorUserId: w.owner.userId });

    const acc = await shared(h, w.owner, w.profileId);
    const asAccountant = acc.on(w.profileId);
    const theirs = await read(await h.app.request(`/v1/issued-documents/${doc.id}/events`, { headers: asAccountant }));
    expect(theirs.items.map((e: { to: string | null }) => e.to)).toEqual([null, null, null]);
    expect((await list(h, w, 'state=unpaid', asAccountant))[0]!.delivery).toMatchObject({ state: 'SENT', to: null, sendCount: 1 });
    expect(await counts(h, w, '', asAccountant)).toMatchObject({ all: 2, unpaid: 1 });
    expect((await h.app.request('/v1/issued-documents/00000000-0000-4000-8000-000000000000/events', { headers: w.on })).status).toBe(404);
  });
});

describe('the log completes (MUT-1598)', () => {
  const eventsOf = async (h: AccountantHarness, w: World, id: string, headers = w.on) => (await read(await h.app.request(`/v1/issued-documents/${id}/events`, { headers }))).items as Array<Record<string, unknown>>;

  it('write-off and undo appear with the person, the amount and the copy mark; "You" is the caller, an accountant sees the name', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await w.issue();
    expect((await sendEmail(h, w, doc.id)).status).toBe(200);
    const off = (path: string, body: unknown = {}) => h.app.request(`/v1/receivables/${doc.receivableId}/${path}`, json(body, { ...w.on, ...idem() }));
    h.setNow(new Date('2026-11-06T10:00:00Z'));
    expect((await off('write-off', { date: '2026-11-06', reason: 'Client closed' })).status).toBe(200);
    h.setNow(new Date('2026-11-06T11:00:00Z'));
    expect((await off('undo-write-off')).status).toBe(200);
    h.setNow(new Date('2026-11-06T12:00:00Z'));
    expect((await off('write-off')).status).toBe(200);

    const log = await eventsOf(h, w, doc.id);
    expect(log.map((e) => e.kind)).toEqual(['ISSUED', 'SENT', 'WRITTEN_OFF', 'WRITE_OFF_UNDONE', 'WRITTEN_OFF']);
    expect(log[2]).toMatchObject({ amount: '1180.00', actorUserId: w.owner.userId, isSelf: true, actor: { id: w.owner.userId, name: expect.any(String) }, copyMark: null });
    expect(log[3]).toMatchObject({ amount: '1180.00', source: 'undo' });
    expect(log[1]).toMatchObject({ copyIndex: 0, copyMark: 'ORIGINAL', isSelf: true });
    expect((await sendEmail(h, w, doc.id)).status).toBe(200);
    expect((await eventsOf(h, w, doc.id)).find((e) => e.copyIndex === 1)).toMatchObject({ kind: 'SENT', copyMark: 'COPY' });

    const acc = await shared(h, w.owner, w.profileId);
    const theirs = await eventsOf(h, w, doc.id, acc.on(w.profileId));
    expect(theirs.filter((e) => e.kind === 'WRITTEN_OFF')).toHaveLength(2);
    expect(theirs.every((e) => e.to === null)).toBe(true);
    expect(theirs.find((e) => e.kind === 'WRITTEN_OFF')).toMatchObject({ isSelf: false, actor: { id: w.owner.userId, name: log[2]!.actor && (log[2]!.actor as { name: string }).name } });
  });

  it('a payment request gets no write-off entries', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    expect((await eventsOf(h, w, request.id)).map((e) => e.kind)).toEqual(['ISSUED']);
  });
});

describe('issued documents: search, sort and month over the routes (MUT-1635)', () => {
  const page = async (h: AccountantHarness, w: World, query: string, headers = w.on) => read(await h.app.request(`/v1/issued-documents?${query}`, { headers })) as Promise<{ items: Array<{ id: string; number: number; documentDate: string }>; nextCursor: string | null }>;

  it('q finds the customer by name, the number, and the gross or outstanding amount; counts take it too', async () => {
    const h = harness();
    const w = await world(h);
    const small = await w.issue({ lines: [{ description: 'Small', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] });
    const big = await w.issue({ lines: [{ description: 'Big', kind: 'SERVICE', quantity: '1', unitPrice: '2500.00' }] });
    const ids = async (q: string, extra = '') => (await list(h, w, `q=${encodeURIComponent(q)}${extra}`)).map((d) => d.id).sort();
    expect(await ids('acme')).toEqual([big.id, small.id].sort());
    expect(await ids('ZZZ')).toEqual([]);
    expect(await ids(String(big.number))).toContain(big.id);
    expect(await ids('2,950')).toEqual([big.id]);
    expect(await ids('٢٩٥٠٫٠٠')).toEqual([big.id]);
    expect(await ids('acme', '&state=paid')).toEqual([]);
    expect(await counts(h, w, 'q=2950')).toMatchObject({ all: 1, unpaid: 1 });
    expect((await h.app.request('/v1/issued-documents?q=', { headers: w.on })).status).toBe(422);
    expect((await h.app.request(`/v1/issued-documents?q=${'x'.repeat(101)}`, { headers: w.on })).status).toBe(422);
  });

  it('sorts by date or amount, pages each sort without a missing or repeated row, and refuses another sort\'s cursor', async () => {
    const h = harness();
    const w = await world(h);
    const made: string[] = [];
    for (const [date, price] of [['2026-11-01', '500.00'], ['2026-11-02', '300.00'], ['2026-11-03', '200.00'], ['2026-11-04', '100.00'], ['2026-11-05', '400.00']]) {
      made.push((await w.issue({ documentDate: date, lines: [{ description: 'X', kind: 'SERVICE', quantity: '1', unitPrice: price }] })).id);
    }
    const walk = async (sort: string) => {
      const out: string[] = [];
      let cursor: string | null = null;
      do {
        const p = await page(h, w, `sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        out.push(...p.items.map((d) => d.id));
        cursor = p.nextCursor;
      } while (cursor);
      return out;
    };
    const byAmount = [made[3]!, made[2]!, made[1]!, made[4]!, made[0]!];
    expect(await walk('amount_asc')).toEqual(byAmount);
    expect(await walk('amount_desc')).toEqual([...byAmount].reverse());
    const dateDesc = await walk('date_desc');
    expect(dateDesc).toEqual([...made].reverse());
    expect(await walk('date_asc')).toEqual([...dateDesc].reverse());
    expect((await list(h, w, '')).map((d) => d.id)).toEqual(dateDesc);
    const first = await page(h, w, 'sort=amount_asc&limit=2');
    expect((await h.app.request(`/v1/issued-documents?sort=date_desc&cursor=${first.nextCursor}`, { headers: w.on })).status).toBe(422);
    expect((await h.app.request('/v1/issued-documents?sort=nope', { headers: w.on })).status).toBe(422);
  });

  it('from and to narrow to a month, with the sort and the search', async () => {
    const h = harness();
    const w = await world(h);
    const nov = await w.issue({ documentDate: '2026-11-05' });
    await w.issue({ documentDate: '2026-12-02' });
    const p = await page(h, w, 'from=2026-11-01&to=2026-11-30&q=acme&sort=date_asc');
    expect(p.items.map((d) => d.id)).toEqual([nov.id]);
    expect(await counts(h, w, 'from=2026-11-01&to=2026-11-30&q=acme')).toMatchObject({ all: 1 });
  });
});

describe('send many documents at once (MUT-1636)', () => {
  const post = (h: AccountantHarness, w: World, body: unknown, key: string | null = idem()['idempotency-key']) =>
    h.app.request('/v1/issued-documents/send-batch', json(body, { ...w.on, ...(key ? { 'idempotency-key': key } : {}) }));
  async function customerWith(h: AccountantHarness, w: World, name: string, email: string | null, consent: boolean) {
    const c = await read(await h.app.request('/v1/customers', json({ name, ...(email ? { email } : {}) }, { ...w.on, ...idem() })));
    if (email && consent) expect((await h.app.request('/v1/issuing/document-consents', json({ contact: { email }, state: 'GIVEN', ...CONSENT }, { ...w.on, ...idem() }))).status).toBe(201);
    return c.id as string;
  }

  it('dry run counts what would go, skipped with reasons and what was sent before, and writes nothing', async () => {
    const h = harness();
    const w = await world(h);
    const ok = await w.issue({ customerId: await customerWith(h, w, 'Dana', 'dana@example.com', true) });
    const noConsent = await w.issue({ customerId: await customerWith(h, w, 'Omar', 'omar@example.com', false) });
    const noEmail = await w.issue({});
    const missing = '3f2b8a52-6d0e-4c3a-9a55-0d6f3c1b2a11';
    expect((await sendEmail(h, w, ok.id)).status).toBe(200);
    const res = await post(h, w, { ids: [ok.id, noConsent.id, noEmail.id, missing], dryRun: true }, null);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ toSend: 1, capped: false, rateLimited: null });
    expect(body.skipped).toEqual(expect.arrayContaining([{ id: noConsent.id, reason: 'NO_CONSENT' }, { id: noEmail.id, reason: 'NO_EMAIL' }, { id: missing, reason: 'NOT_FOUND' }]));
    expect(body.alreadySent).toEqual([expect.objectContaining({ id: ok.id, to: 'dana@example.com', number: ok.number })]);
    expect((await list(h, w, '')).find((d) => d.id === ok.id)!.delivery).toMatchObject({ sendCount: 1 });
  });

  it('sends the sendable ones, skips the rest, sends again what went before, and a replay sends nothing new', async () => {
    const h = harness();
    const w = await world(h);
    const dana = await customerWith(h, w, 'Dana', 'dana@example.com', true);
    const a = await w.issue({ customerId: dana });
    const b = await w.issue({ customerId: dana });
    const noEmail = await w.issue({});
    const key = idem()['idempotency-key'];
    const first = await read(await post(h, w, { ids: [a.id, b.id, noEmail.id] }, key));
    expect(first.sent.map((s: { id: string }) => s.id).sort()).toEqual([a.id, b.id].sort());
    expect(first.sent[0]).toMatchObject({ channel: 'EMAIL', to: 'dana@example.com' });
    expect(first.skipped).toEqual([{ id: noEmail.id, reason: 'NO_EMAIL' }]);
    const replay = await post(h, w, { ids: [a.id, b.id, noEmail.id] }, key);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    const docs = await list(h, w, '');
    expect(docs.find((d) => d.id === a.id)!.delivery).toMatchObject({ state: 'SENT', sendCount: 1 });
    // Confirmed again with a new key: sent again.
    const again = await read(await post(h, w, { ids: [a.id] }));
    expect(again.sent).toHaveLength(1);
    expect((await list(h, w, '')).find((d) => d.id === a.id)!.delivery).toMatchObject({ sendCount: 2 });
  });

  it('the hourly allowance cuts the batch: it sends what fits and skips the rest with retryAt; the dry run says so first', async () => {
    const h = harness({ limit: 2 });
    const w = await world(h);
    const dana = await customerWith(h, w, 'Dana', 'dana@example.com', true);
    const ids = [(await w.issue({ customerId: dana })).id, (await w.issue({ customerId: dana })).id, (await w.issue({ customerId: dana })).id];
    const dry = await read(await post(h, w, { ids, dryRun: true }, null));
    expect(dry.rateLimited).toMatchObject({ now: 2 });
    expect(dry.toSend).toBe(3);
    const done = await read(await post(h, w, { ids }));
    expect(done.sent).toHaveLength(2);
    expect(done.skipped).toEqual([expect.objectContaining({ reason: 'RATE_LIMITED' })]);
    expect(done.retryAt).toEqual(expect.any(String));
  });

  it('a filter over 50 is 422 TOO_MANY with the count; more than 50 ids is refused; a key is needed unless dry; sending off is 404', async () => {
    const h = harness();
    const w = await world(h);
    for (let i = 0; i < 51; i += 1) await w.issue({});
    const over = await post(h, w, { filter: { state: 'unpaid' } });
    expect(over.status).toBe(422);
    expect((await read(over)).error).toMatchObject({ code: 'TOO_MANY', details: { count: 51, max: 50 } });
    expect(await read(await post(h, w, { filter: {}, dryRun: true }, null))).toMatchObject({ capped: true });
    expect((await post(h, w, { ids: Array.from({ length: 51 }, () => '3f2b8a52-6d0e-4c3a-9a55-0d6f3c1b2a11') })).status).toBe(422);
    expect((await post(h, w, { ids: ['3f2b8a52-6d0e-4c3a-9a55-0d6f3c1b2a11'] }, null)).status).toBe(422);
    const off = harness({ documentSend: false });
    const wo = await world(off);
    expect((await post(off, wo, { ids: ['3f2b8a52-6d0e-4c3a-9a55-0d6f3c1b2a11'], dryRun: true }, null)).status).toBe(404);
  });
});

describe('one send action writes every SEND copy (MUT-1641, M4)', () => {
  it('over the hourly allowance: 429 with Retry-After and retryAt, nothing recorded', async () => {
    const h = harness({ limit: 1 });
    const w = await world(h);
    const doc = await w.issue();
    expect((await sendEmail(h, w, doc.id)).status).toBe(200);
    const limited = await sendEmail(h, w, doc.id);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    const body = await read(limited);
    expect(new Date(body.error.details.retryAt).getTime()).toBeGreaterThan(T0.getTime());
    expect((await h.store.issuing.copiesOf(w.profileId, [doc.id])).get(doc.id)).toHaveLength(1);
  });

  it('a replay of the same key sends nothing new; missing consent writes nothing', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await w.issue();
    const key = idem();
    const first = await read(await sendEmail(h, w, doc.id, key));
    expect(await read(await sendEmail(h, w, doc.id, key))).toEqual(first);
    const refused = await h.app.request(`/v1/issued-documents/${doc.id}/send`, json({ channel: 'EMAIL', to: 'nobody@example.com' }, { ...w.on, ...idem() }));
    expect(refused.status).toBe(409);
    expect((await h.store.issuing.copiesOf(w.profileId, [doc.id])).get(doc.id)).toHaveLength(1);
    expect((await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).delivery.sendCount).toBe(1);
  });

  it('no code outside send-action.ts writes a SEND copy (source scan)', () => {
    const root = join(import.meta.dirname, '..');
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
      return path.endsWith('.ts') ? [path] : [];
    });
    // The store ports and adapters define recordSend; the guard lists it; everything else goes through the action.
    const allowed = new Set(['issuing/send-action.ts', 'repositories/ports.ts', 'repositories/memory.ts', 'repositories/prisma.ts', 'auth/store-guard.ts']);
    const writers = files(root).filter((f) => /\brecordSend\b/.test(readFileSync(f, 'utf8'))).map((f) => relative(root, f));
    expect(writers.filter((f) => !allowed.has(f))).toEqual([]);
    expect(files(root).filter((f) => /channel: 'SEND'/.test(readFileSync(f, 'utf8'))).map((f) => relative(root, f)).filter((f) => !allowed.has(f))).toEqual([]);
    const routes = readFileSync(join(root, 'routes/issuing.ts'), 'utf8');
    expect(routes).toMatch(/sendIssuedDocument\(sendContext\(/);
  });
});
