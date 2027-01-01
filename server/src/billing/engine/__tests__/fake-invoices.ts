import { fakeStripe, type SeenRequest } from '../../stripe/__tests__/fake-http.js';
import { billingTaxes, type BillingTaxes } from '../../jurisdictions/index.js';
import { createStripeCollector } from '../stripe-collector.js';

export type Reply = { status: number; body: unknown };
export const declined: Reply = { status: 402, body: { error: { type: 'card_error', code: 'card_declined', message: 'no' } } };

/** What Stripe charges at least, and what it does with less: paid at once, and owed on the customer's balance. */
export const MINIMUM = 50;

/** Enough of Stripe to hold invoices. `on` answers a call instead, or runs it and then loses the answer (`lost`). */
export function stripe(o: { on?: (r: SeenRequest) => Reply | 'lost' | undefined; total?: number; taxes?: BillingTaxes; /** The customer's balance before, and what made it. */ balance?: { amount: number; type: string }; /** What a draft says is due: Stripe doesn't document whether the balance, or the minimum, is in it yet. */ draftDue?: 'with balance' | 'without balance' | 'zero when small' } = {}) {
  const invoices = new Map<string, { id: string; currency: string; status: string; total: number; amount_due: number; amount_paid: number; starting_balance: number; metadata: Record<string, string>; lines: { id: string; metadata: { n: string } }[] }>();
  const moves: { id: string; type: string; amount: number; invoice: string | null; description: string | null; ending_balance: number }[] = [];
  const balance = () => moves[0]?.ending_balance ?? 0;
  const move = (type: string, amount: number, invoice: string | null = null, description: string | null = null) => { if (amount !== 0) moves.unshift({ id: `cbtxn_${moves.length + 1}`, type, amount, invoice, description, ending_balance: balance() + amount }); };
  /** Whoever the customer is when an invoice is finalized is on it for good. */
  const customer = { customer_name: null as string | null, customer_address: null as { country: string | null } | null };
  const charged: number[] = [];
  /** By invoice: what the operator gave back by hand, and what the payer disputes. */
  const refunds = new Map<string, number>(), disputed = new Map<string, string>();
  if (o.balance) move(o.balance.type, o.balance.amount);
  const real = (r: SeenRequest): Reply => {
    const [, , kind, id = '', action] = r.path.split('/');
    if (kind === 'customers' && action === 'balance_transactions') return { status: 200, body: { object: 'list', data: moves, has_more: false } };
    if (kind === 'customers' && r.form.has('name')) Object.assign(customer, { customer_name: r.form.get('name'), customer_address: { country: r.form.get('address[country]') } });
    if (kind === 'customers') return { status: 200, body: { id: id || 'cus_new', balance: balance() } };
    if (kind === 'disputes') return { status: 200, body: { object: 'list', has_more: false, data: [...disputed].filter(([i]) => `ch_${i}` === r.query.get('charge')).map(([i, status]) => ({ id: 'dp_1', status, amount: invoices.get(i)!.amount_paid })) } };
    if (kind === 'payment_intents') return { status: 200, body: { id, latest_charge: { id: `ch_${id.slice(3)}`, amount_captured: invoices.get(id.slice(3))!.amount_paid, amount_refunded: refunds.get(id.slice(3)) ?? 0, disputed: disputed.has(id.slice(3)) } } };
    if (r.method === 'GET' && !id) return { status: 200, body: { object: 'list', data: [...invoices.values()], has_more: false } };
    if (!id) {
      const made = { id: `in_${invoices.size + 1}`, currency: r.form.get('currency')!, status: 'draft', total: 0, amount_due: 0, amount_paid: 0, starting_balance: balance(), metadata: { barmajiyat_payment: r.form.get('metadata[barmajiyat_payment]')! }, lines: [] };
      invoices.set(made.id, made);
      return { status: 200, body: made };
    }
    const invoice = invoices.get(id)!;
    if (invoice.status === 'draft') invoice.starting_balance = balance();
    if (action === 'lines') return { status: 200, body: { object: 'list', data: invoice.lines, has_more: false } };
    if (action === 'add_lines') {
      for (let i = 0; r.form.has(`lines[${i}][amount]`); i++) {
        invoice.total += Number(r.form.get(`lines[${i}][amount]`)) + Number(r.form.get(`lines[${i}][tax_amounts][0][amount]`) ?? 0);
        invoice.lines.push({ id: `il_${invoice.lines.length}`, metadata: { n: r.form.get(`lines[${i}][metadata][n]`)! } });
      }
      if (o.total !== undefined) invoice.total = o.total;
      invoice.amount_due = Math.max(0, invoice.total + (o.draftDue === 'without balance' ? 0 : invoice.starting_balance));
      if (o.draftDue === 'zero when small' && invoice.amount_due < MINIMUM) invoice.amount_due = 0;
    }
    if (action === 'finalize') {
      Object.assign(invoice, customer);
      const due = invoice.total + invoice.starting_balance;
      invoice.status = due < MINIMUM ? 'paid' : 'open';
      invoice.amount_due = due < MINIMUM ? 0 : due;
      if (due < MINIMUM) move('invoice_too_small', invoice.total, id);
      else move('applied_to_invoice', -invoice.starting_balance, id);
    }
    if (action === 'pay') {
      if (invoice.status === 'paid') return { status: 400, body: { error: { type: 'invalid_request_error', message: 'Invoice is already paid' } } };
      invoice.status = 'paid';
      invoice.amount_paid = invoice.amount_due;
      charged.push(invoice.amount_due);
    }
    if (action === 'void') { invoice.status = 'void'; move('unapplied_from_invoice', invoice.starting_balance, id); }
    return { status: 200, body: r.method === 'GET' && invoice.amount_paid > 0 ? { ...invoice, payments: { object: 'list', data: [{ status: 'paid', payment: { type: 'payment_intent', payment_intent: `pi_${id}` } }] } } : invoice };
  };
  const http = fakeStripe((r) => {
    const own = o.on?.(r);
    if (own === 'lost') { real(r); return { status: 500, body: { error: { type: 'api_error', message: 'lost' } } }; }
    return own ?? real(r);
  });
  const collector = createStripeCollector({ secretKey: 'sk_test_x', timeoutMs: 1000, maxNetworkRetries: 0, nameOf: (l) => l, taxes: o.taxes ?? billingTaxes(['IL']), httpClient: http.httpClient });
  return { ...http, invoices, collector, charged, refunds, disputed, balance, move, asked: (action: string) => http.seen.filter((r) => r.method === 'POST' && r.path.endsWith(action)) };
}
