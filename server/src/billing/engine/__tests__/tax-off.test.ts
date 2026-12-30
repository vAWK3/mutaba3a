import { describe, expect, it } from 'vitest';
import { billingTaxes, NO_BILLING_TAXES, type BillingTaxes } from '../../jurisdictions/index.js';
import { SUITE_CATALOG } from '../catalog.js';
import type { Collector } from '../collector.js';
import type { MemoryEngineStore } from '../store.js';
import { engineVat } from '../start.js';
import { declined, stripe } from './fake-invoices.js';
import { CARD, harness } from './harness.js';

/**
 * MUT-2740: a payer in Israel, the engine's own ledger and the real Stripe collector over a fake network. Whatever starts or
 * changes a subscription, with Israel's VAT off Stripe is asked for the price shown and told of no tax. Each way also runs
 * with it on, where 18% must reach Stripe: a way that charged nothing, or that the check can't see, would pass the first alone.
 */
const BILL_TO = { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } };
type Money = { amountMinor: number; taxMinor?: number; totalMinor?: number };
/** The fields these tests read from the engine's answers. */
type Body = Money & { id: string; nextFull: Money; nextCharge: Money; unpaid: Money; now: Money; request: { id: string }; covered: { next: Money }[] };

async function shop(taxes: BillingTaxes, country = 'IL') {
  let refuse = false;
  const s = stripe({ taxes, on: (r) => (refuse && r.path.endsWith('/pay') ? declined : undefined) });
  const h = harness('2027-03-10', { vat: engineVat(taxes) });
  (h.options as { collector: Collector }).collector = s.collector;
  // Their trials are behind them, so a plan is paid for at once.
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
  const ok = async <T = Body>(r: Promise<{ status: number; body: unknown }>): Promise<T> => {
    const { status, body } = await r;
    expect(status, JSON.stringify(body)).toBeLessThan(300);
    return body as T;
  };
  const owner = await h.adapter.seedPerson();
  const orgId = await h.adapter.seedOrg(owner.uid);
  const at = `/engine/v1/orgs/${orgId}`;
  const account = async (uid: string, currency = 'ILS'): Promise<string> => {
    const { id } = await ok(h.adapter.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Olive', currency, billTo: { ...BILL_TO, address: { country } } } }));
    await h.engine.saveCard(id, CARD);
    return id;
  };
  const pay = async (accountId: string, uid = owner.uid) => ok(h.adapter.call('PUT', `${at}/payer`, { uid, body: { accountId } }));
  const add = (line: string, body: object = {}) => ok(h.adapter.call('PUT', `${at}/lines/${line}`, { uid: owner.uid, body }));
  const ask = (line: string, body: object = {}): Promise<Money & { nextFull: Money }> => ok(h.adapter.call('POST', `${at}/lines/${line}/preview`, { uid: owner.uid, body }));
  const bill = () => ok(h.adapter.call('GET', `${at}/subscription`));
  /** What Stripe was asked for, one entry for each invoice line. */
  const asked = () => s.asked('/add_lines').flatMap(({ form }) => {
    const rows: { amount: number; tax: number }[] = [];
    for (let i = 0; form.has(`lines[${i}][amount]`); i++) rows.push({ amount: Number(form.get(`lines[${i}][amount]`)), tax: Number(form.get(`lines[${i}][tax_amounts][0][amount]`) ?? 0) });
    return rows;
  });
  return { s, h, ok, owner, orgId, at, account, pay, add, ask, bill, asked, days: (d: string) => h.adapter.advanceTo(d), refusing: (v: boolean) => { refuse = v; } };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** Runs one way in, and answers the price shown, before tax, for each invoice line it should make, in order. */
type Way = (x: Shop) => Promise<number[]>;
const first = (line: string, body: object = {}): Way => async (x) => {
  await x.pay(await x.account(x.owner.uid));
  const { amountMinor } = await x.ask(line, body);
  await x.add(line, body);
  return [amountMinor];
};
const WAYS: [string, Way][] = [
  ['the first Makhzan plan, by the month', first('makhzan.basic')],
  ['the first Makhzan plan, by the year', first('makhzan.plus', { interval: 'year' })],
  ['the biggest Makhzan plan', first('makhzan.pro')],
  ['a bigger plan, at once', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    const { amountMinor } = await x.ask('makhzan.pro');
    await x.add('makhzan.pro');
    return [basic!, amountMinor];
  }],
  ['a bigger yearly plan, at once', async (x) => {
    const [basic] = await first('makhzan.basic', { interval: 'year' })(x);
    const { amountMinor } = await x.ask('makhzan.plus');
    await x.add('makhzan.plus');
    return [basic!, amountMinor];
  }],
  ['a smaller plan, from the next month', async (x) => {
    const [plus] = await first('makhzan.plus')(x);
    const { nextFull } = await x.ask('makhzan.basic');
    await x.add('makhzan.basic');
    await x.days('2027-04-05');
    return [plus!, nextFull.amountMinor];
  }],
  ['the month after, on the 4th', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    const { nextCharge } = await x.bill();
    await x.days('2027-04-05');
    return [basic!, nextCharge.amountMinor];
  }],
  ['ended, and started again before its last day', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    await x.ok(x.h.adapter.call('DELETE', `${x.at}/lines/makhzan.basic`, { uid: x.owner.uid }));
    await x.add('makhzan.basic');
    const { nextCharge } = await x.bill();
    await x.days('2027-04-05');
    return [basic!, nextCharge.amountMinor];
  }],
  ['ended, and bought again later', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    await x.ok(x.h.adapter.call('DELETE', `${x.at}/lines/makhzan.basic`, { uid: x.owner.uid }));
    await x.days('2027-05-10');
    const { amountMinor } = await x.ask('makhzan.basic');
    await x.add('makhzan.basic');
    return [basic!, amountMinor];
  }],
  ['someone else is asked to pay, and approves', async (x) => {
    const payer = await x.h.adapter.seedPerson();
    const { request } = await x.ok(x.h.adapter.call('PUT', `${x.at}/payer`, { uid: x.owner.uid, body: { email: payer.email, lines: [{ line: 'makhzan.basic' }] } }));
    const accountId = await x.account(payer.uid);
    const [seen] = await x.ok<{ first: Money[] }[]>(x.h.adapter.call('GET', `/engine/v1/people/${payer.uid}/payer-requests`, { uid: payer.uid }));
    await x.ok(x.h.adapter.call('POST', `${x.at}/payer/requests/${request.id}/approve`, { uid: payer.uid, body: { accountId } }));
    return [seen!.first[0]!.amountMinor];
  }],
  ['a refused month, paid with another card', async (x) => {
    const accountId = await x.account(x.owner.uid);
    await x.pay(accountId);
    const { amountMinor, nextFull } = await x.ask('makhzan.basic');
    await x.add('makhzan.basic');
    x.refusing(true);
    await x.days('2027-04-05');
    x.refusing(false);
    await x.h.engine.saveCard(accountId, CARD);
    await x.days('2027-04-07');
    return [amountMinor, nextFull.amountMinor, nextFull.amountMinor];
  }],
  ['a refused month, taken over by a new payer', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    x.refusing(true);
    await x.days('2027-04-05');
    // Straight to the routes: the test's own calls run the job first, which would try the old card again.
    const { unpaid } = await x.ok(x.h.call('GET', `${x.at}/subscription`));
    const { id } = await x.ok(x.h.call('POST', '/engine/v1/accounts', { uid: x.owner.uid, body: { name: 'Second', currency: 'ILS', billTo: BILL_TO } }));
    await x.h.engine.saveCard(id, CARD);
    x.refusing(false);
    await x.ok(x.h.call('PUT', `${x.at}/payer`, { uid: x.owner.uid, body: { accountId: id } }));
    return [basic!, unpaid.amountMinor, unpaid.amountMinor];
  }],
  ['another payer, from the next month', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    const { nextCharge } = await x.bill();
    await x.pay(await x.account(x.owner.uid));
    await x.days('2027-04-05');
    return [basic!, nextCharge.amountMinor];
  }],
  ['a client who pays after a claim', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    await x.ok(x.h.adapter.call('POST', `${x.at}/payer/handover`, { body: { claimedOn: '2027-03-10', previousOwner: x.owner.uid } }));
    await x.days('2027-04-09');
    const client = await x.h.adapter.seedPerson();
    const accountId = await x.account(client.uid);
    const { now } = await x.ok(x.h.adapter.call('POST', `${x.at}/payer/preview`, { uid: client.uid, body: { accountId } }));
    await x.pay(accountId, client.uid);
    return [basic!, now.amountMinor];
  }],
  ['a plan waiting for a gift to end', async (x) => {
    const orgId = x.orgId, base = x.h.options.facts.of;
    const grantRef = await x.h.adapter.grantPerson(x.owner.uid, 'makhzan', 'basic', [orgId]);
    x.h.options.facts.of = async (ids, now) => new Map([...(await base(ids, now))].map(([id, f]) => [id, { ...f, given: [...x.h.given].filter(([, g]) => g.orgIds.includes(id)).map(([ref, { orgIds: _, ...g }]) => ({ grantRef: ref, ...g })) }]));
    await x.ok(x.h.adapter.call('POST', `${x.at}/cover/move`, { operator: true, body: { grantRef, until: '2027-03-31' } }));
    await x.h.adapter.planLine(orgId, 'makhzan.basic');
    await x.pay(await x.account(x.owner.uid));
    const { covered } = await x.bill();
    await x.days('2027-04-05');
    return [covered[0]!.next.amountMinor];
  }],
  ['a setup fee', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    const { nextCharge } = await x.bill();
    const fee = await x.ok(x.h.adapter.call('PUT', `${x.at}/setup-fees/makhzan`, { operator: true, body: { amountMinor: 12_345, currency: 'ILS', month: '2027-04' } }));
    await x.days('2027-04-05');
    return [basic!, nextCharge.amountMinor, fee.amountMinor];
  }],
  ['MTB3A through the engine', first('mtb3a.solo')],
  ['Malafat, and an add-on', async (x) => {
    const [plan] = await first('malafat.starter')(x);
    const { amountMinor } = await x.ask('malafat.client_portal');
    await x.add('malafat.client_portal');
    return [plan!, amountMinor];
  }],
  ['Mthool, counted at the month’s end', async (x) => {
    await x.pay(await x.account(x.owner.uid));
    const { nextFull } = await x.ask('mthool.employees');
    await x.add('mthool.employees');
    await x.days('2027-04-04');
    await x.ok(x.h.adapter.call('PUT', `${x.at}/lines/mthool.employees/quantity/2027-03`, { body: { quantity: 10, digest: 'd' } }));
    await x.days('2027-04-05');
    return [10 * nextFull.amountMinor];
  }],
];

