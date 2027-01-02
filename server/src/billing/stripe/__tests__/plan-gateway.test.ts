import { describe, expect, it } from 'vitest';
import { CATALOG_FAILURE_TTL_MS, CATALOG_TTL_MS, CHECKOUT_BUDGET } from '../checkout-gateway.js';
import { STRIPE_API_VERSION, StripeGatewayError } from '../gateway.js';
import { createPlanGateway } from '../plan-gateway.js';
import { fakeStripe, type SeenRequest } from './fake-http.js';

/**
 * MUT-531 (plan §2.2, D1, D4, R1, R2): the plan door under the real SDK and a fake fetch. Pinned here: the paid-invoice
 * count and its cache, the preview's and the switch's bodies (one proration date, no discount, pending_if_incomplete),
 * and how an unpaid switch invoice is told apart.
 */
const KEY = 'rk_test_mut531_fixture_key';
const T0 = new Date('2026-11-02T09:00:00.000Z');
const PRORATION = new Date('2026-11-02T09:00:00.000Z');
const list = (data: unknown[]) => ({ object: 'list', has_more: false, data });
const invoice = (amountPaid: number) => ({ id: `in_${amountPaid}_${Math.random()}`, object: 'invoice', amount_paid: amountPaid, status: 'paid' });
const route = (s: SeenRequest) => `${s.method} ${s.path}`;

function gatewayWith(respond: Parameters<typeof fakeStripe>[0], clock = { now: T0 }) {
  const fake = fakeStripe(respond);
  return { ...fake, clock, gateway: createPlanGateway({ secretKey: KEY, ...CHECKOUT_BUDGET, now: () => clock.now, httpClient: fake.httpClient }) };
}

const subscription = (over: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  object: 'subscription',
  customer: 'cus_1',
  status: 'active',
  cancel_at_period_end: false,
  cancel_at: null,
  discounts: [],
  pause_collection: null,
  pending_update: null,
  latest_invoice: 'in_latest',
  billing_cycle_anchor: 1_784_000_000,
  automatic_tax: { enabled: true },
  schedule: null,
  metadata: {},
  items: {
    object: 'list',
    data: [
      {
        id: 'si_1',
        current_period_start: 1_790_000_000,
        current_period_end: 1_792_000_000,
        price: { id: 'price_m', lookup_key: 'freelancer_list_monthly_ils', currency: 'ils', unit_amount: 2900, product: 'prod_F', tax_behavior: 'exclusive' },
      },
    ],
  },
  ...over,
});
const SWITCH = { subscriptionId: 'sub_1', customer: 'cus_1', itemId: 'si_1', yearlyPriceId: 'price_y', prorationDate: PRORATION, automaticTax: false };

describe('PlanGateway.planOf', () => {
  it('reads the item, discount, pause and cancel state Stripe holds now', async () => {
    const discounts = [{ id: 'di_1', object: 'discount', source: { type: 'coupon', coupon: 'mtb3a_stay_monthly_50' } }];
    const pause = { behavior: 'void', resumes_at: 1_795_000_000 };
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription({ discounts, pause_collection: pause, metadata: { mutaba3a_pause_from: '2026-09-21T08:53:20.000Z' } }) }));
    expect(await gateway.planOf('sub_1')).toEqual({
      id: 'sub_1',
      customer: 'cus_1',
      status: 'active',
      itemId: 'si_1',
      lookupKey: 'freelancer_list_monthly_ils',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date(1_792_000_000 * 1000),
      discounted: true,
      paused: true,
      clockNow: null,
      billingCycleAnchor: new Date(1_784_000_000 * 1000),
      price: { id: 'price_m', currency: 'ils', productId: 'prod_F', unitAmount: 2900, taxBehavior: 'exclusive' },
      couponIds: ['mtb3a_stay_monthly_50'],
      discountIds: ['di_1'],
      pause: { from: new Date('2026-09-21T08:53:20.000Z'), resumesAt: new Date(1_795_000_000 * 1000) },
      automaticTax: true,
      taxRateIds: [],
      scheduleId: null,
      managedBySchedule: false,
    });
    expect(seen.map(route)).toEqual(['GET /v1/subscriptions/sub_1']);
    expect([seen[0]!.query.get('expand[0]'), seen[0]!.query.get('expand[1]')]).toEqual(['test_clock', 'discounts']);
    expect(seen[0]!.headers.get('stripe-version')).toBe(STRIPE_API_VERSION);
  });
});

describe('PlanGateway.planOf on a sandbox test clock', () => {
  it('reads the clock’s frozen time, which the switch prorates at', async () => {
    const { gateway } = gatewayWith(() => ({ status: 200, body: subscription({ test_clock: { id: 'clock_1', object: 'test_helpers.test_clock', frozen_time: 1_790_000_000 } }) }));
    expect((await gateway.planOf('sub_1')).clockNow).toEqual(new Date(1_790_000_000 * 1000));
  });
});

