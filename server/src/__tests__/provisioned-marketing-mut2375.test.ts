import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { createMailer } from '../email/mailer.js';
import { mailOffToken } from '../email/mail-off-token.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { CURRENT_TERMS } from '../legal.js';
import { MARKETING_EMAIL_ID, marketingEmailRow, marketingMailAllowedFor, type MarketingEmailSource } from '../consent/marketing-email.js';
import { runProductNewsSend } from '../product-news/run.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ADMIN, accountantHarness, idem, json, person, read, SAME_ORIGIN, type AccountantHarness, type Person } from './helpers/accountants.js';
import { delegatedHarness, malafatFirm } from './helpers/delegated.js';
import { consent, exchange, fakeMalafat, NEW_ACCOUNT, roundTrip, type MalafatPerson } from './helpers/malafat-sign-in.js';
import { person as agentPerson } from './helpers/oauth-agent.js';

/**
 * MUT-2375 (epic MUT-2316, ADR-728): whoever opens an account for someone else (an accountant, the operator, Malafat)
 * may record that person's yes to marketing email. The record says who recorded it; the person's own answer always wins;
 * nothing is mailed before the account is claimed.
 */
const PATH = '/v1/accountant/customers';
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const PASSWORD = 'correct-horse-battery-staple';

function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const events = memoryServerEvents();
  return { h: accountantHarness({ accountantProvisioning: true, serverEvents: events, ...over }), events };
}
type Events = ReturnType<typeof memoryServerEvents>;
const changed = (events: Events) => events.events.filter((e) => e.name === 'marketing_email_consent_changed').map((e) => e.properties);

