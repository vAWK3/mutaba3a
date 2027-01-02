import Stripe from 'stripe';
import type { BillingTaxLayer } from '../../jurisdictions/index.js';
import type { LiveSubscription } from '../../../accounts/closure.js';
import type { AccountStripeGateway } from '../account-gateway.js';
import type { CouponFact } from '../../offer.js';
import type { CardTrialFacts } from '../../card-trial-mail.js';
import type { RenewalFacts } from '../../renewal-mail.js';
import type { CheckoutGateway, CheckoutPerson, PriceFact } from '../checkout-gateway.js';
import type { BillingAddress, CheckoutPlanName } from '../../checkout.js';
import type { CardRetryResult, EndPauseResult, LivePlan, PlanGateway, RetaxInput, ScheduleDowngradeInput, SwitchInput, SwitchResult } from '../plan-gateway.js';
import { InvalidStripeSignature, StripeGatewayError, type Fetched, type PaidInvoiceDetails, type StripeGateway } from '../gateway.js';
import type { FailedPaymentFacts } from '../../card-failed-mail.js';

/**
 * MUT-360: Stripe in memory for sync and route tests. Holds the current state of customers, subscriptions and
 * products (what a re-fetch returns), signs payloads with the real SDK so routes verify real signatures, and can be
 * told to fail the next calls.
 */
export const FAKE_WEBHOOK_SECRET = 'whsec_mut360_fake_endpoint';
/** MUT-525: the product every fake GA price is on, which the launch coupon is restricted to. */
export const FAKE_FREELANCER_PRODUCT = 'prod_FREELANCER';
/** MUT-565: the Accountant plan's product (metadata tier=accountant). */
export const FAKE_ACCOUNTANT_PRODUCT = 'prod_ACCOUNTANT';
const signer = new Stripe('sk_test_mut360_fake', { telemetry: false });

export class FakeStripeGateway implements StripeGateway {
  readonly livemode = false;
  readonly customers = new Map<string, Stripe.Customer | Stripe.DeletedCustomer>();
  readonly subscriptions = new Map<string, Stripe.Subscription>();
  readonly products = new Map<string, Stripe.Product>();
  /** Calls made, e.g. `subscription:sub_1`, for asserting what was re-fetched. */
  readonly calls: string[] = [];
  private failures: StripeGatewayError[] = [];

  constructor(private readonly now: () => Date) {}

  /** The next `count` calls throw (a transient Stripe failure unless told otherwise). */
  failNext(count = 1, transient = true): void {
    for (let i = 0; i < count; i++) this.failures.push(new StripeGatewayError({ code: null, type: transient ? 'StripeAPIError' : 'StripeInvalidRequestError', requestId: 'req_fake', transient }));
  }

  /** A raw body and a Stripe-Signature header for it, signed with the fake endpoint's secret (or another). */
  sign(event: Record<string, unknown>, secret = FAKE_WEBHOOK_SECRET): { raw: string; signature: string } {
    const raw = JSON.stringify({ object: 'event', livemode: false, created: Math.floor(Date.now() / 1000), ...event });
    return { raw, signature: signer.webhooks.generateTestHeaderString({ payload: raw, secret }) };
  }

  verifyEvent(raw: string, signature: string): Stripe.Event {
    try {
      return signer.webhooks.constructEvent(raw, signature, FAKE_WEBHOOK_SECRET);
    } catch {
      throw new InvalidStripeSignature();
    }
  }

  /** MUT-581: the payment behind each paid invoice, by invoice id (absent: no charge found). */
  readonly invoiceDetails = new Map<string, PaidInvoiceDetails>();
  /** MUT-581: the paid invoices the backfill lists. */
  readonly paidInvoices: Stripe.Invoice[] = [];

  async paidInvoiceDetails(invoiceId: string): Promise<PaidInvoiceDetails> {
    this.call(`invoice:${invoiceId}`);
    return this.invoiceDetails.get(invoiceId) ?? { chargeId: null, paymentIntentId: null, cardFingerprint: null, refundedAmount: 0, disputed: false };
  }

  async *listPaidInvoices(): AsyncIterable<Stripe.Invoice> {
    for (const invoice of this.paidInvoices) yield invoice;
  }