describe('PlanGateway.paidInvoiceCount (R1)', () => {
  it('counts paid invoices that took money, never the ₪0 trial invoice', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: list([invoice(0), invoice(2900)]) }));
    expect(await gateway.paidInvoiceCount('sub_1')).toBe(1);
    expect(seen[0]!.query.get('subscription')).toBe('sub_1');
    expect(seen[0]!.query.get('status')).toBe('paid');
  });

  it('keeps a count of 2 for good, and asks again for a lower one only after the catalog TTL', async () => {
    let answer = [invoice(2900)];
    const { gateway, seen, clock } = gatewayWith(() => ({ status: 200, body: list(answer) }));
    expect(await gateway.paidInvoiceCount('sub_1')).toBe(1);
    clock.now = new Date(T0.getTime() + CATALOG_TTL_MS - 1);
    expect(await gateway.paidInvoiceCount('sub_1')).toBe(1);
    expect(seen).toHaveLength(1);
    answer = [invoice(2900), invoice(2900)];
    clock.now = new Date(T0.getTime() + CATALOG_TTL_MS);
    expect(await gateway.paidInvoiceCount('sub_1')).toBe(2);
    clock.now = new Date(T0.getTime() + 100 * CATALOG_TTL_MS);
    expect(await gateway.paidInvoiceCount('sub_1')).toBe(2);
    expect(seen).toHaveLength(2);
  });

  it('answers a failure again for a minute, and `fresh` always asks Stripe', async () => {
    let fail = true;
    const { gateway, seen, clock } = gatewayWith(() => (fail ? { status: 500, body: { error: { type: 'api_error' } } } : { status: 200, body: list([invoice(2900), invoice(2900)]) }));
    await expect(gateway.paidInvoiceCount('sub_1')).rejects.toBeInstanceOf(StripeGatewayError);
    const failedCalls = seen.length;
    fail = false;
    await expect(gateway.paidInvoiceCount('sub_1')).rejects.toBeInstanceOf(StripeGatewayError);
    expect(seen).toHaveLength(failedCalls);
    expect(await gateway.paidInvoiceCount('sub_1', { fresh: true })).toBe(2);
    clock.now = new Date(T0.getTime() + CATALOG_FAILURE_TTL_MS);
    expect(await gateway.paidInvoiceCount('sub_1')).toBe(2);
  });
});

describe('PlanGateway.previewYearlySwitch (D1)', () => {
  it("previews the item's move to the yearly price at the given proration date, and reads what is due today", async () => {
    // The spike's shape: a credit for the month's unused part, and the year from today to the billing day's anniversary.
    const lines = list([
      { object: 'line_item', amount: -2888, period: { start: 1_793_635_257, end: 1_796_216_577 } },
      { object: 'line_item', amount: 26527, period: { start: 1_793_635_257, end: 1_822_482_177 } },
    ]);
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: { object: 'invoice', amount_due: 23639, currency: 'ils', lines } }));
    expect(await gateway.previewYearlySwitch(SWITCH)).toEqual({ amountDue: 23639, currency: 'ILS', renewsOn: new Date(1_822_482_177 * 1000) });
    const call = seen[0]!;
    expect(route(call)).toBe('POST /v1/invoices/create_preview');
    expect(call.form.get('customer')).toBe('cus_1');
    expect(call.form.get('subscription')).toBe('sub_1');
    expect(call.form.get('subscription_details[items][0][id]')).toBe('si_1');
    expect(call.form.get('subscription_details[items][0][price]')).toBe('price_y');
    expect(call.form.get('subscription_details[proration_behavior]')).toBe('always_invoice');
    expect(call.form.get('subscription_details[proration_date]')).toBe(String(PRORATION.getTime() / 1000));
  });
});

describe('PlanGateway.switchToYearly (D1, D4, R2)', () => {
  it('moves the item to the yearly price with the previewed proration date, no discount, and an idempotency key', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription({ items: { object: 'list', data: [{ id: 'si_1', current_period_end: 1_823_000_000, price: { id: 'price_y' } }] } }) }));
    expect(await gateway.switchToYearly(SWITCH)).toEqual({ outcome: 'switched', currentPeriodEnd: new Date(1_823_000_000 * 1000) });
    const call = seen[0]!;
    expect(route(call)).toBe('POST /v1/subscriptions/sub_1');
    expect(call.form.get('items[0][id]')).toBe('si_1');
    expect(call.form.get('items[0][price]')).toBe('price_y');
    expect(call.form.get('proration_behavior')).toBe('always_invoice');
    expect(call.form.get('proration_date')).toBe(String(PRORATION.getTime() / 1000));
    expect(call.form.get('payment_behavior')).toBe('pending_if_incomplete');
    expect([...call.form.keys()].some((k) => k.startsWith('discounts') || k.startsWith('coupon') || k.startsWith('promotion'))).toBe(false);
    expect(call.headers.get('idempotency-key')).toBe(`mut531-switch-sub_1-price_y-${PRORATION.getTime() / 1000}`);
  });

  it('a payment waiting for 3-D Secure comes back with Stripe’s invoice page (R2)', async () => {
    const { gateway, seen } = gatewayWith((request) =>
      request.path === '/v1/subscriptions/sub_1'
        ? { status: 200, body: subscription({ pending_update: { expires_at: 1 }, latest_invoice: 'in_9' }) }
        : { status: 200, body: { id: 'in_9', object: 'invoice', hosted_invoice_url: 'https://invoice.stripe.com/i/acct_1/in_9', payments: list([{ payment: { payment_intent: { id: 'pi_1', object: 'payment_intent', status: 'requires_action' } } }]) } },
    );
    expect(await gateway.switchToYearly(SWITCH)).toEqual({ outcome: 'payment-needs-action', hostedInvoiceUrl: 'https://invoice.stripe.com/i/acct_1/in_9' });
    expect(seen[1]!.query.get('expand[0]')).toBe('payments.data.payment.payment_intent');
  });

  it('a declined card leaves the plan monthly and says so', async () => {
    const { gateway } = gatewayWith((request) =>
      request.path === '/v1/subscriptions/sub_1'
        ? { status: 200, body: subscription({ pending_update: { expires_at: 1 }, latest_invoice: 'in_9' }) }
        : { status: 200, body: { id: 'in_9', object: 'invoice', hosted_invoice_url: 'https://invoice.stripe.com/i/x', payments: list([{ payment: { payment_intent: { id: 'pi_1', object: 'payment_intent', status: 'requires_payment_method' } } }]) } },
    );
    expect(await gateway.switchToYearly(SWITCH)).toEqual({ outcome: 'payment-failed' });
  });

  it('a Stripe refusal surfaces as a gateway error, not a switch', async () => {
    const { gateway } = gatewayWith(() => ({ status: 400, body: { error: { type: 'invalid_request_error', code: 'resource_missing', param: 'items[0][price]' } } }));
    await expect(gateway.switchToYearly(SWITCH)).rejects.toMatchObject({ code: 'resource_missing', transient: false });
  });
});

