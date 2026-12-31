import { describe, expect, it } from 'vitest';
import type { Subscription } from '../contract/engine/types.js';
import { CARD, harness } from './harness.js';

/** BAR-338: what the contract's suite can't see of the operator's discount: which card is asked, and for what. */
const ACCOUNT = { name: 'Olive', currency: 'ILS', billTo: { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } } };
const LINE = 'mtb3a.solo';

async function firm(clients: number) {
  const h = harness('2027-03-10');
  // The trial is behind them, so a plan is paid for at once.
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a'] }]));
  const { uid } = await h.adapter.seedPerson();
  const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: ACCOUNT })).body as { id: string }).id;
  await h.engine.saveCard(accountId, CARD);
  const orgs: string[] = [];
  for (let i = 0; i < clients; i++) {
    const orgId = await h.adapter.seedOrg(uid);
    expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId, group: 'clients' } })).status).toBe(200);
    orgs.push(orgId);
  }
  const give = (orgId: string, percent: number, until: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/discount`, { operator: true, body: { percent, until } });
  const buy = async (orgId: string) => expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${LINE}`, { uid, body: {} })).status).toBe(200);
  const bill = async (orgId: string) => (await h.call('GET', `/engine/v1/orgs/${orgId}/subscription`)).body as Subscription;
  const refuse = () => h.collector.declining.add(`cus_${accountId}`);
  return { h, uid, accountId, orgs, give, buy, bill, refuse };
}