async function approved(h: AccountantHarness): Promise<Person> {
  const accountant = await person(h, { sharing: false });
  await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
  return accountant;
}
const body = (over: Record<string, unknown> = {}) => ({ email: `c${randomUUID().slice(0, 8)}@cafe-nour.ps`, displayName: 'Samer Haddad', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar', ...over });
const create = (h: AccountantHarness, who: Person, payload: object, headers: Record<string, string> = {}) => h.app.request(PATH, json(payload, { ...who.auth, ...idem(), ...headers }));
const setChoice = (h: AccountantHarness, who: Person, userId: string, on: unknown, headers: Record<string, string> = {}) => h.app.request(`${PATH}/${userId}/marketing-email`, json({ on }, { ...who.auth, ...headers }, 'PUT'));
const answerOf = async (store: LedgerStore, userId: string) => (await store.consents.answersOf(userId)).find((a) => a.consentId === MARKETING_EMAIL_ID) ?? null;
const historyOf = (store: LedgerStore, userId: string) => store.consents.historyOf(userId, MARKETING_EMAIL_ID);
const rowOf = async (h: AccountantHarness, who: Person, userId: string) => (await read(await h.app.request(PATH, { headers: who.auth }))).items.find((i: { userId: string }) => i.userId === userId);
const answers = (h: AccountantHarness, userId: string, source: MarketingEmailSource, on: boolean) => h.store.consents.recordWithHistory({ userId, ...marketingEmailRow({ on, source, surface: 'portal', at: h.now() }) });

async function customer(h: AccountantHarness, who: Person, over: Record<string, unknown> = {}) {
  const res = await create(h, who, body(over));
  expect(res.status).toBe(201);
  const out = await read(res);
  return { userId: out.customer.userId as string, email: out.customer.email as string, claimCode: out.claimCode as string };
}

const tokenOf = (h: AccountantHarness, email: string) => /setup#([A-Za-z0-9_-]{43})/.exec(h.transport.list({ to: email }).filter((m) => m.template === 'customer-setup').at(-1)!.text)![1]!;
async function claim(h: AccountantHarness, c: { email: string; claimCode: string }) {
  const res = await h.app.request('/v1/account-setup', json({ token: tokenOf(h, c.email), password: PASSWORD, claimCode: c.claimCode, acceptedTermsVersion: CURRENT_TERMS.version }, SAME_ORIGIN));
  expect(res.status).toBe(200);
}

describe('MUT-2375 the accountant adds a client', () => {
  it('AC1: true records a yes by_accountant with the accountant’s id, with the account, and one event', async () => {
    const { h, events } = setup();
    const accountant = await approved(h);
    const res = await create(h, accountant, body({ marketingEmail: true }), { 'x-app-platform': 'ios' });
    const { customer: c } = await read(res);
    expect(await answerOf(h.store, c.userId)).toMatchObject({ choice: 'yes', source: 'by_accountant', surface: 'ios', version: 1 });
    expect(await historyOf(h.store, c.userId)).toEqual([{ userId: c.userId, consentId: MARKETING_EMAIL_ID, version: 1, choice: 'yes', source: 'by_accountant', surface: 'ios', at: h.now(), recordedByUserId: accountant.userId }]);
    expect(changed(events)).toEqual([{ choice: 'in', source: 'by_accountant', surface: 'ios' }]);
  });

  it.each([['false', { marketingEmail: false }], ['absent', {}]])('AC1: %s records nothing', async (_name, over) => {
    const { h, events } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant, over);
    expect(await answerOf(h.store, c.userId)).toBeNull();
    expect(await historyOf(h.store, c.userId)).toEqual([]);
    expect(changed(events)).toEqual([]);
  });

  it('a replay of the same key records and sends it once', async () => {
    const { h, events } = setup();
    const accountant = await approved(h);
    const key = idem();
    const payload = body({ marketingEmail: true });
    const { customer: c } = await read(await create(h, accountant, payload, key));
    expect((await create(h, accountant, payload, key)).headers.get('Idempotent-Replayed')).toBe('true');
    expect(await historyOf(h.store, c.userId)).toHaveLength(1);
    expect(changed(events)).toHaveLength(1);
  });

  it('AC2: an address that has an account: the answer is the same with or without the field, and nothing changes', async () => {
    const { h, events } = setup();
    const accountant = await approved(h);
    const existing = await person(h);
    await answers(h, existing.userId, 'settings', false);
    const withIt = await read(await create(h, accountant, body({ email: existing.email, marketingEmail: true })));
    const without = await read(await create(h, accountant, body({ email: existing.email })));
    expect(withIt).toEqual({ status: 'exists' });
    expect(withIt).toEqual(without);
    expect(await answerOf(h.store, existing.userId)).toMatchObject({ choice: 'no', source: 'settings' });
    expect(changed(events)).toEqual([]);
  });

  it('AC2: the same with connection requests on (requested)', async () => {
    const { h, events } = setup({ accountantRequests: true });
    const accountant = await approved(h);
    const existing = await person(h);
    expect(await read(await create(h, accountant, body({ email: existing.email, marketingEmail: true })))).toEqual({ status: 'requested' });
    expect(await answerOf(h.store, existing.userId)).toBeNull();
    expect(changed(events)).toEqual([]);
  });
});

describe('MUT-2375 the accountant changes it while the account is unclaimed', () => {
  it('MUT-2334: a lapsed accountant can still turn it off: a consent is never a paid feature', async () => {
    const { h } = setup({ billingGate: true });
    const accountant = await approved(h);
    const c = await customer(h, accountant, { marketingEmail: true });
    // A trial long over: every paid write of theirs is refused.
    await h.store.billing.setTrialStart(accountant.userId, new Date(h.now().getTime() - 47 * 24 * 60 * 60 * 1000));
    expect((await setChoice(h, accountant, c.userId, false)).status).toBe(200);
    expect(await answerOf(h.store, c.userId)).toMatchObject({ choice: 'no', source: 'by_accountant' });
  });

  it('AC3, AC5: on, off and on again; the row shows it (false when none); a repeat is not a change', async () => {
    const { h, events } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant);
    expect((await rowOf(h, accountant, c.userId)).marketingEmail).toBe(false);
    for (const on of [true, true, false]) {
      const res = await setChoice(h, accountant, c.userId, on);
      expect(res.status).toBe(200);
      expect(await read(res)).toEqual({ marketingEmail: on });
      expect((await rowOf(h, accountant, c.userId)).marketingEmail).toBe(on);
    }
    expect((await historyOf(h.store, c.userId)).map((e) => [e.choice, e.source, e.recordedByUserId])).toEqual([['yes', 'by_accountant', accountant.userId], ['no', 'by_accountant', accountant.userId]]);
    expect(changed(events)).toEqual([{ choice: 'in', source: 'by_accountant', surface: 'portal' }, { choice: 'out', source: 'by_accountant', surface: 'portal' }]);
  });

  it('AC3: after the claim it is 403 CUSTOMER_CLAIMED, nothing changes and the row says null', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant, { marketingEmail: true });
    await claim(h, c);
    const res = await setChoice(h, accountant, c.userId, false);
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('CUSTOMER_CLAIMED');
    expect(await answerOf(h.store, c.userId)).toMatchObject({ choice: 'yes', source: 'by_accountant' });
    expect((await rowOf(h, accountant, c.userId)).marketingEmail).toBeNull();
  });

  it('AC3: another accountant, a stranger’s account and a withdrawn approval get the sibling routes’ refusals', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const other = await approved(h);
    const c = await customer(h, accountant, { marketingEmail: true });
    const reissue = (who: Person) => h.app.request(`${PATH}/${c.userId}/link`, json({}, { ...who.auth, ...idem() }));
    const [mine, sibling] = [await setChoice(h, other, c.userId, false), await reissue(other)];
    expect([mine.status, (await read(mine)).error.code]).toEqual([sibling.status, (await read(sibling)).error.code]);
    expect(mine.status).toBe(404);
    expect((await setChoice(h, accountant, other.userId, true)).status).toBe(404);
    await h.store.provision.setApproval({ userId: accountant.userId, enabled: false, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
    expect((await setChoice(h, accountant, c.userId, false)).status).toBe(403);
    expect(await answerOf(h.store, c.userId)).toMatchObject({ choice: 'yes' });
  });

  it('is 404 while ACCOUNTANT_PROVISIONING is off, and 422 without a boolean', async () => {
    const off = setup({ accountantProvisioning: false }).h;
    expect((await setChoice(off, await approved(off), randomUUID(), true)).status).toBe(404);
    const { h } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant);
    expect((await setChoice(h, accountant, c.userId, 'yes')).status).toBe(422);
  });

  it.each(['signup', 'setup_page', 'settings', 'unsubscribe', 'existing_account'] as const)('AC4, AC5: an answer from %s is never changed: 200 null, no history, no event', async (source) => {
    const { h, events } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant, { marketingEmail: true });
    await answers(h, c.userId, source, false);
    const before = await historyOf(h.store, c.userId);
    const sent = changed(events).length;
    expect(await read(await setChoice(h, accountant, c.userId, true))).toEqual({ marketingEmail: null });
    expect(await answerOf(h.store, c.userId)).toMatchObject({ choice: 'no', source });
    expect(await historyOf(h.store, c.userId)).toEqual(before);
    expect(changed(events)).toHaveLength(sent);
    expect((await rowOf(h, accountant, c.userId)).marketingEmail).toBeNull();
  });

  it('AC11: a new link, a new code and a changed email keep the choice', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant, { marketingEmail: true });
    expect((await h.app.request(`${PATH}/${c.userId}/link`, json({}, { ...accountant.auth, ...idem() }))).status).toBe(200);
    expect((await rowOf(h, accountant, c.userId)).marketingEmail).toBe(true);
    expect((await h.app.request(`${PATH}/${c.userId}/email`, json({ email: `new-${c.email}` }, { ...accountant.auth, ...idem() }, 'PUT'))).status).toBe(200);
    expect((await rowOf(h, accountant, c.userId)).marketingEmail).toBe(true);
    expect(await historyOf(h.store, c.userId)).toHaveLength(1);
  });

  it('AC12: once claimed, the person turns it off in Settings or by the mail’s link, and theirs is what is recorded', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const [a, b, same] = [await customer(h, accountant, { marketingEmail: true }), await customer(h, accountant, { marketingEmail: true }), await customer(h, accountant, { marketingEmail: true })];
    for (const c of [a, b, same]) await claim(h, c);
    const signIn = async (email: string) => ({ authorization: `Bearer ${(await read(await h.app.request('/v1/device-sessions', json({ email, password: PASSWORD })))).token as string}` });
    const prefs = (headers: Record<string, string>, on: boolean) => h.app.request('/v1/me/mail-prefs', json({ category: 'productNews', on }, headers, 'PUT'));
    expect((await prefs(await signIn(a.email), false)).status).toBe(200);
    expect(await answerOf(h.store, a.userId)).toMatchObject({ choice: 'no', source: 'settings' });
    expect((await h.app.request('/v1/mail-preferences/category', json({ token: mailOffToken(PEPPER, b.userId), category: 'productNews', on: false }, SAME_ORIGIN))).status).toBe(200);
    expect(await answerOf(h.store, b.userId)).toMatchObject({ choice: 'no', source: 'unsubscribe' });
    // The same choice, said by the person: a record of its own.
    expect((await prefs(await signIn(same.email), true)).status).toBe(200);
    expect((await historyOf(h.store, same.userId)).map((e) => [e.choice, e.source])).toEqual([['yes', 'by_accountant'], ['yes', 'settings']]);
    expect((await historyOf(h.store, same.userId))[1]).not.toHaveProperty('recordedByUserId');
  });
});

