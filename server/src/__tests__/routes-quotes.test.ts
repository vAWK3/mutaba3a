import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { quoteIdOf } from '../notifications/sources/reminders.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { AppDependencies } from '../app.js';
import { ADMIN, businessOf, DAY, idem, issuingHarness, json, person, read, SAME_ORIGIN, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2545 (ADR-764): quotes as a place of their own, negotiated in rounds, over the routes on the memory store: the page
 * and its counts, a new round, the customer's one address, asking for changes, quotes not sent yet, who sees what, and
 * that no quote amount reaches any money figure. The clock is 2026-11-06 09:00 UTC.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const line = (description: string, unitPrice: string) => ({ description, kind: 'SERVICE', quantity: '1', unitPrice });

async function setup(over: Partial<AppDependencies> = {}) {
  const h: AccountantHarness = issuingHarness({ store: new MemoryLedgerStore(), quotes: true, quoteAccept: true, invoicingForAll: true, businessHome: true, portalNav: true, ...over });
  const owner = await person(h);
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customerOf = async (name: string) => (await read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })))).id as string;
  const customerId = await customerOf('Acme Digital');
  const send = (body: Loose = {}) =>
    h.app.request('/v1/issued-documents', json({ docType: 'QUOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId, pricesIncludeVat: true, lines: [line('Website', '4000.00')], ...body }, { ...on, ...idem() }));
  const sent = async (body: Loose = {}): Promise<Loose> => {
    // Each document a second after the last, so newest first is the order they were sent in.
    h.setNow(new Date(h.now().getTime() + 1_000));
    const res = await send(body);
    const doc = await read(res);
    expect(res.status, JSON.stringify(doc)).toBe(201);
    return doc;
  };
  const get = async (path: string, who: Record<string, string> = on): Promise<Loose> => {
    const res = await h.app.request(path, { headers: who });
    const body = await read(res);
    expect(res.status, `${path} ${JSON.stringify(body)}`).toBe(200);
    return body;
  };
  const act = (path: string, body: Loose = {}, method = 'POST', who: Record<string, string> = on) => h.app.request(path, json(body, { ...who, ...idem() }, method));
  const token = async (id: string) => ((await read(await act(`/v1/issued-documents/${id}/accept-link`))).url as string).split('#')[1]!;
  const link = (verb: string, body: Loose) => h.app.request(`/v1/quote-links/${verb}`, json(body, SAME_ORIGIN));
  const mark = (id: string) => act(`/v1/issued-documents/${id}/acceptance`, { name: 'Rana Khoury', acceptedOn: '2026-11-06' });
  return { h, owner, profileId, on, customerId, customerOf, send, sent, get, act, token, link, mark };
}
type T = Awaited<ReturnType<typeof setup>>;
const reasonOf = async (res: Response) => ({ status: res.status, reason: (await read(res)).error.details?.reason });
const draftBody = (t: T, over: Loose = {}) => ({ customerId: t.customerId, replacesQuoteId: null, currency: 'ILS', language: 'ar', pricesIncludeVat: true, lines: [{ description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '900' }], ...over });

describe('GET /v1/quotes (MUT-2545)', () => {
  it('is empty with zero counts, then has one row per negotiation in its state', async () => {
    const t = await setup();
    expect(await t.get('/v1/quotes')).toEqual({ items: [], drafts: [], nextCursor: null, counts: { all: 0, draft: 0, with_customer: 0, changes_asked: 0, confirmed: 0, closed: 0 } });
    const first = await t.sent();
    const second = await t.sent({ replacesQuoteId: first.id, lines: [line('Website', '3500.00')] });
    const agreed = await t.sent({ lines: [line('Hosting', '100.00')], validUntil: '2026-11-10' });
    expect((await t.mark(agreed.id)).status).toBe(201);
    const page = await t.get('/v1/quotes');
    expect(page.items).toEqual([
      expect.objectContaining({ id: agreed.id, state: 'confirmed', round: 1, title: 'Hosting', amount: '100.00' }),
      { id: second.id, displayNumber: 'QT-0002', state: 'with_customer', expired: false, customerId: t.customerId, customerName: 'Acme Digital', title: 'Website', currency: 'ILS', amount: '3500.00', date: '2026-11-06', validUntil: '2026-12-06', round: 2 },
    ]);
    expect(page.counts).toEqual({ all: 2, draft: 0, with_customer: 1, changes_asked: 0, confirmed: 1, closed: 0 });
    // A count is the whole list's, whatever state or page is asked for.
    const one = await t.get('/v1/quotes?state=confirmed&limit=1');
    expect(one.items.map((i: Loose) => i.id)).toEqual([agreed.id]);
    expect(one.counts).toEqual(page.counts);
    const p1 = await t.get('/v1/quotes?limit=1');
    const p2 = await t.get(`/v1/quotes?limit=1&cursor=${p1.nextCursor}`);
    expect([p1.items[0].id, p2.items[0].id, p2.nextCursor]).toEqual([agreed.id, second.id, null]);
  });

  it('filters by customer, date and valid until, and finds any round’s number', async () => {
    const t = await setup();
    const first = await t.sent({ documentDate: '2026-11-01', validUntil: '2026-11-20' });
    const latest = await t.sent({ replacesQuoteId: first.id, documentDate: '2026-11-02', validUntil: '2026-11-25' });
    const other = await t.sent({ customerId: await t.customerOf('Gulf Feed'), documentDate: '2026-11-05' });
    const ids = async (query: string) => (await t.get(`/v1/quotes?${query}`)).items.map((i: Loose) => i.id);
    expect(await ids(`customerId=${t.customerId}`)).toEqual([latest.id]);
    expect(await ids('from=2026-11-03')).toEqual([other.id]);
    expect(await ids('validTo=2026-11-30')).toEqual([latest.id]);
    expect(await ids('validFrom=2026-11-26')).toEqual([other.id]);
    expect(await ids('q=QT-0001')).toEqual([latest.id]);
    expect(await ids('q=gulf')).toEqual([other.id]);
    expect((await t.get('/v1/quotes?q=gulf')).counts).toMatchObject({ all: 1, with_customer: 1 });
    expect((await t.h.app.request('/v1/quotes?from=yesterday', { headers: t.on })).status).toBe(422);
  });

  it('is 404 with QUOTES off; a bookkeeper sees it whole, an accountant without the drafts, a submitter and a stranger none of it', async () => {
    const off = await setup({ quotes: false });
    for (const path of ['/v1/quotes', '/v1/quote-drafts/00000000-0000-4000-8000-000000000000']) expect((await off.h.app.request(path, { headers: off.on })).status, path).toBe(404);
    const t = await setup();
    const quote = await t.sent();
    expect((await t.act('/v1/quote-drafts', draftBody(t))).status).toBe(201);
    const member = async (role: 'BOOKKEEPER' | 'SUBMITTER'): Promise<Person> => {
      const who = await person(t.h);
      await t.h.store.memberships.grant(who.userId, t.profileId, t.h.now());
      await reroleMember(t.h.store, who.userId, t.profileId, role);
      return who;
    };
    const keeper = (await member('BOOKKEEPER')).on(t.profileId);
    expect((await t.get('/v1/quotes', keeper)).counts).toMatchObject({ all: 2, draft: 1 });
    const accountant = (await shared(t.h, t.owner, t.profileId)).on(t.profileId);
    const seen = await t.get('/v1/quotes', accountant);
    expect([seen.items.length, seen.drafts, seen.counts.draft, seen.counts.all]).toEqual([1, [], 0, 1]);
    expect((await t.get(`/v1/issued-documents/${quote.id}/rounds`, accountant)).items).toHaveLength(1);
    expect((await t.act('/v1/quote-drafts', draftBody(t), 'POST', accountant)).status).toBe(403);
    const submitter = (await member('SUBMITTER')).on(t.profileId);
    expect((await t.h.app.request('/v1/quotes', { headers: submitter })).status).toBe(403);
    expect((await t.act('/v1/quote-drafts', draftBody(t), 'POST', submitter)).status).toBe(403);
    expect((await t.h.app.request('/v1/quotes', { headers: (await person(t.h)).on(t.profileId) })).status).toBe(404);
    expect((await t.h.app.request('/v1/quotes')).status).toBe(401);
  });
});

describe('a new round (MUT-2545)', () => {
  it('leaves the one before it as it was sent; the rounds read newest first with what changed', async () => {
    const t = await setup();
    const first = await t.sent({ lines: [line('Website', '5000.00'), line('Booking', '600.00')] });
    const token = await t.token(first.id);
    expect((await t.link('request-changes', { token, note: '  Without booking,\r\n\r\n\r\n\r\nplease ' })).status).toBe(200);
    const second = await t.sent({ replacesQuoteId: first.id, lines: [line('Website', '5000.00'), line('Training', '200.00')] });
    const rounds = await t.get(`/v1/issued-documents/${first.id}/rounds`);
    expect(rounds).toMatchObject({ state: 'with_customer', latestId: second.id });
    expect(rounds.items).toMatchObject([
      { id: second.id, round: 2, amount: '5200.00', difference: '-400.00', added: ['Training'], removed: ['Booking'], requests: [], acceptance: null },
      { id: first.id, round: 1, amount: '5600.00', difference: null, added: [], removed: [], requests: [{ note: 'Without booking,\n\nplease' }], acceptance: null },
    ]);
    const old = await t.get(`/v1/issued-documents/${first.id}`);
    // Every field the quote had before is as it was; the round is an addition.
    const { quoteRound, ...rest } = old;
    expect(quoteRound).toEqual({ round: 1, rounds: 2, latestId: second.id, replacedById: second.id });
    expect(rest).toMatchObject({ gross: first.gross, lines: first.lines, displayNumber: 'QT-0001' });
    expect(rest.quote.status).toBe('OPEN');
    expect((await t.get(`/v1/issued-documents/${second.id}`)).quoteRound).toEqual({ round: 2, rounds: 2, latestId: second.id, replacedById: null });
    expect((await t.get('/v1/issued-documents')).items).toHaveLength(2);
  });

  it('is refused once the quote was answered yes, invoiced, closed or replaced, and for another customer, currency or type', async () => {
    const t = await setup();
    const round = async (id: string, over: Loose = {}) => reasonOf(await t.send({ replacesQuoteId: id, ...over }));
    const agreed = await t.sent();
    await t.mark(agreed.id);
    expect(await round(agreed.id)).toEqual({ status: 409, reason: 'QUOTE_ACCEPTED' });
    // The owner's own mark is taken back first; then it goes.
    expect((await t.act(`/v1/issued-documents/${agreed.id}/acceptance`, {}, 'DELETE')).status).toBe(200);
    const next = await t.sent({ replacesQuoteId: agreed.id });
    expect(await round(agreed.id)).toEqual({ status: 409, reason: 'QUOTE_REPLACED' });
    expect((await t.act(`/v1/issued-documents/${agreed.id}/cancel`)).status).toBe(409);
    expect(await reasonOf(await t.mark(agreed.id))).toEqual({ status: 409, reason: 'QUOTE_REPLACED' });
    expect(await reasonOf(await t.act(`/v1/issued-documents/${agreed.id}/accept-link`))).toEqual({ status: 409, reason: 'QUOTE_REPLACED' });
    expect(await reasonOf(await t.h.app.request(`/v1/issued-documents/${agreed.id}/convert-start?docType=TAX_INVOICE&mode=FULL`, { headers: t.on }))).toEqual({ status: 409, reason: 'QUOTE_REPLACED' });
    expect(await round(next.id, { customerId: await t.customerOf('Other') })).toEqual({ status: 422, reason: 'ROUND_MISMATCH' });
    expect(await round(next.id, { docType: 'PAYMENT_REQUEST' })).toEqual({ status: 422, reason: 'FIELD_NOT_ALLOWED_FOR_TYPE' });
    expect((await t.send({ replacesQuoteId: t.customerId })).status).toBe(404);
    const invoiced = await t.sent();
    await t.sent({ docType: 'PAYMENT_REQUEST', fromQuote: { id: invoiced.id, share: { mode: 'PERCENT', percent: '50' } }, lines: (await t.get(`/v1/issued-documents/${invoiced.id}/convert-start?docType=PAYMENT_REQUEST&mode=PERCENT&percent=50`)).start.lines });
    expect(await round(invoiced.id)).toEqual({ status: 409, reason: 'QUOTE_INVOICED' });
    expect((await t.act(`/v1/issued-documents/${next.id}/cancel`)).status).toBe(200);
    expect(await round(next.id)).toEqual({ status: 409, reason: 'QUOTE_CANCELLED' });
  });

  it('of an expired quote goes out: that is what a new round is for', async () => {
    const t = await setup();
    const quote = await t.sent({ validUntil: '2026-11-06' });
    t.h.setNow(new Date(T0.getTime() + 2 * DAY));
    expect((await t.get('/v1/quotes')).items[0]).toMatchObject({ state: 'closed', expired: true });
    await t.sent({ replacesQuoteId: quote.id, documentDate: '2026-11-08' });
    expect((await t.get('/v1/quotes')).counts).toMatchObject({ all: 1, with_customer: 1, closed: 0 });
  });
});

describe('the customer’s address (MUT-2545)', () => {
  it('a single quote answers as before, with the round beside it', async () => {
    const t = await setup();
    const quote = await t.sent();
    const token = await t.token(quote.id);
    const seen = await read(await t.link('view', { token }));
    expect(seen).toMatchObject({ state: 'open', number: 'QT-0001', round: 1, replaces: null, asked: null, acceptance: null });
    // An older page sends no `seen`.
    expect((await read(await t.link('accept', { token, name: 'Rana Khoury' }))).state).toBe('accepted');
  });

  it('the link of any round opens the latest; what the page showed before is not accepted', async () => {
    const t = await setup();
    const first = await t.sent();
    const token = await t.token(first.id);
    const second = await t.sent({ replacesQuoteId: first.id, lines: [line('Website', '3500.00')], notes: 'Second' });
    expect(await read(await t.link('view', { token }))).toMatchObject({ number: 'QT-0002', round: 2, replaces: 'QT-0001', totals: { gross: '3500.00' } });
    for (const verb of ['accept', 'request-changes']) {
      const body = { token, name: 'Rana Khoury', note: 'Lower' };
      expect(await reasonOf(await t.link(verb, { ...body, seen: 'QT-0001' })), verb).toEqual({ status: 409, reason: 'QUOTE_REPLACED' });
      expect(await reasonOf(await t.link(verb, body)), verb).toEqual({ status: 409, reason: 'QUOTE_REPLACED' });
    }
    expect(await t.token(second.id)).toBe(token);
    expect((await read(await t.link('accept', { token, name: 'Rana Khoury', seen: 'QT-0002' }))).state).toBe('accepted');
    expect((await t.get(`/v1/issued-documents/${second.id}`)).acceptance).toMatchObject({ name: 'Rana Khoury', source: 'CUSTOMER' });
    expect((await t.get(`/v1/issued-documents/${first.id}`)).acceptance).toBeNull();
    expect((await t.act(`/v1/issued-documents/${second.id}/accept-link`, {}, 'DELETE')).status).toBe(200);
    expect((await t.link('view', { token })).status).toBe(404);
  });

  it('asks for changes once per note, says nothing about who, and moves the quote to Changes asked', async () => {
    const t = await setup();
    const quote = await t.sent();
    const token = await t.token(quote.id);
    expect(await reasonOf(await t.link('request-changes', { token, note: ' x ' }))).toEqual({ status: 422, reason: 'NOTE_INVALID' });
    const kept = await read(await t.link('request-changes', { token, note: 'Lower the price', seen: 'QT-0001' }));
    expect(kept).toMatchObject({ state: 'open', asked: { note: 'Lower the price' } });
    expect(await read(await t.link('request-changes', { token, note: 'Lower the price', seen: 'QT-0001' }))).toEqual(kept);
    const [row] = (await t.h.store.quoteLinks.changeRequestsOf(t.profileId, [quote.id])).get(quote.id)!;
    expect(Object.keys(row!).sort()).toEqual(['createdAt', 'id', 'linkId', 'note', 'organizationId', 'quoteId']);
    expect((await t.get('/v1/quotes')).items[0].state).toBe('changes_asked');
    // Still open to a yes.
    expect((await read(await t.link('accept', { token, name: 'Rana Khoury', seen: 'QT-0001' }))).state).toBe('accepted');
    expect(await reasonOf(await t.link('request-changes', { token, note: 'And another', seen: 'QT-0001' }))).toEqual({ status: 409, reason: 'QUOTE_ACCEPTED' });
  });

  it('tells each owner of each request once, with the number and never the note, and waits until it is answered (MUT-2572)', async () => {
    const t = await setup();
    const quote = await t.sent();
    const token = await t.token(quote.id);
    const group = async () => (await t.get('/v1/waiting')).groups.find((g: Loose) => g.source === 'quote_changes_asked');
    const mails = () => t.h.transport.list({ to: t.owner.email }).filter((m) => m.template === 'quote-changes-asked');
    const bell = async () => (await t.h.store.notifications.recentOf(t.owner.userId, new Date(0), 50)).filter((r) => r.kind === 'quote_changes_asked');
    expect(await group()).toBeUndefined();
    await t.link('request-changes', { token, note: 'Lower the price', seen: 'QT-0001' });
    await t.link('request-changes', { token, note: 'Lower the price', seen: 'QT-0001' });
    expect(mails()).toHaveLength(1);
    expect(await bell()).toHaveLength(1);
    expect((await bell())[0]).toMatchObject({ subjectRef: 'QT-0001', profileId: t.profileId });
    expect(quoteIdOf((await bell())[0]!.eventKey)).toBe(quote.id);
    await t.link('request-changes', { token, note: 'And sooner', seen: 'QT-0001' });
    expect(mails()).toHaveLength(2);
    expect(await bell()).toHaveLength(2);
    expect(JSON.stringify([mails(), await bell()])).not.toMatch(/Lower the price|And sooner/);
    expect(await group()).toMatchObject({ count: 1, items: [{ id: `quote_changes_asked:${quote.id}`, action: 'ANSWER', opens: { kind: 'DOCUMENT', id: quote.id }, number: 'QT-0001', note: 'And sooner' }] });
    // A new round answers it.
    const second = await t.sent({ replacesQuoteId: quote.id });
    expect(await group()).toBeUndefined();
    await t.link('request-changes', { token, note: 'Almost', seen: 'QT-0002' });
    expect((await group()).items[0].opens.id).toBe(second.id);
    // So does a yes.
    await t.link('accept', { token, name: 'Rana Khoury', seen: 'QT-0002' });
    expect(await group()).toBeUndefined();
  });

  it('is offered only where the business negotiates in rounds: the new portal, or a chain that exists', async () => {
    const t = await setup({ portalNav: false });
    const quote = await t.sent();
    const token = await t.token(quote.id);
    expect(await read(await t.link('view', { token }))).toMatchObject({ state: 'open', canAskChanges: false, round: 1, replaces: null, asked: null });
    expect(await reasonOf(await t.link('request-changes', { token, note: 'Lower' }))).toEqual({ status: 409, reason: 'CHANGES_OFF' });
    // The operator's grant to the owner is enough, and so is a second round.
    await t.sent({ replacesQuoteId: quote.id });
    expect(await read(await t.link('view', { token }))).toMatchObject({ canAskChanges: true, round: 2, replaces: 'QT-0001' });
    const other = await t.sent();
    const otherToken = await t.token(other.id);
    expect((await read(await t.link('view', { token: otherToken }))).canAskChanges).toBe(false);
    expect((await t.h.app.request(`/admin/v1/users/${t.owner.userId}/features/portal_nav`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    expect((await read(await t.link('view', { token: otherToken }))).canAskChanges).toBe(true);
    expect((await read(await t.link('accept', { token: otherToken, name: 'Rana Khoury' }))).canAskChanges).toBe(false);
  });

  it('is limited like accepting, only from the portal’s own page, and not past the date', async () => {
    const t = await setup();
    const quote = await t.sent({ validUntil: '2026-11-06' });
    const token = await t.token(quote.id);
    expect((await t.h.app.request('/v1/quote-links/request-changes', json({ token, note: 'Lower' }, { origin: 'https://evil.example' }))).status).toBe(403);
    expect((await t.link('request-changes', { token: 'A'.repeat(22), note: 'Lower' })).status).toBe(404);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await t.link('request-changes', { token, note: `Note ${i}` })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    t.h.setNow(new Date(T0.getTime() + 2 * DAY));
    expect(await reasonOf(await t.link('request-changes', { token, note: 'Late' }))).toEqual({ status: 409, reason: 'QUOTE_EXPIRED' });
  });

  it('never shows a draft, the owner’s notes on the negotiation or another round’s request', async () => {
    const t = await setup();
    const first = await t.sent();
    const token = await t.token(first.id);
    await t.link('request-changes', { token, note: 'SECRET-ASK' });
    await t.sent({ replacesQuoteId: first.id });
    await t.act('/v1/quote-drafts', draftBody(t, { notes: 'SECRET-DRAFT' }));
    const text = JSON.stringify(await read(await t.link('view', { token })));
    expect(text).not.toMatch(/SECRET/);
    expect(text).not.toContain(t.profileId);
    expect(text).not.toContain(t.customerId);
  });
});

describe('a request for changes reaches the owners (MUT-2572)', () => {
  it('MUT-2572: both owners are pushed (number only, never the note) and mailed; with documentNotices off an owner keeps the bell and gets no mail', async () => {
    const store = new MemoryLedgerStore();
    const sender = new FakePushSender();
    const t = await setup({ store, push: createPushService({ store, sender, logger: pino({ level: 'silent' }) }) });
    const coOwner = await person(t.h);
    expect((await t.h.app.request(`/admin/v1/users/${coOwner.userId}/memberships`, json({ organizationId: t.profileId, role: 'OWNER' }, ADMIN))).status).toBe(201);
    for (const [who, token] of [[t.owner, 'phone-owner'], [coOwner, 'phone-co']] as const) expect((await t.h.app.request('/v1/push-devices', json({ platform: 'ios', token }, who.auth))).status).toBeLessThan(300);
    const mailsTo = (who: Person) => t.h.transport.list({ to: who.email }).filter((m) => m.template === 'quote-changes-asked');
    const bellOf = async (who: Person) => (await store.notifications.recentOf(who.userId, new Date(0), 50)).filter((r) => r.kind === 'quote_changes_asked');
    const ask = async (note: string) => {
      const doc = await t.sent();
      expect((await t.link('request-changes', { token: await t.token(doc.id), note })).status).toBe(200);
      return doc;
    };

    await ask('SECRET-ASK lower please');
    expect(sender.deliveries.map((d) => d.token).sort()).toEqual(['phone-co', 'phone-owner']);
    expect(JSON.stringify(sender.deliveries)).not.toContain('SECRET-ASK');
    for (const who of [t.owner, coOwner]) {
      expect(mailsTo(who)).toHaveLength(1);
      expect(JSON.stringify(mailsTo(who))).not.toContain('SECRET-ASK');
      expect(await bellOf(who)).toHaveLength(1);
    }

    expect((await t.h.app.request('/v1/me/mail-prefs', json({ category: 'documentNotices', on: false }, coOwner.auth, 'PUT'))).status).toBe(200);
    await ask('And sooner');
    expect([mailsTo(t.owner).length, mailsTo(coOwner).length]).toEqual([2, 1]);
    expect((await bellOf(coOwner)).map((r) => r.subjectRef).sort()).toEqual(['QT-0001', 'QT-0002']);
  });
});

describe('quotes not sent yet (MUT-2545)', () => {
  it('saves what was typed, finished or not, shows it on the page, and is gone once sent', async () => {
    const t = await setup();
    const made = await read(await t.act('/v1/quote-drafts', draftBody(t, { validUntil: '2026-12-01' })));
    expect(made).toMatchObject({ customerName: 'Acme Digital', title: 'Logo', amount: '900.00', round: 1, version: 1, validUntil: '2026-12-01', body: draftBody(t, { validUntil: '2026-12-01' }) });
    const unfinished = await read(await t.act('/v1/quote-drafts', draftBody(t, { customerId: null, lines: [{ description: '', kind: 'SERVICE', quantity: '1', unitPrice: '' }] })));
    expect(unfinished).toMatchObject({ customerName: null, title: '', amount: null });
    expect((await t.get('/v1/quotes?state=draft')).drafts).toHaveLength(2);
    expect((await t.get(`/v1/quotes?customerId=${t.customerId}`)).counts).toMatchObject({ all: 1, draft: 1 });
    expect((await t.get('/v1/quotes?q=logo')).drafts.map((d: Loose) => d.id)).toEqual([made.id]);
    expect((await t.get('/v1/quotes?state=closed')).drafts).toEqual([]);
    const put = (version: number, body: Loose) => t.act(`/v1/quote-drafts/${made.id}`, { version, body }, 'PUT');
    expect(await read(await put(1, draftBody(t, { lines: [{ description: 'Logo', kind: 'SERVICE', quantity: '2', unitPrice: '900' }] })))).toMatchObject({ amount: '1800.00', version: 2 });
    expect(await reasonOf(await put(1, draftBody(t)))).toEqual({ status: 409, reason: 'DRAFT_CHANGED' });
    await t.sent({ quoteDraftId: made.id });
    expect((await t.h.app.request(`/v1/quote-drafts/${made.id}`, { headers: t.on })).status).toBe(404);
    expect((await t.act(`/v1/quote-drafts/${unfinished.id}`, {}, 'DELETE')).status).toBe(200);
    expect((await t.get('/v1/quotes')).counts).toMatchObject({ all: 1, draft: 0 });
  });

  it('of a new round says which round it would be; ids of another profile and unknown fields are refused', async () => {
    const t = await setup();
    const quote = await t.sent();
    expect(await read(await t.act('/v1/quote-drafts', draftBody(t, { replacesQuoteId: quote.id })))).toMatchObject({ round: 2, replacesQuoteId: quote.id });
    const other = await setup();
    expect((await t.act('/v1/quote-drafts', draftBody(t, { customerId: other.customerId }))).status).toBe(404);
    expect((await t.act('/v1/quote-drafts', draftBody(t, { replacesQuoteId: other.customerId }))).status).toBe(404);
    expect((await t.act('/v1/quote-drafts', draftBody(t, { secret: 'x' }))).status).toBe(422);
    expect((await t.send({ docType: 'TAX_INVOICE', quoteDraftId: quote.id })).status).toBe(422);
  });
});

describe('a confirmed quote waits (MUT-2545)', () => {
  it('in Waiting until it is invoiced or closed, past its date too', async () => {
    const t = await setup();
    const quote = await t.sent({ validUntil: '2026-11-07' });
    const closed = await t.sent({ validUntil: '2026-11-07' });
    await t.mark(quote.id);
    await t.mark(closed.id);
    const waiting = async () => (await t.get('/v1/waiting')).groups.find((g: Loose) => g.source === 'quote_accepted')?.count ?? 0;
    expect(await waiting()).toBe(2);
    t.h.setNow(new Date(T0.getTime() + 5 * DAY));
    expect(await waiting()).toBe(2);
    expect((await t.get('/v1/quotes')).counts).toMatchObject({ confirmed: 2, closed: 0 });
    await t.act(`/v1/issued-documents/${closed.id}/cancel`);
    expect(await waiting()).toBe(1);
    await t.sent({ docType: 'TAX_INVOICE', documentDate: '2026-11-11', fromQuote: { id: quote.id, share: { mode: 'FULL' } } });
    expect(await waiting()).toBe(0);
  });
});

describe('an offer is never money (MUT-2545)', () => {
  /** Every figure the books, Home, the reports, VAT and the tax files are read from. */
  async function books(t: T, accountant: Person): Promise<Loose> {
    const month = 'from=2026-11-01&to=2026-11-30';
    const file = async (path: string) => {
      const res = await t.h.app.request(path, { headers: t.on });
      expect(res.status, path).toBe(200);
      return res.headers.get('x-uniform-file-documents');
    };
    const home = await t.get(`/v1/profiles/${t.profileId}/home`);
    return {
      income: [await t.get('/v1/payments?limit=50'), await t.get('/v1/receivables?limit=50'), await t.get('/v1/income/amounts')],
      incomeDocuments: await t.get('/v1/issued-documents?billing=true'),
      home,
      entries: await t.get('/v1/profile-entries'),
      vat: await t.get(`/v1/summaries/vat?${month}`),
      vatRows: await t.get(`/v1/summaries/vat/rows?${month}&currency=ILS&side=output`),
      reports: [await t.get(`/v1/summaries/activity?${month}`), await t.get(`/v1/summaries/books?${month}`), await t.get(`/v1/summaries/period?${month}`)],
      statement: await t.get(`/v1/customers/${t.customerId}/statement?currency=ILS`),
      uniformFile: await file('/v1/issuing/uniform-file?from=2026-01-01&to=2026-11-06'),
      accountant: [await t.get('/v1/receivables?limit=50', accountant.on(t.profileId)), await t.get(`/v1/summaries/vat?${month}`, accountant.on(t.profileId))],
    };
  }

  it('Income, Home, Reports, VAT, the statement and the uniform file are the same with quotes in every state as with none; only the invoice changes them', async () => {
    const t = await setup();
    const accountant = await shared(t.h, t.owner, t.profileId);
    await t.sent({ docType: 'TAX_INVOICE', lines: [line('Before', '117.00')] });
    const without = await books(t, accountant);
    const big = [line('Offer', '777777.00')];
    const first = await t.sent({ lines: big });
    await t.link('request-changes', { token: await t.token(first.id), note: 'Lower' });
    const second = await t.sent({ replacesQuoteId: first.id, lines: big });
    await t.mark(second.id);
    await t.sent({ lines: big });
    const closed = await t.sent({ lines: big });
    await t.act(`/v1/issued-documents/${closed.id}/cancel`);
    await t.act('/v1/quote-drafts', draftBody(t, { lines: [{ ...big[0]!, unitPrice: '777777' }] }));
    const held = await books(t, accountant);
    expect(JSON.stringify(held)).not.toContain('777777');
    for (const part of Object.keys(without)) if (part !== 'home') expect(held[part], part).toEqual(without[part]);

    await t.sent({ docType: 'TAX_INVOICE', lines: big, fromQuote: { id: second.id, share: { mode: 'FULL' } } });
    const invoiced = await books(t, accountant);
    for (const part of ['income', 'incomeDocuments', 'vat', 'uniformFile']) expect(invoiced[part], part).not.toEqual(held[part]);
  });
});
