import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { AppDependencies } from '../app.js';
import type { ResolveTxt } from '../email/inbound/auth.js';
import { INBOUND_HEADERS, messageIdHashOf, signEnvelope } from '../email/inbound/envelope.js';
import { COPIES_PER_ADDRESS_PER_DAY, invoiceCopiesUpkeep, processInvoiceCopy, type InvoiceCopiesDeps } from '../email/inbound/invoice-copies.js';
import { receipt } from '../receipts/extract/__tests__/fixtures.js';
import type { OcrClient, OcrReadInput, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { INCOME_INVOICE_READ_JOB_PATH } from '../routes/income-invoices.js';
import { DEV_INBOUND_PATH, InlineInboundDispatcher, INBOUND_WEBHOOK_PATH } from '../routes/receipt-email-inbound.js';
import { capOf } from '../usage/caps.js';
import { usageMonthOf } from '../usage/month.js';
import { ADMIN, businessOf, DAY, idem, issuingHarness, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1297 (ADR-458): mail to a profile's copies address, end to end on the memory store: the webhook's address check,
 * the job's branch, the intake into the invoice inbox, duplicates, the hold over the scan cap and the upkeep.
 */

const SECRET = 'inbound-hmac-secret-for-tests';
const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, '../email/inbound/__tests__/fixtures-synthetic');
const dns = JSON.parse(readFileSync(join(FIXTURES, 'dns.json'), 'utf8')) as Record<string, string>;
const resolveTxt: ResolveTxt = async (name) => {
  const v = dns[name];
  if (v === undefined) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  return [[v]];
};
const fixture = (name: string) => readFileSync(join(FIXTURES, `${name}.eml`));
const BODY_PDF = Buffer.from('%PDF-1.7\n% rendered body\n'.padEnd(4_000, 'x'));

const TAX_INVOICE = ['נגריית אלפא בע"מ', 'ח.פ 514567890', 'חשבונית מס 3381', 'תאריך: 01/11/2026', 'לכבוד: בית קפה גמא', 'ח.פ 512345679', 'סה"כ לפני מע"מ 1,000.00', 'מע"מ 18% 180.00', 'סה"כ לתשלום 1,180.00 ש"ח'];
const PAGES: Record<string, string[]> = { tax: TAX_INVOICE };
/** A PDF over the split's 2 KB floor whose text names its page. */
const PDF = (tag: string) => Buffer.from(`%PDF-1.4\n% invoice ${tag}\n${'%'.padEnd(3_000, ' ')}\n%%EOF`);

class FakeOcr implements OcrClient {
  readonly hold = new Map<string, Promise<void>>();
  reads = 0;
  async read(input: OcrReadInput): Promise<OcrResult> {
    this.reads += 1;
    const bytes = input.body instanceof Uint8Array ? input.body : new Uint8Array(await new Response(input.body).arrayBuffer());
    const tag = /invoice (\S+)/.exec(new TextDecoder().decode(bytes))?.[1] ?? '';
    await this.hold.get(tag);
    return { engine: 'test', lines: receipt(PAGES[tag.replace(/-.*$/, '')] ?? ['?']), pages: 1 };
  }
}

/** A BCC copy from an invoicing system: `files` PDF attachments (by tag), or none with a body. */
function eml(options: { files?: string[]; messageId?: string | null; subject?: string; body?: string; from?: string; extra?: string[] } = {}): Buffer {
  const boundary = 'b-1297';
  const head = [
    ...(options.extra ?? []),
    `From: ${options.from ?? 'Alpha POS <pos@alpha.example>'}`,
    'To: someone@alpha.example',
    `Subject: ${options.subject ?? 'Invoice 3381'}`,
    'Date: Fri, 6 Nov 2026 09:00:00 +0200',
    ...(options.messageId === null ? [] : [`Message-ID: ${options.messageId ?? `<${randomUUID()}@alpha.example>`}`]),
    'MIME-Version: 1.0',
  ];
  const files = options.files ?? [];
  if (files.length === 0) return Buffer.from([...head, 'Content-Type: text/plain; charset=utf-8', '', options.body ?? ''].join('\r\n'));
  const parts = files.map((tag) => [`--${boundary}`, `Content-Type: application/pdf; name="${tag}.pdf"`, `Content-Disposition: attachment; filename="${tag}.pdf"`, 'Content-Transfer-Encoding: base64', '', PDF(tag).toString('base64')].join('\r\n'));
  return Buffer.from([...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, 'Content-Type: text/plain', '', 'Attached.', ...parts, `--${boundary}--`, ''].join('\r\n'));
}

function setup(options: { copies?: boolean; forAll?: boolean; store?: MemoryLedgerStore; receipts?: boolean } = {}) {
  const storage = new MemoryAttachmentStorage();
  const inbound = new InlineInboundDispatcher();
  const reads = new InlineDispatcher();
  const ocr = new FakeOcr();
  const deps: Partial<AppDependencies> = {
    ...(options.store ? { store: options.store } : {}),
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } },
    receiptReadVerifier: { verify: async () => true },
    invoiceInbox: { dispatcher: reads, forAll: options.forAll ?? true },
    invoiceCopies: options.copies ?? true,
    ...(options.receipts ? { emailReceipts: { on: true, allPaid: true } } : {}),
    inboundEmail: { secret: SECRET, dispatcher: inbound, production: false, resolveTxt, plansLink: 'https://portal.example.test/plans', renderBody: async () => BODY_PDF },
  };
  const h = issuingHarness(deps);
  const idle = async () => {
    await inbound.drain();
    await reads.idle();
  };
  return { h, storage, ocr, idle, store: h.store as MemoryLedgerStore };
}
type Setup = ReturnType<typeof setup>;

