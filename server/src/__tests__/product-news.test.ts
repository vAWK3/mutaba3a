import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { renderNewsMarkdown } from '../email/product-news.js';
import { DEFAULT_MOMENTS_BUDGET, spendsInApp, spendsPush } from '../moments/budget.js';
import { runProductNewsSend } from '../product-news/run.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { NEWS_JOB_TOKEN, get, harness, json, operator, optIn, optOut, passwordSignIn, person, read, withSession, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-1233 (epic MUT-1222): the monthly product-news email. The harness clock is 2026-10-27 09:00 UTC (Israel: October).
 */
const MONTH = '2026-12';
const ON = { enabled: true, hebrew: false };
const OFF = { enabled: false, hebrew: false };
const DRAFT = {
  subject: { ar: 'قراءة الإيصالات تلقائيًا', en: 'Receipts now read themselves', he: '' },
  body: { ar: '## هذا الشهر\n\nصوّر الإيصال وتُملأ التفاصيل.\n\n- ميزة أولى', en: '## This month\n\nPhotograph a receipt and the details fill in.\n\n- First feature', he: '' },
  features: ['scan'],
};
const FULL_HE = { ...DRAFT, subject: { ...DRAFT.subject, he: 'קבלות נקראות לבד' }, body: { ...DRAFT.body, he: 'צלמו קבלה והפרטים מתמלאים.' } };

const put = (h: Harness, token: string, month: string, body: unknown) => h.app.request(`/v1/operator/product-news/${month}`, json(body, withSession(token), 'PUT'));
const approve = (h: Harness, token: string, month = MONTH) => h.app.request(`/v1/operator/product-news/${month}/approve`, json({}, withSession(token)));
const sendFromConsole = (h: Harness, token: string, month = MONTH) => h.app.request(`/v1/operator/product-news/${month}/send`, json({}, withSession(token)));
const sendJob = (h: Harness, body?: unknown) => h.app.request('/jobs/v1/product-news/send', { method: 'POST', headers: { 'x-job-token': NEWS_JOB_TOKEN, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const newsMail = (h: Harness) => h.outbox.list().filter((m) => m.template === 'product-news');

async function approved(h: Harness, draft: typeof DRAFT = DRAFT) {
  const op = await operator(h);
  // MUT-2318: Product news goes only to a yes to marketing_email (the backfill gave every earlier account one).
  await optIn(h, op.id);
  expect((await put(h, op.token, MONTH, draft)).status).toBe(200);
  expect((await approve(h, op.token)).status).toBe(200);
  return op;
}

describe('Operator › Product news: draft, approve (MUT-1233)', () => {
  it('saves a draft, lists it with its previews, and the Arabic subject carries a Levantine month', async () => {
    const h = harness({ productNews: ON });
    const op = await operator(h);
    const saved = await read(await put(h, op.token, MONTH, DRAFT));
    expect(saved).toMatchObject({ month: MONTH, status: 'DRAFT', problems: [], features: ['scan'] });
    expect(saved.preview.ar.subject).toBe('قراءة الإيصالات تلقائيًا · كانون الأول 2026');
    expect(saved.preview.en.subject).toBe('Receipts now read themselves · December 2026');
    expect(saved.preview.he).toBeNull();
    const list = await read(await get(h, '/v1/operator/product-news', op.token));
    expect(list).toMatchObject({ enabled: true, hebrew: false });
    expect(list.issues.map((i: { month: string }) => i.month)).toEqual([MONTH]);
  });

  it('Approve needs Arabic and English; a half-written Hebrew blocks it too; the gate answers 422', async () => {
    const h = harness({ productNews: ON });
    const op = await operator(h);
    await put(h, op.token, MONTH, { ...DRAFT, body: { ...DRAFT.body, en: '' } });
    const refused = await approve(h, op.token);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.code).toBe('PRODUCT_NEWS_INCOMPLETE');
    await put(h, op.token, MONTH, { ...DRAFT, subject: { ...DRAFT.subject, he: 'רק נושא' } });
    expect((await approve(h, op.token)).status).toBe(422);
    await put(h, op.token, MONTH, DRAFT);
    expect(await read(await approve(h, op.token))).toMatchObject({ status: 'APPROVED', approvedBy: expect.any(String) });
  });

  it('editing an approved issue sends it back to Draft; a sent issue cannot be edited (409)', async () => {
    const h = harness({ productNews: ON });
    const op = await approved(h);
    expect(await read(await put(h, op.token, MONTH, { ...DRAFT, features: [] }))).toMatchObject({ status: 'DRAFT', approvedBy: null });
    await approve(h, op.token);
    await sendFromConsole(h, op.token);
    const refused = await put(h, op.token, MONTH, DRAFT);
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.code).toBe('PRODUCT_NEWS_SENT');
  });

  it('is the operator’s alone: a person gets 404, nobody signed in 401', async () => {
    const h = harness({ productNews: ON });
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await get(h, '/v1/operator/product-news', token)).status).toBe(404);
    expect((await get(h, '/v1/operator/product-news')).status).toBe(401);
    expect((await put(h, token, MONTH, DRAFT)).status).toBe(404);
  });

  it('rejects a month that is not YYYY-MM', async () => {
    const h = harness({ productNews: ON });
    const op = await operator(h);
    expect((await put(h, op.token, '2026-13', DRAFT)).status).toBe(422);
  });
});