/** MUT-532 (plan §2.2, D6–D8, D11; spike: mut-532-pause-spike-result.md). */
describe('PlanGateway.schedulePause (D6)', () => {
  it('voids collection until resumes_at and names its own start in the metadata, with an idempotency key', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription() }));
    const from = new Date('2026-12-02T13:00:00.000Z');
    const resumesAt = new Date('2027-02-02T12:00:00.000Z');
    await gateway.schedulePause({ subscriptionId: 'sub_1', from, resumesAt, months: 2 });
    const call = seen[0]!;
    expect(route(call)).toBe('POST /v1/subscriptions/sub_1');
    expect(call.form.get('pause_collection[behavior]')).toBe('void');
    expect(call.form.get('pause_collection[resumes_at]')).toBe(String(resumesAt.getTime() / 1000));
    expect(call.form.get('metadata[mutaba3a_pause_from]')).toBe('2026-12-02T13:00:00.000Z');
    expect(call.form.get('metadata[mutaba3a_pause_months]')).toBe('2');
    expect(call.headers.get('idempotency-key')).toBe(`mut532-pause-sub_1-${resumesAt.getTime() / 1000}`);
  });
});

describe('PlanGateway.endPause (D7)', () => {
  it('before it starts: clears the pause and its metadata, and charges nothing', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription() }));
    expect(await gateway.endPause({ subscriptionId: 'sub_1', mode: 'undo' })).toEqual({ outcome: 'undone' });
    expect(seen.map(route)).toEqual(['POST /v1/subscriptions/sub_1']);
    expect(seen[0]!.form.get('pause_collection')).toBe('');
    expect(seen[0]!.form.get('metadata[mutaba3a_pause_from]')).toBe('');
    expect(seen[0]!.form.get('metadata[mutaba3a_pause_months]')).toBe('');
    expect(seen[0]!.form.has('billing_cycle_anchor[type]')).toBe(false);
  });

  it('Resume now: restarts the cycle today, then charges the month as its own invoice on the subscription (the spike)', async () => {
    const restarted = subscription({ items: { object: 'list', data: [{ id: 'si_1', current_period_start: 1_796_000_000, current_period_end: 1_798_600_000, price: subscription().items.data[0]!.price }] } });
    const { gateway, seen } = gatewayWith((request) => {
      if (request.path === '/v1/subscriptions/sub_1') return { status: 200, body: restarted };
      if (request.path === '/v1/invoiceitems') return { status: 200, body: { id: 'ii_1', object: 'invoiceitem' } };
      if (request.path === '/v1/invoices') return { status: 200, body: { id: 'in_resume', object: 'invoice', status: 'draft' } };
      if (request.path === '/v1/invoices/in_resume/finalize') return { status: 200, body: { id: 'in_resume', object: 'invoice', status: 'open' } };
      return { status: 200, body: { id: 'in_resume', object: 'invoice', status: 'paid', amount_paid: 2900 } };
    });
    expect(await gateway.endPause({ subscriptionId: 'sub_1', mode: 'now' })).toEqual({ outcome: 'charged' });
    expect(seen.map(route)).toEqual(['POST /v1/subscriptions/sub_1', 'POST /v1/invoiceitems', 'POST /v1/invoices', 'POST /v1/invoices/in_resume/finalize', 'POST /v1/invoices/in_resume/pay']);
    const [restart, item, invoice] = seen;
    expect(restart!.form.get('pause_collection')).toBe('');
    expect(restart!.form.get('billing_cycle_anchor[type]')).toBe('now');
    expect(restart!.form.get('proration_behavior')).toBe('none');
    expect(item!.form.get('customer')).toBe('cus_1');
    expect(item!.form.get('subscription')).toBe('sub_1');
    expect(item!.form.get('price_data[currency]')).toBe('ils');
    expect(item!.form.get('price_data[product]')).toBe('prod_F');
    expect(item!.form.get('price_data[unit_amount]')).toBe('2900');
    expect(item!.form.get('price_data[tax_behavior]')).toBe('exclusive');
    expect(item!.form.get('period[start]')).toBe('1796000000');
    expect(item!.form.get('period[end]')).toBe('1798600000');
    expect(invoice!.form.get('subscription')).toBe('sub_1');
    expect(invoice!.form.get('auto_advance')).toBe('true');
    expect(invoice!.form.get('automatic_tax[enabled]')).toBe('false');
    expect(restart!.headers.get('idempotency-key')).toMatch(/^mut532-resume-sub_1-\d+$/);
    expect(item!.headers.get('idempotency-key')).toBe(restart!.headers.get('idempotency-key')!.replace('resume', 'resume-item'));
  });

  it('Resume now with a declined card: the plan is restarted and Stripe retries the invoice (past_due, GRACE)', async () => {
    const restarted = subscription();
    const { gateway } = gatewayWith((request) => {
      if (request.path === '/v1/subscriptions/sub_1') return { status: 200, body: restarted };
      if (request.path === '/v1/invoices/in_resume/pay') return { status: 402, body: { error: { type: 'card_error', code: 'card_declined' } } };
      if (request.path === '/v1/invoices/in_resume') return { status: 200, body: { id: 'in_resume', object: 'invoice', status: 'open', payments: list([]) } };
      return { status: 200, body: { id: request.path === '/v1/invoiceitems' ? 'ii_1' : 'in_resume', object: 'invoice', status: 'open' } };
    });
    expect(await gateway.endPause({ subscriptionId: 'sub_1', mode: 'now' })).toEqual({ outcome: 'payment-failed' });
  });
});