async function owned(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const res = await h.app.request('/v1/invoice-copies', { headers: on });
  const address = res.status === 200 ? ((await read(res)).address as string) : null;
  return { owner, profileId, on, address };
}

function deliver(h: AccountantHarness, raw: Buffer, to: string, from = 'pos@alpha.example') {
  const env = { ts: String(h.now().getTime()), from, to, size: String(raw.byteLength), messageIdHash: messageIdHashOf(`<${randomUUID()}@x>`) };
  const headers: Record<string, string> = {
    'content-type': 'message/rfc822',
    [INBOUND_HEADERS.ts]: env.ts,
    [INBOUND_HEADERS.from]: env.from,
    [INBOUND_HEADERS.to]: env.to,
    [INBOUND_HEADERS.size]: env.size,
    [INBOUND_HEADERS.messageIdHash]: env.messageIdHash,
    [INBOUND_HEADERS.signature]: signEnvelope(SECRET, env),
  };
  return h.app.request(INBOUND_WEBHOOK_PATH, { method: 'POST', headers, body: raw });
}

/** dev-inbound: the sender trusted (no DNS), never the address, the door, the flood guard or the cap. */
const devInbound = (h: AccountantHarness, raw: Buffer, to: string) =>
  h.app.request(`${DEV_INBOUND_PATH}?to=${encodeURIComponent(to)}&from=pos%40alpha.example`, { method: 'POST', headers: { ...ADMIN, 'content-type': 'message/rfc822' }, body: raw });

/** The job's own door check, for mail stored before the webhook started bouncing a closed inbox (MUT-1342). */
const jobFor = async (s: Setup, raw: Buffer, to: string, forAll = true) =>
  (await processInvoiceCopy(copiesDeps(s, forAll), { id: randomUUID(), envelope: { from: 'pos@alpha.example', to }, raw, trustFrom: true })).toLowerCase();

