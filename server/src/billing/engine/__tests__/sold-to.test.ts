import { describe, expect, it } from 'vitest';
import { closeOutState, decideSuiteClosure, footprintOf } from '../closure.js';
import { billedKey } from '../ledger.js';
import type { MemoryEngineStore } from '../store.js';
import { CARD, harness } from './harness.js';

const party = (legalName: string, country = 'IL') => ({ legalName, address: { country } });
const BILL_TO = { ...party('Office'), email: 'pay@office.example.test' };

async function office(start = '2027-03-10') {
  const h = harness(start);
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'makhzan', 'mthool', 'malafat'] }]));
  const { uid, email } = await h.adapter.seedPerson();
  const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Office', currency: 'ILS', billTo: BILL_TO } })).body as { id: string }).id;
  await h.engine.saveCard(accountId, CARD);
  const make = async (legalName: string, group?: string, country = 'IL') => {
    const orgId = await h.adapter.seedOrg(uid);
    expect((await h.call('POST', `/engine/v1/orgs/${orgId}`, { uid, body: { soldTo: party(legalName, country), accountId, ...(group ? { group } : {}) } })).status).toBe(201);
    return orgId;
  };
  const buy = (orgId: string, line = 'makhzan.plus', key?: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: {}, ...(key ? { key } : {}) });
  const sold = (orgId: string, soldTo: unknown) => h.call('PUT', `/engine/v1/orgs/${orgId}/sold-to`, { body: { soldTo } });
  const names = () => h.collector.bills.map((b) => b.billTo.legalName);
  return { h, uid, email, accountId, make, buy, sold, names, memory: h.store as MemoryEngineStore };
}

