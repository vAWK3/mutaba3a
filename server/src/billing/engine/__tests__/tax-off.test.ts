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
type Body = Money & { id: string; nextFull: Money; nextCharge: Money; unpaid: Money; now: Money; minimum: Money; request: { id: string }; covered: { next: Money }[] };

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
  const account = async (uid: string, currency = 'ILS'): Promise<string> => {
    const { id } = await ok(h.adapter.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Olive', currency, billTo: { ...BILL_TO, address: { country } } } }));
    await h.engine.saveCard(id, CARD);
    return id;
  };
  /** One business's bill. */
  const business = (id: string) => {
    const at = `/engine/v1/orgs/${id}`, uid = owner.uid;
    return {
      orgId: id, at,
      pay: (accountId: string, by = uid) => ok(h.adapter.call('PUT', `${at}/payer`, { uid: by, body: { accountId } })),
      add: (line: string, body: object = {}) => ok(h.adapter.call('PUT', `${at}/lines/${line}`, { uid, body })),
      end: (line: string) => ok(h.adapter.call('DELETE', `${at}/lines/${line}`, { uid })),
      ask: (line: string, body: object = {}): Promise<Money & { nextFull: Money }> => ok(h.adapter.call('POST', `${at}/lines/${line}/preview`, { uid, body })),
      bill: () => ok(h.adapter.call('GET', `${at}/subscription`)),
    };
  };
  const another = async () => business(await h.adapter.seedOrg(owner.uid));
  /** What Stripe was asked for, one entry for each invoice line. */
  const asked = () => s.asked('/add_lines').flatMap(({ form }) => {
    const rows: { amount: number; tax: number }[] = [];
    for (let i = 0; form.has(`lines[${i}][amount]`); i++) {
      // Taxed once or not at all.
      expect(form.has(`lines[${i}][tax_amounts][1][amount]`)).toBe(false);
      rows.push({ amount: Number(form.get(`lines[${i}][amount]`)), tax: Number(form.get(`lines[${i}][tax_amounts][0][amount]`) ?? 0) });
    }
    return rows;
  });
  /** Everything written down, and everything its payers can read of it. */
  const books = async () => {
    const state = await (h.store as MemoryEngineStore).read();
    const pages = [];
    for (const { id, ownerUid } of Object.values(state.accounts)) for (const of of ['', '/invoices', '/statements']) pages.push(await ok(h.call('GET', `/engine/v1/accounts/${id}${of}`, { uid: ownerUid })));
    for (const id of Object.keys(state.orgs)) for (const of of ['/subscription', '/invoices']) pages.push(await ok(h.call('GET', `/engine/v1/orgs/${id}${of}`, { uid: owner.uid })));
    return { charges: Object.values(state.charges), documents: Object.values(state.invoices).filter((i) => i.status !== 'void'), pages: JSON.stringify(pages) };
  };
  return { s, h, ok, owner, account, asked, books, another, ...business(orgId), days: (d: string) => h.adapter.advanceTo(d), refusing: (v: boolean) => { refuse = v; } };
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
    await x.end('makhzan.basic');
    await x.add('makhzan.basic');
    const { nextCharge } = await x.bill();
    await x.days('2027-04-05');
    return [basic!, nextCharge.amountMinor];
  }],
  ['ended, and bought again later', async (x) => {
    const [basic] = await first('makhzan.basic')(x);
    await x.end('makhzan.basic');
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

/** A plan of `app`, from its first day to its last. `bigger`: what it can move up to. */
const lifeOf = (plan: string, bigger?: string): [string, Way][] => [
  [`${plan} by the month, and its next month`, async (x) => {
    const [paid] = await first(plan)(x);
    const { nextCharge } = await x.bill();
    await x.days('2027-04-05');
    return [paid!, nextCharge.amountMinor];
  }],
  [`${plan} by the year, and its next year`, async (x) => {
    const [paid] = await first(plan, { interval: 'year' })(x);
    // Until its last month, the next bill is the month's count of what comes with the plan, if anything is counted.
    await x.days('2028-02-10');
    const { nextCharge } = await x.bill();
    await x.days('2028-03-05');
    return [paid!, nextCharge.amountMinor];
  }],
  [`${plan} ended, and kept`, async (x) => {
    const [paid] = await first(plan)(x);
    await x.end(plan);
    await x.add(plan);
    const { nextCharge } = await x.bill();
    await x.days('2027-04-05');
    return [paid!, nextCharge.amountMinor];
  }],
  [`${plan} ended, and bought again`, async (x) => {
    const [paid] = await first(plan)(x);
    await x.end(plan);
    await x.days('2027-05-10');
    const { amountMinor } = await x.ask(plan);
    await x.add(plan);
    return [paid!, amountMinor];
  }],
  [`${plan}: its payer stops, and keeps paying`, async (x) => {
    const [paid] = await first(plan)(x);
    await x.ok(x.h.adapter.call('DELETE', `${x.at}/payer`, { uid: x.owner.uid }));
    await x.ok(x.h.adapter.call('PUT', `${x.at}/payer/keep`, { uid: x.owner.uid }));
    const { nextCharge } = await x.bill();
    await x.days('2027-04-05');
    return [paid!, nextCharge.amountMinor];
  }],
  [`${plan} cut off for an unpaid month, and paid with another card`, async (x) => {
    const [paid] = await first(plan)(x);
    x.refusing(true);
    await x.days('2027-04-30');
    const { unpaid } = await x.ok(x.h.call('GET', `${x.at}/subscription`));
    x.refusing(false);
    const before = x.asked().length;
    await x.h.engine.saveCard(Object.keys((await (x.h.store as MemoryEngineStore).read()).accounts)[0]!, CARD);
    await x.days('2027-05-01');
    // Every refused try was a document of its own, for the same amount.
    expect(x.asked().slice(1).every((r) => r.amount === unpaid.amountMinor)).toBe(true);
    expect(x.asked().length).toBeGreaterThan(before);
    return [paid!, ...x.asked().slice(1).map(() => unpaid.amountMinor)];
  }],
  ...(bigger ? ([
    [`${plan} to ${bigger} at once, less its unused days`, async (x) => {
      const [paid] = await first(plan)(x);
      const { amountMinor } = await x.ask(bigger);
      await x.add(bigger);
      return [paid!, amountMinor];
    }],
    [`${plan} to ${bigger} at once, by the year, less its unused months`, async (x) => {
      const [paid] = await first(plan, { interval: 'year' })(x);
      await x.days('2027-07-10');
      const { amountMinor } = await x.ask(bigger);
      await x.add(bigger);
      return [paid!, amountMinor];
    }],
    [`${bigger} to ${plan}, from the next month`, async (x) => {
      const [paid] = await first(bigger)(x);
      const { nextFull } = await x.ask(plan);
      await x.add(plan);
      await x.days('2027-04-05');
      return [paid!, nextFull.amountMinor];
    }],
  ] as [string, Way][]) : []),
];

const PACKS = ['mtb3a.pack_documents', 'mtb3a.pack_receipts'];
/** A pack on MTB3A's plan, and what the plan cost. */
const packed = async (x: Shop, pack: string, body: object = {}, interval = 'month'): Promise<number[]> => {
  const [plan] = await first('mtb3a.solo', { interval })(x);
  const { amountMinor } = await x.ask(pack, body);
  await x.add(pack, body);
  return [plan!, amountMinor];
};
const priceOf = (line: string, interval = 'month', day = '2027-03-10') =>
  SUITE_CATALOG.apps.flatMap((a) => a.lines).find((l) => l.line === line)!.prices.find((p) => p.currency === 'ILS' && p.interval === interval && p.from <= day && day <= (p.to ?? '9999'))!.amountMinor;
const PACK_WAYS: [string, Way][] = [
  ...PACKS.flatMap((pack): [string, Way][] => [
    [`${pack} by the month, and its next month`, async (x) => {
      const paid = await packed(x, pack);
      await x.days('2027-04-05');
      return [...paid, priceOf('mtb3a.solo'), priceOf(pack)];
    }],
    [`${pack} by the year, and its next year`, async (x) => {
      const paid = await packed(x, pack, {}, 'year');
      await x.days('2028-03-05');
      return [...paid, priceOf('mtb3a.solo', 'year'), priceOf(pack, 'year')];
    }],
    [`${pack} removed, and kept: not charged twice`, async (x) => {
      const paid = await packed(x, pack);
      await x.end(pack);
      expect((await x.ask(pack)).amountMinor).toBe(0);
      await x.add(pack);
      await x.days('2027-04-05');
      return [...paid, priceOf('mtb3a.solo'), priceOf(pack)];
    }],
    [`${pack} removed, and bought again`, async (x) => {
      const paid = await packed(x, pack);
      await x.end(pack);
      await x.days('2027-04-10');
      await x.add(pack);
      return [...paid, priceOf('mtb3a.solo'), priceOf(pack)];
    }],
  ]),
  ['a refused month of a plan and its pack, taken over by a new payer', async (x) => {
    const paid = await packed(x, PACKS[0]!);
    x.refusing(true);
    await x.days('2027-04-05');
    const { id } = await x.ok(x.h.call('POST', '/engine/v1/accounts', { uid: x.owner.uid, body: { name: 'Second', currency: 'ILS', billTo: BILL_TO } }));
    await x.h.engine.saveCard(id, CARD);
    x.refusing(false);
    await x.ok(x.h.call('PUT', `${x.at}/payer`, { uid: x.owner.uid, body: { accountId: id } }));
    const month = [priceOf('mtb3a.solo'), priceOf(PACKS[0]!)];
    return [...paid, ...month, ...month];
  }],
  ['two businesses, each with its own plan and packs, on one account', async (x) => {
    const accountId = await x.account(x.owner.uid), second = await x.another();
    const shown: number[] = [];
    for (const [one, lines] of [[x, ['mtb3a.solo', PACKS[0]!]], [second, ['mtb3a.solo', PACKS[1]!]]] as const) {
      await one.pay(accountId);
      for (const line of lines) {
        shown.push((await one.ask(line)).amountMinor);
        await one.add(line);
      }
    }
    await x.days('2027-04-05');
    return [...shown, ...['mtb3a.solo', PACKS[0]!, 'mtb3a.solo', PACKS[1]!].map((l) => priceOf(l))];
  }],
  ['a business with all four apps', async (x) => {
    await x.pay(await x.account(x.owner.uid));
    const shown: number[] = [];
    for (const line of ['mtb3a.solo', PACKS[0]!, 'malafat.starter', 'malafat.client_portal', 'makhzan.basic']) {
      shown.push((await x.ask(line)).amountMinor);
      await x.add(line);
    }
    await x.add('mthool.employees');
    await x.days('2027-04-04');
    await x.ok(x.h.adapter.call('PUT', `${x.at}/lines/mthool.employees/quantity/2027-03`, { body: { quantity: 10, digest: 'd' } }));
    await x.days('2027-04-05');
    return [...shown, ...['mtb3a.solo', PACKS[0]!, 'malafat.starter', 'malafat.client_portal', 'makhzan.basic'].map((l) => priceOf(l)), 10 * priceOf('mthool.employees')];
  }],
  ['Mthool’s least a month', async (x) => {
    await x.pay(await x.account(x.owner.uid));
    const { minimum } = await x.ok(x.h.adapter.call('POST', `${x.at}/lines/mthool.employees/preview`, { uid: x.owner.uid, body: {} }));
    await x.add('mthool.employees');
    await x.days('2027-04-04');
    await x.ok(x.h.adapter.call('PUT', `${x.at}/lines/mthool.employees/quantity/2027-03`, { body: { quantity: 1, digest: 'd' } }));
    await x.days('2027-04-05');
    return [minimum.amountMinor];
  }],
];
WAYS.push(...lifeOf('mtb3a.solo'), ...lifeOf('malafat.starter', 'malafat.professional'), ...lifeOf('makhzan.basic', 'makhzan.plus'), ...PACK_WAYS);

const NAMES_VAT = /\bVAT\b|\btax\b|ضريبة|מע["״]מ/i;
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
    // Nothing the four apps sell is refunded or credited through Stripe, so no VAT can come back that way either.
    expect(x.s.seen.filter((r) => /refund|credit/.test(r.path))).toEqual([]);
    const { charges, documents, pages } = await x.books();
    expect(charges.length).toBeGreaterThan(0);
    for (const m of [...charges, ...documents, ...documents.flatMap((d) => d.lines)]) expect(m).toMatchObject({ taxMinor: 0, totalMinor: m.amountMinor });
    // The bills and statements a payer reads: every VAT field is 0, and no text names it.
    expect(new Set(pages.match(/"taxMinor":-?\d+/g))).toEqual(new Set(['"taxMinor":0']));
    expect(pages.replaceAll(/"taxMinor":0/g, '')).not.toMatch(NAMES_VAT);
    for (const { form } of x.s.seen) for (const v of form.values()) expect(v).not.toMatch(NAMES_VAT);
    expect(x.h.errors).toEqual([]);
  });

  it.each(WAYS)('VAT on: %s has 18% on top of the same price', async (_, way) => {
    const x = await shop(billingTaxes(['IL']));
    const shown = await way(x);
    expect(sorted(x.asked().map((r) => r.amount))).toEqual(sorted(shown));
    for (const r of x.asked()) expect(r.tax).toBe(Math.round(r.amount * 0.18));
    const { charges, documents } = await x.books();
    for (const m of [...charges, ...documents.flatMap((d) => d.lines)]) expect(m).toMatchObject({ taxMinor: Math.round(m.amountMinor * 0.18), totalMinor: m.amountMinor + m.taxMinor });
    for (const d of documents) expect(d.taxMinor).toBe(d.lines.reduce((n, l) => n + l.taxMinor, 0));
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
    // A pack added to the catalog later needs its own ways here.
    expect(SUITE_CATALOG.apps.flatMap((a) => a.lines).filter((l) => l.pack).map((l) => l.line).sort()).toEqual([...PACKS].sort());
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
  // ADR-809 d5, which MUT-2740's criterion 7 does not cover: an engine subscription follows the setting, both ways.
  it('sold with no tax, then the country is switched on: next month’s bill has 18%', async () => {
    const x = await shop(NO_BILLING_TAXES);
    await first('makhzan.basic')(x);
    const after = stripe({ taxes: billingTaxes(['IL']) });
    const written = Object.values((await (x.h.store as MemoryEngineStore).read()).charges).map((c) => ({ ...c }));
    x.h.options.rules.vat = engineVat(billingTaxes(['IL']));
    (x.h.options as { collector: Collector }).collector = after.collector;
    await x.days('2027-04-05');
    // What was written before the switch is untouched.
    const now = (await (x.h.store as MemoryEngineStore).read()).charges;
    for (const c of written) expect(Object.values(now).filter((n) => n.month === c.month)).toEqual([expect.objectContaining({ amountMinor: c.amountMinor, taxMinor: 0, totalMinor: c.totalMinor })]);
    const [line] = after.asked('/add_lines');
    expect(Number(line!.form.get('lines[0][tax_amounts][0][amount]'))).toBe(Math.round(Number(line!.form.get('lines[0][amount]')) * 0.18));
    const charges = Object.values((await (x.h.store as MemoryEngineStore).read()).charges).sort((a, b) => a.month.localeCompare(b.month));
    expect(charges.map((c) => c.taxMinor > 0)).toEqual([false, true]);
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
    const [plus, basic] = ['makhzan.plus', 'makhzan.basic'].map((line) => priceOf(line, 'year'));
    // The year ends on 29 February 2028, 366 days; nine are gone on the 10th.
    const left = 357 / 366;
    expect(amountMinor).toBe(Math.round(plus! * left) - Math.round(basic! * left));
    expect(after.asked('/add_lines')[0]!.form.get('lines[0][amount]')).toBe(String(amountMinor));
  });
});

/**
 * A payment is written before the card is asked, and may be finished later by a server with another setting. What it was
 * written with counts: the customer pays the total they were shown, once, and gets what they paid for.
 */
describe('MUT-2740: a payment left unfinished when the setting changes', () => {
  const ON = billingTaxes(['IL']);
  type Buy = (x: Shop, key: string) => Promise<{ status: number }>;
  const put = (line: string): Buy => (x, key) => x.h.call('PUT', `${x.at}/lines/${line}`, { uid: x.owner.uid, key, body: {} });

  /** Cuts `buy` off under one setting and finishes it under the other. `old`: the first server kept no rule with it, as api 0.44.7 does. */
  async function across(before: BillingTaxes, after: BillingTaxes, o: { collected: boolean; old?: boolean; prepare?: (x: Shop) => Promise<unknown>; buy: Buy }) {
    let cut = false;
    const s = stripe({ taxes: billingTaxes([]), on: (r) => (!cut || r.method !== 'POST' ? undefined : o.collected ? (r.path.endsWith('/pay') ? 'lost' : undefined) : { status: 500, body: { error: { type: 'api_error', message: 'down' } } }) });
    const x = await shop(before);
    const alerts: string[] = [];
    Object.assign(x.h.options, { collector: s.collector, alert: (id: string) => { alerts.push(id); } });
    await x.pay(await x.account(x.owner.uid));
    await o.prepare?.(x);
    const paid = s.asked('/pay').length;
    cut = true;
    expect((await o.buy(x, 'k1')).status).toBe(503);
    cut = false;
    const store = x.h.store as MemoryEngineStore;
    const [waiting, ...more] = await store.waitingPayments(new Date('2100-01-01'));
    expect(more).toEqual([]);
    if (o.old) await store.write((tx) => tx.putPayment({ ...waiting!, command: waiting!.command && (({ vat: _, ...c }) => c)(waiting!.command) }));
    x.h.options.rules.vat = engineVat(after);
    return { x, s, alerts, store, waiting: waiting!, asks: () => s.asked('/pay').length - paid, total: () => [...s.invoices.values()].at(-1)!.total };
  }

  const directions: [string, BillingTaxes, BillingTaxes, boolean][] = [
    ['on, then off', ON, NO_BILLING_TAXES, false],
    ['on, then off, written by the server before this one', ON, NO_BILLING_TAXES, true],
    ['off, then on', NO_BILLING_TAXES, ON, false],
    ['off, then on, with no rule kept', NO_BILLING_TAXES, ON, true],
  ];
  const buys: [string, Buy, ((x: Shop) => Promise<unknown>)?][] = [
    ['a first purchase', put('makhzan.basic')],
    ['an upgrade', put('makhzan.pro'), (x) => x.add('makhzan.basic')],
    ['a pack', put('mtb3a.pack_documents'), (x) => x.add('mtb3a.solo')],
  ];
  describe.each(directions)('VAT %s', (_, before, after, old) => {
    describe.each([['Stripe had already collected it', true], ['Stripe had not been reached', false]])('%s', (_how, collected) => {
      it.each(buys)('%s: paid once with the tax it was written with, and turned on', async (_what, buy, prepare) => {
        const { x, alerts, store, waiting, asks, total } = await across(before, after, { collected, old, buy, ...(prepare ? { prepare } : {}) });
        expect(waiting.taxMinor > 0).toBe(before === ON);
        expect((await buy(x, 'k1')).status).toBeLessThan(300);
        expect(alerts).toEqual([]);
        expect(asks()).toBe(1);
        expect(total()).toBe(waiting.totalMinor);
        expect(await store.payment(waiting.id)).toMatchObject({ status: 'paid', totalMinor: waiting.totalMinor });
        const doc = Object.values((await store.read()).invoices).at(-1)!;
        expect(doc).toMatchObject({ status: 'paid', taxMinor: waiting.taxMinor, totalMinor: waiting.totalMinor });
        // Nothing is stuck: the next purchase for this business goes through, with today's setting.
        expect((await x.h.call('PUT', `${x.at}/lines/malafat.starter`, { uid: x.owner.uid, key: 'k2', body: {} })).status).toBeLessThan(300);
        const charges = Object.values((await store.read()).charges).filter((c) => c.line === 'malafat.starter');
        expect(charges.map((c) => c.taxMinor > 0)).toEqual([after === ON]);
      });

      it('a month on the 4th: paid once as the document was written, and the month after follows the setting', async () => {
        const { x, alerts, store, waiting, asks, total } = await across(before, after, {
          collected, old, prepare: async (y) => { await y.add('makhzan.basic'); },
          buy: async (y) => { await y.days('2027-04-04'); await y.h.engine.job(); return { status: (await y.h.store.waitingPayments(new Date('2100-01-01'))).length ? 503 : 200 }; },
        });
        expect(waiting).toMatchObject({ kind: 'document' });
        x.h.setNow(new Date('2027-04-04T12:30:00Z'));
        await x.h.engine.job();
        expect(alerts).toEqual([]);
        expect(asks()).toBe(1);
        expect(total()).toBe(waiting.totalMinor);
        expect(await store.payment(waiting.id)).toMatchObject({ status: 'paid' });
        await x.days('2027-05-05');
        const may = Object.values((await store.read()).charges).filter((c) => c.month === '2027-05');
        expect(may.map((c) => c.taxMinor > 0)).toEqual([after === ON]);
      });
    });
  });

  it('a payment whose step gives another total is still held for the operator', async () => {
    const { x, alerts, store, waiting } = await across(ON, NO_BILLING_TAXES, { collected: true, buy: put('makhzan.basic') });
    await store.write((tx) => tx.putPayment({ ...waiting, command: { ...waiting.command!, vat: { IL: 5 } } }));
    expect((await put('makhzan.basic')(x, 'k1')).status).toBe(503);
    expect(alerts).toEqual([waiting.id]);
    expect((await x.h.engine.entitlements(x.orgId)).items).toEqual([]);
  });
});
