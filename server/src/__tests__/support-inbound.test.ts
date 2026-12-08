import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { ResolveTxt } from '../email/inbound/auth.js';
import { INBOUND_HEADERS, messageIdHashOf, signEnvelope } from '../email/inbound/envelope.js';
import type { SupportLimits } from '../support/limits.js';
import { InlineInboundDispatcher, INBOUND_WEBHOOK_PATH, DEV_INBOUND_PATH } from '../routes/receipt-email-inbound.js';
import { ADMIN, get, harness, json, minutes, operator, passwordSignIn, person, post, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1242 (epic MUT-1238, ADR-477): reply by email, end to end on the memory store through the receipts pipeline's
 * webhook and inline task: `reply+<token>@` joins the thread when the From matches, `support@` opens one, everything
 * else is ignored or flagged. The harness clock is Tuesday 2026-10-27 09:00 UTC.
 */
const SECRET = 'inbound-hmac-secret-for-tests';
let seq = 0;
const key = () => ({ 'idempotency-key': `support-inbound-${++seq}` });

/** MUT-1510: every domain publishes a strict DMARC record; a mail authenticates by Cloudflare's SPF pass, aligned. */
const dmarcEverywhere: ResolveTxt = async (name) => {
  if (name.startsWith('_dmarc.')) return [['v=DMARC1; p=reject']];
  throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
};

function setup(options: { supportDesk?: boolean; emailReceipts?: { on: boolean; allPaid: boolean }; supportLimits?: Partial<SupportLimits> } = { supportDesk: true }) {
  const dispatcher = new InlineInboundDispatcher();
  const h = harness({ ...options, attachments: new MemoryAttachmentStorage(), inboundEmail: { secret: SECRET, dispatcher, production: false, resolveTxt: dmarcEverywhere } });
  return { h, dispatcher };
}

interface MailOptions {
  from: string;
  to: string;
  body: string;
  messageId?: string;
  headers?: Record<string, string>;
  attachment?: boolean;
  html?: string;
  /** MUT-1510: no Cloudflare SPF/DMARC pass for the From (a forged sender). Default: authenticated. */
  spoofed?: boolean;
}

const domainOf = (from: string) => /@([^>\s]+)>?\s*$/.exec(from)?.[1]?.toLowerCase() ?? 'invalid';

function mime(o: MailOptions): Buffer {
  const id = o.messageId ?? `<${randomUUID()}@mail.example.test>`;
  const auth = o.spoofed
    ? `Authentication-Results: mx.cloudflare.net; dkim=none; spf=fail smtp.mailfrom=${domainOf(o.from)}; dmarc=fail header.from=${domainOf(o.from)}`
    : `Authentication-Results: mx.cloudflare.net; dkim=none; spf=pass smtp.mailfrom=${domainOf(o.from)}; dmarc=pass header.from=${domainOf(o.from)}`;
  const head = [auth, `From: ${o.from}`, `To: ${o.to}`, 'Subject: Re: Reply from MTB3A support', `Message-ID: ${id}`, ...Object.entries(o.headers ?? {}).map(([k, v]) => `${k}: ${v}`), 'MIME-Version: 1.0'];
  if (!o.attachment) return Buffer.from(`${head.join('\r\n')}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${o.body}\r\n`);
  const boundary = 'b0undary';
  return Buffer.from(
    [
      ...head,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      o.body,
      `--${boundary}`,
      'Content-Type: image/png; name="screen.png"',
      'Content-Disposition: attachment; filename="screen.png"',
      'Content-Transfer-Encoding: base64',
      '',
      'iVBORw0KGgo=',
      `--${boundary}--`,
      '',
    ].join('\r\n'),
  );
}

async function deliver(h: Harness, dispatcher: InlineInboundDispatcher, o: MailOptions, envelopeFrom = o.from) {
  const raw = mime(o);
  const messageId = /Message-ID: (.*)\r\n/.exec(raw.toString())![1]!;
  const env = { ts: String(h.clock.now.getTime()), from: envelopeFrom, to: o.to, size: String(raw.byteLength), messageIdHash: messageIdHashOf(messageId) };
  const res = await h.app.request(INBOUND_WEBHOOK_PATH, {
    method: 'POST',
    headers: { 'content-type': 'message/rfc822', [INBOUND_HEADERS.ts]: env.ts, [INBOUND_HEADERS.from]: env.from, [INBOUND_HEADERS.to]: env.to, [INBOUND_HEADERS.size]: env.size, [INBOUND_HEADERS.messageIdHash]: env.messageIdHash, [INBOUND_HEADERS.signature]: signEnvelope(SECRET, env) },
    body: raw,
  });
  await dispatcher.drain();
  return res;
}

/** A signed-in person with one thread and an operator who has answered it: returns the Reply-To the person got. */
async function answered(h: Harness) {
  const p = await person(h);
  const token = await passwordSignIn(h, p.email, p.password);
  const op = await operator(h);
  const { id } = await read(await h.app.request('/v1/support/threads', json({ category: 'how_to', body: 'How?' }, withSession(token, { ...SAME_ORIGIN, ...key() }))));
  expect((await post(h, `/v1/operator/support/threads/${id}/messages`, op.token, { kind: 'reply', body: 'Open Settings.' })).status).toBe(201);
  const [mail] = h.outbox.list({ to: p.email }).filter((m) => m.template === 'support-reply');
  return { p, op, token, id: id as string, replyTo: (mail as Loose).replyTo as string };
}

const threadOf = async (h: Harness, op: { token: string }, id: string) => read(await get(h, `/v1/operator/support/threads/${id}`, op.token));
const queue = async (h: Harness, op: { token: string }) => (await read(await get(h, '/v1/operator/support/threads', op.token))).threads as Loose[];

describe('the reply address (AC 1)', () => {
  it('a staff reply carries Reply-To reply+<128-bit token>@mtb3a.cloud; the thread keeps only its hash; a new reply replaces it', async () => {
    const { h } = setup();
    const a = await answered(h);
    expect(a.replyTo).toMatch(/^reply\+[0-9a-f]{32}@mtb3a\.cloud$/);
    const stored = await h.store.support.getThread(a.id);
    expect(stored!.replyTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(a.replyTo.slice(6, 38));
    await post(h, `/v1/operator/support/threads/${a.id}/messages`, a.op.token, { kind: 'reply', body: 'And again.' });
    const second = (h.outbox.list({ to: a.p.email }).filter((m) => m.template === 'support-reply').at(-1) as Loose).replyTo;
    expect(second).not.toBe(a.replyTo);
  });

  it('is rotated when a closed thread is reopened from the app, and kept when the reply came by mail', async () => {
    const { h, dispatcher } = setup();
    const a = await answered(h);
    await post(h, `/v1/operator/support/threads/${a.id}/status`, a.op.token, { status: 'closed', outcome: 'answer' });
    expect((await deliver(h, dispatcher, { from: a.p.email, to: a.replyTo, body: 'One more question.' })).status).toBe(202);
    expect((await h.store.support.getThread(a.id))!.replyTokenHash).not.toBeNull();
    await post(h, `/v1/operator/support/threads/${a.id}/status`, a.op.token, { status: 'closed', outcome: 'answer' });
    await post(h, `/v1/operator/support/threads/${a.id}/status`, a.op.token, { status: 'open' });
    expect((await h.store.support.getThread(a.id))!.replyTokenHash).toBeNull();
  });
});

describe('a reply to the thread (AC 2, 3)', () => {
  it('from the requester: a person message, history and signature cut, the thread open again with a new reply-by', async () => {
    const { h, dispatcher } = setup();
    const a = await answered(h);
    await post(h, `/v1/operator/support/threads/${a.id}/status`, a.op.token, { status: 'closed', outcome: 'answer' });
    const oldReplyBy = new Date((await threadOf(h, a.op, a.id)).replyBy).getTime();
    minutes(h, 30);
    const body = `Thanks, one more thing.\n\nOn Tue, 27 Oct 2026 at 11:00, MTB3A Support <${a.replyTo}> wrote:\n> Open Settings.\n`;
    await deliver(h, dispatcher, { from: `Someone <${a.p.email.toUpperCase()}>`, to: a.replyTo, body });
    const view = await threadOf(h, a.op, a.id);
    const last = view.messages.at(-1);
    expect(last).toMatchObject({ authorKind: 'person', kind: 'message', body: 'Thanks, one more thing.' });
    expect(view.status).toBe('open');
    expect(new Date(view.replyBy).getTime()).toBeGreaterThan(oldReplyBy);
    expect(await queue(h, a.op)).toHaveLength(1);
  });

  it('from another address: a NEW thread flagged unverified_sender, the original untouched', async () => {
    const { h, dispatcher } = setup();
    const a = await answered(h);
    const before = await threadOf(h, a.op, a.id);
    await deliver(h, dispatcher, { from: 'stranger@example.test', to: a.replyTo, body: 'I am pretending.' });
    const after = await threadOf(h, a.op, a.id);
    expect(after.messages).toHaveLength(before.messages.length);
    const threads = await queue(h, a.op);
    const fresh = threads.find((t) => t.id !== a.id);
    expect(fresh).toMatchObject({ unverifiedSender: true, channel: 'email', requester: { kind: 'email', email: 'stranger@example.test' } });
    // MUT-1511: a thread flagged unverified is never acknowledged.
    expect(h.outbox.list({ to: 'stranger@example.test' }).filter((m) => m.template === 'support-received')).toHaveLength(0);
  });

  it('a token nobody holds opens a thread by sender, like support@', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    await deliver(h, dispatcher, { from: 'late@example.test', to: `reply+${'0'.repeat(32)}@mtb3a.cloud`, body: 'Is anyone there?' });
    expect(await queue(h, op)).toMatchObject([{ channel: 'email', unverifiedSender: false, requester: { email: 'late@example.test' } }]);
  });
});

describe('support@ (AC 4)', () => {
  it('a known account opens a thread under that person, with the acknowledgement', async () => {
    const { h, dispatcher } = setup();
    const p = await person(h);
    const op = await operator(h);
    await deliver(h, dispatcher, { from: p.email, to: 'support@mtb3a.cloud', body: 'Please help.' });
    const [thread] = await queue(h, op);
    expect(thread).toMatchObject({ channel: 'email', category: 'other', requester: { kind: 'account', userId: p.id } });
    expect(h.outbox.list({ to: p.email }).filter((m) => m.template === 'support-received')).toHaveLength(1);
  });

  it('an unknown address opens a thread with requesterEmail, with the acknowledgement', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    await deliver(h, dispatcher, { from: 'New.Person@Example.test', to: 'support@mtb3a.cloud', body: 'Hello' });
    expect(await queue(h, op)).toMatchObject([{ requester: { kind: 'email', email: 'new.person@example.test' }, unverifiedSender: false }]);
    expect(h.outbox.list({ to: 'new.person@example.test' }).filter((m) => m.template === 'support-received')).toHaveLength(1);
  });
});