  async subscription(id: string): Promise<Fetched<Stripe.Subscription>> {
    const fetchedAt = this.call(`subscription:${id}`);
    const sub = this.subscriptions.get(id);
    if (!sub) throw new StripeGatewayError({ code: 'resource_missing', type: 'StripeInvalidRequestError', requestId: 'req_fake', transient: false });
    return { value: this.expand(sub, true), fetchedAt };
  }

  async customer(id: string): Promise<Fetched<Stripe.Customer | Stripe.DeletedCustomer>> {
    const fetchedAt = this.call(`customer:${id}`);
    const customer = this.customers.get(id);
    if (!customer) throw new StripeGatewayError({ code: 'resource_missing', type: 'StripeInvalidRequestError', requestId: 'req_fake', transient: false });
    return { value: structuredClone(customer), fetchedAt };
  }

  async *listSubscriptions(): AsyncIterable<Fetched<Stripe.Subscription>> {
    const fetchedAt = this.call('listSubscriptions');
    for (const sub of this.subscriptions.values()) yield { value: this.expand(sub, false), fetchedAt };
  }

  async listProducts(): Promise<Map<string, Stripe.Product>> {
    this.call('listProducts');
    return new Map([...this.products].map(([id, p]) => [id, structuredClone(p)]));
  }

  private call(name: string): Date {
    this.calls.push(name);
    const failure = this.failures.shift();
    if (failure) throw failure;
    return this.now();
  }

  /** As Stripe returns it: the customer expanded; products expanded on a retrieve, ids on a list. */
  private expand(sub: Stripe.Subscription, products: boolean): Stripe.Subscription {
    const copy = structuredClone(sub);
    const customerId = typeof copy.customer === 'string' ? copy.customer : copy.customer.id;
    const customer = this.customers.get(customerId);
    if (customer) copy.customer = structuredClone(customer);
    for (const item of copy.items.data) {
      const id = typeof item.price.product === 'string' ? item.price.product : item.price.product.id;
      const product = this.products.get(id);
      item.price.product = products && product ? structuredClone(product) : id;
    }
    return copy;
  }
}

/** Builders for the objects tests put in the fake. */
export const stripeObjects = {
  product(id: string, tier: string | null): Stripe.Product {
    return { id, object: 'product', active: true, name: id, metadata: tier ? { tier } : {} } as unknown as Stripe.Product;
  },
  customer(id: string, metadata: Record<string, string> = {}, country: string | null = 'IL'): Stripe.Customer {
    return { id, object: 'customer', address: country ? { country } : null, metadata, livemode: false } as unknown as Stripe.Customer;
  },
  subscription(fields: { id: string; customer: string; product: string; status?: string; currency?: string; periodEnd?: Date; lookupKey?: string; metadata?: Record<string, string>; cancelAtPeriodEnd?: boolean }): Stripe.Subscription {
    const end = Math.floor((fields.periodEnd ?? new Date('2026-12-01T00:00:00Z')).getTime() / 1000);
    return {
      id: fields.id,
      object: 'subscription',
      status: fields.status ?? 'active',
      cancel_at_period_end: fields.cancelAtPeriodEnd ?? false,
      currency: fields.currency ?? 'ils',
      customer: fields.customer,
      livemode: false,
      metadata: fields.metadata ?? {},
      items: {
        object: 'list',
        has_more: false,
        data: [{ id: `si_${fields.id}`, object: 'subscription_item', current_period_end: end, price: { id: `price_${fields.id}`, lookup_key: fields.lookupKey ?? 'freelancer_founder_monthly_ils', product: fields.product } }],
      },
    } as unknown as Stripe.Subscription;
  },
};

/**
 * MUT-362: the write door in memory for route tests. Records each call, answers with deterministic URLs, and can be
 * told to fail the next call (transient by default, or with a Stripe code such as `resource_missing`).
 */
export class FakeCheckoutGateway implements CheckoutGateway {
  readonly prices = new Map<string, PriceFact>();
  /** Customers by id, with the person their metadata names. */
  readonly customers = new Map<string, { email: string | null; userId: string }>();
  readonly checkoutSessions: Stripe.Checkout.SessionCreateParams[] = [];
  readonly portalSessions: { customer: string; returnUrl: string; flow?: 'card' }[] = [];
  readonly calls: string[] = [];
  private failures: StripeGatewayError[] = [];
  private pricesFail = false;

