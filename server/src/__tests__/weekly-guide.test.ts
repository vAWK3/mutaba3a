import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { createMailer } from '../email/mailer.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer } from '../email/ports.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { unsubscribeToken } from '../email/unsubscribe.js';
import { recordProductNewsSent } from '../moments/ledger.js';
import { heldByNewsOf } from '../moments/news-hold.js';
import type { LadderUsage } from '../repositories/ports.js';
import { runWeeklyGuide, type WeeklyGuideRunOptions } from '../weekly-guide/run.js';
import { ADMIN, NEWS_JOB_TOKEN, SAME_ORIGIN, get, harness, json, operator, optIn, optOut, passwordSignIn, person, read, withSession, type Harness } from './helpers/operator-harness.js';

/** MUT-2053 (epic MUT-2048, ADR-745): the weekly guide mail: who gets which guide, once, and every way out of it. */
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const DAY = 86_400_000;
/** Sunday 10:00 in Israel. */
const SUNDAY = new Date('2026-12-27T08:00:00Z');
const WEEK = '2026-W52';
const FEATURES: WeeklyGuideRunOptions['features'] = { invoicingForAll: false, agentAccessForAll: false, taxEnvironment: null, ownerInvites: false, emailReceipts: { on: true, allPaid: true } };
const CATEGORY = '/v1/mail-preferences/category';
const MARKETING_OFF = '/v1/mail-preferences/marketing-off';
const quiet = pino({ level: 'silent' });

function setup(over: Parameters<typeof harness>[0] = {}) {
  const events = memoryServerEvents();
  const h = harness({ serverEvents: events, weeklyGuideMail: true, ...over });
  // What each person already uses, over what the store counts.
  const usage = new Map<string, Partial<LadderUsage>>();
  const counted = h.store.reminders.ladderUsage;
  h.store.reminders.ladderUsage = async (userId, ids) => ({ ...(await counted(userId, ids)), ...usage.get(userId) });
  const outbox = new MemoryMailTransport(() => h.clock.now);
  const mailerWith = (limits: { daily: number; securityReserve: number; perRecipient: number }): Mailer => createMailer({ transport: outbox, store: h.store, logger: quiet, now: () => h.clock.now, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits });
  const mailer = mailerWith({ daily: 500, securityReserve: 50, perRecipient: 5 });
  const run = (options: Partial<WeeklyGuideRunOptions> = {}) =>
    runWeeklyGuide({ store: h.store, mailer, logger: quiet, now: h.clock.now, enabled: true, approved: true, hebrew: false, origin: 'https://app.example.test', pepper: PEPPER, tracking: null, features: FEATURES, dryRun: false, ...options });
  return { h, events, usage, outbox, run, mailerWith };
}
type Setup = ReturnType<typeof setup>;

/** An owner who signed up two months ago, signed in once and said yes to marketing mail. */
async function owner({ h }: Setup) {
  const p = await person(h);
  const token = await passwordSignIn(h, p.email, p.password);
  await optIn(h, p.id);
  return { ...p, token };
}
const rowOf = (result: Awaited<ReturnType<Setup['run']>>, userId: string) => result.rows.find((r) => r.userId === userId);
const mailsTo = (s: Setup, email: string) => s.outbox.list({ to: email }).filter((m) => m.template === 'weekly-guide');
const named = (events: ReturnType<typeof memoryServerEvents>, name: string) => events.events.filter((e) => e.name === name).map((e) => e.properties);

