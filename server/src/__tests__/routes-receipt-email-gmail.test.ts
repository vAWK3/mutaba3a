import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { ResolveTxt } from '../email/inbound/auth.js';
import { INBOUND_HEADERS, messageIdHashOf, signEnvelope } from '../email/inbound/envelope.js';
import { inboundQuarantineKey } from '../email/inbound/outcomes.js';
import { inboundMaintenance, processInbound, type InboundPipelineDeps } from '../email/inbound/pipeline.js';
import { GmailConfirmationBox, GMAIL_CONFIRMATION_TTL_MS } from '../receipt-email/gmail-confirmations.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { InlineInboundDispatcher, INBOUND_WEBHOOK_PATH, DEV_INBOUND_PATH } from '../routes/receipt-email-inbound.js';
import type { EmailReceiptsConfig } from '../routes/receipt-email.js';
import { ADMIN, get, harness, json, passwordSignIn, person, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1088 (epic MUT-1067, spike MUT-1068 §4.2/§4.5): Gmail automatic forwards file as AUTO, forged ones store nothing,
 * and Gmail's forwarding confirmation reaches the verified sender's owner, sealed, for 7 days, in GET /v1/receipt-email,
 * with one notice to the account email. End to end on the memory store over the spike's synthetic fixtures (en, ar, he).
 */

const SECRET = 'inbound-hmac-secret-for-tests';
const ON: EmailReceiptsConfig = { on: true, allPaid: true };
const RECEIPTS_LINK = 'https://portal.example.test/expenses/receipts';
const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, '../email/inbound/__tests__/fixtures-synthetic');
const dns = JSON.parse(readFileSync(join(FIXTURES, 'dns.json'), 'utf8')) as Record<string, string>;
const resolveTxt: ResolveTxt = async (name) => {
  const v = dns[name];
  if (v === undefined) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  return [[v]];
};
const fixture = (name: string) => readFileSync(join(FIXTURES, `${name}.eml`));
const envelopeOf = (name: string) => JSON.parse(readFileSync(join(FIXTURES, `${name}.envelope.json`), 'utf8')) as { from: string };
const PDF = Buffer.from('%PDF-1.7\n% rendered body\n'.padEnd(4_000, 'x'));

function setup(options: { autoForward?: boolean; production?: boolean } = {}) {
  const storage = new MemoryAttachmentStorage();
  const dispatcher = new InlineInboundDispatcher();
  const h = harness({
    emailReceipts: ON,
    attachments: storage,
    inboundEmail: {
      secret: SECRET,
      dispatcher,
      production: options.production ?? false,
      resolveTxt,
      plansLink: 'https://portal.example.test/plans',
      receiptsLink: RECEIPTS_LINK,
      renderBody: async () => PDF,
      ...(options.autoForward === undefined ? {} : { autoForward: options.autoForward }),
    },
  });
  return { h, storage, dispatcher, store: h.store as MemoryLedgerStore };
}

async function signedIn(h: Harness) {
  const p = await person(h);
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: p.id, tier: 'SOLO', reason: 'MUT-1088 test' }, ADMIN))).status).toBe(201);
  const token = await passwordSignIn(h, p.email, p.password);
  const [membership] = await h.store.memberships.listByUser(p.id);
  return { ...p, token, organizationId: membership!.organizationId };
}

