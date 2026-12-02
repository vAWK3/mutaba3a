import pino from 'pino';
import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import type { CreateUserInput } from '../../../repositories/ports.js';
import { backfillPaidInvoices } from '../../../scripts/billing-invoices-backfill.js';
import { paidInvoiceFields } from '../invoice-mirror.js';
import { createStripeSync, HANDLED_EVENT_TYPES } from '../sync.js';
import { FakeStripeGateway, stripeObjects } from './fake.js';

/**
 * MUT-581 (ADR-375): the paid-invoice mirror from the webhook. One row per invoice whatever the replays or the order;
 * refunds and disputes attach to their invoice; a refund that came first is read with the invoice; the first paid
 * invoice moves a referral to PAYING (replacing MUT-580's interim subscription rule); a $0 invoice is not a payment.
 */
const NOW = new Date('2026-12-02T09:00:00.000Z');
const PAID_AT = Math.floor(new Date('2026-12-01T08:00:00Z').getTime() / 1000);
let n = 0;

async function harness() {
  const store = new MemoryLedgerStore();
  const stripe = new FakeStripeGateway(() => NOW);
  stripe.products.set('prod_F', stripeObjects.product('prod_F', 'freelancer'));
  const sync = createStripeSync({ store, webhookGateway: stripe, reconcileGateway: stripe, logger: pino({ level: 'silent' }), now: () => NOW });
  const person = async () => {
    const input: CreateUserInput = { email: `inv${++n}@shop.example`, displayName: 'P', passwordHash: 'h', locale: 'en', personal: { name: 'P', slug: `p-inv-${n}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW };
    return (await store.users.create(input)).user.id;
  };
  const payer = async (customer: string) => {
    const userId = await person();
    stripe.customers.set(customer, stripeObjects.customer(customer, { mutaba3a_user_id: userId }));
    stripe.subscriptions.set(`sub_${customer}`, stripeObjects.subscription({ id: `sub_${customer}`, customer, product: 'prod_F' }));
    await sync.handleEvent(event('customer.subscription.created', { id: `sub_${customer}` }), null);
    return userId;
  };
  const event = (type: string, object: Record<string, unknown>) => ({ id: `evt_${++n}`, object: 'event', type, livemode: false, created: 0, data: { object } }) as unknown as Stripe.Event;
  return { store, stripe, sync, person, payer, event };
}

const invoice = (id: string, customer: string, over: Record<string, unknown> = {}) => ({
  id,
  object: 'invoice',
  customer,
  currency: 'ils',
  amount_paid: 4602,
  total_taxes: [{ amount: 702 }],
  created: PAID_AT,
  status_transitions: { paid_at: PAID_AT },
  parent: { subscription_details: { subscription: `sub_${customer}` } },
  lines: { data: [{ period: { start: PAID_AT, end: PAID_AT + 30 * 86_400 } }] },
  ...over,
});

describe('MUT-581 paidInvoiceFields', () => {
  it('reads the net amount, the tax, the currency, the interval and the paid time', () => {
    expect(paidInvoiceFields(invoice('in_1', 'cus_1') as unknown as Stripe.Invoice)).toEqual({
      provider: 'stripe',
      providerInvoiceId: 'in_1',
      subscriptionId: 'sub_cus_1',
      amountNet: 3900,
      tax: 702,
      currency: 'ILS',
      interval: 'month',
      paidAt: new Date(PAID_AT * 1000),
      payerCustomerId: 'cus_1',
    });
    expect(paidInvoiceFields(invoice('in_2', 'cus_1', { lines: { data: [{ period: { start: PAID_AT, end: PAID_AT + 365 * 86_400 } }] } }) as unknown as Stripe.Invoice)?.interval).toBe('year');
    expect(paidInvoiceFields(invoice('in_3', 'cus_1', { amount_paid: 0 }) as unknown as Stripe.Invoice)).toBeNull();
    expect(paidInvoiceFields(invoice('in_4', 'cus_1', { total_taxes: undefined, tax: 100 }) as unknown as Stripe.Invoice)).toMatchObject({ amountNet: 4502, tax: 100 });
  });
});

describe('MUT-581 the paid-invoice mirror (webhook)', () => {
  it('handles refunds and disputes', () => {
    expect(HANDLED_EVENT_TYPES).toEqual(expect.arrayContaining(['invoice.paid', 'charge.refunded', 'charge.dispute.created']));
  });

  it('AC1: invoice.paid writes one row with the payment’s details; a replay and a later event never add one', async () => {
    const h = await harness();
    const userId = await h.payer('cus_1');
    h.stripe.invoiceDetails.set('in_1', { chargeId: 'ch_1', paymentIntentId: 'pi_1', cardFingerprint: 'fp_A', refundedAmount: 0, disputed: false });
    const e = h.event('invoice.paid', invoice('in_1', 'cus_1'));
    expect(await h.sync.handleEvent(e, null)).toMatchObject({ status: 200, result: 'processed' });
    expect(await h.sync.handleEvent(e, null)).toMatchObject({ result: 'duplicate' });
    expect(await h.sync.handleEvent(h.event('invoice.paid', invoice('in_1', 'cus_1')), null)).toMatchObject({ result: 'processed' });
    const rows = await h.store.billingInvoices.listByUser(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ providerInvoiceId: 'in_1', amountNet: 3900, tax: 702, currency: 'ILS', interval: 'month', paidAt: new Date(PAID_AT * 1000), cardFingerprint: 'fp_A', providerChargeId: 'ch_1', providerPaymentIntentId: 'pi_1', refundedAmount: 0, payerCustomerId: 'cus_1' });
  });

  it('a $0 invoice is not a payment: no row', async () => {
    const h = await harness();
    const userId = await h.payer('cus_2');
    expect(await h.sync.handleEvent(h.event('invoice.paid', invoice('in_0', 'cus_2', { amount_paid: 0, total_taxes: [] })), null)).toMatchObject({ status: 200 });
    expect(await h.store.billingInvoices.listByUser(userId)).toEqual([]);
  });

  it('AC2: a partial then a full refund attach to their invoice (only growing); a dispute keeps its first date', async () => {
    const h = await harness();
    const userId = await h.payer('cus_3');
    h.stripe.invoiceDetails.set('in_3', { chargeId: 'ch_3', paymentIntentId: 'pi_3', cardFingerprint: 'fp_B', refundedAmount: 0, disputed: false });
    await h.sync.handleEvent(h.event('invoice.paid', invoice('in_3', 'cus_3')), null);
    expect(await h.sync.handleEvent(h.event('charge.refunded', { id: 'ch_3', payment_intent: 'pi_3', amount_refunded: 1000 }), null)).toMatchObject({ result: 'processed' });
    expect(await h.sync.handleEvent(h.event('charge.refunded', { id: 'ch_3', payment_intent: 'pi_3', amount_refunded: 4602 }), null)).toMatchObject({ result: 'processed' });
    // An older event delivered late never lowers it.
    await h.sync.handleEvent(h.event('charge.refunded', { id: 'ch_3', payment_intent: 'pi_3', amount_refunded: 1000 }), null);
    await h.sync.handleEvent(h.event('charge.dispute.created', { id: 'dp_1', charge: 'ch_3', payment_intent: 'pi_3', created: PAID_AT + 100 }), null);
    await h.sync.handleEvent(h.event('charge.dispute.created', { id: 'dp_2', charge: 'ch_3', payment_intent: 'pi_3', created: PAID_AT + 900 }), null);
    expect((await h.store.billingInvoices.listByUser(userId))[0]).toMatchObject({ refundedAmount: 4602, disputedAt: new Date((PAID_AT + 100) * 1000) });
  });

  it('AC2: a refund that came before its invoice is read with the invoice; an unknown charge changes nothing', async () => {
    const h = await harness();
    const userId = await h.payer('cus_4');
    expect(await h.sync.handleEvent(h.event('charge.refunded', { id: 'ch_4', payment_intent: 'pi_4', amount_refunded: 500 }), null)).toMatchObject({ result: 'noop' });
    h.stripe.invoiceDetails.set('in_4', { chargeId: 'ch_4', paymentIntentId: 'pi_4', cardFingerprint: 'fp_C', refundedAmount: 500, disputed: false });
    await h.sync.handleEvent(h.event('invoice.paid', invoice('in_4', 'cus_4')), null);
    expect((await h.store.billingInvoices.listByUser(userId))[0]).toMatchObject({ refundedAmount: 500 });
  });

  it('a details read Stripe refuses leaves them empty; a transient one makes Stripe redeliver', async () => {
    const h = await harness();
    const userId = await h.payer('cus_5');
    h.stripe.failNext(1, false);
    expect(await h.sync.handleEvent(h.event('invoice.paid', { ...invoice('in_5', 'cus_5'), parent: null }), null)).toMatchObject({ status: 200, result: 'processed' });
    expect((await h.store.billingInvoices.listByUser(userId))[0]).toMatchObject({ providerChargeId: null, cardFingerprint: null });
    h.stripe.failNext(1, true);
    expect(await h.sync.handleEvent(h.event('invoice.paid', { ...invoice('in_6', 'cus_5'), parent: null }), null)).toMatchObject({ status: 500 });
  });

  it('AC4: the first paid invoice moves a referral to PAYING with its paid time; an active subscription alone does not', async () => {
    const h = await harness();
    const partner = await h.person();
    const userId = await h.person();
    await h.store.partners.record({ referredUserId: userId, partnerUserId: partner, partnerKey: 'k', partnerLinkId: null, source: 'PARTNER_LINK', status: 'SIGNED_UP', voidReason: null, expiresAt: new Date(NOW.getTime() + 90 * 86_400_000), at: NOW });
    h.stripe.customers.set('cus_6', stripeObjects.customer('cus_6', { mutaba3a_user_id: userId }));
    h.stripe.subscriptions.set('sub_cus_6', stripeObjects.subscription({ id: 'sub_cus_6', customer: 'cus_6', product: 'prod_F' }));
    await h.sync.handleEvent(h.event('customer.subscription.created', { id: 'sub_cus_6' }), null);
    expect((await h.store.partners.referralOf(userId))?.status).toBe('SIGNED_UP');
    await h.sync.handleEvent(h.event('invoice.paid', invoice('in_7', 'cus_6')), null);
    expect(await h.store.partners.referralOf(userId)).toMatchObject({ status: 'PAYING', paidAt: new Date(PAID_AT * 1000) });
  });
});

describe('MUT-581 the backfill (AC3)', () => {
  it('a dry run writes nothing; --apply writes each paid invoice once; a second run writes nothing new', async () => {
    const h = await harness();
    const userId = await h.payer('cus_7');
    h.stripe.paidInvoices.push(invoice('in_a', 'cus_7') as unknown as Stripe.Invoice, invoice('in_b', 'cus_7', { amount_paid: 0 }) as unknown as Stripe.Invoice);
    h.stripe.invoiceDetails.set('in_a', { chargeId: 'ch_a', paymentIntentId: null, cardFingerprint: 'fp_D', refundedAmount: 0, disputed: false });
    const deps = { store: h.store, gateway: h.stripe, logger: pino({ level: 'silent' }), now: () => NOW };
    expect(await backfillPaidInvoices(deps, h.stripe.listPaidInvoices(), false)).toEqual({ read: 2, paid: 1, missing: 1, written: 0 });
    expect(await h.store.billingInvoices.listByUser(userId)).toEqual([]);
    expect(await backfillPaidInvoices(deps, h.stripe.listPaidInvoices(), true)).toEqual({ read: 2, paid: 1, missing: 1, written: 1 });
    expect(await backfillPaidInvoices(deps, h.stripe.listPaidInvoices(), true)).toEqual({ read: 2, paid: 1, missing: 0, written: 0 });
    expect(await h.store.billingInvoices.listByUser(userId)).toHaveLength(1);
  });
});