describe('the weekly guide: which guide (AC1, AC4)', () => {
  it('someone who uses the first two features gets the third guide, the fourth a week later, and none twice', async () => {
    const s = setup();
    const p = await owner(s);
    s.usage.set(p.id, { scanReceipts: 3, emailReceipts: 1 });
    s.h.clock.now = SUNDAY;
    expect((await s.run()).summary).toMatchObject({ week: WEEK, skipped: null, due: 1, sent: 1, incomplete: false });
    s.h.clock.now = new Date(SUNDAY.getTime() + 7 * DAY);
    await s.run();
    s.h.clock.now = new Date(SUNDAY.getTime() + 14 * DAY);
    expect(rowOf(await s.run(), p.id)).toMatchObject({ skip: null, outcome: 'sent' });
    // Invoicing is off for them, so issue-first-invoice is passed over; they signed in to the portal, so its guide is too.
    expect(mailsTo(s, p.email).map((m) => /guide=([a-z0-9-]+)/.exec(m.text)?.[1])).toEqual(['share-a-bank-text', 'owed-and-payments', 'convert-between-currencies']);
    s.h.clock.now = new Date(SUNDAY.getTime() + 21 * DAY);
    expect(rowOf(await s.run(), p.id)).toMatchObject({ skip: 'nothing-left', guideId: null });
  });

  it('a second run in the same week mails nobody again; the next Sunday is another week', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    await s.run();
    s.h.clock.now = new Date(SUNDAY.getTime() + 4 * 3_600_000);
    const second = await s.run();
    expect(second.summary).toMatchObject({ week: WEEK, sent: 0, due: 0 });
    expect(rowOf(second, p.id)).toMatchObject({ skip: 'already-sent' });
    expect(mailsTo(s, p.email)).toHaveLength(1);
  });

  it('a send whose record was lost is still never repeated: the ledger remembers it', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.store.mailMeasurement.recordMailSend = async () => Promise.reject(new Error('database is away'));
    s.h.clock.now = SUNDAY;
    expect((await s.run()).summary.sent).toBe(1);
    expect(rowOf(await s.run(), p.id)).toMatchObject({ skip: 'already-sent' });
    s.h.clock.now = new Date(SUNDAY.getTime() + 7 * DAY);
    expect(rowOf(await s.run(), p.id)?.guideId).toBe('receipts-by-email');
  });

  it('a mail a stopped run could not write down is remembered by the next run, and not sent again', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    const { recordMailSend } = s.h.store.mailMeasurement;
    const { record } = s.h.store.moments;
    s.h.store.mailMeasurement.recordMailSend = async () => Promise.reject(new Error('away'));
    s.h.store.moments.record = async () => Promise.reject(new Error('away'));
    await s.run();
    Object.assign(s.h.store.mailMeasurement, { recordMailSend });
    Object.assign(s.h.store.moments, { record });
    expect((await s.run()).summary).toMatchObject({ sent: 0, duplicate: 1 });
    expect(rowOf(await s.run(), p.id)).toMatchObject({ skip: 'already-sent' });
    expect(mailsTo(s, p.email)).toHaveLength(1);
  });

  it('never teaches a feature that is off for the person', async () => {
    const s = setup();
    const p = await owner(s);
    s.usage.set(p.id, { scanReceipts: 1 });
    s.h.clock.now = SUNDAY;
    const offered = async (features: Partial<WeeklyGuideRunOptions['features']>) => rowOf(await s.run({ dryRun: true, features: { ...FEATURES, ...features } }), p.id)?.guideId;
    expect(await offered({})).toBe('receipts-by-email');
    expect(await offered({ emailReceipts: { on: true, allPaid: false } })).toBe('share-a-bank-text');
    expect(await offered({ emailReceipts: { on: false, allPaid: true } })).toBe('share-a-bank-text');
  });
});