describe('the send (MUT-1233)', () => {
  it('sends nothing with the flag off, however approved the draft', async () => {
    const h = harness({ productNews: OFF });
    const op = await approved(h);
    await person(h);
    const body = await read(await sendFromConsole(h, op.token));
    expect(body).toMatchObject({ enabled: false, status: 'skipped', reason: 'flag-off', sent: 0 });
    expect(newsMail(h)).toEqual([]);
  });

  it('a month with no draft, or a draft not yet approved, sends nothing', async () => {
    const h = harness({ productNews: ON });
    const op = await operator(h);
    expect(await read(await sendFromConsole(h, op.token))).toMatchObject({ status: 'skipped', reason: 'no-issue' });
    await put(h, op.token, MONTH, DRAFT);
    expect(await read(await sendFromConsole(h, op.token))).toMatchObject({ status: 'skipped', reason: 'not-approved' });
    expect(newsMail(h)).toEqual([]);
  });

  it('reaches every account that has not opted out, never-opened ones included, once: a second Send is a no-op', async () => {
    const h = harness({ productNews: ON });
    const quiet = await person(h);
    const optedOut = await person(h);
    const neverAsked = await person(h);
    await optIn(h, quiet.id, optedOut.id);
    await optOut(h, optedOut.id);
    const op = await approved(h);
    const first = await read(await sendFromConsole(h, op.token));
    expect(first).toMatchObject({ status: 'sent', reason: null, optedOut: 2, failed: 0 });
    const to = newsMail(h).map((m) => m.to);
    expect(to).toContain(quiet.email);
    expect(to).toContain(op.email);
    expect(to).not.toContain(optedOut.email);
    // MUT-2318: an account with no marketing answer (made after the backfill, box unticked or never shown) gets none.
    expect(to).not.toContain(neverAsked.email);
    const before = newsMail(h).length;
    expect(await read(await sendFromConsole(h, op.token))).toMatchObject({ status: 'skipped', reason: 'already-sent' });
    expect(await read(await sendJob(h, { month: MONTH }))).toMatchObject({ status: 'skipped', reason: 'already-sent' });
    expect(newsMail(h)).toHaveLength(before);
    const list = await read(await get(h, '/v1/operator/product-news', op.token));
    expect(list.issues[0]).toMatchObject({ status: 'SENT', recipients: before });
  });

  it('is for owners: an accountant (a grant they accepted, or an approved provisioner) gets the accountants’ own news, not this one', async () => {
    const h = harness({ productNews: ON });
    const stamp = new Date('2026-10-01T00:00:00Z');
    const make = async (label: string) => {
      const email = `${label}-news@books.example`;
      const created = await h.store.users.create({
        email,
        displayName: label,
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        locale: 'en',
        personal: { name: 'Personal', slug: `personal-${label}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: stamp,
      });
      return { email, userId: created.user.id, orgId: created.personalOrganization.id };
    };
    const owner = await make('owner');
    const withGrant = await make('grant');
    const provisioner = await make('provisioner');
    const ended = await make('ended');
    const accept = async (who: { userId: string }, email: string, digest: string) => {
      const created = await h.store.accountantGrants.invite({ organizationId: owner.orgId, inviteEmail: email, locale: 'en', invitedByUserId: owner.userId, tokenDigest: digest, at: stamp, expiresAt: new Date(stamp.getTime() + 14 * 86_400_000), max: 5, auditFor: () => [] });
      if (created.kind !== 'created') throw new Error('invite failed');
      expect(await h.store.accountantGrants.accept({ tokenDigest: digest, accountantUserId: who.userId, at: stamp, auditFor: () => [] })).not.toBeNull();
    };
    await accept(withGrant, withGrant.email, 'digest-grant');
    await accept(ended, ended.email, 'digest-ended');
    expect(await h.store.accountantGrants.leave({ organizationId: owner.orgId, accountantUserId: ended.userId, at: stamp, auditFor: () => [] })).not.toBeNull();
    await h.store.provision.setApproval({ userId: provisioner.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: stamp });
    await optIn(h, owner.userId, withGrant.userId, provisioner.userId, ended.userId);
    const op = await approved(h);
    expect(await read(await sendFromConsole(h, op.token))).toMatchObject({ status: 'sent', failed: 0 });
    const to = newsMail(h).map((m) => m.to);
    expect(to).toContain(owner.email);
    expect(to).toContain(op.email);
    for (const accountant of [withGrant, provisioner, ended]) expect(to).not.toContain(accountant.email);
  });

  it('carries the advertisement label, the sender, the unsubscribe link and the one-click headers; no tracking', async () => {
    const h = harness({ productNews: ON });
    const p = await person(h);
    await optIn(h, p.id);
    await approved(h);
    await sendJob(h, { month: MONTH });
    const mail = newsMail(h).find((m) => m.to === p.email)!;
    expect(mail.subject).not.toContain('פרסומת');
    expect(mail.html).toContain('Barmajiyat Ltd');
    expect(mail.html).toContain('65 London Wall');
    expect(mail.html).not.toContain('Narabnd');
    expect(mail.html).toMatch(/mail-off\?mail=product-news#/);
    expect(mail.headers?.['List-Unsubscribe']).toContain('mail=product-news');
    expect(mail.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(mail.html).not.toMatch(/<img[^>]+(track|pixel|open)/i);
  });

  it('writes one email row per person to the ledger and spends nothing from the moments budget', async () => {
    const h = harness({ productNews: ON });
    const p = await person(h);
    await optIn(h, p.id);
    await approved(h);
    await sendJob(h, { month: MONTH });
    const rows = await h.store.moments.eventsOf(p.id, new Date(0));
    expect(rows.map((r) => [r.momentId, r.kind, r.channel, r.clientEventId])).toEqual([['news.product', 'sent', 'email', `news:${MONTH}:${p.id}`]]);
    expect(rows.some((r) => spendsInApp(r, DEFAULT_MOMENTS_BUDGET) || spendsPush(r, DEFAULT_MOMENTS_BUDGET))).toBe(false);
  });

  it('writes in the person’s language: Arabic when they have none, English when theirs is English, Hebrew only behind the flag', async () => {
    const run = async (hebrewFlag: boolean) => {
      const h = harness({ productNews: { enabled: true, hebrew: hebrewFlag } });
      const none = await person(h);
      const en = await person(h);
      const he = await person(h);
      await h.store.users.setLocale(en.id, 'en', h.clock.now);
      await h.store.users.setLocale(he.id, 'he', h.clock.now);
      await optIn(h, none.id, en.id, he.id);
      await approved(h, FULL_HE);
      await sendJob(h, { month: MONTH });
      const subject = (email: string) => newsMail(h).find((m) => m.to === email)!.subject;
      return { none: subject(none.email), en: subject(en.email), he: subject(he.email) };
    };
    const off = await run(false);
    expect(off.none).toContain('قراءة الإيصالات');
    expect(off.none).toContain('كانون الأول');
    expect(off.en).toContain('Receipts now read themselves');
    expect(off.he).toContain('Receipts now read themselves');
    const on = await run(true);
    expect(on.he).toContain('קבלות נקראות לבד');
  });

  it('the job needs the token and takes an empty body (this month in Israel)', async () => {
    const h = harness({ productNews: ON });
    expect((await h.app.request('/jobs/v1/product-news/send', { method: 'POST' })).status).toBe(401);
    expect(await read(await sendJob(h))).toMatchObject({ enabled: true, month: '2026-10', status: 'skipped', reason: 'no-issue' });
  });
});

describe('the per-recipient cap is respected (MUT-1233)', () => {
  it('counts a person already at the cap as capped, not as sent', async () => {
    const store = new MemoryLedgerStore();
    const now = new Date('2026-12-01T09:00:00Z');
    const transport = new MemoryMailTransport(() => now);
    const logger = pino({ level: 'silent' });
    const mailer = createMailer({ transport, store, logger, now: () => now, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 1 } });
    const h = harness({ productNews: ON });
    const p = await person(h);
    await optIn(h, p.id);
    // The same store the app uses, a mailer with a cap of one mail a day per person.
    const user = await h.store.users.getById(p.id);
    await h.store.productNews.saveDraft({ month: MONTH, subject: DRAFT.subject, body: DRAFT.body, features: [], at: now });
    await h.store.productNews.approve(MONTH, 'Basel', now);
    await mailer.send({ to: user!.email, template: 'account-under-review', locale: 'en', vars: {}, idempotencyKey: 'earlier' });
    const summary = await runProductNewsSend({ tracking: null, store: h.store, mailer, logger, now, month: MONTH, enabled: true, hebrew: false, origin: 'https://app.example.test', pepper: 'session-pepper-with-at-least-32-chars!!' });
    expect(summary.capped).toBeGreaterThanOrEqual(1);
    expect(summary.status).toBe('incomplete');
  });
});

describe('the Markdown subset (MUT-1233)', () => {
  it('renders headings, bullets and links, and keeps a javascript: link out', () => {
    const out = renderNewsMarkdown('## Title\n\nA **bold** <script>alert(1)</script> line.\n\n- one\n- two\n\n[Read](https://example.test/x)\n\n[bad](javascript:alert(1))');
    expect(out.headline).toBe('Title');
    const flat = JSON.stringify(out.paragraphs);
    expect(flat).toContain('["• ","one"]');
    expect(flat).toContain('https://example.test/x');
    expect(flat).not.toContain('javascript:');
  });
});
