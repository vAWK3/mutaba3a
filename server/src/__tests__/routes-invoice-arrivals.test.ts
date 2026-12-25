import { createHash, randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { FakePushSender } from '../push/fake-sender.js';
import { renderPush } from '../push/messages.js';
import { createPushService } from '../push/service.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { DEV_INBOUND_PATH, InlineInboundDispatcher } from '../routes/receipt-email-inbound.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type Loose, type Person } from './helpers/accountants.js';

/** MUT-2523 (ADR-781): the owners are told once when invoice copies arrive by email, not for each file. */

/** 11:00 in Jerusalem: not quiet. */
const NOW = new Date('2026-11-29T09:00:00Z');
const MINUTE = 60_000;
const PHONE = { 'x-app-platform': 'ios' };

const PDF = () => Buffer.from(`%PDF-1.4\n% invoice ${randomUUID()}\n${'%'.padEnd(3_000, ' ')}\n%%EOF`);

function eml(files: number): Buffer {
  const boundary = 'b-2523';
  const parts = Array.from({ length: files }, (_, i) => [`--${boundary}`, `Content-Type: application/pdf; name="${i}.pdf"`, `Content-Disposition: attachment; filename="${i}.pdf"`, 'Content-Transfer-Encoding: base64', '', PDF().toString('base64')].join('\r\n'));
  return Buffer.from(['From: POS <pos@alpha.example>', 'To: someone@alpha.example', 'Subject: Invoice', `Message-ID: <${randomUUID()}@alpha.example>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, 'Content-Type: text/plain', '', 'Attached.', ...parts, `--${boundary}--`, ''].join('\r\n'));
}

async function setup() {
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender();
  const storage = new MemoryAttachmentStorage();
  const inbound = new InlineInboundDispatcher();
  const h = accountantHarness({
    store,
    push: createPushService({ store, sender, logger: pino({ level: 'silent' }) }),
    businessHome: true,
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    receiptReadVerifier: { verify: async () => true },
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    invoiceCopies: true,
    reviewInbox: true,
    inboundEmail: { secret: 'inbound-hmac-secret-for-tests', dispatcher: inbound, production: false, plansLink: 'https://portal.example.test/plans' },
  });
  h.setNow(NOW);
  const owner = await person(h, { displayName: 'Rana Saleh' });
  const profileId = await businessOf(h, owner, 'Saleh & Co');
  expect((await h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'owner-phone' }, owner.auth))).status).toBeLessThan(300);
  const address = (await read(await h.app.request('/v1/invoice-copies', { headers: owner.on(profileId) }))).address as string;

  // dev-inbound: the sender trusted (no DNS); the address, the door and the filing are the webhook's own.
  const mail = async (files = 1) => {
    const res = await h.app.request(`${DEV_INBOUND_PATH}?to=${encodeURIComponent(address)}&from=pos%40alpha.example`, { method: 'POST', headers: { ...ADMIN, 'content-type': 'message/rfc822' }, body: eml(files) });
    expect(res.status).toBeLessThan(300);
    await inbound.drain();
  };
  const bell = async (p: Person, extra: Record<string, string> = {}) => (await read(await h.app.request('/v1/me/notifications', { headers: { ...p.auth, ...extra } }))).items as Loose[];
  const later = (minutes: number) => h.setNow(new Date(h.now().getTime() + minutes * MINUTE));
  return { h, store, sender, owner, profileId, mail, bell, later };
}

describe('invoice copies arrive by email (MUT-2523)', () => {
  it('renders the count in the three languages, never a name or an amount', () => {
    expect([1, 2, 3, 11].map((count) => renderPush('invoices_arrived', { count }, 'ar').body)).toEqual(['وصلت فاتورة', 'وصلت فاتورتان', 'وصلت 3 فواتير', 'وصلت 11 فاتورة']);
    expect([1, 8].map((count) => renderPush('invoices_arrived', { count }, 'en').body)).toEqual(['1 invoice arrived', '8 invoices arrived']);
    expect([1, 8].map((count) => renderPush('invoices_arrived', { count }, 'he').body)).toEqual(['התקבלה חשבונית', 'התקבלו 8 חשבוניות']);
  });

  it('ten mails in a minute are one notification that counts them, and one bell row', async () => {
    const t = await setup();
    for (let i = 0; i < 10; i += 1) await t.mail();
    const sent = t.sender.deliveries;
    expect(new Set(sent.map((d) => d.collapseKey)).size).toBe(1);
    expect(sent.at(-1)).toMatchObject({ token: 'owner-phone', body: '10 invoices arrived', sound: false, data: { kind: 'invoices_arrived', profileId: t.profileId } });
    expect(await t.bell(t.owner)).toEqual([expect.objectContaining({ reminderKind: 'invoices_arrived', count: 10, profileId: t.profileId, subject: null, read: false, target: { type: 'receipts', profileId: t.profileId } })]);
  });

  it('one mail with several files counts the files', async () => {
    const t = await setup();
    await t.mail(3);
    expect(t.sender.deliveries.map((d) => d.body)).toEqual(['3 invoices arrived']);
  });

  it('two batches an hour apart are two notices, past the one-a-day push limit', async () => {
    const t = await setup();
    await t.mail();
    t.later(60);
    await t.mail();
    expect(t.sender.deliveries.map((d) => d.body)).toEqual(['1 invoice arrived', '1 invoice arrived']);
    expect((await t.bell(t.owner)).map((r) => r.count)).toEqual([1, 1]);
  });

  it('says nothing for a file the person adds', async () => {
    const t = await setup();
    const bytes = PDF();
    const res = await t.h.app.request('/v1/income-invoices/uploads', json({ files: [{ filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') }] }, { ...t.owner.on(t.profileId), ...idem() }));
    expect(res.status).toBe(201);
    expect(t.sender.deliveries).toEqual([]);
    expect(await t.bell(t.owner)).toEqual([]);
  });

  it('a mail with no attachment arrives too: its text is filed as one item', async () => {
    const t = await setup();
    await t.mail(0);
    expect(t.sender.deliveries.map((d) => d.body)).toEqual(['1 invoice arrived']);
  });

  it('keeps the row from a phone that cannot word it until it says `invoices`', async () => {
    const t = await setup();
    await t.mail();
    expect(await t.bell(t.owner, PHONE)).toEqual([]);
    expect(await t.bell(t.owner, { ...PHONE, 'x-mutaba3a-notices': 'approvals, invoices' })).toHaveLength(1);
  });
});

describe('GET /v1/waiting: invoice copies are their own source (MUT-2523)', () => {
  it('counts them apart from To review, under Check, with the total unchanged and /v1/review as it was', async () => {
    const t = await setup();
    await t.mail(2);
    const on = t.owner.on(t.profileId);
    const body = await read(await t.h.app.request('/v1/waiting', { headers: on }));
    const groups = body.groups as Loose[];
    expect(groups.find((g) => g.source === 'review')).toBeUndefined();
    const copies = groups.find((g) => g.source === 'invoice_copy')!;
    expect(copies).toMatchObject({ filter: 'CHECK', count: 2 });
    expect(copies.items[0]).toMatchObject({ action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: expect.stringMatching(/^invoice:/), params: { source: 'POS', kind: 'INVOICE_COPY' } } });
    expect(copies.items[0].id).toMatch(/^invoice_copy:/);
    expect(body.total).toBe(2);
    expect((await read(await t.h.app.request('/v1/review/counts', { headers: on }))).total).toBe(2);
    expect((await read(await t.h.app.request('/v1/review', { headers: on }))).items).toHaveLength(2);
  });
});