describe('PlanGateway cancel and keep (D8)', () => {
  it('cancels at the period end with Stripe\'s feedback and the comment', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription({ cancel_at_period_end: true }) }));
    expect(await gateway.cancelAtPeriodEnd({ subscriptionId: 'sub_1', feedback: 'too_expensive', comment: 'Too much for now' })).toEqual({ endsOn: new Date(1_792_000_000 * 1000) });
    const call = seen[0]!;
    expect(call.form.get('cancel_at_period_end')).toBe('true');
    expect(call.form.get('cancellation_details[feedback]')).toBe('too_expensive');
    expect(call.form.get('cancellation_details[comment]')).toBe('Too much for now');
    expect(call.headers.get('idempotency-key')).toMatch(/^mut532-cancel-sub_1-\d+$/);
  });

  it('sends no comment when there is none', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription({ cancel_at_period_end: true }) }));
    await gateway.cancelAtPeriodEnd({ subscriptionId: 'sub_1', feedback: 'other', comment: null });
    expect(seen[0]!.form.has('cancellation_details[comment]')).toBe(false);
  });

  it('Keep my plan clears the cancel, the portal\'s cancel_at form included (one call clears both: the probe)', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription() }));
    await gateway.keepPlan('sub_1');
    expect(seen[0]!.form.get('cancel_at_period_end')).toBe('false');
  });
});

describe('PlanGateway.applyCoupon (D11)', () => {
  it('puts the coupon on the subscription, once, with an idempotency key', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription() }));
    await gateway.applyCoupon('sub_1', 'mtb3a_stay_monthly_50');
    expect(seen[0]!.form.get('discounts[0][coupon]')).toBe('mtb3a_stay_monthly_50');
    expect(seen[0]!.headers.get('idempotency-key')).toBe('mut532-stay-sub_1-mtb3a_stay_monthly_50');
  });
});

describe('PlanGateway.failedPaymentOf (MUT-533 D2)', () => {
  const openInvoice = (id: string, created: number, over: Record<string, unknown> = {}) => ({
    id,
    object: 'invoice',
    status: 'open',
    created,
    attempted: true,
    attempt_count: 2,
    next_payment_attempt: 1_792_500_000,
    status_transitions: { finalized_at: created + 3600 },
    ...over,
  });
  const withIntent = (id: string, status: string) => ({ id, object: 'invoice', payments: list([{ payment: { payment_intent: { id: 'pi_1', object: 'payment_intent', status } } }]) });

  it('the oldest open invoice a payment was attempted on is the episode; its first attempt is when it was finalized', async () => {
    const { gateway, seen } = gatewayWith((request) => {
      if (request.path === '/v1/subscriptions/sub_1') return { status: 200, body: subscription({ status: 'past_due' }) };
      if (request.path === '/v1/invoices') return { status: 200, body: list([openInvoice('in_new', 1_792_000_000), openInvoice('in_old', 1_789_000_000), openInvoice('in_draft', 1_788_000_000, { attempted: false })]) };
      return { status: 200, body: withIntent('in_old', 'requires_payment_method') };
    });
    expect(await gateway.failedPaymentOf('sub_1')).toEqual({
      status: 'past_due',
      episode: { invoiceId: 'in_old', attemptCount: 2, nextPaymentAttempt: new Date(1_792_500_000_000), firstFailedAt: new Date(1_789_003_600_000), needsAuthentication: false },
    });
    expect(seen.map(route)).toEqual(['GET /v1/subscriptions/sub_1', 'GET /v1/invoices', 'GET /v1/invoices/in_old']);
    expect(seen[1]!.query.get('subscription')).toBe('sub_1');
    expect(seen[1]!.query.get('status')).toBe('open');
    // R1: Stripe refuses more than 4 levels; the intent is read from the invoice, never from the subscription.
    const expand = seen[2]!.query.get('expand[0]')!;
    expect(expand).toBe('payments.data.payment.payment_intent');
    expect(expand.split('.').length).toBeLessThanOrEqual(4);
  });

  it('a payment the bank wants confirmed (3-D Secure) says so; no retry is booked for it', async () => {
    const { gateway } = gatewayWith((request) => {
      if (request.path === '/v1/subscriptions/sub_1') return { status: 200, body: subscription({ status: 'past_due' }) };
      if (request.path === '/v1/invoices') return { status: 200, body: list([openInvoice('in_9', 1_789_000_000, { attempt_count: 0, next_payment_attempt: null })]) };
      return { status: 200, body: withIntent('in_9', 'requires_action') };
    });
    expect((await gateway.failedPaymentOf('sub_1'))?.episode).toMatchObject({ invoiceId: 'in_9', needsAuthentication: true, nextPaymentAttempt: null });
  });

  it('a subscription no longer past_due costs one read; no open attempted invoice is no episode', async () => {
    const active = gatewayWith(() => ({ status: 200, body: subscription({ status: 'active' }) }));
    expect(await active.gateway.failedPaymentOf('sub_1')).toEqual({ status: 'active', episode: null });
    expect(active.seen).toHaveLength(1);
    const settled = gatewayWith((request) => (request.path === '/v1/invoices' ? { status: 200, body: list([]) } : { status: 200, body: subscription({ status: 'past_due' }) }));
    expect(await settled.gateway.failedPaymentOf('sub_1')).toEqual({ status: 'past_due', episode: null });
  });

  it('a subscription Stripe no longer has is null', async () => {
    const { gateway } = gatewayWith(() => ({ status: 404, body: { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such subscription' } } }));
    expect(await gateway.failedPaymentOf('sub_1')).toBeNull();
  });
});

describe('PlanGateway.retryPayment (MUT-533 D5)', () => {
  it('pays the open invoice on the customer’s default card, once per attempt count (a double press replays)', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: { id: 'in_1', object: 'invoice', status: 'paid' } }));
    expect(await gateway.retryPayment('in_1', 3)).toEqual({ outcome: 'paid', hostedInvoiceUrl: null });
    expect(seen.map(route)).toEqual(['POST /v1/invoices/in_1/pay']);
    expect(seen[0]!.headers.get('idempotency-key')).toBe('mut533-card-retry-in_1-3');
  });

  it('a declined card is an outcome, not an error', async () => {
    const { gateway } = gatewayWith(() => ({ status: 402, body: { error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.' } } }));
    expect(await gateway.retryPayment('in_1', 3)).toEqual({ outcome: 'declined', hostedInvoiceUrl: null });
  });

  it('a payment the bank wants confirmed comes back with Stripe’s invoice page', async () => {
    const { gateway } = gatewayWith((request) =>
      request.method === 'POST'
        ? { status: 402, body: { error: { type: 'card_error', code: 'invoice_payment_intent_requires_action', message: 'Action required' } } }
        : { status: 200, body: { id: 'in_1', object: 'invoice', hosted_invoice_url: 'https://invoice.stripe.com/i/acct_1/in_1' } },
    );
    expect(await gateway.retryPayment('in_1', 3)).toEqual({ outcome: 'needs-action', hostedInvoiceUrl: 'https://invoice.stripe.com/i/acct_1/in_1' });
  });
});

describe('MUT-750 (ADR-290): the Israeli VAT survives every item change', () => {
  const ilItem = { id: 'si_1', current_period_end: 1_823_000_000, price: { id: 'price_y' }, tax_rates: [{ id: 'txr_il', object: 'tax_rate', percentage: 18 }] };

  it("planOf reads the item's tax rates", async () => {
    const { gateway } = gatewayWith(() => ({ status: 200, body: subscription({ automatic_tax: { enabled: false }, items: { object: 'list', data: [{ ...ilItem, price: { id: 'price_m', lookup_key: 'solo_list_monthly_ils', currency: 'ils', unit_amount: 3900, product: 'prod_S', tax_behavior: 'exclusive' } }] } }) }));
    expect(await gateway.planOf('sub_1')).toMatchObject({ taxRateIds: ['txr_il'], automaticTax: false });
  });

  it('retax into Israel: the rate on the item, Stripe Tax off, no proration, keyed on the country', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription() }));
    await gateway.retax({ subscriptionId: 'sub_1', itemId: 'si_1', country: 'IL', taxRates: ['txr_il'] });
    const call = seen[0]!;
    expect(route(call)).toBe('POST /v1/subscriptions/sub_1');
    expect(call.form.get('items[0][id]')).toBe('si_1');
    expect(call.form.get('items[0][tax_rates][0]')).toBe('txr_il');
    expect(call.form.get('automatic_tax[enabled]')).toBe('false');
    expect(call.form.get('proration_behavior')).toBe('none');
    expect(call.headers.get('idempotency-key')).toMatch(/^mut750-retax-sub_1-IL-\d+$/);
  });

  it('retax out of Israel: the rate cleared, Stripe Tax off', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription() }));
    await gateway.retax({ subscriptionId: 'sub_1', itemId: 'si_1', country: 'JO', taxRates: [] });
    expect(seen[0]!.form.get('items[0][tax_rates]')).toBe('');
    expect(seen[0]!.form.get('automatic_tax[enabled]')).toBe('false');
  });
});

