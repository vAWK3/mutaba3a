import { describe, expect, it } from 'vitest';
import { fakeStripe, type SeenRequest } from '../../stripe/__tests__/fake-http.js';
import { WITH_ZZ, ZZ_TAX } from '../../jurisdictions/__tests__/fake-layer.js';
import { billingTaxes, NO_BILLING_TAXES, type BillingTaxes } from '../../jurisdictions/index.js';
import { BillHeld, type Bill } from '../collector.js';
import { createStripeCollector } from '../stripe-collector.js';

const BILL: Bill = {
  id: 'pay_1', customer: 'cus_1', currency: 'ILS', since: new Date('2027-01-04T10:00:00Z'), taxMinor: 1062, totalMinor: 6962,
  billTo: { legalName: 'Olive Studio', email: 'pay@olive.example.test', taxNumber: '515151515', address: { country: 'IL', city: 'Haifa' } },
  lines: [{ orgId: 'o1', line: 'makhzan.plus', month: '2027-01', amountMinor: 5900, taxMinor: 1062 }],
};
type Reply = { status: number; body: unknown };
const declined: Reply = { status: 402, body: { error: { type: 'card_error', code: 'card_declined', message: 'no' } } };

/** Enough of Stripe to hold invoices. `on` answers a call instead, or runs it and then loses the answer (`lost`). */
function stripe(o: { on?: (r: SeenRequest) => Reply | 'lost' | undefined; total?: number; taxes?: BillingTaxes } = {}) {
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

describe('taking money through Stripe', () => {
  it('asks for our amounts and our VAT, and pays the invoice once its total is ours', async () => {
    const s = stripe();
    expect(await s.collector.collect(BILL)).toEqual({ paid: true, stripeInvoiceId: 'in_1' });
    const lines = s.asked('/add_lines')[0]!.form;
    expect(lines.get('lines[0][amount]')).toBe('5900');
    expect(lines.get('lines[0][tax_amounts][0][amount]')).toBe('1062');
    expect(lines.get('lines[0][tax_amounts][0][tax_rate_data][percentage]')).toBe('18');
    const made = s.asked('/invoices')[0]!;
    expect(made.form.get('auto_advance')).toBe('false');
    expect(made.form.get('custom_fields[0][value]')).toBe('515151515');
    expect(made.headers.get('idempotency-key')).toBe('suite-pay_1-invoice');
    expect(s.asked('/pay')[0]!.form.get('off_session')).toBe('true');
  });

  it('asked again after the answer was lost, finds the paid invoice and pays nothing more', async () => {
    let lose = true;
    const s = stripe({ on: (r) => (lose && r.path.endsWith('/pay') ? 'lost' : undefined) });
    await expect(s.collector.collect(BILL)).rejects.toMatchObject({ transient: true });
    lose = false;
    expect(await s.collector.collect(BILL)).toEqual({ paid: true, stripeInvoiceId: 'in_1' });
    expect(s.asked('/pay')).toHaveLength(1);
    expect(s.invoices.size).toBe(1);
  });

  it.each(['/invoices', '/add_lines', '/finalize'])('goes on with the same invoice when the answer to %s was lost', async (step) => {
    let lose = true;
    const s = stripe({ on: (r) => (lose && r.method === 'POST' && r.path.endsWith(step) ? 'lost' : undefined) });
    await expect(s.collector.collect(BILL)).rejects.toMatchObject({ transient: true });
    lose = false;
    expect(await s.collector.collect(BILL)).toEqual({ paid: true, stripeInvoiceId: 'in_1' });
    expect(s.invoices.size).toBe(1);
    expect(s.invoices.get('in_1')).toMatchObject({ total: 6962 });
  });

  it('a refused card leaves no open invoice, and the same payment stays refused', async () => {
    const s = stripe({ on: (r) => (r.path.endsWith('/pay') ? declined : undefined) });
    expect(await s.collector.collect(BILL)).toEqual({ paid: false });
    expect(s.invoices.get('in_1')!.status).toBe('void');
    expect(await s.collector.collect(BILL)).toEqual({ paid: false });
    expect(s.asked('/pay')).toHaveLength(1);
  });

  it('charges nothing when the total is not ours to the agora', async () => {
    const s = stripe({ total: 6963 });
    await expect(s.collector.collect(BILL)).rejects.toBeInstanceOf(BillHeld);
    expect(s.asked('/finalize')).toHaveLength(0);
    expect(s.asked('/pay')).toHaveLength(0);
  });

  it('holds a bill Stripe will never take, and asks again when Stripe is only down', async () => {
    const bad = stripe({ on: (r) => (r.path.endsWith('/add_lines') ? { status: 400, body: { error: { type: 'invalid_request_error', message: 'bad' } } } : undefined) });
    await expect(bad.collector.collect(BILL)).rejects.toBeInstanceOf(BillHeld);
    const down = stripe({ on: () => ({ status: 503, body: { error: { type: 'api_error', message: 'down' } } }) });
    await expect(down.collector.collect(BILL)).rejects.toMatchObject({ transient: true });
  });

  it('says that a month was charged at the minimum, or the count beside the amount reads as a mistake', async () => {
    const s = stripe();
    const month = { orgId: 'o1', line: 'mthool.employees', month: '2027-01' };
    await s.collector.collect({ ...BILL, taxMinor: 1512, totalMinor: 9912, lines: [{ ...month, quantity: 1, minimumMinor: 2400, amountMinor: 2400, taxMinor: 432 }, { ...month, quantity: 10, amountMinor: 6000, taxMinor: 1080 }] });
    const lines = s.asked('/add_lines')[0]!.form;
    expect([0, 1].map((i) => lines.get(`lines[${i}][description]`))).toEqual(['mthool.employees · 2027-01 · 1 · minimum', 'mthool.employees · 2027-01 · 10']);
  });
  it('MUT-2740: a charge written with VAT is collected with it after the tax is switched off, at the total written', async () => {
    const s = stripe({ taxes: NO_BILLING_TAXES });
    expect(await s.collector.collect(BILL)).toMatchObject({ paid: true });
    expect(s.asked('/add_lines')[0]!.form.get('lines[0][tax_amounts][0][amount]')).toBe('1062');
    expect(s.invoices.get('in_1')).toMatchObject({ total: 6962 });
  });
  it('MUT-2740: a charge written without VAT is collected without it after the tax is switched on', async () => {
    const s = stripe();
    expect(await s.collector.collect({ ...BILL, taxMinor: 0, totalMinor: 5900, lines: [{ ...BILL.lines[0]!, taxMinor: 0 }] })).toMatchObject({ paid: true });
    expect(s.asked('/add_lines')[0]!.form.has('lines[0][tax_amounts][0][amount]')).toBe(false);
  });
  it('MUT-2740: a second country’s tax goes on the invoice under its own name, percent and type', async () => {
    const s = stripe({ taxes: billingTaxes(['ZZ'], WITH_ZZ) });
    await s.collector.collect({ ...BILL, taxMinor: 443, totalMinor: 6343, billTo: { ...BILL.billTo, address: { country: ZZ_TAX.country } }, lines: [{ ...BILL.lines[0]!, taxMinor: 443 }] });
    const form = s.asked('/add_lines')[0]!.form, row = 'lines[0][tax_amounts][0][tax_rate_data]';
    expect(['display_name', 'percentage', 'country', 'tax_type'].map((k) => form.get(`${row}[${k}]`))).toEqual(['GST', '7.5', 'ZZ', 'gst']);
  });
  it('writes no VAT for a country that has none', async () => {
    const s = stripe();
    await s.collector.collect({ ...BILL, taxMinor: 0, totalMinor: 5900, billTo: { ...BILL.billTo, address: { country: 'PS' } }, lines: [{ ...BILL.lines[0]!, taxMinor: 0 }] });
    expect(s.asked('/add_lines')[0]!.form.has('lines[0][tax_amounts][0][amount]')).toBe(false);
  });
});

describe('the card page', () => {
  const session = (o: object = {}) => ({ id: 'cs_1', mode: 'setup', status: 'complete', customer: 'cus_1', metadata: { barmajiyat_account: 'acc_1' }, setup_intent: { status: 'succeeded', payment_method: { id: 'pm_1', card: { brand: 'visa', last4: '4242', exp_month: 4, exp_year: 2030 } } }, ...o });
  const reading = (body: object) => stripe({ on: (r) => (r.path.includes('/checkout/sessions/') ? { status: 200, body } : undefined) });
  it('gives the card of a finished page, and makes it the one that pays', async () => {
    const s = reading(session());
    expect(await s.collector.savedCard('cs_1')).toEqual({ accountId: 'acc_1', customer: 'cus_1', method: { brand: 'visa', last4: '4242', expMonth: 4, expYear: 2030 } });
    expect(s.asked('/customers/cus_1')[0]!.form.get('invoice_settings[default_payment_method]')).toBe('pm_1');
  });
  it.each([['a page of the app’s own', { metadata: {} }], ['one nobody finished', { status: 'open' }], ['a checkout', { mode: 'subscription' }]])('ignores %s', async (_, o) => {
    const s = reading(session(o));
    expect(await s.collector.savedCard('cs_1')).toBeNull();
    expect(s.asked('/customers/cus_1')).toHaveLength(0);
  });
});
