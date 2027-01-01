import Stripe from 'stripe';
import { ENGINE_PAYMENT_KEY } from '../stripe/engine-keys.js';
import { STRIPE_API_VERSION, toGatewayError } from '../stripe/gateway.js';
import type { Account } from './ledger.js';
import type { Payment } from './store.js';

/** MUT-2748: what Stripe says of a held payment, and whether that is enough to settle it. Everything here only reads. */
export interface InvoiceMoney {
  totalMinor: number;
  startingMinor: number;
  dueMinor: number;
  /** What the card paid for it. */
  paidMinor: number;
  /** Of that, what the payments Stripe lists add up to, and what of them went back to the payer: refunded, or a lost dispute. */
  listedMinor: number;
  refundedMinor: number;
  /** A dispute nobody has decided yet. */
  disputed: boolean;
  /** Given back by a credit note, or paid, where the card doesn't show it. */
  creditedMinor: number;
  offStripeMinor: number;
}
export interface StripeInvoiceFacts extends InvoiceMoney {
  id: string;
  status: string;
  currency: string;
  /** Too small to charge, and the operator has since taken its total off the customer's balance, naming this payment. */
  forgiven: boolean;
  /** In the name and country the payment was written for. */
  named: boolean;
}
export interface StripeFacts { invoices: StripeInvoiceFacts[]; /** What the customer owes Stripe now; below zero, a credit. Null without a customer. */ balanceMinor: number | null }
export type HeldReader = (p: Payment, account: Account) => Promise<StripeFacts>;

const idOf = (ref: string | { id: string } | null | undefined): string | null => (typeof ref === 'string' ? ref : (ref?.id ?? null));

type Ask = <T>(fn: () => Promise<T>) => Promise<T>;
/** What was taken for a paid invoice and what of it was kept. Only reads. */
export async function invoiceMoney(stripe: Stripe, ask: Ask, i: Stripe.Invoice): Promise<InvoiceMoney> {
  const sum = { listedMinor: 0, refundedMinor: 0, disputed: false };
  const invoice = i.status === 'paid' && i.amount_paid > 0 ? await ask(() => stripe.invoices.retrieve(i.id!, { expand: ['payments'] })) : i;
  for (const { status, payment } of invoice === i ? [] : (invoice.payments?.data ?? [])) {
    if (status !== 'paid') continue;
    const intentId = idOf(payment.payment_intent), chargeId = idOf(payment.charge);
    const intent = intentId ? await ask(() => stripe.paymentIntents.retrieve(intentId, { expand: ['latest_charge'] })) : null;
    const charge = intent ? (typeof intent.latest_charge === 'object' ? intent.latest_charge : null) : chargeId ? await ask(() => stripe.charges.retrieve(chargeId)) : null;
    if (!charge) continue;
    sum.listedMinor += charge.amount_captured;
    let back = charge.amount_refunded;
    // `disputed` stays true after the dispute ends, so how it ended is asked.
    if (charge.disputed) for (const d of (await ask(() => stripe.disputes.list({ charge: charge.id, limit: 100 }))).data) {
      if (d.status === 'lost') back += d.amount;
      else if (d.status !== 'won' && d.status !== 'warning_closed') sum.disputed = true;
    }
    sum.refundedMinor += Math.min(back, charge.amount_captured);
  }
  return { ...sum, totalMinor: invoice.total, startingMinor: invoice.starting_balance, dueMinor: invoice.amount_due, paidMinor: invoice.amount_paid, creditedMinor: invoice.post_payment_credit_notes_amount ?? 0, offStripeMinor: invoice.amount_paid_off_stripe ?? 0 };
}

/** Why a paid invoice doesn't stand for money that was taken and kept; null when it does. */
export function notKept(i: InvoiceMoney): string | null {
  if (i.offStripeMinor > 0) return 'it was marked as paid outside Stripe';
  // Nothing taken is a bill too small to charge: all of it is owed on.
  if (i.paidMinor === 0 ? i.dueMinor > 0 : i.paidMinor !== i.totalMinor + i.startingMinor || i.listedMinor !== i.paidMinor) return "the payments Stripe lists don't add up to the invoice: read it in Stripe";
  if (i.refundedMinor > 0 || i.creditedMinor > 0) return 'some of it was given back';
  return i.disputed ? 'the payer disputes it' : null;
}

