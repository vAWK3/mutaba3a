import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { parseBillingCountries } from '../billing/checkout.js';
import { CARD, harness as engineHarness } from '../billing/engine/__tests__/harness.js';
import { organizationLines } from '../billing/engine/lines.js';
import { IL_ON } from '../billing/jurisdictions/__tests__/fake-layer.js';
import { FakeCheckoutGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { createAiReadPhase } from '../receipts/ai/ai-phase.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { isReviewerEmail, isSilenced, REVIEWERS_PROFILE_ID } from '../reviewers.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2860: the store reviewers' business is not sold to, and nothing about it is counted. Its refusals of deletion and
 * handover are with the purge and handover rules' own tests.
 */

/** The in-memory store makes its own ids: a route test names one of them the reviewers' business. */
const stand = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('../reviewers.js', async (original) => {
  const real = await original<typeof import('../reviewers.js')>();
  return { ...real, isReviewers: (id: string | null | undefined) => real.isReviewers(id) || (stand.id !== null && id === stand.id) };
});

const NOW = new Date('2026-11-26T09:00:00Z');
const SAME_ORIGIN = { origin: 'http://localhost' };

describe('Checkout', () => {
  async function buyer(email: string) {
    const store = new MemoryLedgerStore({ starterPlan: true });
    const checkout = new FakeCheckoutGateway().withGaPrices().withPlanPrices();
    const stripe = new FakeStripeGateway(() => NOW);
    const app = createApp({
      store,
      logger: pino({ level: 'silent' }),
      rateLimiter: new SlidingWindowRateLimiter(1_000_000),
      adminToken: 'test-admin-token-with-at-least-32-characters',
      keyEnvironment: 'test',
      version: '0.1.0-test',
      now: () => NOW,
      sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
      paymentsOpen: true,
      stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout },
      billingCountries: parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: ['IL'] }),
      billingTaxes: IL_ON,
      planSales: true,
    });
    const created = await provisionUser(app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar' });
    const session = await app.request('/v1/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...SAME_ORIGIN }, body: JSON.stringify({ email, password: created.password }) });
    const cookie = /(__Host-mut_session=[^;]*)/.exec(session.headers.get('set-cookie') ?? '')?.[1] ?? '';
    const address = { country: 'IL', line1: 'Az-Zahra St. 18', city: 'Jerusalem', postalCode: '9100000' };
    const buy = () =>
      app.request('/v1/billing/checkout-session', {
        method: 'POST',
        headers: { cookie, ...SAME_ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ interval: 'month', country: 'IL', buyer: 'person', returnPath: '/', plan: 'solo', address }),
      });
    return { buy, checkout, ownedId: created.personalProfile.id as string };
  }

  it('sells no plan to whoever owns the business, whatever their address', async () => {
    const owner = await buyer('owner@studio.ps');
    stand.id = owner.ownedId;
    const res = await owner.buy();
    stand.id = null;
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { details: { reason: 'PLAN_CHECKOUT_OFF' } } });
    expect(owner.checkout.checkoutSessions).toEqual([]);
  });

  it('sells to anyone who doesn’t own it, a demo address included', async () => {
    for (const email of ['ordinary@studio.ps', 'demo-employee@brmajiyat.com', 'demo-spare@brmajiyat.com']) {
      expect((await (await buyer(email)).buy()).status).toBe(200);
    }
  });
});

