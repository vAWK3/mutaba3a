import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { MARKETING_EMAIL_ID } from '../consent/marketing-email.js';
import { CURRENT_TERMS } from '../legal.js';
import { mailOffToken } from '../email/mail-off-token.js';
import { unsubscribeToken } from '../email/unsubscribe.js';
import { ADMIN, get, harness, json, PASSWORD, passwordSignIn, person, read, SAME_ORIGIN, withSession, type Harness } from './helpers/operator-harness.js';
import { setupTokenOf } from './helpers/provision.js';

/**
 * MUT-2318 (epic MUT-2316, ADR-724): terms and marketing email at sign-up. The sign-up screen's two boxes ride
 * POST /v1/signups as `consent`, are kept on the SIGNUP link, and the redeem records the terms (no second box) and
 * marketing_email with its history. Product news and the come-back offer read the one consent; its switch, the
 * mail-off page and a mail client's one-click write it; a pilot grant turns it on unless the person said no.
 */
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
let seq = 0;
const address = () => `consent${++seq}@studio.example`;
const consent = (marketingEmail: boolean, termsVersion = CURRENT_TERMS.version) => ({ termsVersion, marketingEmail });

function setup() {
  const events = memoryServerEvents();
  return { h: harness({ openSignup: true, serverEvents: events }), events };
}

const ask = (h: Harness, email: string, extra: Record<string, unknown> = {}) => h.app.request('/v1/signups', json({ email, locale: 'ar', turnstileToken: 'ok', ...extra }, SAME_ORIGIN));