const emails = async (h: AccountantHarness, on: Record<string, string>) => (await read(await h.app.request('/v1/invoice-copies/emails', { headers: on }))).emails;
const items = async (s: Setup, profileId: string) => (await s.store.incomeInvoices.list(profileId, { status: ['TO_REVIEW', 'APPROVED', 'DISCARDED'] }, { cursor: null, limit: 50 })).items;
const scans = async (s: Setup, who: Person) => (await s.store.usage.countersFor(`user:${who.userId}`, [usageMonthOf(s.h.now())])).find((c) => c.meter === 'SCANS')?.count ?? 0;
const keys = (s: Setup, prefix: string) => [...s.storage.objects.keys()].filter((k) => k.startsWith(prefix));

function copiesDeps(s: Setup, forAll = true): InvoiceCopiesDeps {
  return { store: s.h.store, storage: s.storage, resolveTxt, on: true, forAll, requestRead: () => null, mailer: null, plansLink: null, logger: pino({ level: 'silent' }), reportError: (err) => { throw err; }, now: () => s.h.now() };
}

describe('the webhook: an address that does not take mail is refused (decision 5)', () => {
  it('an unknown, an off or a replaced copies address is 410 ADDRESS_NOT_ACCEPTING and nothing is stored', async () => {
    const s = setup();
    const { on, address } = await owned(s.h);
    const unknown = await deliver(s.h, eml({ files: ['tax'] }), 'inv-abcdefghjkmn@mtb3a.cloud');
    expect(unknown.status).toBe(410);
    expect((await read(unknown)).error).toMatchObject({ code: 'ADDRESS_NOT_ACCEPTING' });

    await s.h.app.request('/v1/invoice-copies/enabled', json({ enabled: false }, on, 'PUT'));
    expect((await deliver(s.h, eml({ files: ['tax'] }), address!)).status).toBe(410);
    await s.h.app.request('/v1/invoice-copies/enabled', json({ enabled: true }, on, 'PUT'));
    await s.h.app.request('/v1/invoice-copies/replace', json({}, { ...on, ...idem() }));
    expect((await deliver(s.h, eml({ files: ['tax'] }), address!)).status).toBe(410);
    expect(s.storage.objects.size).toBe(0);
  });

  it('INVOICE_COPIES off: every copies address is 410; the receipts intake itself is untouched', async () => {
    const s = setup({ copies: false, receipts: true });
    expect((await deliver(s.h, eml({ files: ['tax'] }), 'inv-abcdefghjkmn@mtb3a.cloud')).status).toBe(410);
    expect((await deliver(s.h, eml({ files: ['tax'] }), 'receipts@mtb3a.cloud')).status).toBe(202);
  });

  it('with only INVOICE_COPIES on, the intake is mounted; receipts@ mail is refused in the task and nothing is kept', async () => {
    const s = setup();
    expect((await deliver(s.h, fixture('manual-gmail'), 'receipts@mtb3a.cloud', 'alice@gmail.com')).status).toBe(202);
    await s.idle();
    expect(s.storage.objects.size).toBe(0);
    expect((await s.h.app.request('/v1/receipt-email/senders', { headers: (await person(s.h)).auth })).status).toBe(404);
  });
});