describe('who a bill is made out to (BAR-219)', () => {
  it('each organization gets bills in its own name, and the account’s address gets them all', async () => {
    const { h, make, buy, names } = await office();
    for (const id of [await make('Olive'), await make('Fig')]) expect((await buy(id)).status).toBeLessThan(300);
    expect(names()).toEqual(['Olive', 'Fig']);
    await h.adapter.advanceTo('2027-04-05');
    expect(names().slice(2).sort()).toEqual(['Fig', 'Olive']);
    expect(new Set(h.collector.bills.map((b) => b.billTo.email))).toEqual(new Set([BILL_TO.email]));
  });

  it('an organization from before is billed at the account’s address, until it has details', async () => {
    const { h, uid, accountId, buy, sold, names } = await office();
    const orgId = await h.adapter.seedOrg(uid);
    await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
    await buy(orgId);
    expect((await sold(orgId, party('Olive'))).status).toBe(200);
    await h.adapter.advanceTo('2027-04-05');
    expect(names()).toEqual(['Office', 'Olive']);
  });

  it('a firm’s clients are on the firm’s bill; one still billed in another country this month is on its own', async () => {
    const { h, make, buy, sold, memory } = await office('2027-03-02');
    const firm = await make('Firm'), a = await make('A', firm), b = await make('B', firm);
    await buy(a);
    await buy(b);
    await h.adapter.advanceTo('2027-04-05');
    const april = h.collector.bills.slice(2);
    expect(april.map((x) => [x.billTo.legalName, x.lines.length])).toEqual([['Firm', 2]]);

    await h.adapter.advanceTo('2027-05-02');
    await sold(firm, party('Firm', 'JO'));
    // As if only one of them had been under the firm when its country changed.
    memory.amend((s) => { s.orgs[b]!.billed = {}; });
    await h.adapter.advanceTo('2027-05-05');
    expect(h.collector.bills.slice(3).map((x) => [x.billTo.address.country, x.lines.length, x.taxMinor > 0]).sort()).toEqual([['IL', 1, true], ['JO', 1, false]]);
  });

  it('a country change holds from next month, and what was kept for this one goes with it', async () => {
    const { h, make, buy, sold, memory, accountId } = await office('2027-03-02');
    const orgId = await make('Olive');
    await sold(orgId, party('Olive', 'JO'));
    await buy(orgId);
    expect(memory.amend((s) => Object.keys(s.orgs[orgId]!.billed!))).toEqual([billedKey(accountId, '2027-03')]);
    await h.adapter.advanceTo('2027-04-05');
    expect(h.collector.bills.map((x) => x.billTo.address.country)).toEqual(['IL', 'JO']);
    expect(memory.amend((s) => s.orgs[orgId]!.billed)).toEqual({});
  });

  it('two bills of one account are never with Stripe at once: it prints whoever the customer is at that moment', async () => {
    const { h, make, buy } = await office();
    const ids = [await make('Olive'), await make('Fig'), await make('Carob')];
    const at = new Map<string, number>();
    let most = 0;
    const collect = h.collector.collect.bind(h.collector);
    h.collector.collect = async (bill) => {
      // Asked about one already paid, Stripe is told nothing new.
      if (h.collector.results.has(bill.id)) return collect(bill);
      at.set(bill.id, (at.get(bill.id) ?? 0) + 1);
      most = Math.max(most, at.size);
      await new Promise((r) => setTimeout(r, 2));
      const out = await collect(bill);
      if (at.get(bill.id) === 1) at.delete(bill.id);
      else at.set(bill.id, at.get(bill.id)! - 1);
      return out;
    };
    expect((await Promise.all(ids.map((id, i) => buy(id, 'makhzan.plus', `k${i}`)))).every((r) => r.status < 300)).toBe(true);
    expect(most).toBe(1);
    expect(h.collector.bills).toHaveLength(3);
  });

  it('another bill of the account left unfinished is finished before this month’s', async () => {
    const { h, make, buy } = await office('2027-04-03');
    const olive = await make('Olive'), fig = await make('Fig');
    await buy(olive);
    await h.adapter.advanceTo('2027-05-03');
    h.collector.failAfter = new Error('lost');
    expect((await buy(fig, 'makhzan.plus', 'f1')).status).toBe(503);
    h.collector.failAfter = null;
    h.setNow(new Date('2027-05-04T12:00:00Z'));
    await h.engine.passDays();
    await h.engine.collect();
    expect(h.collector.bills.map((b) => b.billTo.legalName)).toEqual(['Olive', 'Fig', 'Olive']);
    expect((await h.engine.entitlements(fig)).items).not.toEqual([]);
  });

  it('a closed account and a deleted profile leave bills that name no one, with their country', async () => {
    const { h, uid, email, make, buy, sold, memory } = await office('2027-03-02');
    const orgId = await make('Olive Person');
    await buy(orgId);
    await sold(orgId, party('Olive Person', 'JO'));
    memory.amend((s, payments) => {
      const d = decideSuiteClosure(footprintOf(s, payments, { uid, email }), '2027-03-02');
      closeOutState(s, payments, d, [orgId], '2027-03-02');
      expect(JSON.stringify([s, payments])).not.toContain('Olive Person');
      expect(Object.values(s.invoices).map((i) => i.billTo)).toEqual([{ legalName: '', address: { country: 'IL' } }]);
      expect(s.orgs[orgId]!.soldTo).toEqual({ legalName: '', address: { country: 'JO' } });
    });
    void h;
  });

  it('a deleted firm’s name leaves the bills it paid for its clients, and another’s stays', async () => {
    const { make, buy, memory } = await office('2027-03-02');
    const firm = await make('Firm Person'), client = await make('Client', firm), other = await make('Other');
    await buy(client);
    await buy(other);
    memory.amend((s, payments) => {
      closeOutState(s, payments, decideSuiteClosure(footprintOf(s, payments, { uid: 'nobody', email: null }), '2027-03-02'), [firm], '2027-03-02');
      expect(Object.values(s.invoices).map((i) => i.billTo.legalName).sort()).toEqual(['', 'Other']);
      expect(s.orgs[client]!.soldTo!.legalName).toBe('Client');
    });
  });
});