  /** All four GA prices, in their currencies (the founder ratio: a year is 10× a month). */
  withGaPrices(): this {
    const add = (key: string, currency: string, unitAmount: number, interval: 'month' | 'year') =>
      this.prices.set(key, { id: `price_${key}`, currency, unitAmount, interval, productId: FAKE_FREELANCER_PRODUCT });
    add('freelancer_list_monthly_ils', 'ILS', 3900, 'month');
    add('freelancer_list_yearly_ils', 'ILS', 39000, 'year');
    add('freelancer_list_monthly_usd', 'USD', 1000, 'month');
    add('freelancer_list_yearly_usd', 'USD', 10000, 'year');
    return this;
  }

  /** MUT-702 Part B: the plans' twelve list prices (the catalog script's spec), each on its plan's product. */
  withPlanPrices(): this {
    const spec = { solo: [3900, 1200], business: [8900, 2700], firm: [24900, 7500] } as const;
    for (const [plan, [ils, usd]] of Object.entries(spec)) {
      for (const [currency, month] of [['ILS', ils], ['USD', usd]] as const) {
        const tag = currency.toLowerCase();
        this.prices.set(`${plan}_list_monthly_${tag}`, { id: `price_${plan}_m_${tag}`, currency, unitAmount: month, interval: 'month', productId: `prod_${plan}` });
        this.prices.set(`${plan}_list_yearly_${tag}`, { id: `price_${plan}_y_${tag}`, currency, unitAmount: month * 10, interval: 'year', productId: `prod_${plan}` });
      }
    }
    this.vatRateId = 'txr_il_vat';
    return this;
  }

  /** MUT-702 Part B: the Israeli VAT rate (withPlanPrices makes one). */
  vatRateId: string | null = null;

  /** MUT-2740: another country's rate, by country. */
  readonly taxRateIds = new Map<string, string>();

  /** The percent each lookup asked for. */
  readonly vatPercents: number[] = [];

  async taxRateId(layer: BillingTaxLayer): Promise<string | null> {
    this.calls.push('vatRate');
    this.vatPercents.push(layer.percent);
    return layer.country === 'IL' ? this.vatRateId : (this.taxRateIds.get(layer.country) ?? null);
  }

  /** MUT-702 Part B: billing addresses saved on customers. */
  readonly addresses = new Map<string, BillingAddress>();

  async setCustomerAddress(customer: string, address: BillingAddress): Promise<void> {
    this.take(`address:${customer}`);
    this.addresses.set(customer, address);
  }

  async customerAddress(customer: string): Promise<BillingAddress | null> {
    this.take(`readAddress:${customer}`);
    return this.addresses.get(customer) ?? null;
  }

  /** MUT-565: the Accountant plan's monthly prices (the placeholder ₪99 / $25), on its own product. MUT-1724: and the ₪0 / $0 pilot ones it sells now. */
  withAccountantPrices(): this {
    this.prices.set('accountant_pilot_monthly_ils', { id: 'price_accountant_pilot_monthly_ils', currency: 'ILS', unitAmount: 0, interval: 'month', productId: FAKE_ACCOUNTANT_PRODUCT });
    this.prices.set('accountant_pilot_monthly_usd', { id: 'price_accountant_pilot_monthly_usd', currency: 'USD', unitAmount: 0, interval: 'month', productId: FAKE_ACCOUNTANT_PRODUCT });
    this.prices.set('accountant_list_monthly_ils', { id: 'price_accountant_list_monthly_ils', currency: 'ILS', unitAmount: 9900, interval: 'month', productId: FAKE_ACCOUNTANT_PRODUCT });
    this.prices.set('accountant_list_monthly_usd', { id: 'price_accountant_list_monthly_usd', currency: 'USD', unitAmount: 2500, interval: 'month', productId: FAKE_ACCOUNTANT_PRODUCT });
    return this;
  }

  /** A transient API error by default; with a code, Stripe's invalid-request error (with `param` when it names one). */
  failNext(code: string | null = null, param: string | null = code === 'resource_missing' ? 'customer' : null): void {
    this.failures.push(new StripeGatewayError({ code, type: code === null ? 'StripeAPIError' : 'StripeInvalidRequestError', requestId: 'req_fake', transient: code === null, param }));
  }

  /** The next call fails as a key without the right permission would (a deploy that skipped D2). */
  failPermissionNext(): void {
    this.failures.push(new StripeGatewayError({ code: null, type: 'StripePermissionError', requestId: 'req_fake', transient: true }));
  }