describe('MUT-2740: no change of plan leaves Stripe’s automatic tax on', () => {
  const answering = () => gatewayWith((r) => (r.path === '/v1/invoices/create_preview' ? { status: 200, body: { object: 'invoice', amount_due: 1, currency: 'ils', lines: list([]) } } : { status: 200, body: subscription() }));
  const CHANGES = [
    ['the yearly switch', (g: ReturnType<typeof answering>['gateway'], automaticTax: boolean) => g.switchToYearly({ ...SWITCH, automaticTax })],
    ['an upgrade', (g: ReturnType<typeof answering>['gateway'], automaticTax: boolean) => g.changePlan({ ...SWITCH, automaticTax, plan: 'business' })],
  ] as const;
  it.each(CHANGES)('%s turns it off first, in a call of its own: a change that waits for its payment can’t carry it', async (_, change) => {
    const { gateway, seen } = answering();
    await change(gateway, true);
    expect(seen.map(route)).toEqual(['POST /v1/subscriptions/sub_1', 'POST /v1/subscriptions/sub_1']);
    expect(Object.fromEntries(seen[0]!.form)).toEqual({ 'automatic_tax[enabled]': 'false', proration_behavior: 'none' });
    expect(seen[1]!.form.get('payment_behavior')).toBe('pending_if_incomplete');
    expect([...seen[1]!.form.keys()].some((k) => k.startsWith('automatic_tax'))).toBe(false);
  });
  it.each(CHANGES)('%s of one that has it off is one call, as before', async (_, change) => {
    const { gateway, seen } = answering();
    await change(gateway, false);
    expect(seen).toHaveLength(1);
  });
  it('nothing changes when it can’t be turned off', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 400, body: { error: { type: 'invalid_request_error', message: 'no' } } }));
    await expect(gateway.switchToYearly({ ...SWITCH, automaticTax: true })).rejects.toBeInstanceOf(StripeGatewayError);
    expect(seen).toHaveLength(1);
  });
  it('the preview is priced without it, so it says what the change charges', async () => {
    const { gateway, seen } = answering();
    await gateway.previewYearlySwitch({ ...SWITCH, automaticTax: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.form.get('automatic_tax[enabled]')).toBe('false');
  });
  it('a downgrade has it off in both phases', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: { id: 'sub_sched_1', object: 'subscription_schedule', phases: [{ start_date: 1_790_000_000, end_date: 1_792_000_000 }] } }));
    await gateway.scheduleDowngrade({ subscriptionId: 'sub_1', currentPriceId: 'a', targetPriceId: 'b', interval: 'month', periodEnd: new Date('2026-12-15T00:00:00Z'), plan: 'solo', taxRates: [] });
    expect([0, 1].map((i) => seen[1]!.form.get(`phases[${i}][automatic_tax][enabled]`))).toEqual(['false', 'false']);
  });
});