describe('what arrives (AC2, AC5)', () => {
  it('each PDF attachment becomes a To-review item from email, read like an upload, one scan each, audited with ids only', async () => {
    const s = setup();
    const { owner, profileId, on, address } = await owned(s.h);
    const res = await devInbound(s.h, eml({ files: ['tax', 'other'] }), address!);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'done', outcome: 'filed' });
    await s.idle();

    const list = await items(s, profileId);
    expect(list).toHaveLength(2);
    for (const item of list) expect(item).toMatchObject({ status: 'TO_REVIEW', source: 'EMAIL', uploadedByUserId: owner.userId, scanStatus: 'PENDING' });
    expect(list.find((i) => i.filename === 'tax.pdf')).toMatchObject({ readStatus: 'DONE', readNumber: '3381' });
    expect(await scans(s, owner)).toBe(2);

    const wire = await read(await s.h.app.request(`/v1/income-invoices/${list[0]!.id}`, { headers: on }));
    expect(wire.source).toBe('email');

    const audit = (await s.h.store.audit.list(profileId, {}, { limit: 100, cursor: null })).items.filter((e) => e.action === 'income_invoice.emailed');
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({ actorType: 'SYSTEM' });
    expect(Object.keys(audit[0]!.metadata ?? {}).sort()).toEqual(['copyEmailId', 'sizeBytes']);

    const [email] = await emails(s.h, on);
    expect(email).toMatchObject({ outcome: 'to_review', subject: 'Invoice 3381', notAdded: 0 });
    expect(email.items).toHaveLength(2);
    // Neither the quarantine copy nor the kept original outlives the filing.
    expect(keys(s, 'inbound/quarantine/')).toEqual([]);
    expect(keys(s, `org/${profileId}/invoice-copies/`)).toEqual([]);
  });

  it('a signed copy through the webhook is filed; a sender that fails the check is an outcome-only row with no subject', async () => {
    const s = setup();
    const { profileId, on, address } = await owned(s.h);
    // Alice's gmail.com mail passes DMARC; it has no attachment, so its body is the item (decision 11).
    expect((await deliver(s.h, fixture('manual-gmail'), address!, 'alice@gmail.com')).status).toBe(202);
    // google.com publishes p=reject; SPF passes only for another domain and nothing signs: refused (decision 7).
    s.h.setNow(new Date(s.h.now().getTime() + 60_000));
    const spoof = eml({ files: ['tax'], from: 'Billing <billing@google.com>', extra: ['Authentication-Results: mx.cloudflare.net; dkim=none; spf=pass smtp.mailfrom=evil.example; dmarc=fail header.from=google.com'] });
    expect((await deliver(s.h, spoof, address!, 'x@evil.example')).status).toBe(202);
    await s.idle();

    const list = await emails(s.h, on);
    expect(list.map((e: { outcome: string }) => e.outcome).sort()).toEqual(['no_attachment', 'not_accepted']);
    expect(list.find((e: { outcome: string }) => e.outcome === 'not_accepted')).toMatchObject({ subject: null, items: [] });
    const [item] = await items(s, profileId);
    expect(item).toMatchObject({ status: 'TO_REVIEW', source: 'EMAIL', readStatus: 'FAILED', readFailReason: 'no_attachment', filename: 'email.pdf' });
  });

  it('no attachment: the body is one unreadable item, never read and never counted', async () => {
    const s = setup();
    const { owner, profileId, address } = await owned(s.h);
    expect(await read(await devInbound(s.h, eml({ body: 'Invoice 77 for 300 ILS' }), address!))).toMatchObject({ outcome: 'no_attachment' });
    await s.idle();
    const [item] = await items(s, profileId);
    expect(item).toMatchObject({ readStatus: 'FAILED', readFailReason: 'no_attachment' });
    expect(s.ocr.reads).toBe(0);
    expect(await scans(s, owner)).toBe(0);
  });

  it('nothing at all (no attachment, no body) is a row only', async () => {
    const s = setup();
    const { profileId, on, address } = await owned(s.h);
    expect(await read(await devInbound(s.h, eml({ body: '   ' }), address!))).toMatchObject({ outcome: 'no_attachment' });
    expect(await items(s, profileId)).toEqual([]);
    expect(await emails(s.h, on)).toEqual([expect.objectContaining({ outcome: 'no_attachment', items: [] })]);
  });
});

