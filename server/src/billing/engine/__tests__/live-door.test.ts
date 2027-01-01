import { describe, expect, it } from 'vitest';
import { CARD, harness, TOKEN } from './harness.js';
import { liveDoor, Unavailable, type As } from './live-door-0.7.0.js';

const BILL_TO = { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } };

async function open(start = '2027-01-10') {
  const h = harness(start);
  const door = liveDoor({ baseUrl: 'http://engine.test', token: TOKEN, fetch: (async (url: string, init?: RequestInit) => h.app.request(url, { ...init, redirect: 'manual' })) as unknown as typeof fetch });
  let n = 0;
  const person = async () => { const p = await h.adapter.seedPerson(); return { ...p, as: (): As => ({ uid: p.uid, token: p.uid, key: `k-${++n}` }) }; };
  const owner = await person();
  const orgId = await h.adapter.seedOrg(owner.uid);
  const account = async (who = owner) => { const { id } = await door.createAccount(who.as(), { name: 'Olive', currency: 'ILS', billTo: BILL_TO }); await h.engine.saveCard(id, CARD); return id; };
  const keys = async () => (await door.entitlements(orgId)).items.map((i) => i.key);
  return { h, door, person, owner, orgId, account, keys };
}

/** The engine is released before every door that asks it, or after: what is sold today has to work either way. */
describe('the live 0.7.0 door over this engine: everything Makhzan uses', () => {
  it('a plan is priced, bought, changed, charged on the 4th, shown, stated and ended', async () => {
    const { h, door, owner, orgId, account, keys } = await open();
    expect(await door.subscription(orgId)).toMatchObject({ status: 'none', lines: [], covered: [] });
    expect(await door.previewLine(owner.as(), orgId, 'makhzan.plus', {}, 'ILS')).toMatchObject({ currency: 'ILS', nextFull: { amountMinor: 7900 } });
    const a = await account();
    expect(await door.previewPayer(owner.as(), orgId, a)).toMatchObject({ effectiveFrom: '2027-01-10' });
    await door.setPayer(owner.as(), orgId, a);
    const priced = await door.previewLine(owner.as(), orgId, 'makhzan.basic', {});
    const bought = await door.putLine(owner.as(), orgId, 'makhzan.basic', {});
    expect(bought).toMatchObject({ status: 'active', payer: { accountId: a }, lines: [{ line: 'makhzan.basic', plan: 'basic', status: 'active', amountMinor: 3900, taxMinor: 702 }], nextCharge: { on: '2027-02-04', amountMinor: 3900 } });
    expect(h.collector.bills.map((b) => b.totalMinor)).toEqual([priced.totalMinor]);
    expect(await keys()).toEqual(['docs.requests', 'docs.requests_per_month', 'docs.signatures']);

    await door.putLine(owner.as(), orgId, 'makhzan.plus', {});
    expect((await door.entitlements(orgId)).items.find((i) => i.key === 'docs.requests_per_month')!.limits).toEqual({ max: 40 });
    await h.adapter.advanceTo('2027-02-05');
    expect(await door.accountCharges(owner.as(), a, '2027-02')).toMatchObject({ amountMinor: 7900, items: [{ line: 'makhzan.plus', month: '2027-02', status: 'paid' }] });
    expect((await door.statementMonths(owner.as(), a)).items.map((m) => m.month)).toEqual(['2027-02', '2027-01']);
    const documents = (await door.orgInvoices(owner.as(), orgId)).items;
    expect(documents).toHaveLength(3);
    expect((await door.accountInvoices(owner.as(), a)).items).toEqual(documents);
    expect((await door.invoiceFile(owner.as(), documents[0]!.id)).url).toMatch(/^https:/);
    expect(await door.holds(owner.uid)).toEqual({ accounts: [{ id: a, paysFor: 1 }] });
    expect(await door.accounts(owner.as())).toMatchObject([{ id: a, paysFor: [{ orgId, live: true, status: 'paying' }] }]);

    expect((await door.endLine(owner.as(), orgId, 'makhzan.plus')).lines).toMatchObject([{ endsAt: '2027-02-28' }]);
    await h.adapter.advanceTo('2027-03-05');
    expect(await door.subscription(orgId)).toMatchObject({ status: 'ended', lines: [] });
    expect(await keys()).toEqual([]);
    expect(h.collector.bills).toHaveLength(3);
  });

  it('somebody else is asked to pay, says yes, stops and stays', async () => {
    const { door, person, owner, orgId, account } = await open();
    const payer = await person();
    const { request } = await door.askPayer(owner.as(), orgId, { email: payer.email, lines: [{ line: 'makhzan.basic' }] });
    expect(await door.subscription(orgId)).toMatchObject({ request: { id: request.id } });
    const a = await account(payer);
    expect(await door.payerRequests(payer.as())).toMatchObject([{ id: request.id, orgId, first: [{ accountId: a }] }]);
    await door.approve(payer.as(), orgId, request.id, a);
    expect(await door.payer(orgId)).toMatchObject({ payer: { accountId: a } });
    expect((await door.subscription(orgId)).lines).toMatchObject([{ line: 'makhzan.basic', status: 'active' }]);
    await door.stopPaying(payer.as(), orgId);
    await door.keepPaying(payer.as(), orgId);
    expect((await door.payer(orgId)).payer).not.toHaveProperty('endsOn');
  });

  it('a refused card is unpaid, and another card pays it', async () => {
    const { h, door, owner, orgId, account, keys } = await open();
    const a = await account();
    await door.setPayer(owner.as(), orgId, a);
    await door.putLine(owner.as(), orgId, 'makhzan.pro', {});
    await h.adapter.setCard(a, 'declines');
    await h.adapter.advanceTo('2027-02-05');
    expect(await door.subscription(orgId)).toMatchObject({ status: 'past_due', readOnlyFrom: '2027-02-06', unpaid: { amountMinor: 14900 } });
    expect(await keys()).not.toEqual([]);
    await h.adapter.setCard(a, 'pays');
    expect((await door.subscription(orgId)).status).toBe('active');
  });

  it('a business in a paid plan of its owner’s still says so, and buys Makhzan beside it', async () => {
    const { h, door, owner, orgId, account } = await open();
    await h.adapter.cover(orgId, 'mtb3a', 'business');
    await door.setPayer(owner.as(), orgId, await account());
    expect(await door.putLine(owner.as(), orgId, 'makhzan.basic', {})).toMatchObject({ covered: [{ app: 'mtb3a', plan: 'business', coveredBy: 'person-plan' }], lines: [{ line: 'makhzan.basic' }] });
  });
});

