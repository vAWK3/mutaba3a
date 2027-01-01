import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { parseBillingCountries } from '../billing/checkout.js';
import { CARD, harness as engineHarness } from '../billing/engine/__tests__/harness.js';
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