describe('duplicates (decision 6, first two layers)', () => {
  it('the same Message-ID again is a Duplicate row with nothing filed; the same bytes under a new one cost no scan', async () => {
    const s = setup();
    const { owner, profileId, on, address } = await owned(s.h);
    const messageId = `<${randomUUID()}@alpha.example>`;
    const later = () => s.h.setNow(new Date(s.h.now().getTime() + 60_000));
    await devInbound(s.h, eml({ files: ['tax'], messageId }), address!);
    later();
    expect(await read(await devInbound(s.h, eml({ files: ['tax2'], messageId }), address!))).toMatchObject({ outcome: 'duplicate' });
    later();
    expect(await read(await devInbound(s.h, eml({ files: ['tax'] }), address!))).toMatchObject({ outcome: 'duplicate' });
    await s.idle();
    expect(await items(s, profileId)).toHaveLength(1);
    expect(await scans(s, owner)).toBe(1);
    expect((await emails(s.h, on)).map((e: { outcome: string }) => e.outcome)).toEqual(['duplicate', 'duplicate', 'to_review']);
  });

  it('mail without a Message-ID is never deduplicated by it', async () => {
    const s = setup();
    const { profileId, address } = await owned(s.h);
    await devInbound(s.h, eml({ files: ['tax'], messageId: null }), address!);
    expect(await read(await devInbound(s.h, eml({ files: ['tax2'], messageId: null }), address!))).toMatchObject({ outcome: 'filed' });
    expect(await items(s, profileId)).toHaveLength(2);
  });
});

describe('the same number twice (decision 6, third layer)', () => {
  it('a later emailed copy with the same number is closed as a duplicate of the earlier item; the scan stays counted', async () => {
    const s = setup();
    const { owner, profileId, on, address } = await owned(s.h);
    await devInbound(s.h, eml({ files: ['tax'] }), address!);
    await s.idle();
    s.h.setNow(new Date(s.h.now().getTime() + 60_000));
    await devInbound(s.h, eml({ files: ['tax-again'] }), address!);
    await s.idle();

    const list = await items(s, profileId);
    const first = list.find((i) => i.filename === 'tax.pdf')!;
    const second = list.find((i) => i.filename === 'tax-again.pdf')!;
    expect(first).toMatchObject({ status: 'TO_REVIEW' });
    expect(second).toMatchObject({ status: 'DISCARDED', discardReason: 'DUPLICATE', duplicateOf: first.id });
    expect(await scans(s, owner)).toBe(2);
    const [latest] = await emails(s.h, on);
    expect(latest).toMatchObject({ outcome: 'duplicate', items: [expect.objectContaining({ id: second.id, duplicateOf: first.id })] });
    const audit = (await s.h.store.audit.list(profileId, {}, { limit: 100, cursor: null })).items.filter((e) => e.action === 'income_invoice.closed_duplicate');
    expect(audit).toEqual([expect.objectContaining({ entityId: second.id, actorType: 'SYSTEM', metadata: { duplicateOf: first.id } })]);
  });

  it('reads ending in the other order still keep the older item', async () => {
    const s = setup();
    const { profileId, address } = await owned(s.h);
    let release!: () => void;
    s.ocr.hold.set('tax', new Promise<void>((r) => (release = r)));
    await devInbound(s.h, eml({ files: ['tax'] }), address!);
    s.h.setNow(new Date(s.h.now().getTime() + 60_000));
    await devInbound(s.h, eml({ files: ['tax-again'] }), address!);
    // The newer one's read ends first and finds nothing read yet; then the older one's read closes it.
    await new Promise((r) => setTimeout(r, 20));
    release();
    await s.idle();
    const list = await items(s, profileId);
    expect(list.find((i) => i.filename === 'tax.pdf')).toMatchObject({ status: 'TO_REVIEW' });
    expect(list.find((i) => i.filename === 'tax-again.pdf')).toMatchObject({ status: 'DISCARDED', discardReason: 'DUPLICATE' });
  });
});