/** Why the new door goes out first (`docs/operations/before-release.md`). Each of these is right with a door of contract 0.9.0 or later. */
describe('what the live 0.7.0 door can’t read of this engine', () => {
  it('the bill of a business under an operator’s grant: no answer, while what is on still works', async () => {
    const { h, door, owner, orgId, keys } = await open();
    await h.adapter.grantPerson(owner.uid, 'mtb3a', 'solo', [orgId]);
    await expect(door.subscription(orgId)).rejects.toBeInstanceOf(Unavailable);
    expect((await keys()).length).toBeGreaterThan(0);
  });
  it('a month charged at the minimum: the amounts arrive, and nothing says why they are more than the count’s', async () => {
    const { h, door, owner, orgId, account } = await open();
    const a = await account();
    await door.setPayer(owner.as(), orgId, a);
    await door.putLine(owner.as(), orgId, 'mthool.employees', {});
    await h.adapter.advanceTo('2027-02-04');
    await door.setQuantity(orgId, 'mthool.employees', '2027-01', { quantity: 1, digest: 'd' });
    const { items } = await door.accountCharges(owner.as(), a, '2027-02');
    expect(items).toMatchObject([{ quantity: 1, unitMinor: 600, amountMinor: 2400 }]);
    expect(items[0]).not.toHaveProperty('minimumMinor');
  });
});