describe('the operator’s discount', () => {
  it('of 100% asks no card, at the purchase or at the renewal', async () => {
    const { h, orgs: [a], give, buy, bill } = await firm(1);
    await give(a!, 100, '2027-12-31');
    await buy(a!);
    await h.adapter.advanceTo('2027-04-06');
    expect(h.collector.bills).toEqual([]);
    expect(await bill(a!)).toMatchObject({ status: 'active', nextCharge: { on: '2027-05-04', totalMinor: 0 } });
  });

  it('of 100% needs none either: an account whose card is gone stays paid up', async () => {
    const { h, accountId, orgs: [a], give, buy, bill } = await firm(1);
    await give(a!, 100, '2027-12-31');
    await buy(a!);
    await h.store.write(async (tx) => { const s = await tx.load({ accountIds: [accountId] }); const next = structuredClone(s); next.accounts[accountId]!.paymentMethod = null; await tx.save(s, next, new Date()); });
    await h.adapter.advanceTo('2027-04-06');
    expect(await bill(a!)).toMatchObject({ status: 'active' });
    expect(await bill(a!)).not.toHaveProperty('unpaid');
  });

  it('a refused bill leaves only the business that owes something unpaid, on a document they share', async () => {
    const { h, orgs: [free, full], give, buy, bill, refuse } = await firm(2);
    await give(free!, 100, '2027-12-31');
    await buy(free!);
    await buy(full!);
    refuse();
    await h.adapter.advanceTo('2027-04-05');
    const april = h.collector.bills.at(-1)!;
    expect(april.lines.map((l) => l.orgId).sort()).toEqual([free, full].sort());
    expect(await bill(full!)).toMatchObject({ status: 'past_due' });
    expect(await bill(free!)).toMatchObject({ status: 'active' });
    expect(await bill(free!)).not.toHaveProperty('readOnlyFrom');
    // Every retry is refused too, and the read-only day passes: still nothing for the one that owes nothing.
    await h.adapter.advanceTo('2027-04-25');
    expect((await h.engine.entitlements(full!)).items).toEqual([]);
    expect((await h.engine.entitlements(free!)).items).not.toEqual([]);
    expect(await bill(free!)).toMatchObject({ status: 'active' });
  });

  it('of a part asks the card for what is left, and the bill says what was taken off', async () => {
    const { h, orgs: [a], give, buy } = await firm(1);
    await buy(a!);
    await give(a!, 25, '2027-12-31');
    await h.adapter.advanceTo('2027-04-05');
    const { lines: [line], totalMinor } = h.collector.bills.at(-1)!;
    expect(line).toMatchObject({ month: '2027-04', discount: { percent: 25 } });
    expect(line!.discount!.amountMinor).toBe(Math.round((line!.amountMinor + line!.discount!.amountMinor) * 0.25));
    expect(totalMinor).toBe(line!.amountMinor + line!.taxMinor);
  });

  it('given while a purchase waits for its answer, is stored after it and changes nothing of what the card was asked for', async () => {
    const { h, uid, orgs: [a], give, bill } = await firm(1);
    const buy = () => h.call('PUT', `/engine/v1/orgs/${a}/lines/${LINE}`, { uid, key: 'k1', body: {} });
    h.collector.failAfter = new Error('lost');
    expect((await buy()).status).toBe(503);
    expect((await give(a!, 50, '2027-12-31')).status).toBe(503);
    h.collector.failAfter = null;
    expect(await give(a!, 50, '2027-12-31')).toEqual({ status: 200, body: { percent: 50, until: '2027-12-31' } });
    expect((await bill(a!)).discount).toEqual({ percent: 50, until: '2027-12-31' });
    expect((await buy()).status).toBe(200);
    expect(h.collector.bills).toHaveLength(1);
    const { body } = await h.call('GET', `/engine/v1/orgs/${a}/charges?month=2027-03`);
    expect(JSON.stringify(body)).not.toContain('discount');
  });

  it('given while a purchase waits and the card then refuses it, is stored: the refusal is the buyer’s', async () => {
    const { h, uid, orgs: [a], give, refuse } = await firm(1);
    const buy = () => h.call('PUT', `/engine/v1/orgs/${a}/lines/${LINE}`, { uid, key: 'k1', body: {} });
    h.collector.failBefore = new Error('lost');
    expect((await buy()).status).toBe(503);
    h.collector.failBefore = null;
    refuse();
    expect(await give(a!, 50, '2027-12-31')).toEqual({ status: 200, body: { percent: 50, until: '2027-12-31' } });
    expect(await buy()).toMatchObject({ status: 409, body: { error: { code: 'PAYMENT_FAILED' } } });
  });

  it('given late, after a payment that held the charge day back: that day is charged first, in full', async () => {
    const { h, uid, orgs: [a], give, buy } = await firm(1);
    await buy(a!);
    h.setNow(new Date('2027-04-03T10:00:00Z'));
    h.collector.failAfter = new Error('lost');
    expect((await h.call('PUT', `/engine/v1/orgs/${a}/lines/makhzan.plus`, { uid, key: 'k2', body: {} })).status).toBe(503);
    h.setNow(new Date('2027-04-05T10:00:00Z'));
    h.collector.failAfter = null;
    expect((await give(a!, 100, '2027-12-31')).status).toBe(200);
    const april = ((await h.call('GET', `/engine/v1/orgs/${a}/charges?month=2027-04`)).body as { items?: { line: string }[] } | { line: string }[]);
    const solo = (Array.isArray(april) ? april : april.items!).find((c) => c.line === LINE);
    expect(solo).toMatchObject({ status: 'paid' });
    expect(solo).not.toHaveProperty('discount');
  });

  it('of 100%: the charge and its document say paid at once, before the noon of the charge day', async () => {
    const { h, uid, accountId, orgs: [a], give, buy } = await firm(1);
    await give(a!, 100, '2027-12-31');
    await buy(a!);
    h.setNow(new Date('2027-04-04T05:00:00Z'));
    const { body } = await h.call('GET', `/engine/v1/accounts/${accountId}/invoices`, { uid });
    expect((body as { items: { issuedOn: string; status: string }[] }).items.find((i) => i.issuedOn === '2027-04-04')).toMatchObject({ status: 'paid', totalMinor: 0, discountMinor: expect.any(Number) });
    expect(JSON.stringify((await h.call('GET', `/engine/v1/orgs/${a}/charges?month=2027-04`)).body)).toContain('"status":"paid"');
  });

  it('a refused document they share is paid on the next try: both are paid up', async () => {
    const { h, accountId, orgs: [free, full], give, buy, bill, refuse } = await firm(2);
    await give(free!, 100, '2027-12-31');
    await buy(free!);
    await buy(full!);
    refuse();
    await h.adapter.advanceTo('2027-04-05');
    h.collector.declining.clear();
    await h.engine.saveCard(accountId, CARD);
    for (const o of [free, full]) { expect(await bill(o!)).toMatchObject({ status: 'active' }); expect(await bill(o!)).not.toHaveProperty('unpaid'); }
  });

  it('is taken off a pack and a setup fee too', async () => {
    const { h, uid, orgs: [a], give, buy } = await firm(1);
    await buy(a!);
    await give(a!, 50, '2027-12-31');
    expect((await h.call('PUT', `/engine/v1/orgs/${a}/lines/mtb3a.pack_documents`, { uid, body: {} })).status).toBe(200);
    expect((await h.call('PUT', `/engine/v1/orgs/${a}/setup-fees/mthool`, { operator: true, body: { amountMinor: 50_000, currency: 'ILS', month: '2027-04' } })).status).toBe(200);
    await h.adapter.advanceTo('2027-04-05');
    const lines = h.collector.bills.flatMap((b) => b.lines);
    const pack = lines.find((l) => l.line === 'mtb3a.pack_documents')!;
    expect(pack.discount).toEqual({ percent: 50, amountMinor: Math.round((pack.amountMinor + pack.discount!.amountMinor) / 2) });
    expect(lines.find((l) => l.line === 'mthool.setup_fee')).toMatchObject({ amountMinor: 25_000, taxMinor: 4_500, discount: { percent: 50, amountMinor: 25_000 } });
  });

  it('can be given and taken back while payments are closed', async () => {
    const { h, orgs: [a], give, bill } = await firm(1);
    h.options.paymentsOpen = false;
    expect((await give(a!, 100, '2027-12-31')).status).toBe(200);
    expect((await bill(a!)).discount).toEqual({ percent: 100, until: '2027-12-31' });
    expect((await h.call('DELETE', `/engine/v1/orgs/${a}/discount`, { operator: true })).status).toBe(200);
    expect(await bill(a!)).not.toHaveProperty('discount');
  });
});