describe('MUT-2377 the client answers for themselves on the setup page', () => {
  const post = (h: AccountantHarness, path: string, payload: object) => h.app.request(`/v1/account-setup${path}`, json(payload, SAME_ORIGIN));
  const code = async (h: AccountantHarness, c: { email: string; claimCode: string }) => read(await post(h, '/claim-code', { token: tokenOf(h, c.email), claimCode: c.claimCode }));
  const redeem = (h: AccountantHarness, c: { email: string; claimCode: string }, over: Record<string, unknown> = {}) => post(h, '', { token: tokenOf(h, c.email), password: PASSWORD, claimCode: c.claimCode, acceptedTermsVersion: CURRENT_TERMS.version, ...over });

  it('AC1: the right code gives the choice on record: true, false, or null when there is none', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const [yes, no, none] = [await customer(h, accountant, { marketingEmail: true }), await customer(h, accountant), await customer(h, accountant)];
    await setChoice(h, accountant, no.userId, false);
    expect(await code(h, yes)).toEqual({ ok: true, marketingEmail: true });
    expect(await code(h, no)).toEqual({ ok: true, marketingEmail: false });
    expect(await code(h, none)).toEqual({ ok: true, marketingEmail: null });
  });

  it('AC5: the check never says it, nor does a wrong code, a locked code or a used link', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const [locked, used] = [await customer(h, accountant, { marketingEmail: true }), await customer(h, accountant, { marketingEmail: true })];
    const check = async (token: string) => read(await post(h, '/check', { token }));
    expect(await check(tokenOf(h, locked.email))).not.toHaveProperty('marketingEmail');
    const wrong = locked.claimCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect(JSON.stringify(await code(h, { ...locked, claimCode: wrong }))).not.toContain('marketing');
    expect(await check(tokenOf(h, locked.email))).toMatchObject({ claim: { codeLocked: true } });
    expect(JSON.stringify(await code(h, locked))).not.toContain('marketing');
    expect((await redeem(h, used)).status).toBe(200);
    expect(await check(tokenOf(h, used.email))).toEqual({ state: 'used', purpose: 'SETUP', provisioned: true });
    expect(JSON.stringify(await code(h, used))).not.toContain('marketing');
  });

  it.each([[true, true], [true, false], [false, true], [false, false]])('AC2, AC6, AC7: the accountant recorded %s, the client answers %s: theirs is recorded, and it counts for sending', async (by, own) => {
    const { h, events } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant);
    await setChoice(h, accountant, c.userId, by);
    expect((await redeem(h, c, { marketingEmail: own })).status).toBe(200);
    expect((await historyOf(h.store, c.userId)).at(-1)).toEqual({ userId: c.userId, consentId: MARKETING_EMAIL_ID, version: 1, choice: own ? 'yes' : 'no', source: 'setup_page', surface: 'portal', at: h.now() });
    expect(await historyOf(h.store, c.userId)).toHaveLength(2);
    expect(changed(events).at(-1)).toEqual({ choice: own ? 'in' : 'out', source: 'setup_page', surface: 'portal' });
    expect(await marketingMailAllowedFor(h.store, c.userId)).toBe(own);
    expect((await rowOf(h, accountant, c.userId)).marketingEmail).toBeNull();
    expect((await setChoice(h, accountant, c.userId, !own)).status).toBe(403);
  });

  it('AC2: a yes from a pilot grant becomes the client’s own', async () => {
    const { h } = setup();
    const c = await customer(h, await approved(h));
    await h.app.request('/admin/v1/billing/grants', json({ userId: c.userId, tier: 'BUSINESS', reason: 'pilot', cohort: 'dec-2026' }, ADMIN));
    await redeem(h, c, { marketingEmail: true });
    expect((await historyOf(h.store, c.userId)).map((e) => e.source)).toEqual(['pilot_offline', 'setup_page']);
  });

  it.each([[true, 1], [false, 0]])('AC3: absent keeps what is on record (recorded: %s)', async (recorded, rows) => {
    const { h, events } = setup();
    const c = await customer(h, await approved(h), recorded ? { marketingEmail: true } : {});
    expect((await redeem(h, c)).status).toBe(200);
    expect((await historyOf(h.store, c.userId)).map((e) => e.source)).toEqual(recorded ? ['by_accountant'] : []);
    expect(changed(events)).toHaveLength(rows);
  });

  it('AC4: an operator’s setup link and a reset link ignore it', async () => {
    const { h, events } = setup();
    const made = await read(await h.app.request('/admin/v1/users', json({ email: 'op-link@shop.ps', displayName: 'Op', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const userId = made.user.id as string;
    const answer = (url: string) => post(h, '', { token: /setup#([A-Za-z0-9_-]{43})/.exec(url)![1], password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, marketingEmail: true });
    expect((await answer(JSON.stringify(made))).status).toBe(200);
    const reset = await h.app.request(`/admin/v1/users/${userId}/setup-link`, json({}, ADMIN));
    expect(reset.status).toBe(200);
    expect((await answer(JSON.stringify(await read(reset)))).status).toBe(200);
    expect(await historyOf(h.store, userId)).toEqual([]);
    expect(changed(events)).toEqual([]);
  });
});

describe('MUT-2375 the operator opens the account', () => {
  const adminCreate = (h: AccountantHarness, over: Record<string, unknown>) => h.app.request('/admin/v1/users', json({ email: `op${randomUUID().slice(0, 8)}@shop.ps`, displayName: 'Op', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...over }, ADMIN));

  it('AC6: true records by_operator (surface operator, no person’s id); false and absent record nothing', async () => {
    const { h, events } = setup();
    const yes = (await read(await adminCreate(h, { marketingEmail: true }))).user.id as string;
    expect(await historyOf(h.store, yes)).toEqual([{ userId: yes, consentId: MARKETING_EMAIL_ID, version: 1, choice: 'yes', source: 'by_operator', surface: 'operator', at: h.now() }]);
    for (const over of [{ marketingEmail: false }, {}]) expect(await answerOf(h.store, (await read(await adminCreate(h, over))).user.id)).toBeNull();
    expect(changed(events)).toEqual([{ choice: 'in', source: 'by_operator', surface: 'operator' }]);
  });

  it('AC10: a pilot grant doesn’t turn on what a provisioner turned off; it still turns on what nobody answered', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const [off, none] = [await customer(h, accountant), await customer(h, accountant)];
    await setChoice(h, accountant, off.userId, false);
    for (const c of [off, none]) expect((await h.app.request('/admin/v1/billing/grants', json({ userId: c.userId, tier: 'BUSINESS', reason: 'pilot', cohort: 'dec-2026' }, ADMIN))).status).toBe(201);
    expect(await answerOf(h.store, off.userId)).toMatchObject({ choice: 'no', source: 'by_accountant' });
    expect(await answerOf(h.store, none.userId)).toMatchObject({ choice: 'yes', source: 'pilot_offline' });
  });
});

describe('MUT-2375 AC9: no marketing mail before the account is claimed', () => {
  it('Product news skips an unclaimed provisioner’s yes and mails it once claimed; the come-back mail reads the same rule', async () => {
    const { h } = setup();
    const accountant = await approved(h);
    const c = await customer(h, accountant, { marketingEmail: true });
    const optedOut = async () => (await h.store.productNews.recipientsPage({ after: null, limit: 100 })).find((r) => r.userId === c.userId)?.optedOut;
    expect(await optedOut()).toBe(true);
    expect(await marketingMailAllowedFor(h.store, c.userId)).toBe(false);

    const month = '2026-11';
    const text = { ar: 'نص', en: 'Text', he: '' };
    await h.store.productNews.saveDraft({ month, subject: text, body: text, features: [], at: h.now() });
    await h.store.productNews.approve(month, 'test', h.now());
    const transport = new MemoryMailTransport(h.now);
    const logger = pino({ level: 'silent' });
    const mailer = createMailer({ transport, store: h.store, logger, now: h.now, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 5 } });
    await runProductNewsSend({ tracking: null, store: h.store, mailer, logger, now: h.now(), month, enabled: true, hebrew: false, origin: 'http://localhost', pepper: PEPPER });
    expect(transport.list({ to: c.email })).toEqual([]);

    await claim(h, c);
    expect(await optedOut()).toBe(false);
    expect(await marketingMailAllowedFor(h.store, c.userId)).toBe(true);
  });
});

describe('MUT-2375 AC7: Malafat', () => {
  const ASKED = '2026-10-20T08:30:00.000Z';
  async function malafat() {
    const events = memoryServerEvents();
    const fake = fakeMalafat();
    const h = await delegatedHarness({ malafatSignIn: fake.config, app: { serverEvents: events } });
    const firm = await malafatFirm(h);
    const sync = async (members: Array<Record<string, unknown>>) => {
      const res = await h.app.request('/v1/integration/members', json({ members: members.map((m) => ({ subject: 'mal-1', email: 'rana@sader.law', role: 'PARTNER', ...m })) }, { authorization: `Bearer ${firm.orgKey}`, 'idempotency-key': `sync-${randomUUID()}` }, 'PUT'));
      return res;
    };
    const seat = async (subject = 'mal-1') => h.store.externalIdentities.findBySubject('MALAFAT', firm.tenant, subject);
    const arrive = async (over: Partial<MalafatPerson> = {}) => {
      fake.state.who = { sub: 'mal-1', tenant_id: firm.tenant, tenant_slug: 'sader', tenant_name: 'Sader Law Office', role: 'PARTNER', email: 'rana@sader.law', email_verified: true, name: 'Rana', locale: 'ar', ...over };
      const { fragment } = await roundTrip(h);
      return read(await exchange(h, fragment.get('result') ?? ''));
    };
    return { h, firm, events, sync, seat, arrive };
  }
  const said = (on: boolean, askedAt = ASKED) => ({ marketingEmail: { on, askedAt, bySubject: 'mal-admin' } });

  it.each([[true, 'yes', 'in'], [false, 'no', 'out']] as const)('holds %s on the pending seat and records it, with who asked and when, only when the consent page makes the account', async (on, choice, event) => {
    const { h, events, sync, seat, arrive } = await malafat();
    expect((await sync([said(on)])).status).toBe(200);
    expect((await seat())?.marketingEmail).toEqual({ on, askedAt: new Date(ASKED), bySubject: 'mal-admin' });
    expect(changed(events)).toEqual([]);
    const step = await arrive();
    expect((await consent(h, { ticket: step.ticket, ...NEW_ACCOUNT })).status).toBe(200);
    const user = (await h.store.users.findByEmail('rana@sader.law'))!;
    expect(await historyOf(h.store, user.id)).toEqual([{ userId: user.id, consentId: MARKETING_EMAIL_ID, version: 1, choice, source: 'by_malafat', surface: 'malafat', at: new Date(ASKED), recordedByRef: 'mal-admin' }]);
    expect(changed(events)).toEqual([{ choice: event, source: 'by_malafat', surface: 'malafat' }]);
    expect((await seat())?.marketingEmail).toBeNull();
    expect(await marketingMailAllowedFor(h.store, user.id)).toBe(on);
  });

  it('absent leaves the held value; a new value replaces it; a removed person’s is dropped; nothing held records nothing', async () => {
    const { h, sync, seat, arrive } = await malafat();
    await sync([said(true)]);
    await sync([{ role: 'ASSOCIATE' }]);
    expect((await seat())?.marketingEmail?.on).toBe(true);
    await sync([said(false)]);
    expect((await seat())?.marketingEmail?.on).toBe(false);
    await sync([]);
    await sync([{}]);
    expect((await seat())?.marketingEmail).toBeNull();
    const step = await arrive();
    await consent(h, { ticket: step.ticket, ...NEW_ACCOUNT });
    expect(await answerOf(h.store, (await h.store.users.findByEmail('rana@sader.law'))!.id)).toBeNull();
  });

  it('is ignored for an account that exists (linked at the consent page) and for an already linked member', async () => {
    const { h, events, sync, seat, arrive } = await malafat();
    await sync([said(true)]);
    const existing = await agentPerson(h, { flag: false });
    const email = (await h.store.users.getById(existing.userId))!.email;
    const step = await arrive({ email });
    expect(step.state).toBe('needs_link');
    await h.app.request('/v1/auth/malafat/link', json({ ticket: step.ticket, password: existing.password }, SAME_ORIGIN));
    expect((await consent(h, { ticket: step.ticket })).status).toBe(200);
    expect((await seat())?.userId).toBe(existing.userId);
    expect(await answerOf(h.store, existing.userId)).toBeNull();
    expect((await seat())?.marketingEmail).toBeNull();
    await sync([said(true)]);
    expect((await seat())?.marketingEmail).toBeNull();
    expect(await answerOf(h.store, existing.userId)).toBeNull();
    expect(changed(events)).toEqual([]);
  });

  it('a time ahead of ours is held as now; a half-filled value is 422', async () => {
    const { h, sync, seat } = await malafat();
    await sync([said(true, '2099-01-01T00:00:00Z')]);
    expect((await seat())?.marketingEmail?.askedAt).toEqual(h.now());
    expect((await sync([{ marketingEmail: { on: true } }])).status).toBe(422);
    expect((await sync([{ marketingEmail: true }])).status).toBe(422);
  });
});