describe('the weekly guide: who (AC2, AC6)', () => {
  it('needs a yes to marketing email and its own switch on; product news still reaches someone who turned only the guide off', async () => {
    const s = setup();
    const [yes, noAnswer, no, off] = [await owner(s), await owner(s), await owner(s), await owner(s)];
    const never = await person(s.h);
    await passwordSignIn(s.h, never.email, never.password);
    await optOut(s.h, no.id);
    await s.h.store.users.setMailCategory(off.id, 'weeklyGuide', true, s.h.clock.now);
    await s.h.store.users.setMailCategory(noAnswer.id, 'dailyCheckin', true, s.h.clock.now);
    s.h.clock.now = SUNDAY;
    const result = await s.run();
    expect(rowOf(result, yes.id)).toMatchObject({ outcome: 'sent' });
    expect(rowOf(result, noAnswer.id)).toMatchObject({ outcome: 'sent' });
    expect(rowOf(result, never.id)).toMatchObject({ skip: 'no-consent' });
    expect(rowOf(result, no.id)).toMatchObject({ skip: 'no-consent' });
    expect(rowOf(result, off.id)).toMatchObject({ skip: 'opted-out' });
    const news = await s.h.store.productNews.recipientsPage({ after: null, limit: 100 });
    expect(news.find((r) => r.userId === off.id)).toMatchObject({ optedOut: false });
  });

  it('waits out the first 7 days, skips who never signed in (one switch), and who asked to delete the account', async () => {
    const s = setup();
    const [closing, quietOne] = [await owner(s), await person(s.h)];
    await optIn(s.h, quietOne.id);
    const session = await s.h.store.sessions.create({ userId: closing.id, tokenDigest: 'c'.repeat(64), kind: 'cookie', at: s.h.clock.now, idleExpiresAt: SUNDAY, absoluteExpiresAt: SUNDAY, userAgent: null });
    await s.h.store.users.requestClosure({ userId: closing.id, at: s.h.clock.now, deleteAfter: new Date(SUNDAY.getTime() + 60 * DAY), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
    s.h.clock.now = new Date(SUNDAY.getTime() - 7 * DAY + 60_000);
    const fresh = await owner(s);
    s.h.clock.now = SUNDAY;
    const result = await s.run({ dryRun: true });
    expect(rowOf(result, closing.id)).toMatchObject({ skip: 'closing' });
    expect(rowOf(result, quietOne.id)).toMatchObject({ skip: 'never-signed-in' });
    expect(rowOf(result, fresh.id)).toMatchObject({ skip: 'new-account' });
    expect(rowOf(await s.run({ dryRun: true, includeNeverSignedIn: true }), quietOne.id)).toMatchObject({ action: 'send' });
    s.h.clock.now = new Date(SUNDAY.getTime() + 60_000);
    expect(rowOf(await s.run({ dryRun: true }), fresh.id)).toMatchObject({ action: 'send' });
  });

  it('waits 7 days after a product-news mail to the person', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    await recordProductNewsSent(s.h.store, [{ userId: p.id, month: '2026-12', at: new Date(SUNDAY.getTime() - 6 * DAY) }]);
    expect(rowOf(await s.run(), p.id)).toMatchObject({ skip: 'recent-news' });
    s.h.clock.now = new Date(SUNDAY.getTime() + 2 * DAY);
    expect(rowOf(await s.run(), p.id)).toMatchObject({ outcome: 'sent' });
  });

  it('an accountant with no business of their own is not an owner', async () => {
    const s = setup();
    const p = await owner(s);
    const { guidePeople } = s.h.store.productNews;
    s.h.store.productNews.guidePeople = async (input) => (await guidePeople(input)).map((g) => ({ ...g, accountant: true }));
    s.h.clock.now = SUNDAY;
    expect(rowOf(await s.run(), p.id)).toMatchObject({ skip: 'not-an-owner' });
  });
});

describe('the weekly guide: the run', () => {
  it('mails nobody while the mail is off, the order is not approved or there is no mailer, and says why; a dry run still looks (AC5)', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    expect((await s.run({ enabled: false })).summary).toMatchObject({ skipped: 'flag-off', checked: 0, sent: 0 });
    expect((await s.run({ approved: false })).summary).toMatchObject({ skipped: 'order-not-approved', checked: 0, sent: 0 });
    expect((await s.run({ mailer: { kind: 'noop', send: async () => ({ status: 'disabled' }) } })).summary).toMatchObject({ skipped: 'mailer-off' });
    const dry = await s.run({ enabled: false, approved: false, dryRun: true });
    expect(dry.summary).toMatchObject({ skipped: 'flag-off', dryRun: true, due: 1, sent: 0 });
    expect(rowOf(dry, p.id)).toMatchObject({ action: 'send', guideId: 'scan-a-receipt', outcome: null });
    expect(s.outbox.list()).toEqual([]);
    expect(await s.h.store.mailMeasurement.sentFeatures(p.id, 'weekly-guide')).toEqual([]);
  });

  it('as shipped the order is approved: the Sunday job mails the owner the first guide, and the job needs its token', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    expect((await s.h.app.request('/jobs/v1/weekly-guide/send', { method: 'POST' })).status).toBe(401);
    const job = await s.h.app.request('/jobs/v1/weekly-guide/send', { method: 'POST', headers: { 'x-job-token': NEWS_JOB_TOKEN } });
    expect(job.status).toBe(200);
    expect(await read(job)).toMatchObject({ skipped: null, sent: 1 });
    const mails = s.h.outbox.list().filter((m) => m.template === 'weekly-guide');
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe('امسح إيصالًا في ثوانٍ');
    expect(p.id).toBeTruthy();
  });

  it('the operator’s dry run has a row per person and no address', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    const res = await s.h.app.request('/admin/v1/weekly-guide/send', json({ dryRun: true }, ADMIN));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text).rows).toContainEqual({ userId: p.id, locale: 'ar', action: 'send', skip: null, guideId: 'scan-a-receipt', outcome: null });
    expect(text).not.toContain('@');
    expect((await s.h.app.request('/admin/v1/weekly-guide/send', json({ dryRun: true }))).status).toBe(401);
  });

  it('writes one ledger row and one send per mail, whatever MAIL_LINK_TRACKING says, and logs no address (AC7)', async () => {
    const s = setup();
    const [plain, tagged] = [await owner(s), await owner(s)];
    s.usage.set(plain.id, { scanReceipts: 1 });
    const lines: string[] = [];
    const logger = pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) });
    s.h.clock.now = SUNDAY;
    await s.run({ logger });
    expect(named(s.events, 'mail_sent')).toEqual([]);
    expect(await s.h.store.mailMeasurement.sentFeatures(plain.id, 'weekly-guide')).toEqual(['emailReceipts']);
    const rows = (await s.h.store.moments.eventsOf(plain.id, new Date(0))).filter((r) => r.momentId === 'news.weekly_guide');
    expect(rows).toMatchObject([{ kind: 'sent', channel: 'email', clientEventId: `guide:${WEEK}:${plain.id}`, meta: { week: WEEK, guideId: 'receipts-by-email', feature: 'emailReceipts' } }]);
    expect(mailsTo(s, plain.email)[0]!.text).toContain('https://app.example.test/?guide=receipts-by-email');
    expect(await s.h.store.mailMeasurement.measurement(7)).toMatchObject([{ mail: 'weekly-guide', campaign: WEEK, sent: 2 }]);

    s.h.clock.now = new Date(SUNDAY.getTime() + 7 * DAY);
    await s.run({ logger, tracking: s.events });
    expect(mailsTo(s, tagged.email)[1]!.html).toMatch(/href="https:\/\/app\.example\.test\/go\/[^"]+"/);
    expect(mailsTo(s, tagged.email)[1]!.text).not.toContain('?guide=');
    expect(named(s.events, 'mail_sent')).toContainEqual({ mail: 'weekly_guide', campaign: 202653, feature: 'email_receipts' });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain('@');
  });

  it('stops at the day’s mail cap and goes on in the week’s next run; one person’s own cap stops nobody else', async () => {
    const s = setup();
    const people = [await owner(s), await owner(s), await owner(s)];
    s.h.clock.now = SUNDAY;
    const capped = await s.run({ mailer: s.mailerWith({ daily: 2, securityReserve: 0, perRecipient: 5 }) });
    expect(capped.summary).toMatchObject({ sent: 2, notSent: 1, incomplete: true });
    s.h.clock.now = new Date(SUNDAY.getTime() + 4 * 3_600_000);
    expect((await s.run()).summary).toMatchObject({ sent: 1, incomplete: false });
    for (const p of people) expect(mailsTo(s, p.email)).toHaveLength(1);

    s.h.clock.now = new Date(SUNDAY.getTime() + 4 * 3_600_000 + 7 * DAY);
    const own = await s.run({ mailer: s.mailerWith({ daily: 500, securityReserve: 0, perRecipient: 0 }) });
    expect(own.summary).toMatchObject({ sent: 0, notSent: 3, incomplete: true });
  });

  it('one unreadable person does not stop the others, and is tried again', async () => {
    const s = setup();
    const [a, b] = [await owner(s), await owner(s)];
    const usage = s.h.store.reminders.ladderUsage;
    s.h.store.reminders.ladderUsage = async (userId, ids) => (userId === a.id ? Promise.reject(new Error('away')) : usage(userId, ids));
    s.h.clock.now = SUNDAY;
    const first = await s.run();
    expect(first.summary).toMatchObject({ sent: 1, failed: 1, incomplete: true });
    expect(rowOf(first, b.id)).toMatchObject({ outcome: 'sent' });
    s.h.store.reminders.ladderUsage = usage;
    expect(rowOf(await s.run(), a.id)).toMatchObject({ outcome: 'sent' });
  });

  it('is written in the person’s language; Hebrew only with its switch, and never a guide with no Hebrew', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    await s.h.store.users.setLocale(p.id, 'he', SUNDAY);
    expect(rowOf(await s.run({ dryRun: true }), p.id)).toMatchObject({ locale: 'en', guideId: 'scan-a-receipt' });
    expect(rowOf(await s.run({ dryRun: true, hebrew: true }), p.id)).toMatchObject({ locale: 'he', guideId: 'receipts-by-email' });
    await s.h.store.users.setLocale(p.id, 'ar', SUNDAY);
    await s.run();
    const [mail] = mailsTo(s, p.email);
    expect(mail!.subject).toBe('امسح إيصالًا في ثوانٍ');
    expect(mail!.html).toContain('dir="rtl"');
    // MUT-2877 (Basel, 2027-01-02): the footer says it is promotional, once; no other advertisement wording.
    const promotional = 'هذه رسالة إعلانية من متابعة';
    expect(mail!.html.split(promotional)).toHaveLength(2);
    expect(mail!.html.replace(promotional, '')).not.toMatch(/إعلانية|رسالة خدمة|פרסומת/);
    expect(mail!.headers?.['List-Unsubscribe']).toContain('mail=weekly-guide&token=');
    expect(mail!.text).toContain('/mail-off?mail=weekly-guide#');
  });

  it('holds the matching tip for the person it went to', async () => {
    const s = setup();
    const [p, other] = [await owner(s), await owner(s)];
    await s.h.store.users.setMailCategory(other.id, 'weeklyGuide', true, SUNDAY);
    s.h.clock.now = SUNDAY;
    await s.run();
    const later = (days: number) => new Date(SUNDAY.getTime() + days * DAY);
    expect([...(await heldByNewsOf(s.h.store, p.id, later(4)))]).toEqual(['tip.scan']);
    expect([...(await heldByNewsOf(s.h.store, p.id, later(6)))]).toEqual([]);
    expect([...(await heldByNewsOf(s.h.store, other.id, later(4)))]).toEqual([]);
  });
});