const sorted = (n: number[]) => [...n].sort((a, b) => a - b);

describe('MUT-2740: every way to start or change a subscription, for a payer in Israel', () => {
  it.each(WAYS)('VAT off: %s is the price shown, and Stripe is told of no tax', async (_, way) => {
    const x = await shop(NO_BILLING_TAXES);
    const shown = await way(x);
    expect(shown.every((n) => n > 0)).toBe(true);
    expect(sorted(x.asked().map((r) => r.amount))).toEqual(sorted(shown));
    expect([...x.s.invoices.values()].reduce((n, i) => n + i.total, 0)).toBe(shown.reduce((n, a) => n + a, 0));
    for (const { path, form } of x.s.seen) {
      for (const [k, v] of form) if (/tax/i.test(k)) expect([path, k, v]).toEqual(['/v1/invoices', 'automatic_tax[enabled]', 'false']);
    }
    expect(x.h.errors).toEqual([]);
  });

  it.each(WAYS)('VAT on: %s has 18% on top of the same price', async (_, way) => {
    const x = await shop(billingTaxes(['IL']));
    const shown = await way(x);
    expect(sorted(x.asked().map((r) => r.amount))).toEqual(sorted(shown));
    for (const r of x.asked()) expect(r.tax).toBe(Math.round(r.amount * 0.18));
  });

  it('VAT off: what the page is told has no VAT either', async () => {
    const x = await shop(NO_BILLING_TAXES);
    await first('makhzan.basic')(x);
    const seen = [await x.ask('makhzan.plus'), await x.bill()];
    const found: number[] = [];
    JSON.stringify(seen, (k, v) => { if (k === 'taxMinor') found.push(v as number); return v; });
    expect(found.length).toBeGreaterThan(2);
    expect(new Set(found)).toEqual(new Set([0]));
  });

  it('VAT off: an address moved to Israel adds none', async () => {
    const x = await shop(NO_BILLING_TAXES, 'PS');
    const accountId = await x.account(x.owner.uid);
    await x.pay(accountId);
    await x.add('makhzan.basic');
    await x.ok(x.h.adapter.call('PATCH', `/engine/v1/accounts/${accountId}`, { uid: x.owner.uid, body: { billTo: BILL_TO } }));
    await x.days('2027-04-05');
    expect(x.asked()).toHaveLength(2);
    expect(x.asked().every((r) => r.tax === 0)).toBe(true);
  });

  it('every app the engine sells for has a way above', () => {
    expect(SUITE_CATALOG.apps.map((a) => a.app).sort()).toEqual(['makhzan', 'malafat', 'mtb3a', 'mthool']);
  });
});