describe('the door and the flood guard (decisions 8, 9)', () => {
  it('without INVOICE_INBOX_FOR_ALL, a copy for an owner without the inbox grant is dropped, nothing stored', async () => {
    const s = setup({ forAll: false });
    const owner = await person(s.h);
    const profileId = await businessOf(s.h, owner, 'Barmajiyat');
    await s.h.store.features.grant({ userId: owner.userId, feature: 'invoice_inbox', grantedBy: 'test', at: s.h.now(), audit: [] });
    const { address } = await read(await s.h.app.request('/v1/invoice-copies', { headers: owner.on(profileId) }));
    await s.h.store.features.revoke({ userId: owner.userId, feature: 'invoice_inbox', at: s.h.now(), audit: [] });
    expect(await jobFor(s, eml({ files: ['tax'] }), address, false)).toBe('inbox_closed');
    expect(await s.store.invoiceCopies.recent(profileId, new Date(0), 10)).toEqual([]);
  });

  it('with INVOICE_INBOX_FOR_ALL, a copy for an owner the operator switched off is refused like an unknown address; the deny lifted, it files again (MUT-1339)', async () => {
    const s = setup();
    const { owner, profileId, address } = await owned(s.h);
    await s.h.store.features.grant({ userId: owner.userId, feature: 'invoice_inbox_off', grantedBy: 'test', at: s.h.now(), audit: [] });
    expect(await jobFor(s, eml({ files: ['tax'] }), address!)).toBe('inbox_closed');
    expect(await s.store.invoiceCopies.recent(profileId, new Date(0), 10)).toEqual([]);
    await s.h.store.features.revoke({ userId: owner.userId, feature: 'invoice_inbox_off', at: s.h.now(), audit: [] });
    await devInbound(s.h, eml({ files: ['tax'] }), address!);
    expect((await items(s, profileId)).length).toBe(1);
  });

  it('the webhook bounces mail to a closed inbox (410, SMTP 550) and takes it again once the door opens (MUT-1342)', async () => {
    const s = setup({ forAll: false });
    const owner = await person(s.h);
    const profileId = await businessOf(s.h, owner, 'Barmajiyat');
    await s.h.store.features.grant({ userId: owner.userId, feature: 'invoice_inbox', grantedBy: 'test', at: s.h.now(), audit: [] });
    const { address } = await read(await s.h.app.request('/v1/invoice-copies', { headers: owner.on(profileId) }));
    expect((await deliver(s.h, eml({ files: ['tax'] }), address)).status).toBe(202);
    await s.h.store.features.grant({ userId: owner.userId, feature: 'invoice_inbox_off', grantedBy: 'test', at: s.h.now(), audit: [] });
    const off = await deliver(s.h, eml({ files: ['tax'] }), address);
    expect(off.status).toBe(410);
    expect((await read(off)).error).toMatchObject({ code: 'ADDRESS_NOT_ACCEPTING' });
    await s.h.store.features.revoke({ userId: owner.userId, feature: 'invoice_inbox_off', at: s.h.now(), audit: [] });
    await s.h.store.features.revoke({ userId: owner.userId, feature: 'invoice_inbox', at: s.h.now(), audit: [] });
    expect((await deliver(s.h, eml({ files: ['tax'] }), address)).status).toBe(410);
    await s.h.store.features.grant({ userId: owner.userId, feature: 'invoice_inbox', grantedBy: 'test', at: s.h.now(), audit: [] });
    expect((await deliver(s.h, eml({ files: ['tax'] }), address)).status).toBe(202);
  });

  it('a co-owner who turned it on and later left: the profile owner is filed for instead', async () => {
    const s = setup();
    const { owner, profileId, address } = await owned(s.h);
    const coOwner = await person(s.h);
    await s.h.store.memberships.grant(coOwner.userId, profileId, s.h.now());
    await s.h.app.request('/v1/invoice-copies/enabled', json({ enabled: false }, coOwner.on(profileId), 'PUT'));
    await s.h.app.request('/v1/invoice-copies/enabled', json({ enabled: true }, coOwner.on(profileId), 'PUT'));
    await s.h.store.memberships.revoke(coOwner.userId, profileId);
    await devInbound(s.h, eml({ files: ['tax'] }), address!);
    expect((await items(s, profileId))[0]).toMatchObject({ uploadedByUserId: owner.userId });
  });

  it(`past ${COPIES_PER_ADDRESS_PER_DAY} in a day, mail is counted and not stored`, async () => {
    const s = setup();
    const { profileId, address } = await owned(s.h);
    const row = (await s.store.invoiceCopies.liveAddress(profileId))!;
    for (let i = 0; i < COPIES_PER_ADDRESS_PER_DAY; i++) {
      await s.store.invoiceCopies.startEmail({ id: randomUUID(), organizationId: profileId, addressId: row.id, messageIdHash: randomUUID(), dedupe: false, subjectKey: 'x', outcome: 'NO_ATTACHMENT', subject: null, ignoredCount: 0, rawStorageKey: null, receivedAt: s.h.now() }, s.h.now());
    }
    expect(await read(await devInbound(s.h, eml({ files: ['tax'] }), address!))).toMatchObject({ outcome: 'flood' });
    expect(await items(s, profileId)).toEqual([]);
  });
});