describe('MUT-734 (ADR-291): plan changes through Stripe', () => {
  it('an upgrade moves the item at the proration date, charged now, naming no tax rates, keyed', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: subscription() }));
    expect(await gateway.changePlan({ ...SWITCH, yearlyPriceId: 'price_business_m', taxRates: ['txr_il'], plan: 'business' })).toMatchObject({ outcome: 'switched' });
    const call = seen[0]!;
    expect(route(call)).toBe('POST /v1/subscriptions/sub_1');
    expect(call.form.get('items[0][price]')).toBe('price_business_m');
    expect([...call.form.keys()].some((k) => k.includes('tax_rates'))).toBe(false);
    expect(call.form.get('proration_behavior')).toBe('always_invoice');
    expect(call.form.get('payment_behavior')).toBe('pending_if_incomplete');
    expect(call.form.get('metadata[mutaba3a_plan]')).toBe('business');
    expect(call.headers.get('idempotency-key')).toBe(`mut734-up-sub_1-price_business_m-${PRORATION.getTime() / 1000}`);
  });

  it('a downgrade schedules two phases: the current price to the period end, then the lower one, released after', async () => {
    const END = new Date('2026-12-15T00:00:00Z');
    const { gateway, seen } = gatewayWith((request) =>
      request.path === '/v1/subscription_schedules'
        ? { status: 200, body: { id: 'sub_sched_1', object: 'subscription_schedule', phases: [{ start_date: 1_790_000_000, end_date: 1_792_000_000 }] } }
        : { status: 200, body: { id: 'sub_sched_1', object: 'subscription_schedule', phases: [] } },
    );
    expect(await gateway.scheduleDowngrade({ subscriptionId: 'sub_1', currentPriceId: 'price_business_m', targetPriceId: 'price_solo_m', interval: 'month', periodEnd: END, plan: 'solo', taxRates: [] })).toEqual({ scheduleId: 'sub_sched_1' });
    expect(seen.map(route)).toEqual(['POST /v1/subscription_schedules', 'POST /v1/subscription_schedules/sub_sched_1']);
    expect(seen[0]!.form.get('from_subscription')).toBe('sub_1');
    const phases = seen[1]!.form;
    expect(phases.get('end_behavior')).toBe('release');
    expect(phases.get('phases[0][items][0][price]')).toBe('price_business_m');
    expect(phases.get('phases[0][start_date]')).toBe('1790000000');
    expect(phases.get('phases[0][end_date]')).toBe(String(END.getTime() / 1000));
    expect(phases.get('phases[1][items][0][price]')).toBe('price_solo_m');
    expect(phases.get('phases[1][duration][interval]')).toBe('month');
    expect(phases.get('phases[1][metadata][mutaba3a_plan]')).toBe('solo');
    expect([...phases.keys()].some((k) => k.includes('tax_rates'))).toBe(false);
  });

  it('MUT-703 (§13 Q7, spike S1b): an upgrade that drops the running discount says so in the preview and the update alike', async () => {
    const { gateway, seen } = gatewayWith((request) =>
      request.path === '/v1/invoices/create_preview' ? { status: 200, body: { object: 'invoice', amount_due: 3333, currency: 'ils', lines: list([]) } } : { status: 200, body: subscription() },
    );
    await gateway.previewYearlySwitch({ ...SWITCH, yearlyPriceId: 'price_business_m', dropDiscounts: true });
    await gateway.changePlan({ ...SWITCH, yearlyPriceId: 'price_business_m', plan: 'business', dropDiscounts: true });
    expect(seen.map((s) => s.form.get('discounts'))).toEqual(['', '']);
    // Without a discount to drop, neither call names discounts (the switch to yearly never does, D4).
    await gateway.previewYearlySwitch(SWITCH);
    await gateway.changePlan({ ...SWITCH, plan: 'business' });
    expect(seen.slice(2).map((s) => [...s.form.keys()].some((k) => k.startsWith('discounts')))).toEqual([false, false]);
  });

  it('MUT-703 (spike S2): a downgrade carries the running discount into both phases, so it runs to its own end', async () => {
    const END = new Date('2026-12-15T00:00:00Z');
    const { gateway, seen } = gatewayWith((request) =>
      request.path === '/v1/subscription_schedules'
        ? { status: 200, body: { id: 'sub_sched_1', object: 'subscription_schedule', phases: [{ start_date: 1_790_000_000, end_date: 1_792_000_000 }] } }
        : { status: 200, body: { id: 'sub_sched_1', object: 'subscription_schedule', phases: [] } },
    );
    await gateway.scheduleDowngrade({ subscriptionId: 'sub_1', currentPriceId: 'price_business_m', targetPriceId: 'price_solo_m', interval: 'month', periodEnd: END, plan: 'solo', taxRates: [], discountIds: ['di_1'] });
    const phases = seen[1]!.form;
    expect(phases.get('phases[0][discounts][0][discount]')).toBe('di_1');
    expect(phases.get('phases[1][discounts][0][discount]')).toBe('di_1');
  });

  it('undo releases the schedule', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: { id: 'sub_sched_1', object: 'subscription_schedule' } }));
    await gateway.releaseSchedule('sub_sched_1');
    expect(route(seen[0]!)).toBe('POST /v1/subscription_schedules/sub_sched_1/release');
  });
});

/**
 * MUT-2750 (ADR-844). Stripe here is a small copy of what its sandbox did on 2026-12-30 and of what its page on pending
 * updates says: `tax_rates` is refused with `pending_if_incomplete`, an item keeps its rate when none is sent, and nothing
 * of a change is applied until its invoice is paid.
 */
