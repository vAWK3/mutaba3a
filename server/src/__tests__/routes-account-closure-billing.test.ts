import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { harness as engineHarness, CARD } from '../billing/engine/__tests__/harness.js';
import type { State } from '../billing/engine/ledger.js';
import { MemoryEngineStore, type Payment } from '../billing/engine/store.js';
import { FakeAccountStripeGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2653 (ADR-797): closing an MTB3A account and Barmajiyat's billing engine. A paying account is handed over first;
 * the person's name and address leave the engine's records; the bills stay.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const T0 = new Date('2027-03-10T09:00:00Z');
const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

function setup() {
  let now = T0;
  const store = new MemoryLedgerStore();
  const engineStore = new MemoryEngineStore();
  store.billingEngine = engineStore;
  const engine = engineHarness('2027-03-10', { store: engineStore });
  // The trial is behind them, so a plan is paid for at once.
  engine.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
  const logger = pino({ level: 'silent' });
  const transport = new MemoryMailTransport(() => now);
  const accountStripe = new FakeAccountStripeGateway();
  const deleted: string[] = [];
  const remove = accountStripe.deleteCustomer.bind(accountStripe);
  accountStripe.deleteCustomer = async (id) => { deleted.push(id); await remove(id).catch(() => undefined); };
  const app = createApp({
    store,
    logger,
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => now,
    mailer: createMailer({ transport, store, logger, now: () => now, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 10 } }),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: false, trustedProxyHops: 1, deviceIdleDays: 400, deviceAbsoluteDays: 400, portalOrigin: 'http://localhost' },
    stripe: { webhookGateway: new FakeStripeGateway(() => now), reconcileGateway: new FakeStripeGateway(() => now), accountGateway: accountStripe },
  });
  const at = (day: string) => {
    now = new Date(`${day}T09:00:00Z`);
    engine.setNow(now);
  };
  const state = <T>(fn: (s: State, payments: Payment[]) => T) => engineStore.amend(fn);
  return { app, store, engine, engineStore, state, deleted, at };
}
type Setup = ReturnType<typeof setup>;