describe('a sender that does not authenticate (MUT-1510, security review H1)', () => {
  it('support@ from a forged account address: a "Sender not verified" thread, no account, no summary, no acknowledgement', async () => {
    const { h, dispatcher } = setup();
    const victim = await person(h);
    const token = await passwordSignIn(h, victim.email, victim.password);
    const op = await operator(h);
    await deliver(h, dispatcher, { from: victim.email, to: 'support@mtb3a.cloud', body: 'I lost my phone, change my email', spoofed: true });
    const [thread] = await queue(h, op);
    expect(thread).toMatchObject({ unverifiedSender: true, channel: 'email', requester: { kind: 'email', email: victim.email.toLowerCase() } });
    const detail = await threadOf(h, op, thread.id);
    expect(detail.account).toBeNull();
    expect(h.outbox.list({ to: victim.email }).filter((m) => m.template === 'support-received')).toHaveLength(0);
    const mine = await read(await h.app.request('/v1/support/threads', { headers: withSession(token) }));
    expect(mine.threads).toHaveLength(0);
  });

  it('mail with no Cloudflare verdict at all is not verified either', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    const raw = 'From: someone@example.test\r\nTo: support@mtb3a.cloud\r\nSubject: hi\r\nMessage-ID: <no-ar@x>\r\nContent-Type: text/plain\r\n\r\nHello\r\n';
    const env = { ts: String(h.clock.now.getTime()), from: 'someone@example.test', to: 'support@mtb3a.cloud', size: String(Buffer.byteLength(raw)), messageIdHash: messageIdHashOf('<no-ar@x>') };
    await h.app.request(INBOUND_WEBHOOK_PATH, {
      method: 'POST',
      headers: { 'content-type': 'message/rfc822', [INBOUND_HEADERS.ts]: env.ts, [INBOUND_HEADERS.from]: env.from, [INBOUND_HEADERS.to]: env.to, [INBOUND_HEADERS.size]: env.size, [INBOUND_HEADERS.messageIdHash]: env.messageIdHash, [INBOUND_HEADERS.signature]: signEnvelope(SECRET, env) },
      body: raw,
    });
    await dispatcher.drain();
    expect(await queue(h, op)).toMatchObject([{ unverifiedSender: true }]);
  });

  it('reply+ with the right token and the requester\'s address but no authentication: a new flagged thread, the original untouched', async () => {
    const { h, dispatcher } = setup();
    const a = await answered(h);
    const before = await threadOf(h, a.op, a.id);
    await deliver(h, dispatcher, { from: a.p.email, to: a.replyTo, body: 'Please send me the invoices', spoofed: true });
    expect((await threadOf(h, a.op, a.id)).messages).toHaveLength(before.messages.length);
    const fresh = (await queue(h, a.op)).find((t) => t.id !== a.id);
    expect(fresh).toMatchObject({ unverifiedSender: true, requester: { kind: 'email' } });
    expect(h.outbox.list({ to: a.p.email }).filter((m) => m.template === 'support-received')).toHaveLength(1);
  });

  it('unverified mail stops at the desk-wide ceiling an hour, whatever From it claims', async () => {
    const { h, dispatcher } = setup({ supportDesk: true, supportLimits: { unverifiedMailPerHour: 3 } });
    const op = await operator(h);
    for (let i = 0; i < 5; i++) await deliver(h, dispatcher, { from: `fake${i}@example.test`, to: 'support@mtb3a.cloud', body: `mail ${i}`, spoofed: true });
    expect(await queue(h, op)).toHaveLength(3);
    expect(h.outbox.list().filter((m) => m.template === 'support-received')).toHaveLength(0);
  });
});