describe('MUT-2750: a change of plan of a subscription with our rate', () => {
  type Card = 'succeeded' | 'requires_action' | 'requires_payment_method';
  const rate = (id: string) => ({ id, object: 'tax_rate', percentage: 18, inclusive: false });
  function stripeWith(rates: string[], card: Card) {
    const live = { price: 'price_m', rates, discounts: ['di_1'], pending: null as string | null };
    const invoices: { id: string; intent: Card }[] = [];
    const view = () => subscription({ automatic_tax: { enabled: false }, discounts: live.discounts, pending_update: live.pending === null ? null : { expires_at: 1 }, latest_invoice: invoices.at(-1)?.id ?? 'in_0', items: { object: 'list', data: [{ id: 'si_1', current_period_end: 1_823_000_000, price: { id: live.price }, tax_rates: live.rates.map(rate) }] } });
    const http = gatewayWith((r) => {
      if (r.path.startsWith('/v1/invoices/')) {
        const found = invoices.find((i) => r.path.endsWith(i.id))!;
        return { status: 200, body: { id: found.id, object: 'invoice', hosted_invoice_url: `https://invoice.stripe.com/i/${found.id}`, payments: list([{ payment: { payment_intent: { id: 'pi_1', object: 'payment_intent', status: found.intent } } }]) } };
      }
      if (r.method === 'GET') return { status: 200, body: view() };
      if (r.form.get('payment_behavior') !== 'pending_if_incomplete' || [...r.form.keys()].some((k) => k.includes('tax_rates') || k.startsWith('automatic_tax'))) return { status: 400, body: { error: { type: 'invalid_request_error', message: 'not supported' } } };
      invoices.push({ id: `in_${invoices.length + 1}`, intent: card });
      live.pending = null;
      if (card === 'succeeded') Object.assign(live, { price: r.form.get('items[0][price]'), ...(r.form.get('discounts') === '' ? { discounts: [] } : {}) });
      else live.pending = r.form.get('items[0][price]');
      return { status: 200, body: view() };
    });
    return { ...http, live, invoices };
  }
  const CHANGES = [
    ['the yearly switch', (g: ReturnType<typeof gatewayWith>['gateway'], taxRates: string[]) => g.switchToYearly({ ...SWITCH, taxRates })],
    ['an upgrade', (g: ReturnType<typeof gatewayWith>['gateway'], taxRates: string[]) => g.changePlan({ ...SWITCH, taxRates, plan: 'business', dropDiscounts: true })],
  ] as const;

  it.each(CHANGES)('%s goes through, and the item keeps the rate it was sold with', async (_, change) => {
    const s = stripeWith(['txr_il'], 'succeeded');
    expect(await change(s.gateway, ['txr_il'])).toMatchObject({ outcome: 'switched' });
    expect(await s.gateway.planOf('sub_1')).toMatchObject({ price: null, taxRateIds: ['txr_il'] });
    expect(s.live).toMatchObject({ price: 'price_y', rates: ['txr_il'] });
    expect(s.invoices).toHaveLength(1);
  });

  it.each(CHANGES.flatMap(([name, change]) => [[name, 'refused', 'requires_payment_method', 'payment-failed', change], [name, 'waiting for the bank', 'requires_action', 'payment-needs-action', change]] as const))('%s with the payment %s leaves the plan, its rate and its discount as they were', async (_, __, card, outcome, change) => {
    const s = stripeWith(['txr_il'], card);
    expect(await change(s.gateway, ['txr_il'])).toMatchObject({ outcome });
    expect(s.live).toEqual({ price: 'price_m', rates: ['txr_il'], discounts: ['di_1'], pending: 'price_y' });
    expect(s.seen.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  it('pressed twice on one preview, it sends Stripe one key: one change, one invoice', async () => {
    const s = stripeWith(['txr_il'], 'requires_action');
    await s.gateway.changePlan({ ...SWITCH, taxRates: ['txr_il'], plan: 'business' });
    await s.gateway.changePlan({ ...SWITCH, taxRates: ['txr_il'], plan: 'business' });
    const [one, two] = s.seen.filter((r) => r.method === 'POST');
    expect(one!.headers.get('idempotency-key')).toBe(two!.headers.get('idempotency-key'));
    expect(one!.form.toString()).toBe(two!.form.toString());
  });

  it('the preview still names the rate, so the amount agreed to has the tax in it', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: { object: 'invoice', amount_due: 43518, currency: 'ils', lines: list([]) } }));
    expect((await gateway.previewYearlySwitch({ ...SWITCH, taxRates: ['txr_il'] })).amountDue).toBe(43518);
    expect(seen[0]!.form.get('subscription_details[items][0][tax_rates][0]')).toBe('txr_il');
  });

  it('a downgrade names the rate in both parts: a schedule may carry it', async () => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: { id: 'sub_sched_1', object: 'subscription_schedule', phases: [{ start_date: 1_790_000_000, end_date: 1_792_000_000 }] } }));
    await gateway.scheduleDowngrade({ subscriptionId: 'sub_1', currentPriceId: 'a', targetPriceId: 'b', interval: 'month', periodEnd: new Date('2026-12-15T00:00:00Z'), plan: 'solo', taxRates: ['txr_il'] });
    expect([0, 1].map((i) => seen[1]!.form.get(`phases[${i}][items][0][tax_rates][0]`))).toEqual(['txr_il', 'txr_il']);
  });

  it('with no tax, every request is what it was before this change, to the byte', async () => {
    const { gateway, seen } = gatewayWith((r) => (r.path === '/v1/invoices/create_preview' ? { status: 200, body: { object: 'invoice', amount_due: 1, currency: 'ils', lines: list([]) } } : { status: 200, body: subscription() }));
    for (const taxRates of [undefined, []]) {
      const input = { ...SWITCH, ...(taxRates ? { taxRates } : {}) };
      await gateway.previewYearlySwitch(input);
      await gateway.switchToYearly(input);
      await gateway.changePlan({ ...input, plan: 'business', dropDiscounts: true });
    }
    const at = PRORATION.getTime() / 1000;
    const sent = [
      `customer=cus_1&subscription=sub_1&automatic_tax[enabled]=false&subscription_details[items][0][id]=si_1&subscription_details[items][0][price]=price_y&subscription_details[proration_behavior]=always_invoice&subscription_details[proration_date]=${at}`,
      `items[0][id]=si_1&items[0][price]=price_y&proration_behavior=always_invoice&proration_date=${at}&payment_behavior=pending_if_incomplete`,
      `items[0][id]=si_1&items[0][price]=price_y&proration_behavior=always_invoice&proration_date=${at}&payment_behavior=pending_if_incomplete&metadata[mutaba3a_plan]=business&discounts=`,
    ];
    expect(seen.map((r) => decodeURIComponent(r.form.toString()))).toEqual([...sent, ...sent]);
  });
});