/** A person with an MTB3A account, and the Barmajiyat person with the same address. */
async function person(h: Setup, proven = true) {
  const email = `payer${++seq}@studio.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const uid = `uid-${seq}`;
  h.engine.people.set(uid, { uid, email });
  if (proven) {
    // Signup proves the address and a first suite sign-in links the Identity; the admin door used here does neither.
    (h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people.get(created.user.id as string)!.emailVerifiedAt = T0;
    await h.store.barmajiyatIdentities.link({ uid, userId: created.user.id as string, proof: 'EMAIL', at: T0, audit: [] });
  }
  const session = await h.app.request('/v1/device-sessions', json({ email, password: created.password }));
  return { uid, email, password: created.password as string, userId: created.user.id as string, auth: { authorization: `Bearer ${(await read(session)).token as string}` } };
}
type Person = Awaited<ReturnType<typeof person>>;

async function account(h: Setup, p: Person, name = 'Rana Saleh') {
  const made = await h.engine.call('POST', '/engine/v1/accounts', { uid: p.uid, body: { name, currency: 'ILS', billTo: { legalName: name, email: p.email, address: { country: 'IL', city: 'Haifa' } } } });
  const id = (made.body as { id: string }).id;
  await h.engine.engine.saveCard(id, CARD);
  return id;
}
/** An organization the account pays for, with a line bought (and charged). */
async function pays(h: Setup, p: Person, accountId: string, line = 'mtb3a.solo') {
  const orgId = await h.engine.adapter.seedOrg(p.uid);
  expect((await h.engine.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid: p.uid, body: { accountId } })).status).toBe(200);
  const bought = await h.engine.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid: p.uid, body: {} });
  expect(bought.status, JSON.stringify(bought.body)).toBeLessThan(300);
  return orgId;
}
const close = (h: Setup, p: Person) => h.app.request('/v1/me/closure', json({ password: p.password }, p.auth));
const purge = async (h: Setup, p: Person) => {
  const res = await h.app.request('/admin/v1/accounts/purge', json({ dryRun: false }, ADMIN));
  expect(res.status).toBe(200);
  return ((await read(res)).rows as Loose[]).find((r) => r.userId === p.userId);
};
/** Every record the engine keeps, as text. */
const kept = (h: Setup) => h.state((s, payments) => JSON.stringify({ ...s, events: [], payments }));

describe('closing an MTB3A account that pays through Barmajiyat (MUT-2653)', () => {
  it('an account that never touched billing closes and is purged as before', async () => {
    const h = setup();
    const p = await person(h);
    expect((await close(h, p)).status).toBe(200);
    h.at('2027-04-10');
    expect(await purge(h, p)).toMatchObject({ outcome: 'purged', reason: null });
  });

  it('refuses the payer of a live subscription, and takes it once they stop paying; the purge waits for the paid days', async () => {
    const h = setup();
    const p = await person(h);
    const accountId = await account(h, p);
    const orgId = await pays(h, p, accountId);

    const refused = await close(h, p);
    expect(refused.status).toBe(409);
    expect((await read(refused)).error).toMatchObject({ code: 'ACCOUNT_CLOSE_BLOCKED', details: { profiles: [], billingAccounts: [{ id: accountId, name: 'Rana Saleh' }] } });

    expect((await h.engine.call('DELETE', `/engine/v1/orgs/${orgId}/payer`, { uid: p.uid })).status).toBe(200);
    expect((await close(h, p)).status).toBe(200);

    // Thirty days of notice, then the end of that month: still running when the grace is over.
    h.at('2027-04-10');
    expect(await purge(h, p)).toMatchObject({ outcome: 'skipped', reason: 'billing-payer' });
    expect(kept(h)).toContain(p.email);
    expect(h.deleted).not.toContain(`cus_${accountId}`);
    const billed = h.state((s) => ({ charges: Object.keys(s.charges), documents: Object.keys(s.invoices) }));
    expect(billed.charges.length).toBeGreaterThan(0);

    h.at('2027-05-01');
    h.state((s) => { s.accounts[accountId]!.stripeCustomerId = `cus_${accountId}`; });
    expect(await purge(h, p)).toMatchObject({ outcome: 'purged' });
    // The name, the address, the uid and the card are gone; the bills stay, and so does the country they were taxed by.
    expect(kept(h)).not.toContain(p.email);
    expect(kept(h)).not.toContain(p.uid);
    expect(kept(h)).not.toContain('Rana Saleh');
    expect(h.state((s) => s.accounts[accountId])).toMatchObject({ name: '', ownerUid: '', managers: [], paymentMethod: null, stripeCustomerId: null, billTo: { legalName: '', email: '', address: { country: 'IL' } } });
    expect(h.state((s) => ({ charges: Object.keys(s.charges), documents: Object.keys(s.invoices) }))).toEqual(billed);
    expect(h.deleted).toContain(`cus_${accountId}`);
  });

  it('an ended subscription is no longer in the way', async () => {
    const h = setup();
    const p = await person(h);
    const orgId = await pays(h, p, await account(h, p));
    expect((await h.engine.call('DELETE', `/engine/v1/orgs/${orgId}/lines/mtb3a.solo`, { uid: p.uid })).status).toBe(200);
    expect((await close(h, p)).status).toBe(200);
  });

  it('a handed-over account stays with its new owner, without the person', async () => {
    const h = setup();
    const p = await person(h);
    const other = await person(h);
    const accountId = await account(h, p, 'Studio');
    await pays(h, p, accountId);
    await h.engine.call('PUT', `/engine/v1/accounts/${accountId}/managers`, { uid: p.uid, body: { email: other.email } });
    await h.engine.call('POST', `/engine/v1/people/${other.uid}/manager-invites/take-up`, { uid: other.uid });
    expect((await h.engine.call('POST', `/engine/v1/accounts/${accountId}/owner`, { uid: p.uid, body: { uid: other.uid } })).status).toBe(200);

    expect((await close(h, p)).status).toBe(200);
    h.at('2027-04-10');
    expect(await purge(h, p)).toMatchObject({ outcome: 'purged' });
    expect(h.state((s) => s.accounts[accountId])).toMatchObject({ ownerUid: other.uid, managers: [], paymentMethod: CARD, billTo: { email: '' } });
    expect(kept(h)).not.toContain(p.email);
    expect(kept(h)).not.toContain(p.uid);
    expect(h.deleted).not.toContain(`cus_${accountId}`);
  });

  it('an account with no bill is deleted, with the invites to the person', async () => {
    const h = setup();
    const p = await person(h);
    const other = await person(h);
    const mine = await account(h, p);
    const theirs = await account(h, other, 'Other');
    await h.engine.call('PUT', `/engine/v1/accounts/${theirs}/managers`, { uid: other.uid, body: { email: p.email } });
    expect((await close(h, p)).status).toBe(200);
    h.at('2027-04-10');
    expect(await purge(h, p)).toMatchObject({ outcome: 'purged' });
    expect(h.state((s) => [s.accounts[mine], Object.keys(s.invites)])).toEqual([undefined, []]);
    expect(kept(h)).not.toContain(p.email);
    expect(h.state((s) => s.accounts[theirs])).toBeDefined();
  });

  it('an account that also serves another app is kept whole (open decision), and its other app never holds the closure', async () => {
    const h = setup();
    const p = await person(h);
    const accountId = await account(h, p, 'Rana Office');
    await pays(h, p, accountId, 'malafat.starter');
    expect((await close(h, p)).status).toBe(200);
    h.at('2027-04-10');
    expect(await purge(h, p)).toMatchObject({ outcome: 'purged' });
    expect(h.state((s) => s.accounts[accountId])).toMatchObject({ name: 'Rana Office', ownerUid: p.uid, billTo: { email: p.email } });
    expect(h.state((s) => s.emails[p.uid])).toBe(p.email);
  });

  it('an address the MTB3A account never proved takes nobody’s billing records', async () => {
    const h = setup();
    const p = await person(h, false);
    const accountId = await account(h, p);
    await pays(h, p, accountId);
    expect((await close(h, p)).status).toBe(200);
    h.at('2027-04-10');
    expect(await purge(h, p)).toMatchObject({ outcome: 'purged' });
    expect(h.state((s) => s.accounts[accountId])).toMatchObject({ ownerUid: p.uid, billTo: { email: p.email } });
  });

  it('waits for a card payment that isn’t finished', async () => {
    const h = setup();
    const p = await person(h);
    const accountId = await account(h, p);
    expect((await close(h, p)).status).toBe(200);
    await h.engineStore.write((tx) => tx.putPayment({ id: 'pay_1', carriedMinor: 0, kind: 'document', accountId, orgIds: [], documentId: null, command: null, currency: 'ILS', lines: [], taxMinor: 0, totalMinor: 0, status: 'held', stripeInvoiceId: null, createdAt: T0, finishedAt: null }));
    h.at('2027-04-10');
    expect(await purge(h, p)).toMatchObject({ outcome: 'skipped', reason: 'billing-payer' });
  });
});
