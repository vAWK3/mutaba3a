import pino from 'pino';
import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import { NO_BILLING_TAXES } from '../../jurisdictions/index.js';
import { BOTH_ON, IL_ON, ZZ_ON } from '../../jurisdictions/__tests__/fake-layer.js';
import { StripeGatewayError } from '../gateway.js';
import { createTaxFollowsAddress, TaxRateMissing, type TaxFollowsAddress } from '../retax.js';
import { createStripeSync } from '../sync.js';
import { FakePlanGateway, FakeStripeGateway, stripeObjects } from './fake.js';

/** MUT-750 (ADR-290, slice A): the tax follows a billing address that moves into or out of Israel. */
const NOW = new Date('2026-11-27T09:00:00.000Z');
let n = 0;

describe('createTaxFollowsAddress', () => {
  function withPlan(over: { taxRateIds?: string[]; automaticTax?: boolean } = {}) {
    return new FakePlanGateway().withPlan('sub_1', 'cus_1', { taxRateIds: over.taxRateIds ?? [], automaticTax: over.automaticTax ?? true });
  }

  it('into Israel: the VAT rate on the item, Stripe Tax off', async () => {
    const plan = withPlan();
    const retax = createTaxFollowsAddress({ plan, taxes: IL_ON, taxRateId: async () => 'txr_il' });
    expect(await retax.retax({ subscriptionId: 'sub_1', country: 'IL' })).toBe('changed');
    expect(plan.retaxes).toEqual([{ subscriptionId: 'sub_1', itemId: plan.plans.get('sub_1')!.itemId, country: 'IL', scheduleId: null, itemIsRight: false, taxRates: ['txr_il'] }]);
  });

  it('out of Israel: no rate, and no Stripe Tax', async () => {
    const plan = withPlan({ taxRateIds: ['txr_il'], automaticTax: false });
    const retax = createTaxFollowsAddress({ plan, taxes: IL_ON, taxRateId: async () => 'txr_il' });
    expect(await retax.retax({ subscriptionId: 'sub_1', country: 'JO' })).toBe('changed');
    expect(plan.retaxes[0]).toMatchObject({ country: 'JO', taxRates: [] });
  });

  it('an item that already matches is left alone', async () => {
    const plan = withPlan({ taxRateIds: ['txr_il'], automaticTax: false });
    const retax = createTaxFollowsAddress({ plan, taxes: IL_ON, taxRateId: async () => 'txr_il' });
    expect(await retax.retax({ subscriptionId: 'sub_1', country: 'IL' })).toBe('unchanged');
    expect(plan.retaxes).toEqual([]);
  });

  it('MUT-2750: one with a schedule is looked at even when the item matches, for its later parts may not', async () => {
    const plan = new FakePlanGateway().withPlan('sub_1', 'cus_1', { taxRateIds: [], automaticTax: false, scheduleId: 'sch_1', managedBySchedule: true });
    const retax = createTaxFollowsAddress({ plan, taxes: IL_ON, taxRateId: async () => 'txr_il' });
    expect(await retax.retax({ subscriptionId: 'sub_1', country: 'JO' })).toBe('changed');
    expect(plan.retaxes).toMatchObject([{ scheduleId: 'sch_1', itemIsRight: true, taxRates: [] }]);
  });

  it('Israel with no VAT rate in Stripe refuses (never taxed wrongly)', async () => {
    const plan = withPlan();
    const retax = createTaxFollowsAddress({ plan, taxes: IL_ON, taxRateId: async () => null });
    await expect(retax.retax({ subscriptionId: 'sub_1', country: 'IL' })).rejects.toBeInstanceOf(TaxRateMissing);
    expect(plan.retaxes).toEqual([]);
  });

  it('MUT-2740: with Israel off, a move there asks for no rate, and turns Stripe Tax off where it was on', async () => {
    for (const [automaticTax, outcome] of [[false, 'unchanged'], [true, 'changed']] as const) {
      const plan = withPlan({ automaticTax });
      const retax = createTaxFollowsAddress({ plan, taxes: NO_BILLING_TAXES, taxRateId: async () => { throw new Error('asked'); } });
      expect(await retax.retax({ subscriptionId: 'sub_1', country: 'IL' })).toBe(outcome);
      expect(plan.plans.get('sub_1')).toMatchObject({ taxRateIds: [], automaticTax: false });
    }
  });

  it('MUT-2740: with Israel off, leaving it still takes off a rate sold earlier', async () => {
    const plan = withPlan({ taxRateIds: ['txr_il'], automaticTax: false });
    const retax = createTaxFollowsAddress({ plan, taxes: NO_BILLING_TAXES, taxRateId: async () => null });
    expect(retax.concerns('IL', 'JO')).toBe(true);
    expect(await retax.retax({ subscriptionId: 'sub_1', country: 'JO' })).toBe('changed');
    expect(plan.retaxes[0]).toMatchObject({ taxRates: [] });
  });

  it('MUT-2740: a move between two countries with layers swaps one rate for the other', async () => {
    const plan = withPlan({ taxRateIds: ['txr_IL'], automaticTax: false });
    const retax = createTaxFollowsAddress({ plan, taxes: BOTH_ON, taxRateId: async (layer) => `txr_${layer.country}` });
    expect(await retax.retax({ subscriptionId: 'sub_1', country: 'ZZ' })).toBe('changed');
    expect(plan.retaxes[0]).toMatchObject({ country: 'ZZ', taxRates: ['txr_ZZ'] });
  });

  it.each([
    ['the same country, switched on or off since', IL_ON, 'IL', 'IL', false],
    ['the same country, its tax off', NO_BILLING_TAXES, 'IL', 'IL', false],
    ['no country known before, its tax off', NO_BILLING_TAXES, null, 'IL', false],
    ['no country known before, its tax on', IL_ON, null, 'IL', true],
    ['two countries with no layer', IL_ON, 'JO', 'GB', false],
    ['into a country whose tax is off', NO_BILLING_TAXES, 'JO', 'IL', false],
    ['into a second country', ZZ_ON, 'JO', 'ZZ', true],
    ['the address removed', IL_ON, 'IL', null, true],
  ])('MUT-2740: concerns a move: %s', (_, taxes, from, to, expected) => {
    expect(createTaxFollowsAddress({ plan: withPlan(), taxes, taxRateId: async () => null }).concerns(from, to)).toBe(expected);
  });
});