async function verifiedSender(h: Harness, p: { token: string; organizationId: string }, email: string) {
  const res = await h.app.request('/v1/receipt-email/senders', json({ email, profileId: p.organizationId }, withSession(p.token, { ...SAME_ORIGIN, 'Idempotency-Key': randomUUID() })));
  expect(res.status).toBe(201);
  const token = h.outbox.list({ to: email }).at(-1)?.text.match(/verify-sender#t=([A-Za-z0-9_-]+)/)?.[1];
  expect((await h.app.request('/v1/receipt-email/verify', json({ token }, SAME_ORIGIN))).status).toBe(200);
}

function deliver(h: Harness, name: string, messageIdHash = messageIdHashOf(`<${randomUUID()}@x>`)) {
  const raw = fixture(name);
  const env = { ts: String(h.clock.now.getTime()), from: envelopeOf(name).from, to: 'receipts@inbox.mtb3a.com', size: String(raw.byteLength), messageIdHash };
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

const view = async (h: Harness, token: string): Promise<Loose> => read(await get(h, '/v1/receipt-email', token));
const arrivals = async (h: Harness, token: string): Promise<Loose[]> => (await read(await get(h, '/v1/receipt-email/arrivals', token))).arrivals;
const emailReceipts = (store: MemoryLedgerStore) => [...(store as unknown as { expReceipts: Map<string, { source?: string }> }).expReceipts.values()].filter((r) => r.source === 'EMAIL');
const dismiss = (h: Harness, token: string, id: string) => h.app.request(`/v1/receipt-email/gmail-confirmations/${id}`, { method: 'DELETE', headers: withSession(token) });

describe('MUT-1088 Gmail automatic forwards (AC1, AC3)', () => {
  it('a Gmail filter forward from a verified sender files as AUTO, also for the dotted address', async () => {
    const { h, dispatcher, store } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    expect((await deliver(h, 'gmail-filter-forward')).status).toBe(202);
    expect((await deliver(h, 'gmail-filter-forward-dotted')).status).toBe(202);
    await dispatcher.drain();
    // The same shop mail twice: one receipt, the second a duplicate.
    expect(emailReceipts(store)).toHaveLength(1);
    const list = await arrivals(h, p.token);
    expect(list.map((a) => a.mode)).toEqual(['auto', 'auto']);
    expect(list.map((a) => a.outcome).sort()).toEqual(['duplicate', 'to_review']);
  });

  it('forged automatic forwards (SPF, a seal broken after Gmail, Mallory\'s own forward, a hand-written X-Forwarded-For) store nothing', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const mails = h.outbox.list().length;
    for (const name of ['gmail-caf-from-non-google-ip', 'gmail-forward-tampered-after-seal', 'gmail-mallory-own-forward', 'gmail-forged-x-forwarded-for', 'outlook-redirect-rule']) {
      expect((await deliver(h, name)).status).toBe(202);
    }
    await dispatcher.drain();
    expect(emailReceipts(store)).toHaveLength(0);
    expect(await store.inboundEmails.listForUser(p.id, 20)).toHaveLength(0);
    expect(storage.objects.size).toBe(0);
    expect(h.outbox.list().length).toBe(mails);
  });

  it('EMAIL_RECEIPTS_AUTO_FORWARD=false: a Gmail filter forward stores nothing', async () => {
    const { h, dispatcher, store } = setup({ autoForward: false });
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await deliver(h, 'gmail-filter-forward');
    await dispatcher.drain();
    expect(emailReceipts(store)).toHaveLength(0);
    expect(await store.inboundEmails.listForUser(p.id, 20)).toHaveLength(0);
  });
});

describe('MUT-1088 Gmail\'s forwarding confirmation (AC4, AC5)', () => {
  it.each([
    ['gmail-confirmation-en', '123456789'],
    ['gmail-confirmation-ar', '987654321'],
    ['gmail-confirmation-he', '246813579'],
    ['gmail-confirmation-qp', '135792468'],
  ])('%s for a verified sender: listed with its code and Google link for 7 days, one notice, no arrival', async (name, code) => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const before = h.outbox.list({ to: p.email }).length;
    expect((await deliver(h, name)).status).toBe(202);
    await dispatcher.drain();

    const got = await view(h, p.token);
    expect(got.gmailConfirmations).toHaveLength(1);
    const [c] = got.gmailConfirmations as Loose[];
    expect(c).toMatchObject({ email: 'alice@gmail.com', code });
    expect(new URL(c.url).hostname).toBe('mail-settings.google.com');
    expect(new URL(c.url).pathname.startsWith('/mail/vf-')).toBe(true);
    expect(c.expiresAt).toBe(new Date(h.clock.now.getTime() + GMAIL_CONFIRMATION_TTL_MS).toISOString());
    // Not a forwarded email: no arrival, no "last received", nothing kept but the sealed row.
    expect(await arrivals(h, p.token)).toEqual([]);
    expect(got.lastReceivedAt).toBeNull();
    expect(emailReceipts(store)).toHaveLength(0);
    expect(storage.objects.size).toBe(0);

    // One notice, to the account email, in its language, carrying neither the Google link nor the code.
    const notices = h.outbox.list({ to: p.email }).slice(before);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.subject).toContain('alice@gmail.com');
    expect(notices[0]!.text).toContain(RECEIPTS_LINK);
    expect(notices[0]!.text).not.toContain('google.com/mail');
    expect(notices[0]!.text).not.toContain(code);
    expect(notices[0]!.html).not.toContain('google.com/mail');
  });

  it('the link is stored sealed, never in the clear', async () => {
    const { h, dispatcher, store } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await deliver(h, 'gmail-confirmation-en');
    await dispatcher.drain();
    const [row] = await store.inboundEmails.listGmailConfirmations(p.id, h.clock.now);
    expect(row!.sealed).toMatch(/^v1\./);
    expect(row!.sealed).not.toContain('google');
    expect(row!.sealed).not.toContain('123456789');
    // A box with another key can't open it.
    expect(new GmailConfirmationBox('another-key').open(row!.sealed)).toBeNull();
  });

  it('the same confirmation delivered twice (a provider retry) is kept once and noticed once', async () => {
    const { h, dispatcher } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const before = h.outbox.list({ to: p.email }).length;
    const mid = messageIdHashOf('<same@x>');
    await deliver(h, 'gmail-confirmation-en', mid);
    await deliver(h, 'gmail-confirmation-en', mid);
    await dispatcher.drain();
    expect((await view(h, p.token)).gmailConfirmations).toHaveLength(1);
    expect(h.outbox.list({ to: p.email }).length - before).toBe(1);
  });

  it('an unknown requester, a forged confirmation and a link off Google\'s hosts are dropped: nothing kept, no mail', async () => {
    const { h, dispatcher, store } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const before = h.outbox.list().length;
    for (const name of ['gmail-confirmation-unknown', 'gmail-confirmation-forged', 'gmail-confirmation-foreign-link']) expect((await deliver(h, name)).status).toBe(202);
    await dispatcher.drain();
    expect((await view(h, p.token)).gmailConfirmations).toEqual([]);
    expect(await store.inboundEmails.listGmailConfirmations(p.id, h.clock.now)).toEqual([]);
    expect(h.outbox.list().length).toBe(before);
  });

  it('a pending (not yet confirmed) address\'s request is dropped', async () => {
    const { h, dispatcher } = setup();
    const p = await signedIn(h);
    const res = await h.app.request('/v1/receipt-email/senders', json({ email: 'alice@gmail.com', profileId: p.organizationId }, withSession(p.token, { ...SAME_ORIGIN, 'Idempotency-Key': randomUUID() })));
    expect(res.status).toBe(201);
    await deliver(h, 'gmail-confirmation-en');
    await dispatcher.drain();
    expect((await view(h, p.token)).gmailConfirmations).toEqual([]);
  });

  it('only its owner sees it; dismissing it removes it everywhere; another account\'s dismiss is 404', async () => {
    const { h, dispatcher } = setup();
    const p = await signedIn(h);
    const other = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await deliver(h, 'gmail-confirmation-en');
    await dispatcher.drain();
    const [c] = (await view(h, p.token)).gmailConfirmations as Loose[];
    expect((await view(h, other.token)).gmailConfirmations).toEqual([]);
    expect((await dismiss(h, other.token, c.id)).status).toBe(404);
    expect((await dismiss(h, p.token, c.id)).status).toBe(204);
    expect((await view(h, p.token)).gmailConfirmations).toEqual([]);
    expect((await dismiss(h, p.token, c.id)).status).toBe(404);
  });

  it('removing the address hides its confirmation', async () => {
    const { h, dispatcher } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await deliver(h, 'gmail-confirmation-en');
    await dispatcher.drain();
    const sender = ((await view(h, p.token)).senders as Loose[]).find((s) => s.email === 'alice@gmail.com')!;
    expect((await h.app.request(`/v1/receipt-email/senders/${sender.id}`, { method: 'DELETE', headers: withSession(p.token) })).status).toBe(204);
    expect((await view(h, p.token)).gmailConfirmations).toEqual([]);
  });

  it('after 7 days it is no longer listed, and the daily upkeep deletes it', async () => {
    const { h, dispatcher, store, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    await deliver(h, 'gmail-confirmation-en');
    await dispatcher.drain();
    h.clock.now = new Date(h.clock.now.getTime() + GMAIL_CONFIRMATION_TTL_MS + 60_000);
    expect(await store.inboundEmails.listGmailConfirmations(p.id, h.clock.now)).toEqual([]);
    const deps = pipelineDeps(h, storage, null);
    const summary = await inboundMaintenance(deps);
    expect(summary.rowsDeleted).toBe(1);
    expect(await store.inboundEmails.listGmailConfirmations(p.id, new Date(0))).toEqual([]);
  });

  it('dev-inbound (not production) keeps a confirmation fixture for QA, and files a +caf_ envelope as AUTO', async () => {
    const { h } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const conf = await h.app.request(DEV_INBOUND_PATH, { method: 'POST', headers: { ...ADMIN, 'content-type': 'message/rfc822' }, body: fixture('gmail-confirmation-en') });
    expect(await read(conf)).toMatchObject({ outcome: 'gmail_confirmation' });
    expect((await view(h, p.token)).gmailConfirmations).toHaveLength(1);
    const auto = await h.app.request(`${DEV_INBOUND_PATH}?from=${encodeURIComponent(envelopeOf('gmail-filter-forward').from)}`, { method: 'POST', headers: { ...ADMIN, 'content-type': 'message/rfc822' }, body: fixture('gmail-filter-forward') });
    expect(await read(auto)).toMatchObject({ outcome: 'filed' });
    expect((await arrivals(h, p.token))[0]).toMatchObject({ mode: 'auto', outcome: 'to_review' });
  });
});

