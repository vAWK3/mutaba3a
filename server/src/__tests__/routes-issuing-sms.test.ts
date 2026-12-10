import { createHmac } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { smsDocumentText, smsSegments } from '../issuing/sms-text.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { SmsSendError } from '../sms/ports.js';
import { MemorySmsTransport } from '../sms/transports/memory.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, T0, type AccountantHarness } from './helpers/accountants.js';

/** MUT-1436: POST /v1/issued-documents/{id}/send with channel SMS, the short link, the receipts and the plan allowance. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567', email: 'billing@barmajiyat.example.com' };
const CONSENT = { method: 'ELECTRONIC', wordingVersion: 'v1', source: 'portal' };
const DLR_SECRET = 'a-long-enough-receipt-secret';
const DAY = 86_400_000;

function smsHarness(options: { starter?: boolean; flag?: boolean } = {}) {
  const store = new MemoryLedgerStore(options.starter ? { starterPlan: true } : undefined);
  const mailer = createMailer({ transport: new MemoryMailTransport(() => T0), store, logger: pino({ level: 'silent' }), now: () => T0, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
  const sms = new MemorySmsTransport();
  const h = issuingHarness({ store, mailer, documentSend: true, ...(options.flag === false ? {} : { documentSms: { transport: sms, senderId: 'MTB3A' } }), smsDlr: { secret: DLR_SECRET } });
  return { h, store, sms };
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
  return { owner, profileId, on, customerId: customer.id as string, doc, body };
}
type World = Awaited<ReturnType<typeof invoicing>>;

const sendSms = (h: AccountantHarness, w: World, to: string, extra: Record<string, unknown> = {}, key = idem()) =>
  h.app.request(`/v1/issued-documents/${w.doc.id}/send`, json({ channel: 'SMS', to: { phone: to }, ...extra }, { ...w.on, ...key }));
const consentFor = (h: AccountantHarness, w: World, phone: string) => h.app.request('/v1/issuing/document-consents', json({ ...CONSENT, contact: { phone }, state: 'GIVEN' }, { ...w.on, ...idem() }));
const copies = async (store: MemoryLedgerStore, w: World) => (await store.issuing.copiesOf(w.profileId, [w.doc.id])).get(w.doc.id) ?? [];
const receipt = (h: AccountantHarness, body: unknown, secret = DLR_SECRET) => {
  const raw = JSON.stringify(body);
  return h.app.request('/v1/sms/dlr', { method: 'POST', headers: { 'content-type': 'application/json', 'x-sms-signature': createHmac('sha256', secret).update(raw).digest('hex') }, body: raw });
};

describe('send an issued document by SMS (MUT-1436)', () => {
  it('sends one text to a mobile: E.164, our short link, the registered sender, no amount; the copy is recorded', async () => {
    const { h, store, sms } = smsHarness();
    const w = await invoicing(h);
    await consentFor(h, w, '+972501234567');
    const res = await sendSms(h, w, '050-123 4567');
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ copyIndex: 0, to: '+972501234567', deliveryState: 'SENT' });
    expect(sms.sent).toHaveLength(1);
    const text = sms.sent[0]!;
    expect(text).toMatchObject({ to: '+972501234567', senderId: 'MTB3A' });
    expect(text.text).toContain('Barmajiyat Ltd.');
    expect(text.text).toContain(`Tax invoice ${w.doc.number}`);
    expect(text.text).toMatch(/\/d\/[A-Za-z0-9_-]{44}[0-9a-z]+\.[0-9a-z]+\.[A-Za-z0-9_-]{16}/);
    expect(text.text).not.toMatch(/1[,.]?000|1[,.]?180|₪/);
    expect(smsSegments(text.text)).toBeLessThanOrEqual(2);
    expect(await copies(store, w)).toMatchObject([{ channel: 'SEND', recipient: '+972501234567', deliveryState: 'SENT' }]);
  });

  it('the short link redirects to the signed document link, and a forged one is 404', async () => {
    const { h, sms } = smsHarness();
    const w = await invoicing(h);
    await consentFor(h, w, '+972501234567');
    await sendSms(h, w, '0501234567');
    const token = /\/d\/(\S+)/.exec(sms.sent[0]!.text)![1]!;
    const hop = await h.app.request(`/d/${token}`);
    expect(hop.status).toBe(302);
    expect(hop.headers.get('location')).toMatch(/^\/v1\/document-links\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/0\/\d+\/\S{32}$/);
    const pdf = await h.app.request(hop.headers.get('location')!);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect((await h.app.request(`/d/${token.slice(0, -1)}x`)).status).toBe(404);
    expect((await h.app.request('/d/nonsense-nonsense-nonsense')).status).toBe(404);
  });

  it('a landline or a bad number is 422 with its reason, and nothing is recorded or sent', async () => {
    const { h, store, sms } = smsHarness();
    const w = await invoicing(h);
    const landline = await sendSms(h, w, '04-8123456');
    expect(landline.status).toBe(422);
    expect((await read(landline)).error.details).toMatchObject({ reason: 'PHONE_NOT_MOBILE' });
    const bad = await sendSms(h, w, '12ab');
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details).toMatchObject({ reason: 'PHONE_INVALID' });
    expect(sms.sent).toHaveLength(0);
    expect(await copies(store, w)).toHaveLength(0);
  });

  it('without consent: 409 DIGITAL_CONSENT_REQUIRED and nothing is sent; an inline consent covers it', async () => {
    const { h, sms } = smsHarness();
    const w = await invoicing(h);
    const refused = await sendSms(h, w, '0501234567');
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.code).toBe('DIGITAL_CONSENT_REQUIRED');
    expect(sms.sent).toHaveLength(0);
    expect((await sendSms(h, w, '0501234567', { consent: CONSENT })).status).toBe(200);
    expect(sms.sent).toHaveLength(1);
  });

  it('a provider failure leaves a FAILED copy and 502 SEND_FAILED; the same key sends again, then never twice', async () => {
    const { h, store, sms } = smsHarness();
    const w = await invoicing(h);
    await consentFor(h, w, '+972501234567');
    const key = idem();
    sms.failWith = new SmsSendError('down', true);
    const failed = await sendSms(h, w, '0501234567', {}, key);
    expect(failed.status).toBe(502);
    expect((await read(failed)).error.code).toBe('SEND_FAILED');
    expect(await copies(store, w)).toMatchObject([{ deliveryState: 'FAILED' }]);
    sms.failWith = null;
    expect((await sendSms(h, w, '0501234567', {}, key)).status).toBe(200);
    expect((await sendSms(h, w, '0501234567', {}, key)).status).toBe(200);
    expect(sms.sent).toHaveLength(1);
  });

  it('the delivery receipt marks the copy DELIVERED or BOUNCED; a bad signature is 401', async () => {
    const { h, store, sms } = smsHarness();
    const w = await invoicing(h);
    await consentFor(h, w, '+972501234567');
    await sendSms(h, w, '0501234567');
    const id = sms.sent[0]!.providerId;
    expect((await receipt(h, { id, status: 'delivered' }, 'another-secret-another-secret')).status).toBe(401);
    expect(await copies(store, w)).toMatchObject([{ deliveryState: 'SENT' }]);
    const ok = await receipt(h, { id, status: 'delivered' });
    expect(await read(ok)).toEqual({ received: true, result: 'applied' });
    expect(await copies(store, w)).toMatchObject([{ deliveryState: 'DELIVERED' }]);
    expect(await read(await receipt(h, { id, status: 'queued' }))).toEqual({ received: true, result: 'ignored' });
    await receipt(h, { id, status: 'failed' });
    expect(await copies(store, w)).toMatchObject([{ deliveryState: 'BOUNCED' }]);
  });

  it('the plan allowance: Starter has none (409 PLAN_LIMIT, cap 0); a cap of one allows one text a month', async () => {
    const { h, store, sms } = smsHarness({ starter: true });
    const w = await invoicing(h);
    await consentFor(h, w, '+972501234567');
    const none = await sendSms(h, w, '0501234567');
    expect(none.status).toBe(409);
    expect((await read(none)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'documentSms', plan: 'starter', cap: 0 } });
    expect(sms.sent).toHaveLength(0);
    await store.planLimits.apply({ changes: [{ plan: 'starter', field: 'documentSmsPerMonth', value: 1, previousValue: 0, effectiveFrom: new Date(T0.getTime() - DAY) }], cancel: [], createdBy: 'test', batchId: '00000000-0000-4000-8000-0000000000ab', at: new Date(T0.getTime() - DAY) });
    expect((await sendSms(h, w, '0501234567')).status).toBe(200);
    const second = await sendSms(h, w, '0501234567');
    expect(second.status).toBe(409);
    expect((await read(second)).error.details).toMatchObject({ limit: 'documentSms', used: 1, cap: 1 });
    expect(sms.sent).toHaveLength(1);
  });

  it('is dark without the flag (404) and does not name document_sms in /v1/me', async () => {
    const off = smsHarness({ flag: false });
    const w = await invoicing(off.h);
    expect((await sendSms(off.h, w, '0501234567', { consent: CONSENT })).status).toBe(404);
    const me = async (h: AccountantHarness, who: World) => ((await read(await h.app.request('/v1/me', { headers: who.owner.auth }))) as { user: { features: string[] } }).user.features;
    expect(await me(off.h, w)).not.toContain('document_sms');
    const on = smsHarness();
    const w2 = await invoicing(on.h);
    expect(await me(on.h, w2)).toEqual(expect.arrayContaining(['document_send', 'document_sms']));
  });

  it('the audit trail keeps the last three digits of the number, never the number', async () => {
    const { h, store } = smsHarness();
    const w = await invoicing(h);
    await consentFor(h, w, '+972501234567');
    await sendSms(h, w, '0501234567');
    const events = JSON.stringify(await store.audit.listByOrganization(w.profileId, 50));
    expect(events).not.toContain('501234567');
  });
});

describe('the text', () => {
  it('stays within two segments: a long business name is cut, in each language', () => {
    for (const language of ['en', 'he', 'ar'] as const) {
      const text = smsDocumentText({ language, businessName: 'A very long business name that goes on and on and on, '.repeat(4), docType: 'TAX_INVOICE_RECEIPT', number: 1042, link: 'https://app.mtb3a.com/d/' + 'x'.repeat(70) });
      expect(smsSegments(text), language).toBeLessThanOrEqual(2);
      expect(text, language).toContain('…');
    }
  });

  it('counts GSM and Unicode segments', () => {
    expect(smsSegments('a'.repeat(160))).toBe(1);
    expect(smsSegments('a'.repeat(161))).toBe(2);
    expect(smsSegments('ש'.repeat(70))).toBe(1);
    expect(smsSegments('ש'.repeat(71))).toBe(2);
  });
});
