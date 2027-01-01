import Stripe from 'stripe';
import { STRIPE_API_VERSION, StripeGatewayError, toGatewayError } from '../stripe/gateway.js';
import { ENGINE_ACCOUNT_KEY, ENGINE_PAYMENT_KEY } from '../stripe/engine-keys.js';
import { INVOICE_TAX_NUMBER_FIELD } from '../stripe/checkout-gateway.js';
import { invoiceMoney, notKept } from './held.js';
import { BillHeld, type Bill, type Collected, type Collector } from './collector.js';
import type { BillingTaxes } from '../jurisdictions/index.js';
import type { BillTo } from './contract/engine/types.js';

const LINES_A_CALL = 100;
/**
 * MUT-2631: one card page serves every app, so it is headed by the seller. Stripe changes only the page's heading with
 * it: the receipts, the statement and the logo are the Stripe account's own.
 */
const CARD_PAGE_BRAND = { display_name: 'Barmajiyat', button_color: '#0e3b43' } as const;

export interface StripeCollectorOptions {
  secretKey: string;
  timeoutMs: number;
  maxNetworkRetries: number;
  /** What a line is called on the invoice. */
  nameOf: (line: string) => string;
  /** What a country's tax is called and its percent, on or off: a charge written with it is collected with it. */
  taxes: Pick<BillingTaxes, 'known'>;
  httpClient?: Stripe.HttpClient;
}

/**
 * Stripe takes the money and nothing else: the amounts and the VAT are ours, line by line. One invoice is one try. It is
 * finalized only when Stripe's total is ours, and voided when the card is refused, so none is ever left open.
 */