function pipelineDeps(h: Harness, storage: MemoryAttachmentStorage, logger: InboundPipelineDeps['logger'] | null): InboundPipelineDeps {
  return {
    store: h.store,
    storage,
    resolveTxt,
    config: ON,
    accountantAccess: false,
    autoForward: true,
    gmailConfirmations: new GmailConfirmationBox('pepper:session-pepper-with-at-least-32-chars!!'),
    receiptsLink: RECEIPTS_LINK,
    reading: null,
    mailer: null,
    plansLink: null,
    logger: logger ?? pino({ level: 'silent' }),
    reportError: () => undefined,
    now: () => h.clock.now,
    renderBody: async () => PDF,
  };
}

describe('MUT-1088 the log line (AC7)', () => {
  it('receipt_email_received carries gmail_confirmation, or filed with mode auto, and never an address', async () => {
    const { h, storage } = setup();
    const p = await signedIn(h);
    await verifiedSender(h, p, 'alice@gmail.com');
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => lines.push(line) });
    const deps = pipelineDeps(h, storage, logger);
    for (const name of ['gmail-confirmation-en', 'gmail-filter-forward']) {
      const id = randomUUID();
      await storage.write(inboundQuarantineKey(id), fixture(name), 'message/rfc822');
      await processInbound(deps, { id, envelope: { from: envelopeOf(name).from, to: 'receipts@inbox.mtb3a.com' }, raw: fixture(name) });
    }
    const events = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === 'receipt_email_received');
    expect(events.map((e) => [e.outcome, e.mode])).toEqual([
      ['gmail_confirmation', null],
      ['filed', 'auto'],
    ]);
    expect(lines.join('\n')).not.toMatch(/@gmail\.com|@google\.com|mail-settings/);
  });
});