  /** The next price lookup fails (transiently); `failNext` leaves lookups alone, as the real gateway's cache would. */
  failPricesNext(): void {
    this.pricesFail = true;
  }

  async pricesByLookupKey(keys: readonly string[]): Promise<Map<string, PriceFact>> {
    this.calls.push('prices');
    if (this.pricesFail) {
      this.pricesFail = false;
      throw new StripeGatewayError({ code: null, type: 'StripeAPIError', requestId: 'req_fake', transient: true });
    }
    return new Map(keys.flatMap((k) => (this.prices.has(k) ? [[k, this.prices.get(k)!] as const] : [])));
  }

  async findOrCreateCustomer(person: CheckoutPerson): Promise<string> {
    this.take(`customer:${person.userId}`);
    const existing = [...this.customers.entries()].find(([, c]) => c.userId === person.userId);
    if (existing) return existing[0];
    const id = `cus_new_${this.customers.size + 1}`;
    this.customers.set(id, { email: person.email, userId: person.userId });
    return id;
  }

  async customerIdOf(userId: string): Promise<string | null> {
    this.take(`customerOf:${userId}`);
    return [...this.customers.entries()].find(([, c]) => c.userId === userId)?.[0] ?? null;
  }

  async setCustomerEmail(customer: string, email: string): Promise<void> {
    this.take(`email:${customer}`);
    const found = this.customers.get(customer);
    if (found) found.email = email;
  }

  /** MUT-766 TD-361: Checkout saved the email typed in the room; an unclaimed account's customer holds none (R5). */
  async clearCustomerEmail(customer: string): Promise<void> {
    this.take(`clearEmail:${customer}`);
    const found = this.customers.get(customer);
    if (found) found.email = null;
  }

  async createCheckoutSession(params: Stripe.Checkout.SessionCreateParams): Promise<{ url: string }> {
    this.take(`checkout:${String(params.customer)}`);
    this.checkoutSessions.push(params);
    this.openCheckouts.set(String(params.customer), (this.openCheckouts.get(String(params.customer)) ?? 0) + 1);
    const planKey = `${String(params.customer)}:${params.metadata?.['mutaba3a_plan'] ?? 'freelancer'}`;
    this.openByPlan.set(planKey, (this.openByPlan.get(planKey) ?? 0) + 1);
    return { url: `https://checkout.stripe.com/c/pay/cs_test_${this.checkoutSessions.length}` };
  }

  async createPortalSession(input: { customer: string; returnUrl: string; flow?: 'card' }): Promise<{ url: string }> {
    this.take(`portal:${input.customer}`);
    this.portalSessions.push(input);
    return { url: `https://billing.stripe.com/p/session/test_${this.portalSessions.length}` };
  }

  /** Stripe's own subscriptions per customer (review: Checkout asks Stripe, not only the mirror). */
  readonly stripeSubscriptions = new Map<string, { tier?: 'ACCOUNTANT' | null; status: string; currentPeriodEnd: Date; offerId?: string | null }[]>();
  /** Open Checkout sessions per customer, and the ones expired. */
  readonly openCheckouts = new Map<string, number>();
  /** MUT-565: open sessions per `customer:plan` (the session's mutaba3a_plan metadata; absent is freelancer). */
  readonly openByPlan = new Map<string, number>();
  expiredCheckouts = 0;

  async subscriptionsOf(customer: string): Promise<{ tier?: 'ACCOUNTANT' | null; status: string; currentPeriodEnd: Date; offerId?: string | null }[]> {
    this.take(`subscriptions:${customer}`);
    return this.stripeSubscriptions.get(customer) ?? [];
  }

  async expireOpenCheckouts(customer: string, plan: CheckoutPlanName = 'freelancer'): Promise<number> {
    this.take(`expire:${customer}`);
    // MUT-702 Part B: `profile` is every profile plan at once.
    const plans = plan === 'profile' ? ['freelancer', 'solo', 'business', 'firm'] : [plan];
    let open = 0;
    for (const one of plans) {
      const key = `${customer}:${one}`;
      open += this.openByPlan.get(key) ?? 0;
      this.openByPlan.set(key, 0);
    }
    this.openCheckouts.set(customer, Math.max(0, (this.openCheckouts.get(customer) ?? 0) - open));
    this.expiredCheckouts += open;
    return open;
  }

