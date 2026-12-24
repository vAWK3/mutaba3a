import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, SAME_ORIGIN, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2010 (ADR-655): a quote's public link and its acceptance, over the routes on the memory store. One live link per
 * quote with a recoverable token; the customer reads it and accepts by typing a name; the owner sees `acceptance`, the
 * ACCEPTED log entry and the `accepted` filter, and is told by push, mail and the bell. Dark behind QUOTE_ACCEPT.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const LINES = [{ description: 'Website', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00' }];

function harness(options: { quoteAccept?: boolean } = {}) {
  return issuingHarness({ store: new MemoryLedgerStore(), quotes: true, quoteAccept: options.quoteAccept ?? true });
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
    read(await h.app.request('/v1/issued-documents', json({ docType: 'QUOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId: customer.id, lines: LINES, ...over }, { ...on, ...idem() })));
  const link = (id: string, method = 'POST') => h.app.request(`/v1/issued-documents/${id}/accept-link`, { method, headers: on });
  const tokenOf = (url: string) => url.split('#')[1]!;
  return { owner, profileId, on, customerId: customer.id as string, issue, link, tokenOf };
}

const view = (h: AccountantHarness, token: string, headers: Record<string, string> = SAME_ORIGIN) => h.app.request('/v1/quote-links/view', json({ token }, headers));
const accept = (h: AccountantHarness, token: string, name = 'Rana Khoury', headers: Record<string, string> = { ...SAME_ORIGIN, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }) =>
  h.app.request('/v1/quote-links/accept', json({ token, name }, headers));

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe('a quote link (MUT-2010 AC1)', () => {
  it('is made once and the same URL comes back; revoked, it stops opening and a new link has a new token', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue();
    const first = await w.link(quote.id);
    expect(first.status).toBe(201);
    const made = await read(first);
    expect(made.url).toMatch(/^http:\/\/localhost\/q#[A-Za-z0-9_-]{22}$/);
    const again = await w.link(quote.id);
    expect(again.status).toBe(200);
    expect((await read(again)).url).toBe(made.url);
    expect((await w.link(quote.id, 'DELETE')).status).toBe(200);
    expect((await view(h, w.tokenOf(made.url))).status).toBe(404);
    const next = await read(await w.link(quote.id));
    expect(next.url).not.toBe(made.url);
    expect((await view(h, w.tokenOf(next.url))).status).toBe(200);
  });

  it('refuses a document that is not a quote, and a cancelled one', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue({ docType: 'TAX_INVOICE' });
    expect((await read(await w.link(invoice.id))).error.details.reason).toBe('NOT_A_QUOTE');
    const quote = await w.issue();
    expect((await h.app.request(`/v1/issued-documents/${quote.id}/cancel`, json({ reason: 'Wrong' }, { ...w.on, ...idem() }))).status).toBe(200);
    const refused = await read(await w.link(quote.id));
    expect(refused.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'QUOTE_LINK_CLOSED' } });
  });

  it('answers 404 everywhere while QUOTE_ACCEPT is off, and /v1/me never names quote_accept', async () => {
    const h = harness({ quoteAccept: false });
    const w = await world(h);
    const quote = await w.issue();
    expect((await w.link(quote.id)).status).toBe(404);
    expect((await view(h, 'A'.repeat(22))).status).toBe(404);
    expect((await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }))).acceptance).toBeUndefined();
    expect((await read(await h.app.request('/v1/me', { headers: w.owner.auth }))).user.features).not.toContain('quote_accept');
  });
});