describe('the weekly guide: the ways out (AC2, AC3)', () => {
  const off = (h: Harness, path: string, body: object, headers: Record<string, string> = SAME_ORIGIN) => h.app.request(path, json(body, headers));
  const marketing = async (h: Harness, userId: string) => (await h.store.consents.historyOf(userId, 'marketing_email')).map((e) => [e.choice, e.source, e.surface]);

  it('the signed-in switch round-trips, and is null while the mail is off or for someone it never goes to', async () => {
    const s = setup();
    const p = await owner(s);
    const prefs = async (h: Harness) => (await read(await get(h, '/v1/me/mail-prefs', p.token))).weeklyGuide;
    expect(await prefs(s.h)).toEqual({ on: true });
    const put = await s.h.app.request('/v1/me/mail-prefs', json({ category: 'weeklyGuide', on: false }, withSession(p.token), 'PUT'));
    expect(await read(put)).toEqual({ category: 'weeklyGuide', on: false });
    expect(await prefs(s.h)).toEqual({ on: false });
    s.h.store.productNews.guidePersonOf = async () => ({ userId: p.id, email: '', locale: 'ar', createdAt: SUNDAY, signedIn: true, closing: false, accountant: true, marketing: true, optedOut: false });
    expect(await prefs(s.h)).toBeNull();

    const dark = setup({ weeklyGuideMail: false });
    const q = await owner(dark);
    expect((await read(await get(dark.h, '/v1/me/mail-prefs', q.token))).weeklyGuide).toBeNull();
  });

  it('one-click stops only the guide, and Operator › Mail counts it for the last guide sent', async () => {
    const s = setup({ mailLinkTracking: true });
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    await s.run();
    s.h.clock.now = new Date(SUNDAY.getTime() + DAY);
    const url = `/v1/mail-preferences/unsubscribe?mail=weekly-guide&token=${unsubscribeToken(PEPPER, 'weekly-guide', p.id)}`;
    expect((await s.h.app.request(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' })).status).toBe(200);
    expect((await s.h.store.users.getById(p.id))?.mailPrefs).toEqual({ weeklyGuide: 'OFF' });
    expect(await marketing(s.h, p.id)).toEqual([['yes', 'existing_account', 'portal']]);
    expect(named(s.events, 'mail_one_click_unsubscribed')).toEqual([{ mail: 'weekly_guide' }]);
    expect(named(s.events, 'marketing_email_consent_changed')).toEqual([]);
    const op = await operator(s.h);
    expect((await read(await get(s.h, '/v1/operator/mail', op.token))).campaigns).toMatchObject([{ mail: 'weekly-guide', campaign: WEEK, sent: 1, optedOut: 1 }]);
  });

  it('turning it off in settings is not counted against a mail', async () => {
    const s = setup();
    const p = await owner(s);
    s.h.clock.now = SUNDAY;
    await s.run();
    await s.h.app.request('/v1/me/mail-prefs', json({ category: 'weeklyGuide', on: false }, withSession(p.token), 'PUT'));
    expect(await s.h.store.mailMeasurement.measurement(7)).toMatchObject([{ sent: 1, optedOut: 0 }]);
  });

  it('the mail-off page turns it off and on, and says whether marketing mail is on', async () => {
    const s = setup();
    const p = await owner(s);
    const token = mailOffToken(PEPPER, p.id);
    expect(await read(await off(s.h, CATEGORY, { token, category: 'weeklyGuide', on: false }))).toEqual({ category: 'weeklyGuide', on: false, marketingEmail: { on: true } });
    expect(await read(await off(s.h, CATEGORY, { token, category: 'weeklyGuide', on: true }))).toEqual({ category: 'weeklyGuide', on: true, marketingEmail: { on: true } });
    await optOut(s.h, p.id);
    expect(await read(await off(s.h, CATEGORY, { token, category: 'weeklyGuide', on: false }))).toMatchObject({ marketingEmail: { on: false } });
  });

  it('“Stop all marketing mail” records a no from the mail and tells it; its undo is the person’s own yes', async () => {
    const s = setup();
    const p = await owner(s);
    const token = mailOffToken(PEPPER, p.id);
    expect(await read(await off(s.h, MARKETING_OFF, { token }))).toEqual({ on: false });
    expect((await off(s.h, MARKETING_OFF, { token })).status).toBe(200);
    expect(await marketing(s.h, p.id)).toContainEqual(['no', 'unsubscribe', 'email']);
    expect(named(s.events, 'marketing_email_consent_changed')).toEqual([{ choice: 'out', source: 'unsubscribe', surface: 'email' }]);
    s.h.clock.now = SUNDAY;
    expect(rowOf(await s.run(), p.id)).toMatchObject({ skip: 'no-consent' });
    expect(await read(await off(s.h, CATEGORY, { token, category: 'productNews', on: true }))).toEqual({ category: 'productNews', on: true });
    expect(await marketing(s.h, p.id)).toContainEqual(['yes', 'settings', 'email']);
    expect(rowOf(await s.run(), p.id)).toMatchObject({ outcome: 'sent' });
  });

  it('“Stop all” refuses a bad token, another site and a one-click token', async () => {
    const s = setup();
    const p = await owner(s);
    expect((await off(s.h, MARKETING_OFF, { token: 'garbage' })).status).toBe(404);
    expect((await off(s.h, MARKETING_OFF, { token: unsubscribeToken(PEPPER, 'weekly-guide', p.id) })).status).toBe(404);
    expect((await off(s.h, MARKETING_OFF, { token: mailOffToken(PEPPER, p.id) }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await off(s.h, MARKETING_OFF, {})).status).toBe(422);
  });
});