export function createStripeCollector(o: StripeCollectorOptions): Collector {
  const stripe = new Stripe(o.secretKey, {
    apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion, timeout: o.timeoutMs, maxNetworkRetries: o.maxNetworkRetries, telemetry: false,
    ...(o.httpClient ? { httpClient: o.httpClient } : {}),
  });
  const ask = async <T>(fn: () => Promise<T>): Promise<T> => { try { return await fn(); } catch (e) { throw toGatewayError(e); } };
  const again = (id: string, step: string) => ({ idempotencyKey: `suite-${id}-${step}` });

  const describe = (billTo: BillTo) => ({
    name: billTo.legalName, email: billTo.email,
    address: { country: billTo.address.country, line1: billTo.address.line1 ?? '', city: billTo.address.city ?? '', postal_code: billTo.address.postalCode ?? '' },
  });

  /** The invoice of an earlier ask that was cut off. Listed, not searched: a list has what was made a second ago. */
  async function begun(bill: Bill): Promise<Stripe.Invoice | null> {
    const gte = Math.floor(bill.since.getTime() / 1000) - 3600;
    for (let after: string | undefined; ;) {
      const page = await ask(() => stripe.invoices.list({ customer: bill.customer, created: { gte }, limit: 100, ...(after !== undefined ? { starting_after: after } : {}) }));
      const found = page.data.find((i) => i.metadata?.[ENGINE_PAYMENT_KEY] === bill.id);
      if (found) return found;
      after = page.data.at(-1)?.id;
      if (!page.has_more || after === undefined) return null;
    }
  }

  async function make(bill: Bill): Promise<Stripe.Invoice> {
    const { taxNumber } = bill.billTo;
    return ask(() => stripe.invoices.create({
      customer: bill.customer, currency: bill.currency.toLowerCase(), collection_method: 'charge_automatically', auto_advance: false,
      pending_invoice_items_behavior: 'exclude', automatic_tax: { enabled: false }, metadata: { [ENGINE_PAYMENT_KEY]: bill.id },
      ...(taxNumber !== undefined ? { custom_fields: [{ name: INVOICE_TAX_NUMBER_FIELD, value: taxNumber.slice(0, 140) }] } : {}),
    }, again(bill.id, 'invoice')));
  }

  /** The lines it doesn't have yet: a cut-off call may have left some, and Stripe forgets a key after a day. */
  async function fill(bill: Bill, invoice: Stripe.Invoice): Promise<Stripe.Invoice> {
    const has = new Set<string>();
    for (let after: string | undefined; ;) {
      const page = await ask(() => stripe.invoices.listLineItems(invoice.id!, { limit: 100, ...(after !== undefined ? { starting_after: after } : {}) }));
      for (const l of page.data) if (l.metadata?.n !== undefined) has.add(l.metadata.n);
      after = page.data.at(-1)?.id;
      if (!page.has_more || after === undefined) break;
    }
    // MUT-2740: the charge says whether it is taxed, never today's switch, so a tax switched on or off in between changes no total.
    const country = bill.billTo.address.country, layer = o.taxes.known(country);
    const lines = bill.lines.map((l, n) => ({
      amount: l.amountMinor, description: `${o.nameOf(l.line)} · ${l.month}${l.quantity !== undefined ? ` · ${l.quantity}` : ''}${l.minimumMinor !== undefined ? ' · minimum' : ''}${l.discount ? ` · −${l.discount.percent}%` : ''}`, discountable: false, metadata: { n: String(n) },
      ...(layer && l.taxMinor > 0 ? { tax_amounts: [{ amount: l.taxMinor, taxable_amount: l.amountMinor, tax_rate_data: { display_name: layer.name, inclusive: false, percentage: layer.percent, country, tax_type: layer.providerRate.taxType } }] } : {}),
    })).filter((l) => !has.has(l.metadata.n));
    let filled = invoice;
    for (let i = 0; i < lines.length; i += LINES_A_CALL) {
      const part = lines.slice(i, i + LINES_A_CALL);
      filled = await ask(() => stripe.invoices.addLines(invoice.id!, { lines: part }, again(bill.id, `lines-${part[0]!.metadata.n}`)));
    }
    return filled;
  }

  /**
   * MUT-2826: Stripe doesn't charge a bill under its minimum. It calls it paid and owed, and adds it to what the customer's next
   * invoice asks for. MUT-2827: ours may ask for what the payer was shown of that, or less; for anything else on the balance, it waits.
   */
  /** Stripe takes the customer's details as it finalizes: under another bill at that moment, they are somebody else's. */
  const named = (bill: Bill, i: Stripe.Invoice): boolean => (i.customer_name ?? '') === bill.billTo.legalName && (i.customer_address?.country ?? '') === bill.billTo.address.country;
  const ours = (bill: Bill, invoice: Stripe.Invoice): boolean =>
    invoice.total === bill.totalMinor && invoice.starting_balance >= 0 && invoice.starting_balance <= bill.carriedMinor;
  /** Paid with nothing taken from the card: too small, and all of it is owed on. */
  const paid = (invoice: Stripe.Invoice): Extract<Collected, { paid: true }> => {
    // Below zero: somebody gave a credit as it was finalized. That is theirs to see in Stripe; nothing is owed.
    const owed = Math.max(0, invoice.total + invoice.starting_balance);
    return { paid: true, stripeInvoiceId: invoice.id!, ...(invoice.amount_paid === 0 ? { carriedMinor: 0, leftMinor: owed } : { carriedMinor: invoice.starting_balance, leftMinor: 0 }) };
  };
  const held = (bill: Bill, i: Stripe.Invoice, taken?: ReturnType<typeof paid>) => new BillHeld(`Stripe's total for ${i.id} is ${i.total} with ${i.amount_due} due and ${i.starting_balance} from before, ours ${bill.totalMinor} and ${bill.carriedMinor}${i.status === 'draft' || named(bill, i) ? '' : '; it is made out to somebody else'}`, taken);

  /** Paid, in the right name. In another's it waits for the operator, who is told what was taken and what is owed. */
  const settled = (bill: Bill, i: Stripe.Invoice): Collected => { if (!named(bill, i)) throw held(bill, i, paid(i)); return paid(i); };

  async function collect(bill: Bill): Promise<Collected> {
    if (bill.paidBy !== undefined) {
      const found = await ask(() => stripe.invoices.retrieve(bill.paidBy!));
      // Whose name is on it, the operator has seen.
      if (found.status !== 'paid' || found.metadata?.[ENGINE_PAYMENT_KEY] !== bill.id || found.total !== bill.totalMinor) throw held(bill, found);
      // It may have waited for days: what was given back meanwhile buys nothing.
      const gone = notKept(await invoiceMoney(stripe, ask, found));
      if (gone !== null) throw new BillHeld(`${found.id}: ${gone}`);
      return paid(found);
    }
    let invoice = await begun(bill);
    if (invoice?.status === 'paid') return settled(bill, invoice);
    if (invoice?.status === 'void') {
      // Refused by the card, or voided by us before it was asked and the answer was lost.
      if (!named(bill, invoice) || !ours(bill, invoice)) throw held(bill, invoice);
      return { paid: false };
    }
    if (!invoice) invoice = await make(bill);
    const id = invoice.id!;
    if (invoice.status === 'draft') {
      invoice = await fill(bill, invoice);
      if (!ours(bill, invoice)) throw held(bill, invoice);
      // An account's bills can be made out to different organizations, and Stripe takes the customer's details as it finalizes.
      await ask(() => stripe.customers.update(bill.customer, describe(bill.billTo)));
      invoice = await ask(() => stripe.invoices.finalizeInvoice(id, { auto_advance: false }, again(bill.id, 'finalize')));
      // Too small to charge: Stripe has called it paid already, and a paid one can't be voided.
      if (invoice.status === 'paid') return settled(bill, invoice);
    }
    // What the card is about to be asked for. The balance can have changed since the draft, and the customer's details under another bill.
    if (!named(bill, invoice) || invoice.amount_due !== invoice.total + invoice.starting_balance || !ours(bill, invoice)) {
      await ask(() => stripe.invoices.voidInvoice(id, {}, again(bill.id, 'void')));
      throw held(bill, invoice);
    }
    try {
      invoice = await ask(() => stripe.invoices.pay(id, { off_session: true }, again(bill.id, 'pay')));
    } catch (e) {
      if (!(e instanceof StripeGatewayError) || e.transient) throw e;
      // Somebody paid it between our two calls, or the refusal is real.
      const now = await ask(() => stripe.invoices.retrieve(id));
      if (now.status === 'paid') return paid(now);
      if (now.status === 'open') await ask(() => stripe.invoices.voidInvoice(id, {}, again(bill.id, 'void')));
      return { paid: false };
    }
    if (invoice.status !== 'paid') throw new StripeGatewayError({ code: 'invoice_not_settled', type: 'StripeAPIError', requestId: null, transient: true });
    return paid(invoice);
  }

  return {
    async collect(bill) {
      try {
        return await collect(bill);
      } catch (e) {
        // A request Stripe will never take: asking again every few minutes helps nobody.
        if (e instanceof StripeGatewayError && !e.transient) throw new BillHeld(`${e.message}, request ${e.requestId ?? 'unknown'}`);
        throw e;
      }
    },
    async customer(accountId, billTo) {
      // The key covers what never changes; the details follow, and again with every bill.
      const { id } = await ask(() => stripe.customers.create({ metadata: { [ENGINE_ACCOUNT_KEY]: accountId } }, again(accountId, 'customer')));
      await ask(() => stripe.customers.update(id, describe(billTo)));
      return id;
    },
    async cardPage({ accountId, customer, returnTo }) {
      const s = await ask(() => stripe.checkout.sessions.create({ mode: 'setup', customer, allowed_payment_method_types: ['card'], success_url: returnTo, cancel_url: returnTo, branding_settings: CARD_PAGE_BRAND, metadata: { [ENGINE_ACCOUNT_KEY]: accountId } }));
      if (!s.url) throw new StripeGatewayError({ code: null, type: 'StripeAPIError', requestId: null, transient: true });
      return { url: s.url, expiresAt: new Date(s.expires_at * 1000).toISOString() };
    },
    async savedCard(sessionId) {
      const s = await ask(() => stripe.checkout.sessions.retrieve(sessionId, { expand: ['setup_intent.payment_method'] }));
      const accountId = s.metadata?.[ENGINE_ACCOUNT_KEY], customer = typeof s.customer === 'string' ? s.customer : s.customer?.id;
      if (s.mode !== 'setup' || s.status !== 'complete' || accountId === undefined || customer === undefined) return null;
      const setup = typeof s.setup_intent === 'object' ? s.setup_intent : null;
      const method = setup && typeof setup.payment_method === 'object' ? setup.payment_method : null;
      if (setup?.status !== 'succeeded' || !method?.card) return null;
      await ask(() => stripe.customers.update(customer, { invoice_settings: { default_payment_method: method.id } }));
      const { brand, last4, exp_month: expMonth, exp_year: expYear } = method.card;
      return { accountId, customer, method: { brand, last4, expMonth, expYear } };
    },
    async invoiceFile(id) {
      const invoice = await ask(() => stripe.invoices.retrieve(id));
      if (!invoice.invoice_pdf) throw new StripeGatewayError({ code: null, type: 'StripeAPIError', requestId: null, transient: true });
      return invoice.invoice_pdf;
    },
  };
}