  /** Tax IDs per customer (MUT-362 D9); unknown customers have none. */
  readonly taxIds = new Map<string, number>();
  /** Invoice tax numbers per customer (review D3). */
  readonly taxNumbers = new Map<string, string>();

  async businessTaxIdCount(customer: string): Promise<number> {
    this.take(`taxIds:${customer}`);
    return (this.taxIds.get(customer) ?? 0) + (this.taxNumbers.has(customer) ? 1 : 0);
  }

  async setInvoiceTaxNumber(customer: string, value: string): Promise<void> {
    this.take(`taxNumber:${customer}`);
    this.taxNumbers.set(customer, value);
  }

  /** MUT-525: coupons Stripe holds, by id (valid ones only, as the real gateway answers). */
  readonly coupons = new Map<string, CouponFact>();
  /** Each coupon read, `fresh:<id>` or `cached:<id>`, apart from `calls` so MUT-362's call lists stay as they were. */
  readonly couponReads: string[] = [];
  private couponFailure: StripeGatewayError | null = null;

  /** The launch coupon as D1 shapes it: 50% once on the Freelancer product, redeemable until `redeemBy`. */
  withLaunchCoupon(redeemBy: Date, id = 'mtb3a_launch_yearly_2026', over: Partial<CouponFact> = {}): this {
    this.coupons.set(id, { id, valid: true, percentOff: 50, amountOff: null, amountOffIn: { ILS: null, USD: null }, duration: 'once', durationInMonths: null, redeemBy, appliesToProducts: [FAKE_FREELANCER_PRODUCT], ...over });
    return this;
  }

  /** MUT-532 (D11): the stay coupon: 50% off the next 2 invoices on the Freelancer product. */
  withStayCoupon(id = 'mtb3a_stay_monthly_50', over: Partial<CouponFact> = {}): this {
    this.coupons.set(id, { id, valid: true, percentOff: 50, amountOff: null, amountOffIn: { ILS: null, USD: null }, duration: 'repeating', durationInMonths: 2, redeemBy: null, appliesToProducts: [FAKE_FREELANCER_PRODUCT], ...over });
    return this;
  }

  /** MUT-534 (D8): the come-back coupons: ₪20 and $6 off the first invoice, one per currency, Freelancer only, no end. */
  withComebackCoupon(over: Partial<CouponFact> = {}): this {
    const base = { valid: true, percentOff: null, duration: 'once', durationInMonths: null, redeemBy: null, appliesToProducts: [FAKE_FREELANCER_PRODUCT] };
    this.coupons.set('mtb3a_comeback_first_month_ils', { id: 'mtb3a_comeback_first_month_ils', ...base, amountOff: 2000, amountOffIn: { ILS: 2000, USD: null }, ...over });
    this.coupons.set('mtb3a_comeback_first_month_usd', { id: 'mtb3a_comeback_first_month_usd', ...base, amountOff: 600, amountOffIn: { ILS: null, USD: 600 }, ...over });
    return this;
  }

  /** Every coupon read fails until cleared, as a key without Read on Coupons would (R7). */
  failCoupons(failure: StripeGatewayError | null = new StripeGatewayError({ code: null, type: 'StripePermissionError', requestId: 'req_fake', transient: false })): void {
    this.couponFailure = failure;
  }

  /** MUT-525: Stripe's word on each launch-offer subscription, for the renewal notice. */
  readonly renewals = new Map<string, RenewalFacts>();

  async renewalOf(subscriptionId: string): Promise<RenewalFacts | null> {
    this.take(`renewal:${subscriptionId}`);
    return this.renewals.get(subscriptionId) ?? null;
  }

  /** MUT-1356: Stripe's word on each card-trial subscription, for its mails. */
  readonly cardTrials = new Map<string, CardTrialFacts>();

  async cardTrialOf(subscriptionId: string): Promise<CardTrialFacts | null> {
    this.take(`card-trial:${subscriptionId}`);
    return this.cardTrials.get(subscriptionId) ?? null;
  }

  async couponById(id: string, options: { fresh?: boolean } = {}): Promise<CouponFact | null> {
    this.couponReads.push(`${options.fresh ? 'fresh' : 'cached'}:${id}`);
    if (this.couponFailure) throw this.couponFailure;
    return this.coupons.get(id) ?? null;
  }

