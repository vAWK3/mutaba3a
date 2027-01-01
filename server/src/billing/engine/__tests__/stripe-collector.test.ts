import { describe, expect, it } from 'vitest';
import { WITH_ZZ, ZZ_TAX } from '../../jurisdictions/__tests__/fake-layer.js';
import { billingTaxes, NO_BILLING_TAXES } from '../../jurisdictions/index.js';
import { BillHeld, type Bill } from '../collector.js';
import { declined, stripe } from './fake-invoices.js';

const BILL: Bill = {
  id: 'pay_1', customer: 'cus_1', currency: 'ILS', since: new Date('2027-01-04T10:00:00Z'), taxMinor: 1062, totalMinor: 6962, carriedMinor: 0,
  billTo: { legalName: 'Olive Studio', email: 'pay@olive.example.test', taxNumber: '515151515', address: { country: 'IL', city: 'Haifa' } },
  lines: [{ orgId: 'o1', line: 'makhzan.plus', month: '2027-01', amountMinor: 5900, taxMinor: 1062 }],
};

describe('taking money through Stripe', () => {
  it('asks for our amounts and our VAT, and pays the invoice once its total is ours', async () => {
    const s = stripe();
    expect(await s.collector.collect(BILL)).toMatchObject({ paid: true, stripeInvoiceId: 'in_1' });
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
    expect(await s.collector.collect(BILL)).toMatchObject({ paid: true, stripeInvoiceId: 'in_1' });
    expect(s.asked('/pay')).toHaveLength(1);
    expect(s.invoices.size).toBe(1);
  });

  it.each(['/invoices', '/add_lines', '/finalize'])('goes on with the same invoice when the answer to %s was lost', async (step) => {
    let lose = true;
    const s = stripe({ on: (r) => (lose && r.method === 'POST' && r.path.endsWith(step) ? 'lost' : undefined) });
    await expect(s.collector.collect(BILL)).rejects.toMatchObject({ transient: true });
    lose = false;
    expect(await s.collector.collect(BILL)).toMatchObject({ paid: true, stripeInvoiceId: 'in_1' });
    expect(s.invoices.size).toBe(1);
    expect(s.invoices.get('in_1')).toMatchObject({ total: 6962 });
  });

  it('BAR-219: an invoice that came out in somebody else’s name is voided, and no card is asked', async () => {
    const mixed = stripe({ on: (r) => (r.path.endsWith('/customers/cus_1') && r.form.get('name') === 'Olive Studio' ? { status: 200, body: { id: 'cus_1' } } : undefined) });
    await expect(mixed.collector.collect(BILL)).rejects.toBeInstanceOf(BillHeld);
    expect(mixed.asked('/pay')).toHaveLength(0);
    expect(mixed.invoices.get('in_1')!.status).toBe('void');
  });
  it('BAR-219: the same when the answer to the void was lost: held, not a refused card', async () => {
    let lose = true;
    const s = stripe({ on: (r) => (r.path.endsWith('/customers/cus_1') ? { status: 200, body: { id: 'cus_1' } } : lose && r.path.endsWith('/void') ? 'lost' : undefined) });
    await expect(s.collector.collect(BILL)).rejects.toMatchObject({ transient: true });
    lose = false;
    await expect(s.collector.collect(BILL)).rejects.toBeInstanceOf(BillHeld);
    expect(s.asked('/pay')).toHaveLength(0);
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

  describe('MUT-2826: a bill under Stripe’s minimum', () => {
    /** `carriedMinor`: what the engine was told is owed, and has shown. */
    const bill = (id: string, amountMinor: number, carriedMinor = 0): Bill => ({ ...BILL, id, carriedMinor, currency: 'USD', taxMinor: 0, totalMinor: amountMinor, lines: [{ orgId: 'o1', line: 'mtb3a.solo', month: '2027-01', amountMinor, taxMinor: 0 }] });

    it.each(['with balance', 'without balance', 'zero when small'] as const)('is paid without a charge, and the next bill takes both (a draft’s due is %s)', async (draftDue) => {
      const s = stripe({ draftDue });
      expect(await s.collector.collect(bill('pay_1', 39))).toEqual({ paid: true, stripeInvoiceId: 'in_1', carriedMinor: 0, leftMinor: 39 });
      expect([s.charged, s.balance()]).toEqual([[], 39]);
      expect(await s.collector.collect(bill('pay_2', 1200, 39))).toEqual({ paid: true, stripeInvoiceId: 'in_2', carriedMinor: 39, leftMinor: 0 });
      expect([s.charged, s.balance()]).toEqual([[1239], 0]);
      expect(await s.collector.collect(bill('pay_3', 1200))).toMatchObject({ paid: true, stripeInvoiceId: 'in_3' });
      expect(s.charged).toEqual([1239, 1200]);
    });
    it('after another small one: charged once they reach the minimum together', async () => {
      const s = stripe();
      for (const [id, carried, left] of [['pay_1', 0, 20], ['pay_2', 20, 40], ['pay_3', 40, 0]] as const) expect(await s.collector.collect(bill(id, 20, carried))).toMatchObject({ paid: true, carriedMinor: left ? 0 : 40, leftMinor: left });
      expect([s.charged, s.balance()]).toEqual([[60], 0]);
    });
    it('asked again after the answer was lost is still one bill, carried once', async () => {
      let lose = true;
      const s = stripe({ on: (r) => (lose && r.path.endsWith('/finalize') ? 'lost' : undefined) });
      await expect(s.collector.collect(bill('pay_1', 39))).rejects.toMatchObject({ transient: true });
      lose = false;
      expect(await s.collector.collect(bill('pay_1', 39))).toEqual({ paid: true, stripeInvoiceId: 'in_1', carriedMinor: 0, leftMinor: 39 });
      expect([s.charged, s.balance()]).toEqual([[], 39]);
    });
    it('and then a refused card: what was carried waits for the next try', async () => {
      let refuse = true;
      const s = stripe({ on: (r) => (refuse && r.path.endsWith('/pay') ? declined : undefined) });
      await s.collector.collect(bill('pay_1', 39));
      expect(await s.collector.collect(bill('pay_2', 1200, 39))).toEqual({ paid: false });
      refuse = false;
      expect(await s.collector.collect(bill('pay_3', 1200, 39))).toMatchObject({ paid: true });
      expect([s.charged, s.balance()]).toEqual([[1239], 0]);
    });
    it.each([['somebody added', 39, 'adjustment'], ['a credit', -39, 'credit_note']])('a balance that isn’t ours (%s) still holds the bill', async (_, amount, type) => {
      const s = stripe({ balance: { amount, type } });
      await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toBeInstanceOf(BillHeld);
      expect([s.asked('/finalize'), s.charged]).toEqual([[], []]);
    });
    it('a balance somebody changed between the draft and the card is never charged, by this bill or the next', async () => {
      let once = true;
      const s: ReturnType<typeof stripe> = stripe({ on: (r) => { if (once && r.path.endsWith('/finalize')) { once = false; s.move('adjustment', 5000); } return undefined; } });
      await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toBeInstanceOf(BillHeld);
      expect(s.invoices.get('in_1')!.status).toBe('void');
      await expect(s.collector.collect(bill('pay_2', 1200))).rejects.toBeInstanceOf(BillHeld);
      expect([s.charged, s.balance()]).toEqual([[], 5000]);
    });
    it('the same when it was cut off after the invoice was finalized', async () => {
      let lose = true;
      const s: ReturnType<typeof stripe> = stripe({ on: (r) => { if (!lose || !r.path.endsWith('/finalize')) return undefined; s.move('adjustment', 5000); return 'lost'; } });
      await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toMatchObject({ transient: true });
      lose = false;
      await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toBeInstanceOf(BillHeld);
      expect([s.charged, s.invoices.get('in_1')!.status]).toEqual([[], 'void']);
    });
    describe('when somebody’s change was taken by an invoice whose answer was lost, and a small bill came and went since', () => {
      const cutOff = async () => {
        let lose = true;
        const s: ReturnType<typeof stripe> = stripe({ on: (r) => { if (!lose || !r.path.endsWith('/finalize')) return undefined; lose = false; s.move('adjustment', 5000); return 'lost'; } });
        await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toMatchObject({ transient: true });
        await s.collector.collect(bill('pay_2', 20));
        await s.collector.collect(bill('pay_3', 1200, 20));
        expect(s.charged).toEqual([1220]);
        return s;
      };
      it('asked again, it is held', async () => {
        const s = await cutOff();
        await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toBeInstanceOf(BillHeld);
        expect(s.charged).toEqual([1220]);
      });
      it('voided, the next bill is held', async () => {
        const s = await cutOff();
        s.invoices.get('in_1')!.status = 'void';
        s.move('unapplied_from_invoice', 5000, 'in_1');
        await expect(s.collector.collect(bill('pay_4', 1200))).rejects.toBeInstanceOf(BillHeld);
        expect(s.charged).toEqual([1220]);
      });
    });
    it('a change made after a bill took what was carried doesn’t hold that bill', async () => {
      let lose = false;
      const s: ReturnType<typeof stripe> = stripe({ on: (r) => (lose && r.path.endsWith('/finalize') ? 'lost' : undefined) });
      await s.collector.collect(bill('pay_1', 39));
      lose = true;
      await expect(s.collector.collect(bill('pay_2', 1200, 39))).rejects.toMatchObject({ transient: true });
      lose = false;
      s.move('adjustment', 5000);
      expect(await s.collector.collect(bill('pay_2', 1200, 39))).toMatchObject({ paid: true });
      expect([s.charged, s.balance()]).toEqual([[1239], 5000]);
    });
    it('voided before the card was asked, with the answer lost: held, not refused', async () => {
      let once = true, lose = true;
      const s: ReturnType<typeof stripe> = stripe({ on: (r) => {
        if (once && r.path.endsWith('/finalize')) { once = false; s.move('adjustment', 5000); }
        return lose && r.path.endsWith('/void') ? 'lost' : undefined;
      } });
      await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toMatchObject({ transient: true });
      lose = false;
      await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toBeInstanceOf(BillHeld);
      expect(s.charged).toEqual([]);
    });
    it('BAR-219: taken in somebody else’s name, it waits for the operator and says what is owed, and no card is asked', async () => {
      const paid = { id: 'in_1', status: 'paid', total: 39, amount_due: 0, amount_paid: 0, starting_balance: 0, customer_name: 'Somebody else', customer_address: BILL.billTo.address };
      const s = stripe({ on: (r) => (r.path.endsWith('/finalize') ? { status: 200, body: paid } : undefined) });
      const err = await s.collector.collect(bill('pay_1', 39)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BillHeld);
      expect((err as BillHeld).taken).toMatchObject({ stripeInvoiceId: 'in_1', carriedMinor: 0, leftMinor: 39 });
      expect(s.charged).toEqual([]);
    });
    it('MUT-2827: a credit somebody gave as it was finalized leaves nothing owed, never less than nothing', async () => {
      const s = stripe({ on: (r) => (r.path.endsWith('/finalize') ? { status: 200, body: { id: 'in_1', status: 'paid', total: 1200, amount_due: 0, amount_paid: 0, starting_balance: -5000, customer_name: BILL.billTo.legalName, customer_address: BILL.billTo.address } } : undefined) });
      expect(await s.collector.collect(bill('pay_1', 1200))).toMatchObject({ paid: true, leftMinor: 0 });
    });
    it('MUT-2827: what was carried is never charged to somebody who wasn’t shown it', async () => {
      const s = stripe();
      await s.collector.collect(bill('pay_1', 39));
      await expect(s.collector.collect(bill('pay_2', 1200))).rejects.toBeInstanceOf(BillHeld);
      await expect(s.collector.collect(bill('pay_3', 1200, 38))).rejects.toBeInstanceOf(BillHeld);
      expect([s.charged, s.balance()]).toEqual([[], 39]);
    });
    it('what somebody settled by hand isn’t asked again, and the bill says so', async () => {
      const s = stripe();
      await s.collector.collect(bill('pay_1', 39));
      s.move('adjustment', -39);
      expect(await s.collector.collect(bill('pay_2', 1200, 39))).toMatchObject({ paid: true, carriedMinor: 0, leftMinor: 0 });
      expect([s.charged, s.balance()]).toEqual([[1200], 0]);
    });
    it('an invoice that asks for anything but our total and what was carried is voided, not paid', async () => {
      const s = stripe({ on: (r) => (r.path.endsWith('/finalize') ? { status: 200, body: { id: 'in_1', status: 'open', total: 1200, amount_due: 0, starting_balance: 0 } } : undefined) });
      await expect(s.collector.collect(bill('pay_1', 1200))).rejects.toBeInstanceOf(BillHeld);
      expect([s.asked('/void').length, s.asked('/pay').length]).toEqual([1, 0]);
    });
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
  it('says the discount beside the amount that is left (BAR-338)', async () => {
    const s = stripe();
    await s.collector.collect({ ...BILL, taxMinor: 540, totalMinor: 3540, lines: [{ orgId: 'o', line: 'mthool.employees', month: '2027-01', amountMinor: 3000, taxMinor: 540, discount: { percent: 25, amountMinor: 1000 } }] });
    const lines = s.asked('/add_lines')[0]!.form;
    expect([lines.get('lines[0][description]'), lines.get('lines[0][amount]')]).toEqual(['mthool.employees · 2027-01 · −25%', '3000']);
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
  it('MUT-2631: is headed by Barmajiyat, whichever app sent the person', async () => {
    const s = stripe({ on: (r) => (r.path.endsWith('/checkout/sessions') ? { status: 200, body: { id: 'cs_1', url: 'https://pay.example.test', expires_at: 1_800_000_000 } } : undefined) });
    await s.collector.cardPage({ accountId: 'acc_1', customer: 'cus_1', currency: 'ILS', returnTo: 'https://business.example.test' });
    expect(s.asked('/checkout/sessions')[0]!.form.get('branding_settings[display_name]')).toBe('Barmajiyat');
  });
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
