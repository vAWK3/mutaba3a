import Stripe from 'stripe';
import { ENGINE_PAYMENT_KEY } from '../stripe/engine-keys.js';
import { STRIPE_API_VERSION, toGatewayError } from '../stripe/gateway.js';
import type { Account } from './ledger.js';
import type { Payment } from './store.js';

/** MUT-2748: what Stripe says of a held payment, and whether that is enough to settle it. Everything here only reads. */
export interface StripeInvoiceFacts {
  id: string;
  status: string;
  currency: string;
  totalMinor: number;
  startingMinor: number;
  /** What the card paid for it. */
  paidMinor: number;
  /** Of that, what the payments Stripe lists add up to, and what of them was given back. */
  listedMinor: number;
  refundedMinor: number;
  disputed: boolean;
  /** In the name and country the payment was written for. */
  named: boolean;
}
export interface StripeFacts { invoices: StripeInvoiceFacts[]; /** What the customer owes Stripe now; below zero, a credit. Null without a customer. */ balanceMinor: number | null }
export type HeldReader = (p: Payment, account: Account) => Promise<StripeFacts>;

const idOf = (ref: string | { id: string } | null | undefined): string | null => (typeof ref === 'string' ? ref : (ref?.id ?? null));

/** Asks Stripe with GET alone: a key that can only read invoices, customers, payment intents and charges is enough. */
export function stripeHeldReader(o: { secretKey: string; httpClient?: Stripe.HttpClient }): HeldReader {
  const stripe = new Stripe(o.secretKey, { apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion, telemetry: false, maxNetworkRetries: o.httpClient ? 0 : 2, ...(o.httpClient ? { httpClient: o.httpClient } : {}) });
  const ask = async <T>(fn: () => Promise<T>): Promise<T> => { try { return await fn(); } catch (e) { throw toGatewayError(e); } };

  async function charged(invoiceId: string): Promise<Pick<StripeInvoiceFacts, 'listedMinor' | 'refundedMinor' | 'disputed'>> {
    const sum = { listedMinor: 0, refundedMinor: 0, disputed: false };
    const invoice = await ask(() => stripe.invoices.retrieve(invoiceId, { expand: ['payments'] }));
    for (const { status, payment } of invoice.payments?.data ?? []) {
      if (status !== 'paid') continue;
      const intentId = idOf(payment.payment_intent), chargeId = idOf(payment.charge);
      const intent = intentId ? await ask(() => stripe.paymentIntents.retrieve(intentId, { expand: ['latest_charge'] })) : null;
      const charge = intent ? (typeof intent.latest_charge === 'object' ? intent.latest_charge : null) : chargeId ? await ask(() => stripe.charges.retrieve(chargeId)) : null;
      if (!charge) continue;
      sum.listedMinor += charge.amount_captured;
      sum.refundedMinor += charge.amount_refunded;
      sum.disputed ||= charge.disputed;
    }
    return sum;
  }

  return async (p, account) => {
    const customerId = account.stripeCustomerId;
    if (customerId === null) return { invoices: [], balanceMinor: null };
    // First: a key of another Stripe account or mode fails here, and would otherwise read as "no invoice".
    const customer = await ask(() => stripe.customers.retrieve(customerId));
    const wanted = p.billTo ?? account.billTo;
    const invoices: StripeInvoiceFacts[] = [];
    const gte = Math.floor(p.createdAt.getTime() / 1000) - 3600;
    for (let after: string | undefined; ;) {
      const page = await ask(() => stripe.invoices.list({ customer: customerId, created: { gte }, limit: 100, ...(after !== undefined ? { starting_after: after } : {}) }));
      for (const i of page.data) {
        if (i.metadata?.[ENGINE_PAYMENT_KEY] !== p.id) continue;
        invoices.push({
          id: i.id!, status: i.status ?? 'unknown', currency: i.currency.toUpperCase(), totalMinor: i.total, startingMinor: i.starting_balance, paidMinor: i.amount_paid,
          ...(i.status === 'paid' && i.amount_paid > 0 ? await charged(i.id!) : { listedMinor: 0, refundedMinor: 0, disputed: false }),
          named: (i.customer_name ?? '') === wanted.legalName && (i.customer_address?.country ?? '') === wanted.address.country,
        });
      }
      after = page.data.at(-1)?.id;
      if (!page.has_more || after === undefined) break;
    }
    return { invoices, balanceMinor: customer.deleted ? null : customer.balance };
  };
}