  private take(call: string): void {
    this.calls.push(call);
    const failure = this.failures.shift();
    if (failure) throw failure;
  }
}

/**
 * MUT-333: Stripe as closing an account sees it, in memory. Customers name their person; subscriptions carry their
 * own ending state, so a test can check what close, keep and purge did to them. `failOn` fails a named operation.
 */
export class FakeAccountStripeGateway implements AccountStripeGateway {
  readonly customers = new Map<string, { email: string; userId: string; deleted: boolean; openCheckouts: number }>();
  readonly subscriptions = new Map<string, LiveSubscription & { customer: string }>();
  readonly calls: string[] = [];
  private readonly failing = new Map<string, number>();

  customer(id: string, person: { email: string; userId: string }, openCheckouts = 0): this {
    this.customers.set(id, { ...person, deleted: false, openCheckouts });
    return this;
  }

  subscription(id: string, customer: string, status: string, ending: { cancelAtPeriodEnd?: boolean; cancelAt?: Date | null } = {}): this {
    this.subscriptions.set(id, { id, customer, status, cancelAtPeriodEnd: ending.cancelAtPeriodEnd ?? false, cancelAt: ending.cancelAt ?? null });
    return this;
  }

  /** The next `times` calls of `operation` (e.g. `setCancelAtPeriodEnd:sub_2`, or just `deleteCustomer`) fail transiently. */
  failOn(operation: string, times = 1): void {
    this.failing.set(operation, times);
  }

  private call(operation: string, target: string): void {
    this.calls.push(`${operation}:${target}`);
    for (const key of [`${operation}:${target}`, operation]) {
      const left = this.failing.get(key) ?? 0;
      if (left > 0) {
        this.failing.set(key, left - 1);
        throw new StripeGatewayError({ code: null, type: 'StripeAPIError', requestId: 'req_fake', transient: true });
      }
    }
  }

  async customersOf(person: { userId: string; email: string }): Promise<string[]> {
    this.call('customersOf', person.email);
    return [...this.customers].filter(([, c]) => !c.deleted && c.email === person.email && c.userId === person.userId).map(([id]) => id);
  }

  async liveSubscriptionsOf(customer: string): Promise<LiveSubscription[]> {
    this.call('liveSubscriptionsOf', customer);
    return [...this.subscriptions.values()].filter((s) => s.customer === customer).map(({ id, status, cancelAtPeriodEnd, cancelAt }) => ({ id, status, cancelAtPeriodEnd, cancelAt }));
  }

  async setCancelAtPeriodEnd(subscriptionId: string, value: boolean): Promise<void> {
    this.call('setCancelAtPeriodEnd', subscriptionId);
    const sub = this.subscriptions.get(subscriptionId);
    if (sub) sub.cancelAtPeriodEnd = value;
  }

  async cancelNow(subscriptionId: string): Promise<void> {
    this.call('cancelNow', subscriptionId);
    const sub = this.subscriptions.get(subscriptionId);
    if (sub) sub.status = 'canceled';
  }

  async expireOpenCheckouts(customer: string): Promise<number> {
    this.call('expireOpenCheckouts', customer);
    const c = this.customers.get(customer);
    const count = c?.openCheckouts ?? 0;
    if (c) c.openCheckouts = 0;
    return count;
  }

  async deleteCustomer(customer: string): Promise<void> {
    this.call('deleteCustomer', customer);
    const c = this.customers.get(customer);
    if (c) c.deleted = true;
    for (const sub of this.subscriptions.values()) if (sub.customer === customer) sub.status = 'canceled';
  }
}

/**
 * MUT-531: the plan door in memory. Each subscription is what Stripe holds now (`plan`), its paid-invoice count, what a
 * switch preview would charge and how the switch ends; `calls` records every request in order.
 */
export class FakePlanGateway implements PlanGateway {
  readonly plans = new Map<string, LivePlan>();
  readonly paid = new Map<string, number>();
  readonly switches: SwitchInput[] = [];
  readonly retaxes: RetaxInput[] = [];
  readonly planChanges: Array<SwitchInput & { plan: string }> = [];
  /** MUT-703: each preview's input (whether it dropped the running discount). */
  readonly previews: SwitchInput[] = [];
  readonly downgrades: ScheduleDowngradeInput[] = [];
  readonly released: string[] = [];
  readonly calls: string[] = [];
  amountDue = 27100;
  previewCurrency = 'ILS';
  /** Stripe keeps the billing day: the year ends on its anniversary (the MUT-531 spike). */
  renewsOn: Date | null = new Date('2027-10-02T09:00:00Z');
  outcome: SwitchResult = { outcome: 'switched', currentPeriodEnd: null };
  private failures: StripeGatewayError[] = [];