describe('the customer page (AC2, AC3)', () => {
  it('shows the quote and nothing else of the profile, counts an open, and refuses another site', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue();
    const { url } = await read(await w.link(quote.id));
    const page = await view(h, w.tokenOf(url));
    expect(page.headers.get('x-robots-tag')).toContain('noindex');
    expect(page.headers.get('cache-control')).toBe('no-store');
    const body = await read(page);
    expect(body).toMatchObject({ state: 'open', language: 'ar', business: { name: 'Barmajiyat Ltd.' }, number: 'QT-0001', date: '2026-11-06', validUntil: '2026-12-06', customer: { name: 'Acme Digital Ltd.' }, currency: 'ILS', totals: { gross: '4720.00' }, acceptance: null });
    expect(Object.keys(body).sort()).toEqual(['acceptance', 'asked', 'business', 'canAskChanges', 'currency', 'customer', 'date', 'language', 'lines', 'number', 'pdf', 'replaces', 'round', 'state', 'totals', 'validUntil']);
    expect((await view(h, w.tokenOf(url), { origin: 'https://evil.example' })).status).toBe(403);
    expect((await view(h, 'not-a-token')).status).toBe(404);
    const live = await read(await w.link(quote.id));
    expect(live.openCount).toBe(1);
  });

  it('accepts once by a typed name; again answers the first; the owner sees it, the log and the filter', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue();
    const other = await w.issue();
    const { url } = await read(await w.link(quote.id));
    const token = w.tokenOf(url);
    expect((await read(await accept(h, token, ' R '))).error.details.reason).toBe('NAME_INVALID');
    const done = await read(await accept(h, token, '  Rana   Khoury '));
    expect(done).toMatchObject({ state: 'accepted', acceptance: { name: 'Rana Khoury', on: '2026-11-06', source: 'CUSTOMER', at: expect.stringMatching(ISO_INSTANT) } });
    const twice = await read(await accept(h, token, 'Someone Else'));
    expect(twice.acceptance.name).toBe('Rana Khoury');
    const read1 = await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }));
    expect(read1.acceptance).toMatchObject({ name: 'Rana Khoury', source: 'CUSTOMER', on: '2026-11-06', at: expect.stringMatching(ISO_INSTANT) });
    expect(read1.acceptance.at).toBe(done.acceptance.at);
    expect(read1.quote.status).toBe('OPEN');
    const otherRead = await read(await h.app.request(`/v1/issued-documents/${other.id}`, { headers: w.on }));
    expect(otherRead.acceptance).toBeNull();
    const list = await read(await h.app.request('/v1/issued-documents?accepted=true', { headers: w.on }));
    expect(list.items.map((d: { id: string }) => d.id)).toEqual([quote.id]);
    const log = await read(await h.app.request(`/v1/issued-documents/${quote.id}/events`, { headers: w.on }));
    expect(log.items.map((e: { kind: string }) => e.kind)).toEqual(['ISSUED', 'ACCEPTED']);
    expect(log.items[1]).toMatchObject({ actor: null, acceptedName: 'Rana Khoury' });
    // Stored: the content hash and the browser family; no address.
    const stored = (await h.store.quoteLinks.acceptancesOf(w.profileId, [quote.id])).get(quote.id)!;
    expect(stored.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.uaFamily).toBe('safari-ios');
    expect(JSON.stringify(stored)).not.toContain('127.0.0.1');
  });

  it('tells each owner once: a mail with the typed name and a bell row with the quote number', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue();
    const { url } = await read(await w.link(quote.id));
    await accept(h, w.tokenOf(url));
    await accept(h, w.tokenOf(url));
    const mails = h.transport.list({ to: w.owner.email }).filter((m) => m.template === 'quote-accepted');
    expect(mails).toHaveLength(1);
    expect(JSON.stringify(mails[0])).toContain('Rana Khoury');
    const bell = (await h.store.notifications.recentOf(w.owner.userId, new Date(0), 50)).filter((r) => r.kind === 'quote_accepted');
    expect(bell).toHaveLength(1);
    expect(bell[0]!.subjectRef).toBe('QT-0001');
  });

  it('refuses an expired quote with QUOTE_EXPIRED and closes the link 30 days later', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue({ validUntil: '2026-11-10' });
    const { url } = await read(await w.link(quote.id));
    h.setNow(new Date('2026-11-12T09:00:00Z'));
    expect((await read(await view(h, w.tokenOf(url)))).state).toBe('expired');
    const refused = await read(await accept(h, w.tokenOf(url)));
    expect(refused.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'QUOTE_EXPIRED' } });
    h.setNow(new Date('2026-12-11T09:00:00Z'));
    expect((await view(h, w.tokenOf(url))).status).toBe(404);
  });

  it('limits accepts per link (5 an hour)', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue({ validUntil: '2026-11-07' });
    const { url } = await read(await w.link(quote.id));
    h.setNow(new Date('2026-11-09T09:00:00Z'));
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await accept(h, w.tokenOf(url))).status);
    expect(codes.slice(0, 5).every((c) => c === 409)).toBe(true);
    expect(codes[5]).toBe(429);
  });
});

describe('Mark as accepted (owner)', () => {
  it('records a yes given another way, answers it again, and undoes it while nothing was converted', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue();
    const path = `/v1/issued-documents/${quote.id}/acceptance`;
    expect((await read(await h.app.request(path, json({ name: 'Rana', acceptedOn: '2026-11-07' }, w.on)))).error.details.reason).toBe('ACCEPTED_ON_INVALID');
    const marked = await h.app.request(path, json({ name: 'Rana', acceptedOn: '2026-11-06' }, w.on));
    expect(marked.status).toBe(201);
    expect(await read(marked)).toMatchObject({ name: 'Rana', on: '2026-11-06', source: 'OWNER' });
    expect((await h.app.request(path, json({ name: 'Other', acceptedOn: '2026-11-06' }, w.on))).status).toBe(200);
    const log = await read(await h.app.request(`/v1/issued-documents/${quote.id}/events`, { headers: w.on }));
    expect(log.items[1]).toMatchObject({ kind: 'ACCEPTED', isSelf: true, acceptedName: 'Rana' });
    expect(h.transport.list({ to: w.owner.email }).filter((m) => m.template === 'quote-accepted')).toHaveLength(0);
    expect((await h.app.request(path, { method: 'DELETE', headers: w.on })).status).toBe(200);
    expect((await read(await h.app.request(`/v1/issued-documents/${quote.id}`, { headers: w.on }))).acceptance).toBeNull();
  });

  it('never removes a customer acceptance', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue();
    const { url } = await read(await w.link(quote.id));
    await accept(h, w.tokenOf(url));
    const refused = await read(await h.app.request(`/v1/issued-documents/${quote.id}/acceptance`, { method: 'DELETE', headers: w.on }));
    expect(refused.error.details.reason).toBe('ACCEPTED_BY_CUSTOMER');
  });
});
