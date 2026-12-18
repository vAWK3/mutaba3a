import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../email/mailer.js';
import { MailTransportError, type MailTransport, type OutgoingMail } from '../email/ports.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, shared, T0, type AccountantHarness } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/** MUT-1435: POST /v1/issued-documents/{id}/send, the link it mails, and the provider's delivery events. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567', email: 'billing@barmajiyat.example.com' };
const CONSENT = { method: 'ELECTRONIC', wordingVersion: 'v1', source: 'portal' };

/** A transport that can be told to fail, over the memory outbox. */
class FlakyTransport implements MailTransport {
  readonly kind = 'memory' as const;
  fail = false;
  readonly inner = new MemoryMailTransport(() => T0);
  async deliver(mail: OutgoingMail) {
    if (this.fail) throw new MailTransportError('unavailable', 'down');
    return this.inner.deliver(mail);
  }
}

function sendHarness(options: { limit?: number; personDay?: number; accountDay?: number; customerEmail?: boolean; language?: string } = {}) {
  const store = new MemoryLedgerStore();
  const transport = new FlakyTransport();
  const logger = pino({ level: 'silent' });
  const clock = T0;
  const mailer = createMailer({ transport, store, logger, now: () => clock, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
  const h = issuingHarness({ store, mailer, documentSend: true, ...(options.limit ? { documentSendLimiter: new SlidingWindowRateLimiter(options.limit, 3_600_000) } : {}), ...(options.personDay ? { documentSendDailyPersonLimiter: new SlidingWindowRateLimiter(options.personDay, 86_400_000) } : {}), ...(options.accountDay ? { documentSendDailyAccountLimiter: new SlidingWindowRateLimiter(options.accountDay, 86_400_000) } : {}) });
  // The harness reads its outbox (invites, setup mails) from `transport`: point it at ours.
  const out = { ...h, transport: transport.inner } as typeof h;
  const mails = (to?: string) => transport.inner.list(to ? { to } : {}).filter((m) => m.template === 'issued-document');
  return { h: out, store, flaky: transport, mails };
}

async function invoicing(h: AccountantHarness, language = 'en') {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const body = { docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language, customerId: customer.id, lines: [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] };
  const doc = await read(await h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string, doc };
}
type World = Awaited<ReturnType<typeof invoicing>>;

const send = (h: AccountantHarness, w: World, body: Record<string, unknown>, key = idem(), headers: Record<string, string> = w.on) => h.app.request(`/v1/issued-documents/${w.doc.id}/send`, json({ channel: 'EMAIL', ...body }, { ...headers, ...key }));
const consentFor = (h: AccountantHarness, w: World, email: string) => h.app.request('/v1/issuing/document-consents', json({ ...CONSENT, contact: { email }, state: 'GIVEN' }, { ...w.on, ...idem() }));
const copies = async (store: MemoryLedgerStore, w: World) => (await store.issuing.copiesOf(w.profileId, [w.doc.id])).get(w.doc.id) ?? [];

describe('send an issued document by email (MUT-1435)', () => {
  it('sends the link once: copy recorded, mail with reply-to, no attachment, no amount in the subject', async () => {
    const { h, store, mails } = sendHarness();
    const w = await invoicing(h);
    await consentFor(h, w, 'dana@example.com');
    const res = await send(h, w, { to: 'Dana@Example.com' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ copyIndex: 0, to: 'dana@example.com', deliveryState: 'SENT' });
    const sentMails = mails('dana@example.com');
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0]!.replyTo).toBe('billing@barmajiyat.example.com');
    expect(sentMails[0]!.subject).toBe(`Tax invoice ${w.doc.number} · Barmajiyat Ltd.`);
    expect(sentMails[0]!.subject).not.toMatch(/1[,.]?000|1[,.]?180|₪/);
    expect(sentMails[0]!.text).toMatch(/\/v1\/document-links\//);
    expect(sentMails[0]!.text).toContain('30 days');
    expect(await copies(store, w)).toMatchObject([{ channel: 'SEND', recipient: 'dana@example.com', deliveryState: 'SENT' }]);
  });

  it('is in the document\'s language', async () => {
    const { h, mails } = sendHarness();
    const w = await invoicing(h, 'he');
    await consentFor(h, w, 'dana@example.com');
    expect((await send(h, w, { to: 'dana@example.com' })).status).toBe(200);
    const mail = mails()[0]!;
    expect(mail.subject).toMatch(/חשבונית מס/);
    expect(mail.locale).toBe('he');
  });

  it('without consent: 409 DIGITAL_CONSENT_REQUIRED, nothing recorded or sent; an inline consent covers it', async () => {
    const { h, store, mails } = sendHarness();
    const w = await invoicing(h);
    const refused = await send(h, w, { to: 'dana@example.com' });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.code).toBe('DIGITAL_CONSENT_REQUIRED');
    expect(await copies(store, w)).toHaveLength(0);
    expect(mails()).toHaveLength(0);
    expect((await send(h, w, { to: 'dana@example.com', consent: CONSENT })).status).toBe(200);
    expect(mails()).toHaveLength(1);
    expect(await copies(store, w)).toHaveLength(1);
  });

  it('a mail failure leaves a FAILED copy and 502 SEND_FAILED; the same key sends again, and once it went out it never sends twice', async () => {
    const { h, store, flaky, mails } = sendHarness();
    const w = await invoicing(h);
    await consentFor(h, w, 'dana@example.com');
    const key = idem();
    flaky.fail = true;
    const failed = await send(h, w, { to: 'dana@example.com' }, key);
    expect(failed.status).toBe(502);
    expect((await read(failed)).error.code).toBe('SEND_FAILED');
    expect(await copies(store, w)).toMatchObject([{ channel: 'SEND', deliveryState: 'FAILED' }]);
    flaky.fail = false;
    expect((await send(h, w, { to: 'dana@example.com' }, key)).status).toBe(200);
    expect((await send(h, w, { to: 'dana@example.com' }, key)).status).toBe(200);
    expect(mails()).toHaveLength(1);
    expect(await copies(store, w)).toHaveLength(1);
    expect(await copies(store, w)).toMatchObject([{ deliveryState: 'SENT' }]);
  });

  it('saveToCustomer fills an empty email and never overwrites one', async () => {
    const { h, store } = sendHarness();
    const w = await invoicing(h);
    await consentFor(h, w, 'dana@example.com');
    await consentFor(h, w, 'other@example.com');
    expect((await send(h, w, { to: 'dana@example.com', saveToCustomer: true })).status).toBe(200);
    expect((await store.customers.getById(w.profileId, w.customerId))?.email).toBe('dana@example.com');
    expect((await send(h, w, { to: 'other@example.com', saveToCustomer: true })).status).toBe(200);
    expect((await store.customers.getById(w.profileId, w.customerId))?.email).toBe('dana@example.com');
  });

  it('a bookkeeper may send; an accountant gets 403; flag off is 404; 60 an hour', async () => {
    const { h } = sendHarness({ limit: 2 });
    const w = await invoicing(h);
    await consentFor(h, w, 'dana@example.com');
    const p = await person(h);
    await h.store.memberships.grant(p.userId, w.profileId, h.now());
    await reroleMember(h.store, p.userId, w.profileId, 'BOOKKEEPER');
    expect((await send(h, w, { to: 'dana@example.com' }, idem(), p.on(w.profileId))).status).toBe(200);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await send(h, w, { to: 'dana@example.com' }, idem(), acc.on(w.profileId))).status).toBe(403);
    expect((await send(h, w, { to: 'dana@example.com' })).status).toBe(200);
    const limited = await send(h, w, { to: 'dana@example.com' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    const off = issuingHarness();
    const w2 = await invoicing(off);
    expect((await send(off, w2, { to: 'x@example.com', consent: CONSENT })).status).toBe(404);
  });

  it('a person\'s daily cap holds across every profile they send from; an inline-consent send counts double (MUT-2242)', async () => {
    const { h, mails } = sendHarness({ personDay: 4 });
    const w1 = await invoicing(h);
    const w2 = await invoicing(h);
    await consentFor(h, w1, 'dana@example.com');
    await consentFor(h, w2, 'dana@example.com');
    // The first owner also works in the second profile as a bookkeeper: two profiles, one person.
    await h.store.memberships.grant(w1.owner.userId, w2.profileId, h.now());
    await reroleMember(h.store, w1.owner.userId, w2.profileId, 'BOOKKEEPER');
    expect((await send(h, w1, { to: 'dana@example.com' })).status).toBe(200);
    expect((await send(h, w2, { to: 'dana@example.com' }, idem(), w1.owner.on(w2.profileId))).status).toBe(200);
    expect((await send(h, w1, { to: 'new@example.com', consent: CONSENT })).status).toBe(200);
    const refused = await send(h, w1, { to: 'dana@example.com' });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBeTruthy();
    expect(mails()).toHaveLength(3);
    // Another person is unaffected.
    expect((await send(h, w2, { to: 'dana@example.com' })).status).toBe(200);
  });

  it('an account\'s daily cap refuses further sends with a Retry-After (MUT-2242)', async () => {
    const { h } = sendHarness({ accountDay: 2 });
    const w = await invoicing(h);
    await consentFor(h, w, 'dana@example.com');
    expect((await send(h, w, { to: 'dana@example.com' })).status).toBe(200);
    expect((await send(h, w, { to: 'dana@example.com' })).status).toBe(200);
    const refused = await send(h, w, { to: 'dana@example.com' });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBeTruthy();
  });

  it('the mailed link serves the PDF to anyone with it, and nothing else', async () => {
    const { h, mails } = sendHarness();
    const w = await invoicing(h);
    await consentFor(h, w, 'dana@example.com');
    await send(h, w, { to: 'dana@example.com' });
    const link = /https?:\/\/[^\s"<>]+\/v1\/document-links\/[^\s"<>]+/.exec(mails()[0]!.text)![0].replace('http://localhost', '');
    const ok = await h.app.request(link);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('application/pdf');
    const forged = link.slice(0, -2) + (link.endsWith('aa') ? 'bb' : 'aa');
    expect((await h.app.request(forged)).status).toBe(404);
    h.setNow(new Date(T0.getTime() + 31 * 86_400_000));
    expect((await h.app.request(link)).status).toBe(404);
  });

  it('delivery events: delivered, then a bounce wins; the document reads Bounced, not Sent', async () => {
    const { h, store, mails } = sendHarness();
    const w = await invoicing(h);
    await consentFor(h, w, 'dana@example.com');
    await send(h, w, { to: 'dana@example.com' });
    const id = mails()[0]!.id;
    expect(await store.issuing.applyDeliveryEvent(id, 'DELIVERED', T0)).toBe(true);
    expect(await copies(store, w)).toMatchObject([{ deliveryState: 'DELIVERED' }]);
    expect(await store.issuing.applyDeliveryEvent(id, 'BOUNCED', T0)).toBe(true);
    expect(await store.issuing.applyDeliveryEvent(id, 'DELIVERED', T0)).toBe(true);
    expect(await copies(store, w)).toMatchObject([{ deliveryState: 'BOUNCED' }]);
    expect(await store.issuing.applyDeliveryEvent('unknown', 'DELIVERED', T0)).toBe(false);
    const doc = await read(await h.app.request(`/v1/issued-documents/${w.doc.id}`, { headers: w.on }));
    expect(doc.delivery).toMatchObject({ state: 'NOT_SENT', emailState: 'BOUNCED' });
  });
});
