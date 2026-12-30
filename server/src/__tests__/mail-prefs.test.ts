import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { FakeCheckoutGateway, FakePlanGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { mailOffToken } from '../email/mail-off-token.js';
import { unsubscribeHeaders, unsubscribeToken } from '../email/unsubscribe.js';
import { categoryOptOut } from '../email/templates/opt-out.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { memoryServerEvents } from '../analytics/server-events.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-615 (ADR-384): the reminder mail categories, copied from the offers' harness. ADR-279 (the legal pages rewrite, Basel 2026-11-25): promotional mail (the come-back offer) has its own opt-out. The
 * mail-off page turns it off or back on with the mail's signed token; mail clients' one-click unsubscribe (RFC 8058)
 * posts to a door that needs no page and no origin, for the offers and for the monthly summary.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const JOB_TOKEN = 'test-job-token-with-at-least-32-characters-long';
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-12-01T12:00:00Z');
const ONE_CLICK = '/v1/mail-preferences/unsubscribe';
let seq = 0;

async function harness(opts: { stripeOff?: boolean } = {}) {
  const events = memoryServerEvents();
  const store = new MemoryLedgerStore();
  const logger = pino({ level: 'silent' });
  const outbox = new MemoryMailTransport(() => NOW);
  const mailer = createMailer({ transport: outbox, store, logger, now: () => NOW, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 3 } });
  const gateway = new FakeStripeGateway(() => NOW);
  const app = createApp({
    store,
    logger,
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    mailer,
    paymentsOpen: true,
    stripe: opts.stripeOff ? null : { webhookGateway: gateway, reconcileGateway: gateway, checkoutGateway: new FakeCheckoutGateway().withGaPrices(), planGateway: new FakePlanGateway() },
    jobToken: JOB_TOKEN,
    serverEvents: events,
    sessions: { pepper: PEPPER, idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  const request = (path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown; rawBody?: string } = {}) =>
    app.request(`http://localhost${path}`, {
      method: init.method ?? 'POST',
      headers: { 'content-type': 'application/json', ...init.headers },
      ...(init.rawBody !== undefined ? { body: init.rawBody } : init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });

  async function person(opts: { paying?: boolean } = {}) {
    const firm = await read(await request('/admin/v1/organizations', { headers: { 'x-admin-token': ADMIN_TOKEN }, body: { name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } }));
    const email = `r${seq}@studio.ps`;
    const created = await provisionUser(app, { email, displayName: 'Rana Saleh', organizationId: firm.id });
    const res = await request('/v1/sessions', { headers: SAME_ORIGIN, body: { email, password: created.password } });
    const session = { cookie: `${COOKIE}=${new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? ''}`, ...SAME_ORIGIN };
    const userId = created.user.id as string;
    if (opts.paying !== false) {
      await store.billing.saveAccount({ stripeCustomerId: `cus_${seq}`, userId, country: 'IL', currency: 'ILS', at: NOW, linkAudit: [] });
      await store.billing.saveSubscription({
        stripeCustomerId: `cus_${seq}`,
        stripeSubscriptionId: `sub_${seq}`,
        tier: 'FREELANCER',
        organizationId: null,
        status: 'active',
        currentPeriodEnd: new Date('2026-12-20T00:00:00Z'),
        cancelAtPeriodEnd: false,
        priceLookupKey: 'freelancer_list_monthly_ils',
        founderUntil: null,
        offerId: null,
        endedAt: null,
        stripeUpdatedAt: NOW,
        at: NOW,
        audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
      });
    }
    return { userId, personal: created.personalProfile.id as string, session };
  }
  return { store, outbox, request, person, events };
}

const CATEGORY = '/v1/mail-preferences/category';
const PREFS = '/v1/me/mail-prefs';

describe('mail preferences: the categories (MUT-615)', () => {
  it('starts with every category on (Product news follows marketing_email: off with no answer, MUT-2318), and the signed-in switch round-trips', async () => {
    const h = await harness();
    const p = await h.person();
    const on = { accountantNotices: { on: true }, periodNotices: { on: true }, dailyCheckin: { on: true }, pilotEnd: { on: true }, productNews: { on: false }, documentNotices: { on: true }, weeklyGuide: null };
    expect(await read(await h.request(PREFS, { method: 'GET', headers: p.session }))).toEqual(on);
    expect(await read(await h.request(PREFS, { method: 'PUT', headers: p.session, body: { category: 'periodNotices', on: false } }))).toEqual({ category: 'periodNotices', on: false });
    expect(await read(await h.request(PREFS, { method: 'GET', headers: p.session }))).toEqual({ ...on, periodNotices: { on: false } });
    expect((await h.store.users.getById(p.userId))?.mailPrefs).toEqual({ periodNotices: 'OFF' });
    await h.request(PREFS, { method: 'PUT', headers: p.session, body: { category: 'periodNotices', on: true } });
    expect((await h.store.users.getById(p.userId))?.mailPrefs).toEqual({});
  });

  it('needs a session and refuses an unknown category', async () => {
    const h = await harness();
    const p = await h.person();
    expect((await h.request(PREFS, { method: 'GET' })).status).toBe(401);
    expect((await h.request(PREFS, { method: 'PUT', headers: p.session, body: { category: 'billing', on: false } })).status).toBe(422);
  });

  it('the mail-off page turns one category off with the mail’s token, confirms it and turns it back on', async () => {
    const h = await harness();
    const p = await h.person();
    const token = mailOffToken(PEPPER, p.userId);
    expect(await read(await h.request(CATEGORY, { headers: SAME_ORIGIN, body: { token, category: 'accountantNotices', on: false } }))).toEqual({ category: 'accountantNotices', on: false });
    expect((await h.store.users.getById(p.userId))?.mailPrefs).toEqual({ accountantNotices: 'OFF' });
    expect(await read(await h.request(CATEGORY, { headers: SAME_ORIGIN, body: { token, category: 'accountantNotices', on: true } }))).toEqual({ category: 'accountantNotices', on: true });
    expect((await h.store.users.getById(p.userId))?.mailPrefs).toEqual({});
  });

  it('answers 404 for a bad token, refuses another site and leaves other categories alone', async () => {
    const h = await harness();
    const p = await h.person();
    expect((await h.request(CATEGORY, { headers: SAME_ORIGIN, body: { token: 'garbage', category: 'dailyCheckin', on: false } })).status).toBe(404);
    expect((await h.request(CATEGORY, { headers: { origin: 'https://evil.example' }, body: { token: mailOffToken(PEPPER, p.userId), category: 'dailyCheckin', on: false } })).status).toBe(403);
    await h.request(CATEGORY, { headers: SAME_ORIGIN, body: { token: mailOffToken(PEPPER, p.userId), category: 'dailyCheckin', on: false } });
    expect((await h.store.users.getById(p.userId))?.mailPrefs).toEqual({ dailyCheckin: 'OFF' });
    expect((await h.store.users.getById(p.userId))?.offerMail).toBeNull();
  });

  it('one-click unsubscribe turns the category off, with its own per-mail token', async () => {
    const h = await harness();
    const p = await h.person();
    const oneClick = (query: string) => h.request(`${ONE_CLICK}?${query}`, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, rawBody: 'List-Unsubscribe=One-Click' });
    const good = unsubscribeToken(PEPPER, 'period-notices', p.userId);
    expect((await oneClick(`mail=period-notices&token=${good}`)).status).toBe(200);
    expect((await h.store.users.getById(p.userId))?.mailPrefs).toEqual({ periodNotices: 'OFF' });
    // MUT-2051: a one-click change counts as a server event: the mail's name, nothing about the person
    expect(h.events.events.filter((e) => e.name === 'mail_one_click_unsubscribed')).toEqual([{ name: 'mail_one_click_unsubscribed', properties: { mail: 'period_notices' } }]);
    // a token for another mail, or the page's token, can't switch this one
    expect((await oneClick(`mail=daily-checkin&token=${good}`)).status).toBe(404);
    expect((await oneClick(`mail=daily-checkin&token=${mailOffToken(PEPPER, p.userId)}`)).status).toBe(404);
    expect((await h.store.users.getById(p.userId))?.mailPrefs).toEqual({ periodNotices: 'OFF' });
  });
});

describe('Product news is a category of its own (MUT-1233); MUT-2318: it is marketing_email', () => {
  const marketing = async (h: Awaited<ReturnType<typeof harness>>, userId: string) => (await h.store.consents.answersOf(userId)).find((a) => a.consentId === 'marketing_email')?.choice ?? null;

  it('round-trips signed in, turns off on the mail-off page and by one-click unsubscribe, and leaves the other categories alone', async () => {
    const h = await harness();
    const p = await h.person();
    expect(await read(await h.request(PREFS, { method: 'PUT', headers: p.session, body: { category: 'productNews', on: true } }))).toEqual({ category: 'productNews', on: true });
    expect(await read(await h.request(PREFS, { method: 'PUT', headers: p.session, body: { category: 'productNews', on: false } }))).toEqual({ category: 'productNews', on: false });
    expect((await read(await h.request(PREFS, { method: 'GET', headers: p.session }))).productNews).toEqual({ on: false });
    expect(await marketing(h, p.userId)).toBe('no');
    await h.request(PREFS, { method: 'PUT', headers: p.session, body: { category: 'productNews', on: true } });
    expect(await marketing(h, p.userId)).toBe('yes');
    // MUT-2318: mailPrefs no longer holds it.
    expect((await h.store.users.getById(p.userId))?.mailPrefs ?? {}).toEqual({});
    const page = await h.request(CATEGORY, { headers: SAME_ORIGIN, body: { token: mailOffToken(PEPPER, p.userId), category: 'productNews', on: false } });
    expect(await read(page)).toEqual({ category: 'productNews', on: false });
    await h.request(CATEGORY, { headers: SAME_ORIGIN, body: { token: mailOffToken(PEPPER, p.userId), category: 'productNews', on: true } });
    const good = unsubscribeToken(PEPPER, 'product-news', p.userId);
    const oneClick = (query: string) => h.request(`${ONE_CLICK}?${query}`, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, rawBody: 'List-Unsubscribe=One-Click' });
    expect((await oneClick(`mail=product-news&token=${good}`)).status).toBe(200);
    expect(await marketing(h, p.userId)).toBe('no');
    expect((await h.store.users.getById(p.userId))?.mailPrefs ?? {}).toEqual({});
    // a token for another mail can't switch it
    expect((await oneClick(`mail=product-news&token=${unsubscribeToken(PEPPER, 'daily-checkin', p.userId)}`)).status).toBe(404);
  });

  it('the headers name the mail and the opt-out page link is the one the mail carries', () => {
    const headers = unsubscribeHeaders('https://app.example.test', 'product-news', PEPPER, '11111111-1111-4111-8111-111111111111');
    expect(headers['List-Unsubscribe']).toMatch(/mail=product-news&token=/);
  });
});

describe('the category helpers', () => {
  it('maps every category to its mail, and sends unless the category is off', async () => {
    const { MAIL_OF, CATEGORY_OF, mailWanted } = await import('../email/unsubscribe.js');
    for (const [category, mail] of Object.entries(MAIL_OF)) expect(CATEGORY_OF[mail as keyof typeof CATEGORY_OF]).toBe(category);
    expect(mailWanted({}, 'dailyCheckin')).toBe(true);
    expect(mailWanted({ dailyCheckin: 'OFF' }, 'dailyCheckin')).toBe(false);
    expect(mailWanted({ dailyCheckin: 'OFF' }, 'periodNotices')).toBe(true);
  });
});

describe('the headers and the footer of a categorised mail', () => {
  it('carry the RFC 8058 pair with the category’s own signed URL', () => {
    const headers = unsubscribeHeaders('https://app.example.test', 'accountant-notices', PEPPER, '11111111-1111-4111-8111-111111111111');
    expect(headers['List-Unsubscribe']).toMatch(/^<https:\/\/app\.example\.test\/v1\/mail-preferences\/unsubscribe\?mail=accountant-notices&token=[\w.-]+>$/);
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });

  it('says the deck’s line in every language and links the mail-off page', () => {
    const href = 'https://app.example.test/mail-off?mail=period-notices#t';
    expect(categoryOptOut('ar', href)).toMatchObject({ label: 'لا أريد هذه الرسائل', href });
    expect(categoryOptOut('en', href).label).toBe('Stop these emails');
    expect(categoryOptOut('he', href).href).toBe(href);
  });
});