describe('the scan cap: held, then filed (decision 10)', () => {
  async function solo(s: Setup) {
    const who = await person(s.h);
    expect((await s.h.app.request('/admin/v1/billing/grants', json({ userId: who.userId, tier: 'SOLO', reason: 'MUT-1297 test' }, ADMIN))).status).toBe(201);
    const profileId = await businessOf(s.h, who, 'Barmajiyat');
    const { address } = await read(await s.h.app.request('/v1/invoice-copies', { headers: who.on(profileId) }));
    return { who, profileId, on: who.on(profileId), address: address as string };
  }
  async function seedScans(s: Setup, userId: string, n: number) {
    for (let i = 0; i < n; i++) {
      await s.store.usage.record({ subjectKey: `user:${userId}`, plan: 'solo', door: 'PORTAL', actorUserId: userId, occurredAt: s.h.now(), month: usageMonthOf(s.h.now()), organizationId: null, kind: 'SCAN', detail: 'LIBRARY', entityKey: `seed-${i}-${Math.random()}` }, null);
    }
  }

  it('an email that the month cannot hold whole is held with nothing filed, one notice a month, and files itself when the month turns', async () => {
    const s = setup({ store: new MemoryLedgerStore({ starterPlan: true, paidHardCaps: true }) });
    const { who, profileId, on, address } = await solo(s);
    const cap = capOf('solo', 'SCANS')!;
    await seedScans(s, who.userId, cap - 1);

    expect(await read(await devInbound(s.h, eml({ files: ['tax', 'other'] }), address))).toMatchObject({ outcome: 'over_cap' });
    expect(await read(await devInbound(s.h, eml({ files: ['third'] }), address))).toMatchObject({ outcome: 'filed' });
    expect(await read(await devInbound(s.h, eml({ files: ['fourth'] }), address))).toMatchObject({ outcome: 'over_cap' });
    expect(await items(s, profileId)).toHaveLength(1);
    expect(s.h.transport.list({ to: who.email }).filter((m) => m.template === 'invoice-copies-held')).toHaveLength(1);
    const held = (await emails(s.h, on)).filter((e: { outcome: string }) => e.outcome === 'held');
    expect(held).toHaveLength(2);
    expect(held[0].heldUntil).toBe(new Date(s.h.now().getTime() + 31 * DAY).toISOString());
    expect(keys(s, `org/${profileId}/invoice-copies/`)).toHaveLength(2);

    // The month turns: the upkeep files them, oldest first.
    s.h.setNow(new Date('2026-12-01T06:00:00Z'));
    const summary = await invoiceCopiesUpkeep(copiesDeps(s));
    expect(summary).toMatchObject({ filed: 2, stillHeld: 0 });
    expect(await items(s, profileId)).toHaveLength(4);
    expect(keys(s, `org/${profileId}/invoice-copies/`)).toEqual([]);
  });

  it('held past 31 days expires and its original is deleted; being past 30 days, its row goes in the same run', async () => {
    const s = setup({ store: new MemoryLedgerStore({ starterPlan: true, paidHardCaps: true }) });
    const { who, profileId, address } = await solo(s);
    await seedScans(s, who.userId, capOf('solo', 'SCANS')!);
    await devInbound(s.h, eml({ files: ['tax'] }), address);
    const [held] = await s.store.invoiceCopies.recent(profileId, new Date(0), 10);
    expect(held!.email).toMatchObject({ outcome: 'OVER_CAP' });

    // December has no room either: still held until its 31 days end.
    s.h.setNow(new Date('2026-12-02T09:00:00Z'));
    await seedScans(s, who.userId, capOf('solo', 'SCANS')!);
    expect(await invoiceCopiesUpkeep(copiesDeps(s))).toMatchObject({ filed: 0, stillHeld: 1, expired: 0 });

    s.h.setNow(new Date('2026-12-08T09:00:00Z'));
    expect(await invoiceCopiesUpkeep(copiesDeps(s))).toMatchObject({ expired: 1, rowsDeleted: 1 });
    expect(await s.store.invoiceCopies.getEmail(held!.email.id)).toBeNull();
    expect(keys(s, `org/${profileId}/invoice-copies/`)).toEqual([]);
  });
});