/** Asks Stripe with GET alone: a key that can only read invoices, customers, payment intents, charges and disputes is enough. */
export function stripeHeldReader(o: { secretKey: string; httpClient?: Stripe.HttpClient }): HeldReader {
  const stripe = new Stripe(o.secretKey, { apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion, telemetry: false, maxNetworkRetries: o.httpClient ? 0 : 2, ...(o.httpClient ? { httpClient: o.httpClient } : {}) });
  const ask: Ask = async <T>(fn: () => Promise<T>): Promise<T> => { try { return await fn(); } catch (e) { throw toGatewayError(e); } };

  async function forgiven(customer: string, p: Payment): Promise<boolean> {
    for (let after: string | undefined; ;) {
      const page = await ask(() => stripe.customers.listBalanceTransactions(customer, { limit: 100, ...(after !== undefined ? { starting_after: after } : {}) }));
      if (page.data.some((t) => t.type === 'adjustment' && t.amount === -p.totalMinor && (t.description ?? '').includes(p.id))) return true;
      after = page.data.at(-1)?.id;
      if (!page.has_more || after === undefined) return false;
    }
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
          ...(await invoiceMoney(stripe, ask, i)), id: i.id!, status: i.status ?? 'unknown', currency: i.currency.toUpperCase(),
          forgiven: i.status === 'paid' && i.amount_paid === 0 && await forgiven(customerId, p),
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

export type Retry = { refused: string } | { stripeInvoiceId: string; owed: Owed };

/** Retry: only a bill Stripe has as paid, for the same total, with all of it kept. */
export function retryOf(p: Payment, account: Account, s: StripeFacts, o: { now: Date; otherName: boolean }): Retry {
  if (tooSoon(p, o.now)) return { refused: 'it was held less than 10 minutes ago: try again later' };
  const paid = s.invoices.filter((i) => i.status === 'paid');
  const [i] = paid;
  if (!i) return { refused: 'Stripe shows no paid invoice for it' };
  if (paid.length > 1 || s.invoices.some((x) => x.status !== 'paid' && x.status !== 'void')) return { refused: 'Stripe has another invoice for it that is not void' };
  if (i.totalMinor !== p.totalMinor || i.currency !== p.currency) return { refused: "Stripe's total is not ours" };
  if (i.startingMinor < 0 || i.startingMinor > p.carriedMinor) return { refused: 'more, or less, was asked beside the total than the payer was shown' };
  const gone = i.forgiven ? 'it was taken off the balance: close it' : notKept(i);
  if (gone !== null) return { refused: gone };
  if (!i.named && !o.otherName) return { refused: "the invoice is made out to another name or country. Give the business a right one first, then add --other-name; or refund it and close" };
  if (p.stripeInvoiceId !== null && p.stripeInvoiceId !== i.id) return { refused: 'it was held with another invoice' };
  const owed = owedNow(account, s);
  return owed ? { stripeInvoiceId: i.id, owed } : { refused: STRANGE_BALANCE };
}

export const STRANGE_BALANCE = "the customer's balance in Stripe has something that no bill of ours left";
export interface Owed { from: number; to: number }
/**
 * What the account owes from small bills: what Stripe says now, and never more than our bills left. An older server didn't
 * write it as it held the payment, and later bills may have changed it. Null when Stripe has more than that.
 */
export function owedNow(account: Account, s: StripeFacts): Owed | null {
  const from = account.carriedMinor ?? 0;
  const left = Math.max(0, ...s.invoices.filter((i) => i.status === 'paid' && i.paidMinor === 0).map((i) => i.startingMinor + (i.forgiven ? 0 : i.totalMinor)));
  return s.balanceMinor === null || s.balanceMinor > Math.max(from, left) ? null : { from, to: Math.max(0, s.balanceMinor) };
}

/** Close: only when nothing was taken, or all of it was given back. Null is yes. */
export function closeRefusal(p: Payment, s: StripeFacts, now: Date): string | null {
  if (tooSoon(p, now)) return 'it was held less than 10 minutes ago: try again later';
  for (const i of s.invoices) {
    if (i.status === 'void') continue;
    if (i.status !== 'paid') return `invoice ${i.id} is ${i.status}: ${i.status === 'draft' ? 'delete' : 'void'} it in Stripe first`;
    if (i.forgiven) continue;
    if (i.offStripeMinor > 0) return `invoice ${i.id} was marked as paid outside Stripe`;
    if (i.paidMinor === 0) return `invoice ${i.id} was too small to charge and is owed on the customer's balance: retry it, or take ${i.totalMinor} (minor units) off the balance in Stripe with ${p.id} in the note, then close`;
    if (i.disputed) return `the payer disputes ${i.id}`;
    if (i.listedMinor !== i.paidMinor) return `the payments Stripe lists don't add up to ${i.id}: read it in Stripe`;
    if (i.refundedMinor < i.paidMinor) return `invoice ${i.id} was paid and not refunded in full`;
  }
  return null;
}