describe('customer.updated re-taxes plan subscriptions when the address crosses Israel', () => {
  function harness(retax: TaxFollowsAddress) {
    const store = new MemoryLedgerStore();
    const stripe = new FakeStripeGateway(() => NOW);
    stripe.products.set('prod_S', stripeObjects.product('prod_S', 'solo'));
    stripe.products.set('prod_F', stripeObjects.product('prod_F', 'freelancer'));
    const sync = createStripeSync({ store, webhookGateway: stripe, reconcileGateway: stripe, taxFollowsAddress: retax, logger: pino({ level: 'silent' }), now: () => NOW });
    const event = (type: string, object: Record<string, unknown>) => ({ id: `evt_750_${n++}`, object: 'event', type, livemode: false, created: 0, data: { object } }) as unknown as Stripe.Event;
    return { store, stripe, sync, event };
  }

  async function subscribed(h: ReturnType<typeof harness>, product: string, country: string) {
    const { user } = await h.store.users.create({ email: `r-${n++}@studio.ps`, displayName: 'Rana', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: `p-750-${n++}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW });
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: user.id }, country));
    h.stripe.subscriptions.set('sub_1', stripeObjects.subscription({ id: 'sub_1', customer: 'cus_1', product, currency: 'ils' }));
    await h.sync.handleEvent(h.event('customer.subscription.created', { id: 'sub_1' }), null);
    return user.id;
  }

  const recorder = () => {
    const calls: Array<{ subscriptionId: string; country: string | null }> = [];
    let fail: Error | null = null;
    const retax: TaxFollowsAddress = {
      concerns: createTaxFollowsAddress({ plan: new FakePlanGateway(), taxes: IL_ON, taxRateId: async () => null }).concerns,
      async retax(input) {
        if (fail) throw fail;
        calls.push(input);
        return 'changed';
      },
    };
    return { calls, retax, failWith: (err: Error | null) => (fail = err) };
  };

  it('IL → JO and JO → IL call retax once each; the same country does nothing', async () => {
    const r = recorder();
    const h = harness(r.retax);
    const userId = await subscribed(h, 'prod_S', 'IL');
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }, 'IL'));
    await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null);
    expect(r.calls).toEqual([]);
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }, 'JO'));
    expect(await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null)).toMatchObject({ result: 'processed' });
    expect(r.calls).toEqual([{ subscriptionId: 'sub_1', country: 'JO' }]);
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }, 'IL'));
    await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null);
    expect(r.calls.at(-1)).toEqual({ subscriptionId: 'sub_1', country: 'IL' });
    expect(r.calls).toHaveLength(2);
  });

  it('MUT-2740: switching Israel’s tax off or on re-taxes nobody whose address stays (criterion 7)', async () => {
    for (const [taxes, carried] of [[NO_BILLING_TAXES, ['txr_il']], [IL_ON, []]] as const) {
      const plan = new FakePlanGateway().withPlan('sub_1', 'cus_1', { taxRateIds: [...carried], automaticTax: carried.length === 0 });
      const h = harness(createTaxFollowsAddress({ plan, taxes, taxRateId: async () => 'txr_il' }));
      const userId = await subscribed(h, 'prod_S', 'IL');
      h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }, 'IL'));
      expect(await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null)).toMatchObject({ result: 'processed' });
      expect(plan.retaxes).toEqual([]);
      expect(plan.plans.get('sub_1')!.taxRateIds).toEqual(carried);
    }
  });

  it('MUT-2740: a live tax with no rate in Stripe is an error, and the old country stays', async () => {
    const h = harness(createTaxFollowsAddress({ plan: new FakePlanGateway().withPlan('sub_1', 'cus_1'), taxes: IL_ON, taxRateId: async () => null }));
    const userId = await subscribed(h, 'prod_S', 'JO');
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }, 'IL'));
    expect(await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null)).toMatchObject({ result: 'error', codes: ['STRIPE_TAX_RATE_MISSING'] });
    expect((await h.store.billing.getAccount('cus_1'))?.country).toBe('JO');
  });

  it('the legacy Freelancer plan is never re-taxed by a move (plan Q2)', async () => {
    const r = recorder();
    const h = harness(r.retax);
    const userId = await subscribed(h, 'prod_F', 'IL');
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }, 'JO'));
    await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null);
    expect(r.calls).toEqual([]);
  });

  it('a failed re-tax is an error and leaves the old country, so the redelivery tries again', async () => {
    const r = recorder();
    const h = harness(r.retax);
    const userId = await subscribed(h, 'prod_S', 'IL');
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }, 'JO'));
    // Transient: 500, so Stripe redelivers.
    r.failWith(new StripeGatewayError({ code: null, type: 'StripeAPIError', requestId: 'req_1', transient: true }));
    expect(await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null)).toMatchObject({ status: 500, result: 'error' });
    expect((await h.store.billing.getAccount('cus_1'))?.country).toBe('IL');
    // Refused: recorded for the operator (the event stays unprocessed for a resend), country still not saved.
    r.failWith(new StripeGatewayError({ code: 'resource_missing', type: 'StripeInvalidRequestError', requestId: 'req_2', transient: false }));
    expect(await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null)).toMatchObject({ status: 200, result: 'error', codes: ['STRIPE_RETAX_FAILED'] });
    expect((await h.store.billing.getAccount('cus_1'))?.country).toBe('IL');
    r.failWith(null);
    await h.sync.handleEvent(h.event('customer.updated', { id: 'cus_1' }), null);
    expect(r.calls).toEqual([{ subscriptionId: 'sub_1', country: 'JO' }]);
    expect((await h.store.billing.getAccount('cus_1'))?.country).toBe('JO');
  });
});
