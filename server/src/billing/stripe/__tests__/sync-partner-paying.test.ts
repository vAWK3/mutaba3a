import pino from 'pino';
import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import type { CreateUserInput } from '../../../repositories/ports.js';
import { createStripeSync } from '../sync.js';
import { FakeStripeGateway, stripeObjects } from './fake.js';

/**
 * MUT-580 (AC6, interim until MUT-581's paid-invoice mirror): a referred payer's first `active` subscription moves the
 * referral to PAYING; a trial does not; a replay changes nothing.
 */
const NOW = new Date('2026-12-02T09:00:00.000Z');
let n = 0;

async function harness() {
  const store = new MemoryLedgerStore();
  const stripe = new FakeStripeGateway(() => NOW);
  stripe.products.set('prod_SOLO', stripeObjects.product('prod_SOLO', 'freelancer'));
  const sync = createStripeSync({ store, webhookGateway: stripe, reconcileGateway: stripe, logger: pino({ level: 'silent' }), now: () => NOW });
  const person = async () => {
    const input: CreateUserInput = { email: `pay${++n}@shop.example`, displayName: 'P', passwordHash: 'h', locale: 'en', personal: { name: 'P', slug: `p-pay-${n}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW };
    return (await store.users.create(input)).user.id;
  };
  const partnerId = await person();
  const referred = async () => {
    const id = await person();
    await store.partners.record({ referredUserId: id, partnerUserId: partnerId, partnerKey: 'k', partnerLinkId: null, source: 'PARTNER_LINK', status: 'SIGNED_UP', voidReason: null, expiresAt: new Date(NOW.getTime() + 90 * 86_400_000), at: NOW });
    return id;
  };
  const event = (type: string, object: Record<string, unknown>) => ({ id: `evt_${++n}`, object: 'event', type, livemode: false, created: 0, data: { object } }) as unknown as Stripe.Event;
  return { store, stripe, sync, referred, event };
}

describe('MUT-580 the first paid period moves a referral to PAYING', () => {
  it('an active subscription: PAYING with paidAt; a replay keeps the first paidAt', async () => {
    const h = await harness();
    const userId = await h.referred();
    h.stripe.customers.set('cus_1', stripeObjects.customer('cus_1', { mutaba3a_user_id: userId }));
    h.stripe.subscriptions.set('sub_1', stripeObjects.subscription({ id: 'sub_1', customer: 'cus_1', product: 'prod_SOLO' }));
    await h.sync.handleEvent(h.event('customer.subscription.created', { id: 'sub_1' }), null);
    expect(await h.store.partners.referralOf(userId)).toMatchObject({ status: 'PAYING', paidAt: NOW });
    await h.sync.handleEvent(h.event('customer.subscription.updated', { id: 'sub_1' }), null);
    expect(await h.store.partners.referralOf(userId)).toMatchObject({ status: 'PAYING', paidAt: NOW });
  });

  it('a trial is not a payment', async () => {
    const h = await harness();
    const userId = await h.referred();
    h.stripe.customers.set('cus_2', stripeObjects.customer('cus_2', { mutaba3a_user_id: userId }));
    h.stripe.subscriptions.set('sub_2', stripeObjects.subscription({ id: 'sub_2', customer: 'cus_2', product: 'prod_SOLO', status: 'trialing' }));
    await h.sync.handleEvent(h.event('customer.subscription.created', { id: 'sub_2' }), null);
    expect(await h.store.partners.referralOf(userId)).toMatchObject({ status: 'SIGNED_UP', paidAt: null });
  });
});