describe('MUT-2740: bought with 18% before the release', () => {
  /** Buys with the rule the released engine has (18% for Israel), then goes on with the tax off, as the release does. */
  async function released(body: object = {}) {
    const x = await shop(billingTaxes(['IL']));
    await first('makhzan.basic', body)(x);
    const after = stripe({ taxes: NO_BILLING_TAXES });
    x.h.options.rules.vat = engineVat(NO_BILLING_TAXES);
    (x.h.options as { collector: Collector }).collector = after.collector;
    return { x, after };
  }
  it('the next month is charged without it: the engine keeps no rate on a subscription', async () => {
    const { x, after } = await released();
    await x.days('2027-04-05');
    expect(after.asked('/add_lines')).toHaveLength(1);
    expect(after.asked('/add_lines')[0]!.form.has('lines[0][tax_amounts][0][amount]')).toBe(false);
  });
  it('what was paid stays as written', async () => {
    const { x } = await released();
    await x.days('2027-04-05');
    const charges = Object.values((await (x.h.store as MemoryEngineStore).read()).charges).sort((a, b) => a.month.localeCompare(b.month));
    expect(charges.map((c) => c.taxMinor > 0)).toEqual([true, false]);
  });
  it('an upgrade gives back the unused days before VAT: the VAT already paid on them is not credited', async () => {
    const { x, after } = await released({ interval: 'year' });
    const { amountMinor } = await x.ask('makhzan.plus');
    await x.add('makhzan.plus');
    const [plus, basic] = ['makhzan.plus', 'makhzan.basic'].map((id) => SUITE_CATALOG.apps.flatMap((a) => a.lines).find((l) => l.line === id)!.prices.find((p) => p.interval === 'year')!.firstYearMinor!);
    // The year ends on 29 February 2028, 366 days; nine are gone on the 10th.
    const left = 357 / 366;
    expect(amountMinor).toBe(Math.round(plus! * left) - Math.round(basic! * left));
    expect(after.asked('/add_lines')[0]!.form.get('lines[0][amount]')).toBe(String(amountMinor));
  });
  it('a card that paid with 18% while the answer was lost over the switch is held for the operator, and turns nothing on', async () => {
    let lose = true;
    const s = stripe({ taxes: billingTaxes(['IL']), on: (r) => (lose && r.path.endsWith('/pay') ? 'lost' : undefined) });
    const x = await shop(billingTaxes(['IL']));
    const alerts: string[] = [];
    Object.assign(x.h.options, { collector: s.collector, alert: (id: string) => { alerts.push(id); } });
    await x.pay(await x.account(x.owner.uid));
    const buy = () => x.h.call('PUT', `${x.at}/lines/makhzan.basic`, { uid: x.owner.uid, key: 'k1', body: {} });
    expect((await buy()).status).toBe(503);
    lose = false;
    x.h.options.rules.vat = engineVat(NO_BILLING_TAXES);
    expect((await buy()).status).toBe(503);
    expect(alerts).toHaveLength(1);
    expect(s.asked('/pay')).toHaveLength(1);
    expect((await x.h.engine.entitlements(x.orgId)).items).toEqual([]);
  });
});