/** A payment held a moment ago may still be asked for by another server. */
export const SETTLE_AFTER_MS = 10 * 60_000;
const tooSoon = (p: Payment, now: Date): boolean => p.finishedAt === null || now.getTime() - p.finishedAt.getTime() < SETTLE_AFTER_MS;

export type Retry = { refused: string } | { stripeInvoiceId: string; owed?: { from: number; to: number } };

/** Retry: only a bill Stripe has as paid, for the same total, with all of it kept. */
export function retryOf(p: Payment, account: Account, s: StripeFacts, o: { now: Date; otherName: boolean }): Retry {
  if (tooSoon(p, o.now)) return { refused: 'it was held less than 10 minutes ago: try again later' };
  const paid = s.invoices.filter((i) => i.status === 'paid');
  const [i] = paid;
  if (!i) return { refused: 'Stripe shows no paid invoice for it' };
  if (paid.length > 1 || s.invoices.some((x) => x.status !== 'paid' && x.status !== 'void')) return { refused: 'Stripe has another invoice for it that is not void' };
  if (i.totalMinor !== p.totalMinor || i.currency !== p.currency) return { refused: "Stripe's total is not ours" };
  if (i.startingMinor < 0 || i.startingMinor > p.carriedMinor) return { refused: 'more, or less, was asked beside the total than the payer was shown' };
  // Nothing taken is a bill too small to charge: all of it is owed on.
  if (i.paidMinor !== 0 && (i.paidMinor !== i.totalMinor + i.startingMinor || i.listedMinor !== i.paidMinor)) return { refused: "the payments Stripe lists don't add up to the invoice: read it in Stripe" };
  if (i.refundedMinor > 0) return { refused: 'some of it was given back' };
  if (i.disputed) return { refused: 'the payer disputes it' };
  if (!i.named && !o.otherName) return { refused: "the invoice is made out to another name or country. Give the business a right one first, then add --other-name; or refund it and close" };
  if (p.stripeInvoiceId !== null) return p.stripeInvoiceId === i.id ? { stripeInvoiceId: i.id } : { refused: 'it was held with another invoice' };
  // Nobody wrote what this bill left owing, and later bills may have changed it: what Stripe says now, never more than our bills left.
  const from = account.carriedMinor ?? 0, left = i.paidMinor === 0 ? i.totalMinor + i.startingMinor : 0;
  if (s.balanceMinor === null || s.balanceMinor > Math.max(from, left)) return { refused: "the customer's balance in Stripe has something that no bill of ours left" };
  return { stripeInvoiceId: i.id, owed: { from, to: Math.max(0, s.balanceMinor) } };
}

/** Close: only when nothing was taken, or all of it was given back. Null is yes. */
export function closeRefusal(p: Payment, s: StripeFacts, now: Date): string | null {
  if (tooSoon(p, now)) return 'it was held less than 10 minutes ago: try again later';
  for (const i of s.invoices) {
    if (i.status === 'void') continue;
    if (i.status !== 'paid') return `invoice ${i.id} is ${i.status}: ${i.status === 'draft' ? 'delete' : 'void'} it in Stripe first`;
    if (i.paidMinor === 0) return `invoice ${i.id} was too small to charge and is owed on the customer's balance: retry it instead`;
    if (i.disputed) return `the payer disputes ${i.id}`;
    if (i.listedMinor !== i.paidMinor) return `the payments Stripe lists don't add up to ${i.id}: read it in Stripe`;
    if (i.refundedMinor < i.paidMinor) return `invoice ${i.id} was paid and not refunded in full`;
  }
  return null;
}
