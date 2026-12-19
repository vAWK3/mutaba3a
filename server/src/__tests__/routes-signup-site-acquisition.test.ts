import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { CURRENT_TERMS } from '../legal.js';
import { ADMIN, get, harness, json, operator, PASSWORD, person, passwordSignIn, read, SAME_ORIGIN, type Harness } from './helpers/operator-harness.js';
import { setupTokenOf } from './helpers/provision.js';

/**
 * MUT-2266 (epic MUT-2248, ADR-703): the site page that brought a sign-up rides POST /v1/signups as `acquisition`,
 * is kept on the SIGNUP link (validated enums only), lands on the account at the redeem, and `site_signup_attributed`
 * is sent exactly once, then. MUT-2268: the operator's (and the admin token's) weekly counts, aggregates only.
 */
let seq = 0;
const address = () => `lead${++seq}@studio.example`;
const TOOL_AI = { from: 'tool', tool: 'vat', lang: 'ar', ref_kind: 'ai', ai_source: 'chatgpt', utm_campaign: 'mutaba3a-site-tool' };

function setup() {
  const events = memoryServerEvents();
  return { h: harness({ openSignup: true, serverEvents: events }), events };
}

const ask = (h: Harness, email: string, extra: Record<string, unknown> = {}) => h.app.request('/v1/signups', json({ email, locale: 'ar', turnstileToken: 'ok', ...extra }, SAME_ORIGIN));

