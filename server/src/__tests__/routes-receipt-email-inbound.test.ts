import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { ResolveTxt } from '../email/inbound/auth.js';
import { INBOUND_HEADERS, messageIdHashOf, signEnvelope } from '../email/inbound/envelope.js';
import { htmlToText } from '../email/inbound/mime.js';
import { inboundQuarantineKey } from '../email/inbound/outcomes.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { InlineInboundDispatcher, INBOUND_WEBHOOK_PATH } from '../routes/receipt-email-inbound.js';
import type { EmailReceiptsConfig } from '../routes/receipt-email.js';
import { expireHeldEmails, releaseHeldEmails, type InboundPipelineDeps } from '../email/inbound/pipeline.js';
import { subjectKeyOf } from '../usage/subject.js';
import pino from 'pino';
import { provisionUser } from './helpers/provision.js';
import { ADMIN, get, harness, json, passwordSignIn, person, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1073 (epic MUT-1067, ADR-390): the intake end to end on the memory store, through the webhook, the inline task
 * and Recent emails. Mail is the spike's synthetic fixtures (DKIM keys pinned by their dns.json); `manual-gmail` is
 * Alice forwarding a body-only email to receipts@ under her gmail.com signature.
 */

const SECRET = 'inbound-hmac-secret-for-tests';
const ON: EmailReceiptsConfig = { on: true, allPaid: true };
const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, '../email/inbound/__tests__/fixtures-synthetic');
const dns = JSON.parse(readFileSync(join(FIXTURES, 'dns.json'), 'utf8')) as Record<string, string>;
const resolveTxt: ResolveTxt = async (name) => {
  const v = dns[name];
  if (v === undefined) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  return [[v]];
};
const fixture = (name: string) => readFileSync(join(FIXTURES, `${name}.eml`));
const PDF = Buffer.from('%PDF-1.7\n% rendered body\n'.padEnd(4_000, 'x'));

function setup(config: EmailReceiptsConfig = ON) {
  const storage = new MemoryAttachmentStorage();
  const dispatcher = new InlineInboundDispatcher();
  const h = harness({ receiptsLibrary: true, emailReceipts: config, attachments: storage, inboundEmail: { secret: SECRET, dispatcher, production: false, resolveTxt, plansLink: 'https://portal.example.test/plans', renderBody: async () => PDF } });
  return { h, storage, dispatcher, store: h.store as MemoryLedgerStore };
}

async function signedIn(h: Harness, tier: 'SOLO' | 'BUSINESS' | 'FIRM' | null = 'SOLO') {
  const p = await person(h);
  let grantId: string | null = null;
  if (tier) {
    const res = await h.app.request('/admin/v1/billing/grants', json({ userId: p.id, tier, reason: 'MUT-1073 test' }, ADMIN));
    expect(res.status).toBe(201);
    grantId = (await read(res)).id;
  }
  const token = await passwordSignIn(h, p.email, p.password);
  const [membership] = await h.store.memberships.listByUser(p.id);
  return { ...p, token, grantId, organizationId: membership!.organizationId };
}

