import { fakeStripe, type SeenRequest } from '../../stripe/__tests__/fake-http.js';
import { billingTaxes, type BillingTaxes } from '../../jurisdictions/index.js';
import { createStripeCollector } from '../stripe-collector.js';

export type Reply = { status: number; body: unknown };
export const declined: Reply = { status: 402, body: { error: { type: 'card_error', code: 'card_declined', message: 'no' } } };

/** Enough of Stripe to hold invoices. `on` answers a call instead, or runs it and then loses the answer (`lost`). */
export function stripe(o: { on?: (r: SeenRequest) => Reply | 'lost' | undefined; total?: number; taxes?: BillingTaxes } = {}) {
  const invoices = new Map<string, { id: string; status: string; total: number; amount_due: number; metadata: Record<string, string>; lines: { id: string; metadata: { n: string } }[] }>();
  const real = (r: SeenRequest): Reply => {
    const [, , kind, id = '', action] = r.path.split('/');
    if (kind === 'customers') return { status: 200, body: { id: id || 'cus_new' } };
    if (r.method === 'GET' && !id) return { status: 200, body: { object: 'list', data: [...invoices.values()], has_more: false } };
    if (!id) {
      const made = { id: `in_${invoices.size + 1}`, status: 'draft', total: 0, amount_due: 0, metadata: { barmajiyat_payment: r.form.get('metadata[barmajiyat_payment]')! }, lines: [] };
      invoices.set(made.id, made);
      return { status: 200, body: made };
    }
    const invoice = invoices.get(id)!;
    if (action === 'lines') return { status: 200, body: { object: 'list', data: invoice.lines, has_more: false } };
    if (action === 'add_lines') {
      for (let i = 0; r.form.has(`lines[${i}][amount]`); i++) {
        invoice.total += Number(r.form.get(`lines[${i}][amount]`)) + Number(r.form.get(`lines[${i}][tax_amounts][0][amount]`) ?? 0);
        invoice.lines.push({ id: `il_${invoice.lines.length}`, metadata: { n: r.form.get(`lines[${i}][metadata][n]`)! } });
      }
      if (o.total !== undefined) invoice.total = o.total;
      invoice.amount_due = invoice.total;
    }
    if (action === 'finalize') invoice.status = 'open';
    if (action === 'pay') invoice.status = 'paid';
    if (action === 'void') invoice.status = 'void';
    return { status: 200, body: invoice };
  };
  const http = fakeStripe((r) => {
    const own = o.on?.(r);
    if (own === 'lost') { real(r); return { status: 500, body: { error: { type: 'api_error', message: 'lost' } } }; }
    return own ?? real(r);
  });
  const collector = createStripeCollector({ secretKey: 'sk_test_x', timeoutMs: 1000, maxNetworkRetries: 0, nameOf: (l) => l, taxes: o.taxes ?? billingTaxes(['IL']), httpClient: http.httpClient });
  return { ...http, invoices, collector, asked: (action: string) => http.seen.filter((r) => r.method === 'POST' && r.path.endsWith(action)) };
}