function tokenFor(h: Harness, email: string) {
  const link = h.outbox.list({ to: email }).at(-1)?.text.match(/http:\/\/localhost\/setup#[A-Za-z0-9_-]{43}/)?.[0];
  return setupTokenOf(link!);
}

const redeem = (h: Harness, token: string) =>
  h.app.request('/v1/account-setup', json({ token, password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, SAME_ORIGIN));

async function signUp(h: Harness, extra: Record<string, unknown> = {}) {
  const email = address();
  expect((await ask(h, email, extra)).status).toBe(202);
  expect((await redeem(h, tokenFor(h, email))).status).toBe(200);
  const user = (await h.store.users.findByEmail(email))!;
  return { email, user };
}

const attributed = (events: ReturnType<typeof memoryServerEvents>) => events.events.filter((e) => e.name === 'site_signup_attributed');

describe('MUT-2266 sign-up remembers the site page that brought it', () => {
  it('AC2-AC4: the validated acquisition lands on the account and the event is sent once, with the enums only', async () => {
    const { h, events } = setup();
    const { user } = await signUp(h, { acquisition: TOOL_AI });
    expect(await h.store.users.siteAcquisitionOf(user.id)).toEqual(TOOL_AI);
    expect(attributed(events)).toEqual([{ name: 'site_signup_attributed', properties: { ...TOOL_AI, utm_campaign: 'mutaba3a_site_tool' } }]);
  });

  it('AC6: unknown values are dropped and never stored; a bad page, language or source drops the whole acquisition', async () => {
    const { h, events } = setup();
    const partly = await signUp(h, { acquisition: { from: 'blog', tool: 'vat', lang: 'he', ref_kind: 'search', ai_source: 'chatgpt', utm_campaign: 'john-doe', url: 'https://x.example/?email=a@b.c' } });
    expect(await h.store.users.siteAcquisitionOf(partly.user.id)).toEqual({ from: 'blog', lang: 'he', ref_kind: 'search' });
    for (const acquisition of [{ ...TOOL_AI, from: 'https://evil.example' }, { ...TOOL_AI, lang: 'fr' }, { ...TOOL_AI, ref_kind: 'newsletter' }, {}]) {
      const { user } = await signUp(h, { acquisition });
      expect(await h.store.users.siteAcquisitionOf(user.id)).toBeNull();
    }
    expect(attributed(events)).toHaveLength(1);
  });

  it('a sign-up with no acquisition sends no event and stores nothing', async () => {
    const { h, events } = setup();
    const { user } = await signUp(h);
    expect(await h.store.users.siteAcquisitionOf(user.id)).toBeNull();
    expect(attributed(events)).toHaveLength(0);
  });

  it('a long value is refused by the schema (422) rather than stored', async () => {
    const { h } = setup();
    expect((await ask(h, address(), { acquisition: { ...TOOL_AI, from: 'x'.repeat(65) } })).status).toBe(422);
  });

  it('exactly once per account: a second redeem of the same link sends nothing more', async () => {
    const { h, events } = setup();
    const email = address();
    await ask(h, email, { acquisition: TOOL_AI });
    const token = tokenFor(h, email);
    expect((await redeem(h, token)).status).toBe(200);
    expect((await redeem(h, token)).status).not.toBe(200);
    expect(attributed(events)).toHaveLength(1);
  });

  it('the newest ask wins: a second link asked without the parameters carries none', async () => {
    const { h, events } = setup();
    const email = address();
    await ask(h, email, { acquisition: TOOL_AI });
    await ask(h, email);
    expect((await redeem(h, tokenFor(h, email))).status).toBe(200);
    expect(attributed(events)).toHaveLength(0);
  });

  it('AC3: the operator sees it on the account view; the person never does', async () => {
    const { h } = setup();
    const op = await operator(h);
    const { user } = await signUp(h, { acquisition: TOOL_AI });
    const view = await read(await get(h, `/v1/operator/accounts/${user.id}`, op.token));
    expect(view.account.acquisition).toEqual(TOOL_AI);
    const me = await read(await get(h, '/v1/me', await passwordSignIn(h, user.email, PASSWORD)));
    expect(JSON.stringify(me)).not.toContain('acquisition');
  });
});

describe('MUT-2268 the leads summary', () => {
  it('AC1: counts by page, tool, language, source and assistant, with first documents and paying; no ids, names or addresses', async () => {
    const { h } = setup();
    const op = await operator(h);
    await signUp(h, { acquisition: TOOL_AI });
    await signUp(h, { acquisition: TOOL_AI });
    await signUp(h, { acquisition: { from: 'help', lang: 'he', ref_kind: 'search' } });
    await signUp(h);
    const res = await get(h, '/v1/operator/acquisition/summary?since=2026-10-20', op.token);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ since: '2026-10-20', signups: 3, documented: 0, paying: 0 });
    expect(body.pages[0]).toEqual({ value: 'tool vat ar', signups: 2, documented: 0, paying: 0 });
    expect(body.by.ai_source).toEqual([{ value: 'chatgpt', signups: 2, documented: 0, paying: 0 }]);
    expect(body.by.lang.map((b: { value: string }) => b.value)).toEqual(['ar', 'he']);
    expect(body.line).toBe('Site sign-ups this week: 3 (top: tool vat ar 2, chatgpt 2; first document 0, paying 0)');
    expect(JSON.stringify(body)).not.toMatch(/@|[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it('only accounts created on or after `since` count', async () => {
    const { h } = setup();
    const op = await operator(h);
    await signUp(h, { acquisition: TOOL_AI });
    expect((await read(await get(h, '/v1/operator/acquisition/summary?since=2026-10-28', op.token))).signups).toBe(0);
  });

  it('a non-operator gets 404, a bad date 422', async () => {
    const { h } = setup();
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await get(h, '/v1/operator/acquisition/summary', token)).status).toBe(404);
    const op = await operator(h);
    expect((await get(h, '/v1/operator/acquisition/summary?since=yesterday', op.token)).status).toBe(422);
  });

  it('the weekly pulse reads the same counts with the admin token (npm run leads:week)', async () => {
    const { h } = setup();
    await signUp(h, { acquisition: TOOL_AI });
    const res = await h.app.request('/admin/v1/acquisition/summary?since=2026-10-20', { headers: ADMIN });
    expect(res.status).toBe(200);
    expect((await read(res)).line).toBe('Site sign-ups this week: 1 (top: tool vat ar 1, chatgpt 1; first document 0, paying 0)');
    expect((await h.app.request('/admin/v1/acquisition/summary')).status).toBe(401);
  });
});