function tokenFor(h: Harness, email: string) {
  const link = h.outbox.list({ to: email }).at(-1)?.text.match(/http:\/\/localhost\/setup#[A-Za-z0-9_-]{43}/)?.[0];
  return setupTokenOf(link!);
}

const check = (h: Harness, token: string) => h.app.request('/v1/account-setup/check', json({ token }, SAME_ORIGIN));
const redeem = (h: Harness, token: string, extra: Record<string, unknown> = {}) =>
  h.app.request('/v1/account-setup', json({ token, password: PASSWORD, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...extra }, SAME_ORIGIN));

async function signUp(h: Harness, extra: Record<string, unknown>, redeemExtra: Record<string, unknown> = {}) {
  const email = address();
  expect((await ask(h, email, extra)).status).toBe(202);
  const res = await redeem(h, tokenFor(h, email), redeemExtra);
  expect(res.status).toBe(200);
  return (await h.store.users.findByEmail(email))!;
}

const marketing = async (h: Harness, userId: string) => (await h.store.consents.answersOf(userId)).find((a) => a.consentId === MARKETING_EMAIL_ID) ?? null;
const history = (h: Harness, userId: string) => h.store.consents.historyOf(userId, MARKETING_EMAIL_ID);
const changed = (events: ReturnType<typeof memoryServerEvents>) => events.events.filter((e) => e.name === 'marketing_email_consent_changed').map((e) => e.properties);

describe('MUT-2318 sign-up records terms and marketing email', () => {
  it('AC3-AC5: a ticked sign-up needs no second terms box; terms and marketing IN are recorded with a history row and an event', async () => {
    const { h, events } = setup();
    const email = address();
    expect((await ask(h, email, { consent: consent(true) })).status).toBe(202);
    const token = tokenFor(h, email);
    expect(await read(await check(h, token))).toMatchObject({ state: 'valid', termsVersion: CURRENT_TERMS.version, termsAccepted: true });
    expect((await redeem(h, token)).status).toBe(200);
    const user = (await h.store.users.findByEmail(email))!;
    expect((await h.store.users.latestTermsAcceptance(user.id))?.version).toBe(CURRENT_TERMS.version);
    expect(await marketing(h, user.id)).toMatchObject({ choice: 'yes', source: 'signup', surface: 'portal', version: 1 });
    expect(await history(h, user.id)).toMatchObject([{ choice: 'yes', source: 'signup', surface: 'portal' }]);
    expect(changed(events)).toEqual([{ choice: 'in', source: 'signup', surface: 'portal' }]);
  });

  it('AC4: unticked records OUT (never pre-ticked); the person gets no product news', async () => {
    const { h, events } = setup();
    const user = await signUp(h, { consent: consent(false) });
    expect(await marketing(h, user.id)).toMatchObject({ choice: 'no', source: 'signup' });
    expect(changed(events)).toEqual([{ choice: 'out', source: 'signup', surface: 'portal' }]);
    const token = await passwordSignIn(h, user.email, PASSWORD);
    expect((await read(await get(h, '/v1/me/mail-prefs', token))).productNews).toEqual({ on: false });
  });

  it('absent consent: the older screens: terms on the setup page as before, no marketing answer (off)', async () => {
    const { h, events } = setup();
    const email = address();
    await ask(h, email);
    const token = tokenFor(h, email);
    expect((await read(await check(h, token))).termsAccepted).toBe(false);
    expect((await redeem(h, token)).status).toBe(409);
    expect((await redeem(h, token, { acceptedTermsVersion: CURRENT_TERMS.version })).status).toBe(200);
    const user = (await h.store.users.findByEmail(email))!;
    expect(await marketing(h, user.id)).toBeNull();
    expect(changed(events)).toEqual([]);
  });

  it('MUT-2377 AC4: a sign-up link keeps the sign-up screen’s answer; the setup page’s field is ignored', async () => {
    const { h, events } = setup();
    const email = address();
    await ask(h, email, { consent: consent(false) });
    expect((await redeem(h, tokenFor(h, email), { marketingEmail: true })).status).toBe(200);
    const user = (await h.store.users.findByEmail(email))!;
    expect(await marketing(h, user.id)).toMatchObject({ choice: 'no', source: 'signup' });
    expect(changed(events)).toHaveLength(1);
  });

  it('AC3: a stale terms version is 409 TERMS_VERSION_STALE at the ask, and nothing is mailed', async () => {
    const { h } = setup();
    const email = address();
    const res = await ask(h, email, { consent: consent(true, '2020-01-01') });
    expect(res.status).toBe(409);
    expect(await read(res)).toMatchObject({ error: { code: 'TERMS_VERSION_STALE', details: { current: CURRENT_TERMS.version } } });
    expect(h.outbox.list({ to: email })).toHaveLength(0);
  });

  it('a malformed consent block is 422 (strict: no other keys)', async () => {
    const { h } = setup();
    expect((await ask(h, address(), { consent: { termsVersion: CURRENT_TERMS.version } })).status).toBe(422);
    expect((await ask(h, address(), { consent: { ...consent(true), push: true } })).status).toBe(422);
  });

  it('a redeem that still sends acceptedTermsVersion must send the current one', async () => {
    const { h } = setup();
    const email = address();
    await ask(h, email, { consent: consent(true) });
    const token = tokenFor(h, email);
    expect((await redeem(h, token, { acceptedTermsVersion: '2020-01-01' })).status).toBe(409);
    expect((await redeem(h, token, { acceptedTermsVersion: CURRENT_TERMS.version })).status).toBe(200);
  });

  it('an existing account ignores the consent: same 202, its answers do not change', async () => {
    const { h, events } = setup();
    const p = await person(h);
    expect((await ask(h, p.email, { consent: consent(true) })).status).toBe(202);
    expect(await marketing(h, p.id)).toBeNull();
    expect(changed(events)).toEqual([]);
  });

  it('AC9: the doors publish emailFirstSignIn (off unless set)', async () => {
    const { h } = setup();
    expect((await read(await h.app.request('/v1/self-service'))).emailFirstSignIn).toBe(false);
  });

  it('device sign-in codes take a consent block; a stale version is 409', async () => {
    const { h } = setup();
    const ok = await h.app.request('/v1/device-sign-in-codes', json({ email: address(), consent: consent(false) }));
    expect(ok.status).toBe(202);
    const stale = await h.app.request('/v1/device-sign-in-codes', json({ email: address(), consent: consent(false, '2020-01-01') }));
    expect(stale.status).toBe(409);
  });
});

describe('MUT-2318 one switch: Product news and offers are marketing_email', () => {
  async function signedIn(h: Harness, on: boolean) {
    const user = await signUp(h, { consent: consent(on) });
    return { user, token: await passwordSignIn(h, user.email, PASSWORD) };
  }
  const put = (h: Harness, token: string, body: unknown, headers: Record<string, string> = {}) =>
    h.app.request('/v1/me/mail-prefs', { method: 'PUT', headers: { ...withSession(token), 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

  it('AC8: the Product news switch writes marketing_email (source settings) and reads it back; a repeat is not a change', async () => {
    const { h, events } = setup();
    const { user, token } = await signedIn(h, true);
    expect((await read(await put(h, token, { category: 'productNews', on: false }))).on).toBe(false);
    expect((await read(await get(h, '/v1/me/mail-prefs', token))).productNews).toEqual({ on: false });
    expect((await put(h, token, { category: 'productNews', on: false })).status).toBe(200);
    expect((await put(h, token, { category: 'productNews', on: true }, { 'x-app-platform': 'ios' })).status).toBe(200);
    expect((await history(h, user.id)).map((e) => [e.choice, e.source, e.surface])).toEqual([
      ['yes', 'signup', 'portal'],
      ['no', 'settings', 'portal'],
      ['yes', 'settings', 'ios'],
    ]);
    expect(changed(events).slice(1)).toEqual([
      { choice: 'out', source: 'settings', surface: 'portal' },
      { choice: 'in', source: 'settings', surface: 'ios' },
    ]);
  });

  it('AC8: the other categories still live in mailPrefs and never touch the consent', async () => {
    const { h } = setup();
    const { user, token } = await signedIn(h, true);
    expect((await read(await put(h, token, { category: 'dailyCheckin', on: false }))).on).toBe(false);
    expect(await history(h, user.id)).toHaveLength(1);
    expect((await read(await get(h, '/v1/me/mail-prefs', token))).productNews).toEqual({ on: true });
  });

  it('AC8: the mail-off page for product news and offers, and the one-click unsubscribe, write OUT (source unsubscribe, surface email)', async () => {
    const { h, events } = setup();
    const a = (await signedIn(h, true)).user;
    const page = await h.app.request('/v1/mail-preferences/category', json({ token: mailOffToken(PEPPER, a.id), category: 'productNews', on: false }, SAME_ORIGIN));
    expect(await read(page)).toEqual({ category: 'productNews', on: false });
    const b = (await signedIn(h, true)).user;
    expect(await read(await h.app.request('/v1/mail-preferences/offers', json({ token: mailOffToken(PEPPER, b.id), on: false }, SAME_ORIGIN)))).toEqual({ on: false });
    const c = (await signedIn(h, true)).user;
    const oneClick = await h.app.request(`/v1/mail-preferences/unsubscribe?mail=offers&token=${unsubscribeToken(PEPPER, 'offers', c.id)}`, { method: 'POST' });
    expect(oneClick.status).toBe(200);
    for (const who of [a, b, c]) expect(await marketing(h, who.id)).toMatchObject({ choice: 'no', source: 'unsubscribe', surface: 'email' });
    expect(changed(events).filter((e) => e.source === 'unsubscribe')).toHaveLength(3);
  });
});

describe('MUT-2318 pilot grants', () => {
  const grant = (h: Harness, userId: string) => h.app.request('/admin/v1/billing/grants', json({ userId, tier: 'BUSINESS', reason: 'pilot', cohort: 'dec-2026' }, ADMIN));

  it('AC7: a pilot grant turns marketing email on (pilot_offline, surface operator)', async () => {
    const { h, events } = setup();
    const p = await person(h);
    expect((await grant(h, p.id)).status).toBe(201);
    expect(await marketing(h, p.id)).toMatchObject({ choice: 'yes', source: 'pilot_offline', surface: 'operator' });
    expect(changed(events)).toEqual([{ choice: 'in', source: 'pilot_offline', surface: 'operator' }]);
  });

  it('AC7: an OUT the person gave themselves is never overridden by a pilot grant', async () => {
    const { h } = setup();
    const user = await signUp(h, { consent: consent(false) });
    expect((await grant(h, user.id)).status).toBe(201);
    expect(await marketing(h, user.id)).toMatchObject({ choice: 'no', source: 'signup' });
  });

  it('a grant that is not a pilot changes nothing', async () => {
    const { h } = setup();
    const p = await person(h);
    expect((await h.app.request('/admin/v1/billing/grants', json({ userId: p.id, tier: 'BUSINESS', reason: 'gift' }, ADMIN))).status).toBe(201);
    expect(await marketing(h, p.id)).toBeNull();
  });
});

describe('MUT-2318 the engine never asks marketing_email', () => {
  it('GET /v1/me/consents leaves it out, and PUT on it is 404', async () => {
    const { h } = setup();
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    const list = await read(await get(h, '/v1/me/consents', token));
    expect(JSON.stringify(list)).not.toContain(MARKETING_EMAIL_ID);
    const res = await h.app.request(`/v1/me/consents/${MARKETING_EMAIL_ID}`, { method: 'PUT', headers: { ...withSession(token), 'content-type': 'application/json' }, body: JSON.stringify({ version: 1, choice: 'yes', source: 'settings', surface: 'portal' }) });
    expect(res.status).toBe(404);
  });
});