/** Adds and confirms `email` as the person's sender (MUT-1072's routes and its mailed link). */
async function verifiedSender(h: Harness, p: { token: string; organizationId: string }, email: string) {
  const res = await h.app.request('/v1/receipt-email/senders', json({ email, profileId: p.organizationId }, withSession(p.token, { ...SAME_ORIGIN, 'Idempotency-Key': randomUUID() })));
  expect(res.status).toBe(201);
  const token = h.outbox.list({ to: email }).at(-1)?.text.match(/verify-sender#t=([A-Za-z0-9_-]+)/)?.[1];
  expect((await h.app.request('/v1/receipt-email/verify', json({ token }, SAME_ORIGIN))).status).toBe(200);
}

function deliver(h: Harness, raw: Buffer, envelope: { from: string; to?: string }, tamper: Partial<Record<keyof typeof INBOUND_HEADERS, string>> = {}) {
  const env = { ts: String(h.clock.now.getTime()), from: envelope.from, to: envelope.to ?? 'receipts@mtb3a.cloud', size: String(raw.byteLength), messageIdHash: messageIdHashOf(`<${randomUUID()}@x>`) };
  const headers: Record<string, string> = {
    'content-type': 'message/rfc822',
    [INBOUND_HEADERS.ts]: env.ts,
    [INBOUND_HEADERS.from]: env.from,
    [INBOUND_HEADERS.to]: env.to,
    [INBOUND_HEADERS.size]: env.size,
    [INBOUND_HEADERS.messageIdHash]: env.messageIdHash,
    [INBOUND_HEADERS.signature]: signEnvelope(SECRET, env),
  };
  for (const [k, v] of Object.entries(tamper)) headers[INBOUND_HEADERS[k as keyof typeof INBOUND_HEADERS]] = v;
  return h.app.request(INBOUND_WEBHOOK_PATH, { method: 'POST', headers, body: raw });
}

/** The pipeline's dependencies for the jobs called directly (the release and the expiry). */
function pipelineDeps(h: Harness, storage: MemoryAttachmentStorage): InboundPipelineDeps {
  return { store: h.store, storage, resolveTxt, config: ON, accountantAccess: false, autoForward: false, gmailConfirmations: null, receiptsLink: null, reading: null, mailer: null, plansLink: 'https://portal.example.test/plans', logger: pino({ level: 'silent' }), reportError: () => undefined, now: () => h.clock.now, renderBody: async () => PDF };
}

const arrivals = async (h: Harness, token: string): Promise<Loose[]> => (await read(await get(h, '/v1/receipt-email/arrivals', token))).arrivals;
const emailReceipts = (store: MemoryLedgerStore) => (store as unknown as { expReceipts: Map<string, { source?: string; inboundEmailId?: string | null; filingStatus: string; status: string }> }).expReceipts;

describe('MUT-1073 the webhook', () => {
  it('a bad signature is 401 and stores nothing', async () => {
    const { h, storage } = setup();
    const res = await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' }, { signature: 'A'.repeat(43) });
    expect(res.status).toBe(401);
    expect(storage.objects.size).toBe(0);
  });

  it('a changed envelope, a stale timestamp or a body of another size is 401', async () => {
    const { h, storage } = setup();
    expect((await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' }, { from: 'mallory@gmail.com' })).status).toBe(401);
    expect((await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' }, { size: '12' })).status).toBe(401);
    expect((await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' }, { ts: String(h.clock.now.getTime() - 6 * 60_000) })).status).toBe(401);
    expect(storage.objects.size).toBe(0);
  });

  it('404 while EMAIL_RECEIPTS is off', async () => {
    const { h } = setup({ on: false, allPaid: false });
    expect((await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' })).status).toBe(404);
  });
});

describe('MUT-1073 filing', () => {
  it('a verified sender\'s forward lands in To review with source EMAIL, and shows in Recent emails', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    expect((await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' })).status).toBe(202);
    await dispatcher.drain();
    const receipts = [...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL');
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ filingStatus: 'TO_REVIEW', status: 'READY' });
    const list = await arrivals(h, p.token);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ outcome: 'to_review', mode: 'manual', profileId: p.organizationId });
    expect(list[0]!.receiptIds).toHaveLength(1);
    // The quarantine copy is gone; the original is kept under the profile.
    expect([...storage.objects.keys()].some((k) => k.startsWith('inbound/quarantine/'))).toBe(false);
    expect([...storage.objects.keys()].some((k) => k.startsWith(`org/${p.organizationId}/inbound-emails/`))).toBe(true);
  });

  it('MUT-1140: a header block past the field or byte cap is refused, and nothing is stored', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const many = Buffer.concat([Buffer.from(Array.from({ length: 400 }, (_, i) => `X-Pad-${i}: 1\r\n`).join('')), fixture('manual-gmail')]);
    const big = Buffer.concat([Buffer.from(`X-Pad: ${'a'.repeat(200_000)}\r\n`), fixture('manual-gmail')]);
    expect((await deliver(h, many, { from: 'alice@gmail.com' })).status).toBe(202);
    expect((await deliver(h, big, { from: 'alice@gmail.com' })).status).toBe(202);
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
    expect(await store.inboundEmails.listForUser(p.id, 20)).toHaveLength(0);
    expect(storage.objects.size).toBe(0);
  });

  it('forwarding the same email twice files once (same bytes: DUPLICATE)', async () => {
    const { h, dispatcher, store } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(1);
    expect((await arrivals(h, p.token)).map((a) => a.outcome).sort()).toEqual(['duplicate', 'to_review']);
  });

  it('an unknown sender, a spoof and a re-sent old signed mail store nothing at all', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'bob@outlook.com');
    await deliver(h, fixture('manual-unverified-sender'), { from: 'carol@gmail.com' });
    await deliver(h, fixture('forged-from-no-dkim'), { from: 'alice@gmail.com' });
    await deliver(h, fixture('replayed-dkim-mail-from-alice'), { from: 'mallory@evil.example' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
    expect(await store.inboundEmails.listForUser(p.id, 20)).toHaveLength(0);
    expect(storage.objects.size).toBe(0);
  });

  it('Starter: nothing stored, one notice that month however many arrive', async () => {
    const { h, dispatcher, store } = setup();
    const p = await signedIn(h, 'SOLO');
    await verifiedSender(h, p, 'alice@gmail.com');
    // The plan lapses after the address was confirmed: the payer is on no paid plan now.
    expect((await h.app.request(`/admin/v1/billing/grants/${p.grantId}`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);
    const before = h.outbox.list({ to: p.email }).length;
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect(await store.inboundEmails.listForUser(p.id, 20)).toHaveLength(0);
    const notices = h.outbox.list({ to: p.email }).slice(before);
    // The account's language (Arabic first): copy deck §9.5.
    expect(notices.map((m) => m.subject)).toEqual(['الإيصالات بالبريد في برامج الاشتراك المدفوعة']);
  });
});

describe('Basel 2026-12-06: a Malafat-connected profile files emailed receipts like Business', () => {
  it('a verified sender on a Malafat-connected profile: the forward files, no no-plan notice', async () => {
    const { h, dispatcher, store } = setup();
    const p = await signedIn(h, 'SOLO');
    await verifiedSender(h, p, 'alice@gmail.com');
    // The payer's plan lapses, and the profile is connected to Malafat (which bills this itself).
    expect((await h.app.request(`/admin/v1/billing/grants/${p.grantId}`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);
    await store.integrations.connect({ organizationId: p.organizationId, provider: 'MALAFAT', externalTenantId: 't-malafat-inbound', displayName: 'Firm', connectedByApiKeyId: null, at: h.clock.now } as Loose);
    const before = h.outbox.list({ to: p.email }).length;
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(1);
    expect(h.outbox.list({ to: p.email }).slice(before)).toEqual([]);
  });
});

describe('MUT-1304 the account email is a sender at intake, without opening the screen', () => {
  /** A person whose sign-in email is `email`, a grant for the plan, the address verified, and no sender row at all. */
  async function account(h: Harness, email: string, opts: { verified?: boolean; tier?: 'SOLO' | null } = {}) {
    const created = await provisionUser(h.app, { email, displayName: 'Alice', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const id = created.user.id as string;
    if (opts.tier !== null) expect((await h.app.request('/admin/v1/billing/grants', json({ userId: id, tier: 'SOLO', reason: 'MUT-1304 test' }, ADMIN))).status).toBe(201);
    if (opts.verified !== false) (h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people.get(id)!.emailVerifiedAt = h.clock.now;
    return id;
  }

  it('a forward from the sign-in email files although the person never opened Receipts by email', async () => {
    const { h, dispatcher, store } = setup();
    const id = await account(h, 'alice@gmail.com');
    expect(await store.receiptEmailSenders.listForUser(id)).toEqual([]);
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(1);
    const senders = await store.receiptEmailSenders.listForUser(id);
    expect(senders).toHaveLength(1);
    expect(senders[0]).toMatchObject({ isAccountEmail: true, status: 'VERIFIED' });
  });

  it('an unverified sign-in email is still unknown', async () => {
    const { h, dispatcher, store } = setup();
    const id = await account(h, 'alice@gmail.com', { verified: false });
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
    expect(await store.receiptEmailSenders.listForUser(id)).toEqual([]);
  });

  it('a person without the door (no email_receipts grant while stage 2) gets no sender row and nothing files', async () => {
    const { h, dispatcher, store } = setup({ on: true, allPaid: false });
    const id = await account(h, 'alice@gmail.com');
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
    expect(await store.receiptEmailSenders.listForUser(id)).toEqual([]);
  });

  it('an address that is not any account\'s sign-in email is still unknown', async () => {
    const { h, dispatcher, store } = setup();
    await account(h, 'someone-else@gmail.com');
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
  });

  it('another account\'s verified sender for that address still wins', async () => {
    const { h, dispatcher, store } = setup();
    const owner = await signedIn(h, 'SOLO');
    await verifiedSender(h, owner, 'alice@gmail.com');
    await account(h, 'alice@gmail.com');
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect(await store.inboundEmails.listForUser(owner.id, 20)).toHaveLength(1);
  });
});

describe('MUT-1141 the account switch on the intake', () => {
  const setEnabled = (h: Harness, token: string, enabled: boolean) => h.app.request('/v1/receipt-email/enabled', json({ enabled }, withSession(token, SAME_ORIGIN), 'PUT'));

  it('off: a verified sender\'s forward stores and files nothing and sends no notice; on again: the next forward files', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    expect((await setEnabled(h, p.token, false)).status).toBe(200);
    const mails = h.outbox.list({ to: p.email }).length;
    const objects = storage.objects.size;
    expect((await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' })).status).toBe(202);
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
    expect(await store.inboundEmails.listForUser(p.id, 20)).toHaveLength(0);
    expect(storage.objects.size).toBe(objects);
    expect(h.outbox.list({ to: p.email })).toHaveLength(mails);

    expect((await setEnabled(h, p.token, true)).status).toBe(200);
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(1);
  });

  it('mail held before the switch waits while it is off, and files once it is on', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const organization = (await store.organizations.getById(p.organizationId))!;
    for (let i = 0; i < 50; i++) {
      store.usage.recordNow({ subjectKey: subjectKeyOf(organization), plan: 'solo', door: 'JOB', actorUserId: p.id, occurredAt: h.clock.now, month: '2026-10', organizationId: p.organizationId, kind: 'EMAIL_RECEIPT', detail: 'MANUAL', entityKey: randomUUID() }, null);
    }
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect((await arrivals(h, p.token))[0]).toMatchObject({ outcome: 'held' });

    await setEnabled(h, p.token, false);
    h.clock.now = new Date('2026-11-01T06:00:00Z');
    const deps = pipelineDeps(h, storage);
    expect(await releaseHeldEmails(deps)).toMatchObject({ filed: 0, stillHeld: 1 });
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);

    await store.receiptEmailSenders.setEnabled(p.id, true, h.clock.now);
    expect(await releaseHeldEmails(deps)).toMatchObject({ filed: 1, stillHeld: 0 });
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(1);
  });
});

describe('MUT-1073 the cap, held mail and its release', () => {
  it('over the cap the email is held (nothing filed); the 1st files it; a second run files nothing more', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    // Fill this month's 50 for the payer, as 50 earlier emailed receipts would have.
    const organization = (await store.organizations.getById(p.organizationId))!;
    for (let i = 0; i < 50; i++) {
      store.usage.recordNow({ subjectKey: subjectKeyOf(organization), plan: 'solo', door: 'JOB', actorUserId: p.id, occurredAt: h.clock.now, month: '2026-10', organizationId: p.organizationId, kind: 'EMAIL_RECEIPT', detail: 'MANUAL', entityKey: randomUUID() }, null);
    }
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
    const held = await arrivals(h, p.token);
    expect(held[0]).toMatchObject({ outcome: 'held', releasesOn: '2026-11-01' });
    // One cap notice to the payer.
    expect(h.outbox.list({ to: p.email }).filter((m) => m.subject.startsWith('اكتمل حدّ الإيصالات بالبريد')).length).toBe(1);

    // November: the month turned; the daily upkeep's release files it, oldest first, and a second run files nothing more.
    h.clock.now = new Date('2026-11-01T06:00:00Z');
    const deps = pipelineDeps(h, storage);
    expect(await releaseHeldEmails(deps)).toMatchObject({ filed: 1, stillHeld: 0 });
    expect(await releaseHeldEmails(deps)).toMatchObject({ filed: 0 });
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(1);
    // (the session has expired by now: read the row itself)
    expect((await store.inboundEmails.listForUser(p.id, 1))[0]).toMatchObject({ outcome: 'FILED', heldUntil: null });
  });

  it('a hold past 31 days expires and its .eml is deleted', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const organization = (await store.organizations.getById(p.organizationId))!;
    for (let i = 0; i < 50; i++) {
      store.usage.recordNow({ subjectKey: subjectKeyOf(organization), plan: 'solo', door: 'JOB', actorUserId: p.id, occurredAt: h.clock.now, month: '2026-10', organizationId: p.organizationId, kind: 'EMAIL_RECEIPT', detail: 'MANUAL', entityKey: randomUUID() }, null);
    }
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    h.clock.now = new Date(h.clock.now.getTime() + 32 * 86_400_000);
    expect(await expireHeldEmails(pipelineDeps(h, storage))).toBe(1);
    expect((await store.inboundEmails.listForUser(p.id, 1))[0]).toMatchObject({ outcome: 'EXPIRED', rawStorageKey: null });
    expect([...storage.objects.keys()].some((k) => k.includes('/inbound-emails/'))).toBe(false);
  });
});

describe('MUT-1073 the store\'s file transaction', () => {
  it('two emails at cap − 1 file exactly one; a retry of the filed one writes nothing', async () => {
    const { h, store } = setup();
    const p = await signedIn(h);
    const organization = (await store.organizations.getById(p.organizationId))!;
    const subjectKey = subjectKeyOf(organization);
    const rows = await Promise.all(
      [0, 1].map(async () => {
        const id = randomUUID();
        await store.inboundEmails.start({ id, userId: p.id, organizationId: p.organizationId, senderId: null, messageIdHash: messageIdHashOf(id), dedupe: true, subjectKey, outcome: 'RECEIVED', mode: 'MANUAL', subject: null, originalDate: null, ignoredCount: 0, rawStorageKey: null, receivedAt: h.clock.now }, h.clock.now);
        return id;
      }),
    );
    const usage = { subjectKey, plan: 'solo' as const, door: 'JOB' as const, actorUserId: p.id };
    const fileOne = (inboundEmailId: string) =>
      store.inboundEmails.file(
        { inboundEmailId, organizationId: p.organizationId, uploadedByUserId: p.id, receivedOn: '2026-10-27', receipts: [{ id: randomUUID(), filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: 'k', contentSha256: randomUUID().replace(/-/g, '').padEnd(64, '0'), objectGeneration: null }], read: null, usage, usageDetail: 'MANUAL', cap: 1, from: ['RECEIVED'], requestId: null },
        h.clock.now,
      );
    const results = await Promise.all(rows.map(fileOne));
    expect(results.map((r) => r.kind).sort()).toEqual(['cap_reached', 'filed']);
    const filedId = rows[results.findIndex((r) => r.kind === 'filed')]!;
    expect((await fileOne(filedId)).kind).toBe('not_open');
  });
});

describe('MUT-1073 quarantine', () => {
  it('names the quarantine object by the id the task carries', () => {
    expect(inboundQuarantineKey('abc')).toBe('inbound/quarantine/abc.eml');
  });
});

/**
 * MUT-1074: a real Amazon / eBay order email (anonymised, `shop-mail/`) forwarded by a verified sender, through
 * dev-inbound (From trusted, no DNS). Confirmations file with the shop's fields; an eBay shipping update files nothing.
 */
describe('MUT-1074 shop order emails', () => {
  const SHOP_FIXTURES = join(here, '../email/inbound/__tests__/fixtures/shop-mail');
  function forwarded(name: string): Buffer {
    const meta = JSON.parse(readFileSync(join(SHOP_FIXTURES, `${name}.json`), 'utf8')) as { from: string; subject: string; date: string };
    const text = htmlToText(readFileSync(join(SHOP_FIXTURES, `${name}.html`), 'utf8'));
    return Buffer.from(
      ['From: Alice <alice@gmail.com>', 'To: receipts@mtb3a.cloud', `Subject: Fwd: ${meta.subject}`, 'Date: Tue, 1 Dec 2026 09:00:00 +0200', `Message-ID: <${randomUUID()}@x>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', '---------- Forwarded message ---------', `From: ${meta.from}`, `Date: ${meta.date}`, `Subject: ${meta.subject}`, 'To: Alice <alice@gmail.com>', '', text].join('\r\n'),
    );
  }
  const devInbound = (h: Harness, raw: Buffer) => h.app.request('/admin/v1/dev-inbound?from=alice%40gmail.com', { method: 'POST', headers: { ...ADMIN, 'content-type': 'message/rfc822' }, body: raw });

  it('an eBay order confirmation files with the charged total, eBay as vendor and its order number; the same order again files once', async () => {
    const { h, store } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    expect((await devInbound(h, forwarded('ebay-ordered-en-1'))).status).toBe(200);
    const [receipt] = [...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL') as Array<{ suggested?: { totalMinor?: { value: string }; vendorName?: { value: string }; documentNumber?: { value: string } } }>;
    expect(receipt?.suggested?.totalMinor?.value).toBe('4441');
    expect(receipt?.suggested?.vendorName?.value).toBe('eBay');
    expect(receipt?.suggested?.documentNumber?.value).toBe('27-00001-00001');
    await devInbound(h, forwarded('ebay-ordered-en-1'));
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(1);
  });

  it('an eBay order update (shipped) files nothing and shows as not a purchase', async () => {
    const { h, store } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await devInbound(h, forwarded('ebay-shipped-en-1'));
    expect([...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL')).toHaveLength(0);
    expect((await arrivals(h, p.token)).map((a) => a.outcome)).toEqual(['not_a_purchase']);
  });

  it('an Amazon order confirmation files with the order total and Amazon as vendor', async () => {
    const { h, store } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await devInbound(h, forwarded('amazon-ordered-en-1'));
    const [receipt] = [...emailReceipts(store).values()].filter((r) => r.source === 'EMAIL') as Array<{ suggested?: { totalMinor?: { value: string }; vendorName?: { value: string }; currency?: { value: string } } }>;
    expect(receipt?.suggested).toMatchObject({ totalMinor: { value: '6936' }, vendorName: { value: 'Amazon' }, currency: { value: 'USD' } });
  });
});

const original = (h: Harness, id: string, p: { token: string; organizationId: string }) => h.app.request(`/v1/receipts/${id}/original-email`, { headers: withSession(p.token, { ...SAME_ORIGIN, 'x-mutaba3a-profile': p.organizationId }) });

describe('MUT-1143 the original email behind a receipt', () => {
  async function filedReceipt(h: Harness, dispatcher: InlineInboundDispatcher, store: MemoryLedgerStore, email = 'alice@gmail.com') {
    const p = await signedIn(h);
    await verifiedSender(h, p, email);
    expect((await deliver(h, fixture('manual-gmail'), { from: email })).status).toBe(202);
    await dispatcher.drain();
    const [id] = [...emailReceipts(store).entries()].find(([, r]) => r.source === 'EMAIL')!;
    return { p, id };
  }

  it('the owner gets a signed PDF URL, drawn once and kept beside the .eml', async () => {
    const { h, dispatcher, store, storage } = setup();
    const { p, id } = await filedReceipt(h, dispatcher, store);
    const res = await original(h, id, p);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ mimeType: 'application/pdf', filename: 'original-email.pdf' });
    expect(body.url).toContain(`org/${p.organizationId}/inbound-emails/`);
    expect(body.url).toContain('.view.pdf');
    const viewKey = [...storage.objects.keys()].find((k) => k.endsWith('.view.pdf'))!;
    expect(Buffer.from(storage.contents.get(viewKey)!).subarray(0, 5).toString()).toBe('%PDF-');
    const generation = storage.objects.get(viewKey)!.generation;
    expect((await original(h, id, p)).status).toBe(200);
    expect(storage.objects.get(viewKey)!.generation).toBe(generation);
  });

  it('another person, or no one signed in, gets 404 or 401', async () => {
    const { h, dispatcher, store } = setup();
    const { id } = await filedReceipt(h, dispatcher, store);
    const other = await signedIn(h);
    expect((await original(h, id, other)).status).toBe(404);
    expect((await h.app.request(`/v1/receipts/${id}/original-email`, { headers: { 'x-mutaba3a-profile': other.organizationId } })).status).toBe(401);
  });

  it('a receipt that was uploaded has no original email', async () => {
    const { h, dispatcher, store } = setup();
    const { p, id } = await filedReceipt(h, dispatcher, store);
    emailReceipts(store).get(id)!.source = 'UPLOAD';
    expect((await original(h, id, p)).status).toBe(404);
  });

  it('404 once the kept email is gone', async () => {
    const { h, dispatcher, store, storage } = setup();
    const { p, id } = await filedReceipt(h, dispatcher, store);
    for (const k of [...storage.objects.keys()]) {
      if (!k.endsWith('.eml')) continue;
      storage.objects.delete(k);
      storage.contents.delete(k);
    }
    expect((await original(h, id, p)).status).toBe(404);
  });

  it('404 while EMAIL_RECEIPTS is off', async () => {
    const on = setup();
    const { id } = await filedReceipt(on.h, on.dispatcher, on.store);
    const off = setup({ on: false, allPaid: false });
    const p = await signedIn(off.h);
    expect((await original(off.h, id, p)).status).toBe(404);
  });
});

describe('MUT-2123 mail files on the landing profile, not on a hidden or unchosen Personal', () => {
  /** A person on a Solo grant with a verified sign-in email, a session, and `n` businesses made through the API. */
  async function owner(h: Harness, email: string, businesses: string[]) {
    const created = await provisionUser(h.app, { email, displayName: 'Alice', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const id = created.user.id as string;
    expect((await h.app.request('/admin/v1/billing/grants', json({ userId: id, tier: 'SOLO', reason: 'MUT-2123 test' }, ADMIN))).status).toBe(201);
    (h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people.get(id)!.emailVerifiedAt = h.clock.now;
    const token = await passwordSignIn(h, email, created.password);
    const ids: string[] = [];
    for (const name of businesses) {
      const res = await h.app.request('/v1/profiles', json({ name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, withSession(token, { ...SAME_ORIGIN, 'Idempotency-Key': randomUUID() })));
      expect(res.status).toBe(201);
      ids.push((await read(res)).id);
    }
    const patch = (body: unknown) => h.app.request('/v1/me', json(body, withSession(token, SAME_ORIGIN), 'PATCH'));
    return { id, token, personalId: created.personalProfile.id as string, businessIds: ids, patch };
  }
  /** The profile the one mailed receipt filed on. */
  async function filedOn(h: Harness, store: MemoryLedgerStore, dispatcher: InlineInboundDispatcher, id: string) {
    await deliver(h, fixture('manual-gmail'), { from: 'alice@gmail.com' });
    await dispatcher.drain();
    const rows = await store.inboundEmails.listForUser(id, 20);
    expect(rows).toHaveLength(1);
    return rows[0]!.organizationId;
  }

  it('a business and no default: the first business, on the first mail and on an existing Personal sender', async () => {
    const { h, dispatcher, store } = setup();
    const p = await owner(h, 'alice@gmail.com', ['Studio']);
    expect(await filedOn(h, store, dispatcher, p.id)).toBe(p.businessIds[0]);
    const [sender] = await store.receiptEmailSenders.listForUser(p.id);
    expect(sender).toMatchObject({ isAccountEmail: true, organizationId: p.businessIds[0] });
  });

  it('an account sender already made on Personal follows the landing profile at intake, the row unchanged', async () => {
    const { h, dispatcher, store } = setup();
    const p = await owner(h, 'alice@gmail.com', ['Studio']);
    await store.receiptEmailSenders.add({ userId: p.id, organizationId: p.personalId, email: 'alice@gmail.com', emailKey: 'alice@gmail.com', locale: 'en', verified: true, tokenDigest: null, tokenExpiresAt: null, isAccountEmail: true, at: h.clock.now, max: 10 });
    expect(await filedOn(h, store, dispatcher, p.id)).toBe(p.businessIds[0]);
    expect((await store.receiptEmailSenders.listForUser(p.id))[0]!.organizationId).toBe(p.personalId);
  });

  it('a default beats the first business; a default on Personal keeps Personal', async () => {
    const a = setup();
    const pa = await owner(a.h, 'alice@gmail.com', ['One', 'Two']);
    expect((await pa.patch({ defaultProfileId: pa.businessIds[1] })).status).toBe(200);
    expect(await filedOn(a.h, a.store, a.dispatcher, pa.id)).toBe(pa.businessIds[1]);
    const b = setup();
    const pb = await owner(b.h, 'alice@gmail.com', ['One']);
    expect((await pb.patch({ defaultProfileId: pb.personalId })).status).toBe(200);
    expect(await filedOn(b.h, b.store, b.dispatcher, pb.id)).toBe(pb.personalId);
  });

  it('Personal the only profile: Personal', async () => {
    const { h, dispatcher, store } = setup();
    const p = await owner(h, 'alice@gmail.com', []);
    expect(await filedOn(h, store, dispatcher, p.id)).toBe(p.personalId);
  });

  it('a stale default (a profile the person left or lost) is ignored: the first business', async () => {
    const { h, dispatcher, store } = setup();
    const p = await owner(h, 'alice@gmail.com', ['One', 'Two']);
    await store.users.setProfilePreferences(p.id, { defaultProfileId: randomUUID() }, h.clock.now);
    expect(await filedOn(h, store, dispatcher, p.id)).toBe(p.businessIds[0]);
  });

  it('hidden Personal with a business: the business; a sender the person added for another profile is left alone', async () => {
    const { h, dispatcher, store } = setup();
    const p = await owner(h, 'alice@gmail.com', ['One', 'Two']);
    expect((await p.patch({ personalHidden: true })).status).toBe(200);
    await store.receiptEmailSenders.add({ userId: p.id, organizationId: p.businessIds[1]!, email: 'alice@gmail.com', emailKey: 'alice@gmail.com', locale: 'en', verified: true, tokenDigest: null, tokenExpiresAt: null, isAccountEmail: false, at: h.clock.now, max: 10 });
    expect(await filedOn(h, store, dispatcher, p.id)).toBe(p.businessIds[1]);
  });
});
