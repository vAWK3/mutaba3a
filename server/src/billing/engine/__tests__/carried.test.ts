import { describe, expect, it } from 'vitest';
import type { AccountView, Invoice, LinePreview, Subscription } from '../contract/engine/types.js';
import { closeOutState, decideSuiteClosure, footprintOf } from '../closure.js';
import type { Carried } from '../ledger.js';
import type { MemoryEngineStore } from '../store.js';
import { CARD, harness } from './harness.js';

/** An account with two organizations on it. The last day of March costs a month's price over 31. */
async function office() {
  const h = harness('2027-03-31', { vat: {} });
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'makhzan', 'mthool', 'malafat'] }]));
  h.collector.minimum = 500;
  const { uid, email } = await h.adapter.seedPerson();
  const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Office', currency: 'ILS', billTo: { legalName: 'Office', email: 'pay@office.example.test', address: { country: 'IL' } } } })).body as { id: string }).id;
  await h.engine.saveCard(accountId, CARD);
  const org = async () => { const id = await h.adapter.seedOrg(uid); await h.call('PUT', `/engine/v1/orgs/${id}/payer`, { uid, body: { accountId } }); return id; };
  const get = async <T,>(path: string) => (await h.call('GET', `/engine/v1/${path}`, { uid })).body as T;
  const buy = (orgId: string, line: string, key?: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: {}, ...(key ? { key } : {}) });
  const preview = async (orgId: string, line: string) => (await h.engine.offer({ orgIds: [orgId] }, (l) => l.preview(orgId, { line }))) as LinePreview & Carried;
  const invoices = async () => (await get<{ items: (Invoice & Carried)[] }>(`accounts/${accountId}/invoices`)).items;
  const small = await org();
  expect((await buy(small, 'makhzan.basic')).status).toBeLessThan(300);
  const left = h.collector.owed.get(`cus_${accountId}`)!;
  expect(left).toBeGreaterThan(0);
  expect(h.collector.charged).toEqual([]);
  return { h, uid, email, accountId, org, get, buy, preview, invoices, small, left, memory: h.store as MemoryEngineStore };
}

describe('MUT-2827: what a bill too small to charge left owing', () => {
  it('is in the price before buying and on the bill, apart from its total, and is charged once', async () => {
    const { h, org, buy, preview, invoices, left } = await office();
    await h.adapter.advanceTo('2027-04-01');
    const orgId = await org();
    const price = await preview(orgId, 'makhzan.pro');
    expect(price.carriedMinor).toBe(left);
    expect((await buy(orgId, 'makhzan.pro')).status).toBeLessThan(300);
    expect(h.collector.charged).toEqual([price.totalMinor! + left]);
    const bills = await invoices();
    expect(bills.map((b) => b.carriedMinor).filter((x) => x !== undefined)).toEqual([left]);
    expect(bills.find((b) => b.carriedMinor)!.totalMinor).toBe(price.totalMinor);
    expect((await preview(await org(), 'makhzan.pro')).carriedMinor).toBeUndefined();
  });

  it('is on the next charge, and the daily run’s bill takes it', async () => {
    const { h, get, small, left, invoices } = await office();
    const { nextCharge } = await get<Subscription>(`orgs/${small}/subscription`) as { nextCharge: Subscription['nextCharge'] & Carried };
    expect(nextCharge).toMatchObject({ on: '2027-04-04', carriedMinor: left });
    await h.adapter.advanceTo('2027-04-05');
    expect(h.collector.charged).toEqual([nextCharge!.totalMinor + left]);
    expect((await invoices())[0]).toMatchObject({ totalMinor: nextCharge!.totalMinor, carriedMinor: left });
    expect((await get<Subscription>(`orgs/${small}/subscription`)).nextCharge).not.toHaveProperty('carriedMinor');
  });

  it('a refused card leaves it owed, and what is unpaid says it', async () => {
    const { h, get, accountId, left } = await office();
    await h.adapter.setCard(accountId, 'declines');
    await h.adapter.advanceTo('2027-04-05');
    const { unpaid } = await get<AccountView>(`accounts/${accountId}`);
    expect(unpaid).toMatchObject({ carriedMinor: left });
    await h.adapter.setCard(accountId, 'works');
    expect(h.collector.charged).toEqual([unpaid!.totalMinor + left]);
    expect(await get<AccountView>(`accounts/${accountId}`)).not.toHaveProperty('unpaid');
  });

  it('two purchases at once: one carries it', async () => {
    const { h, org, buy, left, invoices } = await office();
    await h.adapter.advanceTo('2027-04-01');
    const ids = [await org(), await org(), await org()];
    expect((await Promise.all(ids.map((id, i) => buy(id, 'makhzan.pro', `k${i}`)))).every((r) => r.status < 300)).toBe(true);
    const totals = h.collector.bills.slice(1).map((b) => b.totalMinor);
    expect(h.collector.charged.reduce((a, b) => a + b, 0)).toBe(totals.reduce((a, b) => a + b, 0) + left);
    expect((await invoices()).filter((b) => b.carriedMinor !== undefined)).toHaveLength(1);
  });

  it('an answer that was lost and asked again carries it once', async () => {
    const { h, org, buy, left, invoices } = await office();
    await h.adapter.advanceTo('2027-04-01');
    const orgId = await org();
    h.collector.failAfter = new Error('lost');
    expect((await buy(orgId, 'makhzan.pro', 'k')).status).toBe(503);
    h.collector.failAfter = null;
    expect((await buy(orgId, 'makhzan.pro', 'k')).status).toBeLessThan(300);
    expect(h.collector.charged).toHaveLength(1);
    expect((await invoices()).map((b) => b.carriedMinor).filter((x) => x !== undefined)).toEqual([left]);
  });

  it('a balance somebody raised is held, not charged', async () => {
    const { h, accountId, org, buy, left } = await office();
    await h.adapter.advanceTo('2027-04-01');
    h.collector.owed.set(`cus_${accountId}`, left + 1);
    expect((await buy(await org(), 'makhzan.pro')).status).toBe(503);
    expect(h.collector.charged).toEqual([]);
  });

  it('the account itself never shows the record, and a closed one keeps none', async () => {
    const { uid, email, accountId, get, memory } = await office();
    expect(await get<AccountView>(`accounts/${accountId}`)).not.toHaveProperty('carriedMinor');
    memory.amend((s, payments) => {
      closeOutState(s, payments, decideSuiteClosure(footprintOf(s, payments, { uid, email }), '2027-03-31'), [], '2027-03-31');
      expect(s.accounts[accountId]!.carriedMinor).toBe(0);
    });
  });
});