describe('what is dropped (AC 5, 6, 7)', () => {
  it('attachments are not stored: one system line says so; the text stays text', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    await deliver(h, dispatcher, { from: 'a@example.test', to: 'support@mtb3a.cloud', body: 'See <b>screenshot</b>', attachment: true });
    const [thread] = await queue(h, op);
    const messages = (await threadOf(h, op, thread.id)).messages;
    expect(messages.map((m: Loose) => [m.authorKind, m.body])).toEqual([
      ['person', 'See <b>screenshot</b>'],
      ['system', 'attachment_dropped'],
    ]);
  });

  it('the same Message-ID is stored once', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    const o = { from: 'a@example.test', to: 'support@mtb3a.cloud', body: 'Once', messageId: '<same@mail.example.test>' };
    await deliver(h, dispatcher, o);
    await deliver(h, dispatcher, o);
    expect(await queue(h, op)).toHaveLength(1);
  });

  it('auto-replies and bounces are ignored', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    const to = 'support@mtb3a.cloud';
    await deliver(h, dispatcher, { from: 'a@example.test', to, body: 'Out of office', headers: { 'Auto-Submitted': 'auto-replied' } });
    await deliver(h, dispatcher, { from: 'a@example.test', to, body: 'Away', headers: { 'X-Autoreply': 'yes' } });
    await deliver(h, dispatcher, { from: 'a@example.test', to, body: 'List', headers: { Precedence: 'bulk' } });
    await deliver(h, dispatcher, { from: 'MAILER-DAEMON@example.test', to, body: 'Undeliverable' });
    await deliver(h, dispatcher, { from: 'a@example.test', to, body: 'Bounce' }, '');
    expect(await queue(h, op)).toHaveLength(0);
    await deliver(h, dispatcher, { from: 'a@example.test', to, body: 'A person', headers: { 'Auto-Submitted': 'no' } });
    expect(await queue(h, op)).toHaveLength(1);
  });

  it('a verified sender is limited to ten mails an hour', async () => {
    const { h, dispatcher } = setup({ supportDesk: true, supportLimits: { threadsPerPersonPerHour: 100, threadsPerPersonPerDay: 100 } });
    const op = await operator(h);
    for (let i = 0; i < 12; i++) await deliver(h, dispatcher, { from: 'flood@example.test', to: 'support@mtb3a.cloud', body: `mail ${i}` });
    expect(await queue(h, op)).toHaveLength(10);
    minutes(h, 61);
    await deliver(h, dispatcher, { from: 'flood@example.test', to: 'support@mtb3a.cloud', body: 'later' });
    expect(await queue(h, op)).toHaveLength(11);
  });

  it('a verified sender opens at most five threads an hour (the same cap as the app)', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    for (let i = 0; i < 7; i++) await deliver(h, dispatcher, { from: 'many@example.test', to: 'support@mtb3a.cloud', body: `mail ${i}` });
    expect(await queue(h, op)).toHaveLength(5);
    expect(h.outbox.list({ to: 'many@example.test' }).filter((m) => m.template === 'support-received')).toHaveLength(3);
  });

  it('a known account\'s mail and app asks share one cap', async () => {
    const { h, dispatcher } = setup({ supportDesk: true, supportLimits: { threadsPerPersonPerHour: 2 } });
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    const op = await operator(h);
    await deliver(h, dispatcher, { from: p.email, to: 'support@mtb3a.cloud', body: 'one' });
    await deliver(h, dispatcher, { from: p.email, to: 'support@mtb3a.cloud', body: 'two' });
    expect(await queue(h, op)).toHaveLength(2);
    const res = await h.app.request('/v1/support/threads', json({ category: 'how_to', body: 'three' }, withSession(token, { ...SAME_ORIGIN, ...key() })));
    expect(res.status).toBe(429);
  });

  it('a reply that is only history is dropped', async () => {
    const { h, dispatcher } = setup();
    const op = await operator(h);
    await deliver(h, dispatcher, { from: 'a@example.test', to: 'support@mtb3a.cloud', body: '> only the old mail' });
    expect(await queue(h, op)).toHaveLength(0);
  });
});

