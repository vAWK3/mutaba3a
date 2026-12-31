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

  it('given while a purchase waits for its answer, changes nothing of what the card was asked for', async () => {
    const { h, uid, orgs: [a], give } = await firm(1);
    const buy = () => h.call('PUT', `/engine/v1/orgs/${a}/lines/${LINE}`, { uid, key: 'k1', body: {} });
    h.collector.failAfter = new Error('lost');
    expect((await buy()).status).toBe(503);
    expect((await give(a!, 50, '2027-12-31')).status).toBe(503);
    h.collector.failAfter = null;
    expect((await give(a!, 50, '2027-12-31')).status).toBe(200);
    expect((await buy()).status).toBe(200);
    expect(h.collector.bills).toHaveLength(1);
    const { body } = await h.call('GET', `/engine/v1/orgs/${a}/charges?month=2027-03`);
    expect(JSON.stringify(body)).not.toContain('discount');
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