describe('MUT-2750: an address that moves while a lower plan is waiting', () => {
  const phase = (start: number, end: number, price: string, rates: string[], over: object = {}) => ({
    start_date: start, end_date: end, currency: 'ils', proration_behavior: 'none', automatic_tax: { enabled: true }, add_invoice_items: [], default_tax_rates: [], discounts: [{ discount: 'di_1', coupon: null, promotion_code: null }], metadata: { mutaba3a_plan: price },
    items: [{ price, plan: price, quantity: 1, metadata: {}, discounts: [], tax_rates: rates }], ...over,
  });
  const schedule = (rates: string[], over: object = {}, whole: object = {}) => ({ id: 'sch_1', object: 'subscription_schedule', status: 'active', current_phase: { start_date: 200, end_date: 300 }, phases: [phase(100, 200, 'old', rates), phase(200, 300, 'business', rates), phase(300, 400, 'solo', rates, over)], ...whole });
  const RETAX = { subscriptionId: 'sub_1', itemId: 'si_1', scheduleId: 'sch_1' };

  it.each([
    ['in', 'IL', [], ['txr_il']],
    ['out', 'JO', ['txr_il'], []],
  ] as const)('%s: one change, of the schedule, in the days left and after, all else kept', async (_, country, before, after) => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: schedule([...before]) }));
    await gateway.retax({ ...RETAX, country, taxRates: [...after] });
    expect(seen.map(route)).toEqual(['GET /v1/subscription_schedules/sch_1', 'POST /v1/subscription_schedules/sch_1']);
    const rates = (i: number) => (after.length > 0 ? { [`phases[${i}][items][0][tax_rates][0]`]: after[0] } : { [`phases[${i}][items][0][tax_rates]`]: '' });
    expect(Object.fromEntries(seen[1]!.form)).toEqual({
      proration_behavior: 'none',
      ...Object.assign({}, ...([['business', '200', '300'], ['solo', '300', '400']] as const).map(([price, from, to], i) => ({
        ...rates(i), [`phases[${i}][items][0][price]`]: price, [`phases[${i}][items][0][quantity]`]: '1', [`phases[${i}][start_date]`]: from, [`phases[${i}][end_date]`]: to, [`phases[${i}][proration_behavior]`]: 'none',
        [`phases[${i}][automatic_tax][enabled]`]: 'false', [`phases[${i}][discounts][0][discount]`]: 'di_1', [`phases[${i}][metadata][mutaba3a_plan]`]: price,
      }))),
    });
    expect(seen[1]!.headers.get('idempotency-key')).toMatch(new RegExp(`^mut2750-retax-sub_1-${country}-\\d+$`));
  });

  it('with no tax anywhere, now or before, it is read and nothing is sent, also when a part couldn’t be sent back', async () => {
    const clean = schedule([], { automatic_tax: { enabled: false }, add_invoice_items: [{ price: 'fee', quantity: 1 }] });
    clean.phases[1]!.automatic_tax = { enabled: false };
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: clean }));
    expect(await gateway.retax({ ...RETAX, country: 'JO', taxRates: [], itemIsRight: true })).toBe('unchanged');
    expect(seen.map(route)).toEqual(['GET /v1/subscription_schedules/sch_1']);
  });

  it('a later part that says nothing of automatic tax takes the schedule’s own, so it is sent when that is on', async () => {
    const quiet = schedule([], { automatic_tax: null }, { default_settings: { automatic_tax: { enabled: true } } });
    quiet.phases[1]!.automatic_tax = { enabled: false };
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: quiet }));
    expect(await gateway.retax({ ...RETAX, country: 'JO', taxRates: [], itemIsRight: true })).toBe('changed');
    expect(seen[1]!.form.get('phases[1][automatic_tax][enabled]')).toBe('false');
  });

  it('an item that is right with a later part that isn’t is sent', async () => {
    const mixed = schedule(['txr_il']);
    mixed.phases[1]!.items[0]!.tax_rates = [];
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body: mixed }));
    expect(await gateway.retax({ ...RETAX, country: 'JO', taxRates: [], itemIsRight: true })).toBe('changed');
    expect(seen).toHaveLength(2);
  });

  it.each([
    ['a part that can’t be sent back whole', schedule(['txr_il'], { add_invoice_items: [{ price: 'fee', quantity: 1 }] }), 'schedule_add_invoice_items'],
    ['a schedule that isn’t running', schedule(['txr_il'], {}, { status: 'released', current_phase: null }), 'schedule_not_running'],
  ])('%s changes nothing and fails for good, so the operator is told', async (_, body, code) => {
    const { gateway, seen } = gatewayWith(() => ({ status: 200, body }));
    await expect(gateway.retax({ ...RETAX, country: 'JO', taxRates: [] })).rejects.toMatchObject({ code, transient: false });
    expect(seen.filter((r) => r.method === 'POST')).toEqual([]);
  });
});