describe('dark behind SUPPORT_DESK_ENABLED', () => {
  it('the desk\'s addresses are refused at the door (410) while the desk is off, and nothing is stored', async () => {
    const { h, dispatcher } = setup({ emailReceipts: { on: true, allPaid: true } });
    const res = await deliver(h, dispatcher, { from: 'a@example.test', to: 'support@mtb3a.cloud', body: 'Hi' });
    expect(res.status).toBe(410);
    const dev = await h.app.request(`${DEV_INBOUND_PATH}?to=support@mtb3a.cloud&from=a@example.test`, { method: 'POST', headers: ADMIN, body: mime({ from: 'a@example.test', to: 'support@mtb3a.cloud', body: 'Hi' }) });
    expect(dev.status).toBe(410);
  });

  it('dev-inbound feeds a reply MIME to a thread (the QA route)', async () => {
    const { h } = setup();
    const a = await answered(h);
    const res = await h.app.request(`${DEV_INBOUND_PATH}?to=${encodeURIComponent(a.replyTo)}&from=${encodeURIComponent(a.p.email)}`, { method: 'POST', headers: ADMIN, body: mime({ from: a.p.email, to: a.replyTo, body: 'From the dev route.' }) });
    expect(await read(res)).toMatchObject({ status: 'done', outcome: 'appended' });
    expect((await threadOf(h, a.op, a.id)).messages.at(-1).body).toBe('From the dev route.');
  });
});