  /** A live monthly list-price subscription, as Stripe would hold it. */
  withPlan(id: string, customer: string, over: Partial<LivePlan> = {}, paidInvoices = 2): this {
    this.plans.set(id, {
      id,
      customer,
      status: 'active',
      itemId: `si_${id}`,
      lookupKey: 'freelancer_list_monthly_ils',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      discounted: false,
      paused: false,
      clockNow: null,
      billingCycleAnchor: new Date('2026-10-02T09:00:00Z'),
      price: { id: 'price_ils_m', currency: 'ils', productId: FAKE_FREELANCER_PRODUCT, unitAmount: 2900, taxBehavior: 'exclusive' },
      couponIds: [],
      discountIds: [],
      pause: null,
      automaticTax: true,
      taxRateIds: [],
      scheduleId: null,
      managedBySchedule: false,
      ...over,
    });
    this.paid.set(id, paidInvoices);
    return this;
  }

  /** MUT-532: each pause, end, cancel, keep and coupon write, in order. */
  readonly writes: string[] = [];
  /** MUT-532 (D7): what Resume now's charge does. */
  resumeOutcome: EndPauseResult = { outcome: 'charged' };
  private applyThenFail = false;
  private writeFailure: StripeGatewayError | null = null;

  /** R3: the next write is made in Stripe, but its answer times out. */
  failNextAfterApplying(): void {
    this.applyThenFail = true;
  }

  /** The next write fails before Stripe makes it: a refusal with a code, else a timeout. */
  failNextWrite(code: string | null = null): void {
    this.writeFailure = new StripeGatewayError({ code, type: code === null ? 'StripeConnectionError' : 'StripeInvalidRequestError', requestId: 'req_fake', transient: code === null });
  }

  private written(write: string, apply: (plan: LivePlan) => void, subscriptionId: string): LivePlan {
    this.calls.push(write);
    this.failing();
    const refused = this.writeFailure;
    this.writeFailure = null;
    if (refused) throw refused;
    const plan = this.plans.get(subscriptionId);
    if (!plan) throw new StripeGatewayError({ code: 'resource_missing', type: 'StripeInvalidRequestError', requestId: 'req_fake', transient: false });
    apply(plan);
    this.writes.push(write);
    if (this.applyThenFail) {
      this.applyThenFail = false;
      throw new StripeGatewayError({ code: null, type: 'StripeConnectionError', requestId: null, transient: true });
    }
    return plan;
  }

  async schedulePause(input: { subscriptionId: string; from: Date; resumesAt: Date; months: number }): Promise<void> {
    this.written(`pause:${input.subscriptionId}:${input.months}:${input.from.toISOString()}:${input.resumesAt.toISOString()}`, (plan) => Object.assign(plan, { paused: true, pause: { from: input.from, resumesAt: input.resumesAt } }), input.subscriptionId);
  }

  async endPause(input: { subscriptionId: string; mode: 'undo' | 'now' }): Promise<EndPauseResult> {
    this.written(`end-pause:${input.subscriptionId}:${input.mode}`, (plan) => Object.assign(plan, { paused: false, pause: null }), input.subscriptionId);
    return input.mode === 'undo' ? { outcome: 'undone' } : this.resumeOutcome;
  }

  async cancelAtPeriodEnd(input: { subscriptionId: string; feedback: string; comment: string | null }): Promise<{ endsOn: Date | null }> {
    const plan = this.written(`cancel:${input.subscriptionId}:${input.feedback}:${input.comment ?? ''}`, (p) => Object.assign(p, { cancelAtPeriodEnd: true }), input.subscriptionId);
    return { endsOn: plan.currentPeriodEnd };
  }

  async keepPlan(subscriptionId: string): Promise<void> {
    this.written(`keep:${subscriptionId}`, (plan) => Object.assign(plan, { cancelAtPeriodEnd: false }), subscriptionId);
  }