describe('the billing engine', () => {
  async function buy(orgId: string) {
    const h = engineHarness('2027-03-10', { newOrg: () => orgId });
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'mthool'] }]));
    const { uid } = await h.adapter.seedPerson();
    await h.adapter.seedOrg(uid);
    const billTo = { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } };
    const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Olive', currency: 'ILS', billTo } })).body as { id: string }).id;
    await h.engine.saveCard(accountId, CARD);
    const payer = await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
    const line = await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/mtb3a.solo`, { uid, body: {} });
    return { h, payer, line };
  }

  it('sells the store reviewers’ business nothing and charges nothing', async () => {
    const { h, payer, line } = await buy(REVIEWERS_PROFILE_ID);
    expect(payer).toMatchObject({ status: 409, body: { error: { code: 'NO_PRICE' } } });
    expect(line).toMatchObject({ status: 409, body: { error: { code: 'NO_PRICE' } } });
    expect(h.collector.bills).toEqual([]);
  });

  /** What an ordinary business had by `day`, now under the reviewers' id: a line, its payer and whatever it owes from before the guard. */
  async function withOldLine(day: string, card: 'pays' | 'declines') {
    const ordinary = '00000000-0000-4000-9000-000000000001';
    const { h: was } = await buy(ordinary);
    const before = await was.store.read({ orgIds: [ordinary], documents: 'all' });
    const [accountId] = Object.keys(before.accounts);
    if (card === 'declines') await was.adapter.setCard(accountId!, 'declines');
    await was.adapter.advanceTo(day);
    if (day !== '2027-03-10') await was.engine.job();
    const state = await was.store.read({ orgIds: [ordinary], documents: 'all' });
    const h = engineHarness(day);
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'mthool'] }]));
    await h.store.write(async (tx) => {
      const none = await tx.load({ orgIds: [REVIEWERS_PROFILE_ID] });
      await tx.save(none, JSON.parse(JSON.stringify(state).replaceAll(ordinary, REVIEWERS_PROFILE_ID)), new Date(`${day}T12:00:00Z`));
    });
    if (card === 'declines') h.collector.declining.add(`cus_${accountId}`);
    const standing = async (on: string) => (await organizationLines(h.store, () => new Date(`${on}T12:00:00Z`))([REVIEWERS_PROFILE_ID])).map((l) => ({ tier: l.tier, unpaid: l.unpaid ?? false }));
    return { h, state, standing };
  }
  const on = [{ tier: 'SOLO', unpaid: false }];

  it('the daily run never charges a line the reviewers’ business already had, and never makes it read-only', async () => {
    const { h, standing } = await withOldLine('2027-03-10', 'declines');
    await h.adapter.advanceTo('2027-06-10');
    await h.engine.job();
    expect(h.collector.bills).toEqual([]);
    expect(await standing('2027-06-10')).toEqual(on);
    const { orgs, charges } = await h.store.read({ orgIds: [REVIEWERS_PROFILE_ID], documents: 'all' });
    expect(orgs[REVIEWERS_PROFILE_ID]!.pastDue).toBeUndefined();
    const since = Object.values(charges).filter((c) => c.month > '2027-03');
    expect(since.length).toBeGreaterThan(0);
    expect(since.every((c) => c.totalMinor === 0 && c.status === 'paid')).toBe(true);
  });

  it('a bill it owed before the guard is never asked of a card, and no longer locks it', async () => {
    const { h, state, standing } = await withOldLine('2027-04-20', 'declines');
    expect(state.orgs['00000000-0000-4000-9000-000000000001']!.pastDue).toBeDefined();
    expect(Object.values(state.charges).some((c) => c.status === 'open')).toBe(true);
    // Before any run of the new server, and after it.
    expect(await standing('2027-04-20')).toEqual(on);
    const [accountId] = Object.keys(state.accounts);
    await h.engine.saveCard(accountId!, CARD);
    await h.adapter.advanceTo('2027-05-20');
    await h.engine.job();
    expect(h.collector.bills).toEqual([]);
    expect(await standing('2027-05-20')).toEqual(on);
    const { charges, orgs } = await h.store.read({ orgIds: [REVIEWERS_PROFILE_ID], documents: 'all' });
    expect(Object.values(charges).filter((c) => c.status !== 'paid')).toEqual([]);
    expect(orgs[REVIEWERS_PROFILE_ID]!.pastDue).toBeUndefined();
  });

  it.each(['pays', 'declines'] as const)('on a firm’s bill with another client, only the other client is billed when the card %s', async (card) => {
    const [one, other, firm] = ['1', '2', '3'].map((n) => `00000000-0000-4000-9000-00000000000${n}`) as [string, string, string];
    const was = engineHarness('2027-03-10');
    const { uid } = await was.adapter.seedPerson();
    const billTo = { legalName: 'Olive Office', email: 'pay@olive.example.test', address: { country: 'IL' } };
    const accountId = ((await was.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Olive', currency: 'ILS', billTo } })).body as { id: string }).id;
    await was.engine.saveCard(accountId, CARD);
    for (const id of [one, other]) {
      expect((await was.call('PUT', `/engine/v1/orgs/${id}/payer`, { uid, body: { accountId, group: firm } })).status).toBe(200);
      expect((await was.call('PUT', `/engine/v1/orgs/${id}/lines/mtb3a.solo`, { uid, body: {} })).status).toBe(200);
    }
    await was.adapter.advanceTo('2027-04-04');
    const state = await was.store.read({ orgIds: [one, other, firm], documents: 'all' });
    const due = Object.values(state.invoices).filter((i) => i.status === 'due');
    expect(due.map((i) => i.lines.map((l) => l.orgId).sort())).toEqual([[one, other]]);
    const full = due[0]!.totalMinor;

    const h = engineHarness('2027-04-04');
    await h.store.write(async (tx) => {
      const none = await tx.load({ orgIds: [REVIEWERS_PROFILE_ID] });
      await tx.save(none, JSON.parse(JSON.stringify(state).replaceAll(one, REVIEWERS_PROFILE_ID)), new Date('2027-04-04T12:00:00Z'));
    });
    if (card === 'declines') h.collector.declining.add(`cus_${accountId}`);
    await h.engine.job();
    expect(h.collector.bills.map((b) => b.totalMinor)).toEqual([full / 2]);
    const { orgs, invoices, charges } = await h.store.read({ orgIds: [REVIEWERS_PROFILE_ID, other], documents: 'all' });
    expect(invoices[due[0]!.id]).toMatchObject({ totalMinor: full / 2, status: card === 'pays' ? 'paid' : 'open' });
    expect(Object.values(charges).filter((c) => c.month === '2027-04').map((c) => [c.orgId === other, c.totalMinor, c.status]).sort()).toEqual([[false, 0, 'paid'], [true, full / 2, card === 'pays' ? 'paid' : 'open']]);
    expect([orgs[REVIEWERS_PROFILE_ID]!.pastDue !== undefined, orgs[other]!.pastDue !== undefined]).toEqual([false, card === 'declines']);
  });

  it('the same line on an ordinary business is charged by the daily run', async () => {
    const { h } = await buy('00000000-0000-4000-9000-000000000001');
    const bought = h.collector.bills.length;
    await h.adapter.advanceTo('2027-04-05');
    await h.engine.job();
    expect(h.collector.bills.length).toBe(bought + 1);
  });

  it('sells an ordinary business as before', async () => {
    const { payer, line } = await buy('00000000-0000-4000-9000-000000000001');
    expect([payer.status, line.status]).toEqual([200, 200]);
  });
});

describe('a receipt’s AI read', () => {
  /** A read at its last attempt ends without a model or a store: what is asked is where its event would leave from. */
  async function silencedAtTheEnd(organizationId: string) {
    const heard: boolean[] = [];
    const record = { id: 'receipt-1', organizationId, aiReadAttempts: 99, uploadedByUserId: 'user-1' };
    const phase = createAiReadPhase({
      logger: pino({ level: 'silent' }),
      now: () => NOW,
      port: { noun: 'receipt', idKey: 'receiptId', claimAiRead: async () => ({ kind: 'claimed', record }), closed: () => null, endAiRead: async () => ({ kind: 'saved' }) },
      onEnded: () => void heard.push(isSilenced()),
    } as unknown as Parameters<typeof createAiReadPhase>[0]);
    await phase.readAi(record.id);
    return heard;
  }

  it('sends no event for the store reviewers’ business', async () => {
    expect(await silencedAtTheEnd(REVIEWERS_PROFILE_ID)).toEqual([true]);
  });

  it('sends it for an ordinary business', async () => {
    expect(await silencedAtTheEnd('00000000-0000-4000-9000-000000000001')).toEqual([false]);
  });
});

describe('the reviewers’ addresses', () => {
  it('are the four demo accounts on our own domain, and nothing that only looks like one', () => {
    for (const name of ['owner', 'supervisor', 'employee', 'spare']) expect(isReviewerEmail(`demo-${name}@brmajiyat.com`)).toBe(true);
    for (const email of ['demo-spare2@brmajiyat.com', 'x-demo-spare@brmajiyat.com', 'demo-spare@brmajiyat.com.example', 'demo-spare@brmajiyatxcom']) {
      expect(isReviewerEmail(email)).toBe(false);
    }
  });
});