describe('the upkeep files a stuck email again', () => {
  it('a RECEIVED row past 15 minutes is filed from its kept original', async () => {
    const s = setup();
    const { profileId, address } = await owned(s.h);
    const row = (await s.store.invoiceCopies.liveAddress(profileId))!;
    const id = randomUUID();
    const key = `org/${profileId}/invoice-copies/${id}.eml`;
    await s.storage.write(key, eml({ files: ['tax'] }), 'message/rfc822');
    await s.store.invoiceCopies.startEmail({ id, organizationId: profileId, addressId: row.id, messageIdHash: randomUUID(), dedupe: true, subjectKey: 'x', outcome: 'RECEIVED', subject: 'Invoice 3381', ignoredCount: 0, rawStorageKey: key, receivedAt: s.h.now() }, s.h.now());
    expect(address).toBeTruthy();
    s.h.setNow(new Date(s.h.now().getTime() + 16 * 60_000));
    expect(await invoiceCopiesUpkeep(copiesDeps(s))).toMatchObject({ retried: 1 });
    expect(await items(s, profileId)).toHaveLength(1);
    expect(await s.store.invoiceCopies.getEmail(id)).toMatchObject({ outcome: 'FILED', rawStorageKey: null });
  });

  it('the invoice sweep (the read job with no body) runs it', async () => {
    const s = setup();
    const { profileId } = await owned(s.h);
    const row = (await s.store.invoiceCopies.liveAddress(profileId))!;
    const id = randomUUID();
    const key = `org/${profileId}/invoice-copies/${id}.eml`;
    await s.storage.write(key, eml({ files: ['tax'] }), 'message/rfc822');
    await s.store.invoiceCopies.startEmail({ id, organizationId: profileId, addressId: row.id, messageIdHash: randomUUID(), dedupe: true, subjectKey: 'x', outcome: 'RECEIVED', subject: null, ignoredCount: 0, rawStorageKey: key, receivedAt: s.h.now() }, s.h.now());
    s.h.setNow(new Date(s.h.now().getTime() + 16 * 60_000));
    const res = await s.h.app.request(INCOME_INVOICE_READ_JOB_PATH, { method: 'POST', headers: { authorization: 'Bearer google-oidc' } });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'swept' });
    expect(await s.store.invoiceCopies.getEmail(id)).toMatchObject({ outcome: 'FILED' });
  });
});