  async applyCoupon(subscriptionId: string, couponId: string): Promise<void> {
    this.written(`coupon:${subscriptionId}:${couponId}`, (plan) => Object.assign(plan, { discounted: true, couponIds: [...plan.couponIds, couponId], discountIds: [...plan.discountIds, `di_${couponId}`] }), subscriptionId);
  }

  /** MUT-533 (D5): what `retryPayment` answers, and the invoices it was asked to pay. */
  retryOutcome: CardRetryResult = { outcome: 'paid', hostedInvoiceUrl: null };
  readonly retries: { invoiceId: string; attemptCount: number }[] = [];
  async retryPayment(invoiceId: string, attemptCount: number): Promise<CardRetryResult> {
    this.calls.push(`retry:${invoiceId}`);
    this.retries.push({ invoiceId, attemptCount });
    return this.retryOutcome;
  }

  /** MUT-533: what `failedPaymentOf` answers per subscription; unknown is null (Stripe doesn't have it). */
  readonly failedPayments = new Map<string, FailedPaymentFacts>();
  async failedPaymentOf(subscriptionId: string): Promise<FailedPaymentFacts | null> {
    this.calls.push(`failedPayment:${subscriptionId}`);
    return this.failedPayments.get(subscriptionId) ?? null;
  }

  failNext(code: string | null = null): void {
    this.failures.push(new StripeGatewayError({ code, type: code === null ? 'StripeAPIError' : 'StripeInvalidRequestError', requestId: 'req_fake', transient: code === null }));
  }

  private failing(): void {
    const failure = this.failures.shift();
    if (failure) throw failure;
  }

  async planOf(subscriptionId: string): Promise<LivePlan> {
    this.calls.push(`plan:${subscriptionId}`);
    this.failing();
    const plan = this.plans.get(subscriptionId);
    if (!plan) throw new StripeGatewayError({ code: 'resource_missing', type: 'StripeInvalidRequestError', requestId: 'req_fake', transient: false });
    return plan;
  }

  async paidInvoiceCount(subscriptionId: string, options: { fresh?: boolean } = {}): Promise<number> {
    this.calls.push(`paid:${subscriptionId}${options.fresh ? ':fresh' : ''}`);
    this.failing();
    return this.paid.get(subscriptionId) ?? 0;
  }

  async previewYearlySwitch(input: SwitchInput): Promise<{ amountDue: number; currency: string; renewsOn: Date | null }> {
    this.calls.push(`preview:${input.subscriptionId}:${input.yearlyPriceId}`);
    this.previews.push(input);
    this.failing();
    return { amountDue: this.amountDue, currency: this.previewCurrency, renewsOn: this.renewsOn };
  }

  async switchToYearly(input: SwitchInput): Promise<SwitchResult> {
    this.calls.push(`switch:${input.subscriptionId}:${input.yearlyPriceId}`);
    this.failing();
    this.switches.push(input);
    return this.outcome;
  }

  async changePlan(input: SwitchInput & { plan: string }): Promise<SwitchResult> {
    this.calls.push(`change:${input.subscriptionId}:${input.yearlyPriceId}`);
    this.failing();
    this.planChanges.push(input);
    return this.outcome;
  }

  async scheduleDowngrade(input: ScheduleDowngradeInput): Promise<{ scheduleId: string }> {
    this.calls.push(`downgrade:${input.subscriptionId}:${input.targetPriceId}`);
    this.failing();
    this.downgrades.push(input);
    const scheduleId = `sub_sched_${input.subscriptionId}`;
    const plan = this.plans.get(input.subscriptionId);
    if (plan) this.plans.set(input.subscriptionId, { ...plan, managedBySchedule: true, scheduleId });
    return { scheduleId };
  }

  async releaseSchedule(scheduleId: string): Promise<void> {
    this.calls.push(`release:${scheduleId}`);
    this.failing();
    this.released.push(scheduleId);
    for (const [id, plan] of this.plans) if (plan.scheduleId === scheduleId) this.plans.set(id, { ...plan, managedBySchedule: false, scheduleId: null });
  }

  async retax(input: RetaxInput): Promise<'changed' | 'unchanged'> {
    this.calls.push(`retax:${input.subscriptionId}:${input.country}`);
    this.failing();
    this.retaxes.push(input);
    const plan = this.plans.get(input.subscriptionId);
    if (plan) this.plans.set(input.subscriptionId, { ...plan, taxRateIds: [...input.taxRates], automaticTax: false });
    return 'changed';
  }
}
