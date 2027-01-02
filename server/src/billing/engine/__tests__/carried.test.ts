import { describe, expect, it } from 'vitest';
import type { AccountView, Invoice, LinePreview, Subscription } from '../contract/engine/types.js';
import { closeOutState, decideSuiteClosure, footprintOf } from '../closure.js';
import type { Carried } from '../ledger.js';
import { BillHeld } from '../collector.js';
import { PriceChanged } from '../service.js';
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
    await h.adapter.setCard(accountId, 'pays');
    expect(h.collector.charged).toEqual([unpaid!.totalMinor + left]);
    expect(await get<AccountView>(`accounts/${accountId}`)).not.toHaveProperty('unpaid');
  });

  it('MUT-2827: a payer request shows carriedMinor, and approving it charges exactly that much more', async () => {
    const { h, uid, email, accountId, left } = await office();
    await h.adapter.advanceTo('2027-04-01');
    const orgId = await h.adapter.seedOrg(uid);
    expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { email, lines: [{ line: 'makhzan.pro' }] } })).status).toBeLessThan(300);
    const [request] = (await h.call('GET', `/engine/v1/people/${uid}/payer-requests`, { uid })).body as { id: string; first: (Carried & { accountId: string; totalMinor: number })[] }[];
    const shown = request!.first.find((f) => f.accountId === accountId)!;
    expect(shown.carriedMinor).toBe(left);
    expect((await h.call('POST', `/engine/v1/orgs/${orgId}/payer/requests/${request!.id}/approve`, { uid, body: { accountId, carriedMinor: shown.carriedMinor } })).status).toBeLessThan(300);
    expect(h.collector.charged).toEqual([shown.totalMinor + left]);
  });

  it('MUT-2827: the preview of a change of payer shows carriedMinor, and the change charges exactly that much more', async () => {
    const { h, uid, accountId, small, left } = await office();
    // Nothing more is billed to the account that owes: its one line ends with March.
    expect((await h.call('DELETE', `/engine/v1/orgs/${small}/lines/makhzan.basic`, { uid })).status).toBeLessThan(300);
    const other = ((await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Other', currency: 'ILS', billTo: { legalName: 'Other', email: 'pay@other.example.test', address: { country: 'IL' } } } })).body as { id: string }).id;
    await h.engine.saveCard(other, CARD);
    const moving = await h.adapter.seedOrg(uid);
    await h.call('PUT', `/engine/v1/orgs/${moving}/payer`, { uid, body: { accountId: other } });
    expect((await h.call('PUT', `/engine/v1/orgs/${moving}/lines/makhzan.pro`, { uid, body: {} })).status).toBeLessThan(300);
    await h.adapter.setCard(other, 'declines');
    await h.adapter.advanceTo('2027-04-05');
    const before = h.collector.charged.length;
    const preview = (await h.call('POST', `/engine/v1/orgs/${moving}/payer/preview`, { uid, body: { accountId } })).body as { now?: Carried & { totalMinor: number } };
    expect(preview.now?.carriedMinor).toBe(left);
    expect((await h.call('PUT', `/engine/v1/orgs/${moving}/payer`, { uid, body: { accountId, carriedMinor: left } })).status).toBeLessThan(300);
    expect(h.collector.charged.slice(before)).toEqual([preview.now!.totalMinor + left]);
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

  it('a buyer who was shown less than is owed by now isn’t charged', async () => {
    const { h, uid, org, left } = await office();
    await h.adapter.advanceTo('2027-04-01');
    const orgId = await org();
    const ask = (shownCarriedMinor: number) => h.engine.write({ op: 'putLine', args: [orgId, { line: 'makhzan.pro' }], orgId, person: { uid }, key: `k${shownCarriedMinor}`, request: {}, shownCarriedMinor });
    await expect(ask(left - 1)).rejects.toBeInstanceOf(PriceChanged);
    expect(h.collector.charged).toEqual([]);
    await ask(left);
    expect(h.collector.charged).toHaveLength(1);
  });

  it('a purchase answers with what is owed after it, now and when it is asked again', async () => {
    const { h, org, buy, get, left } = await office();
    const second = await org();
    const small = (await buy(second, 'makhzan.basic', 'small')).body as { nextCharge: Carried };
    expect(small.nextCharge.carriedMinor).toBe(left * 2);
    await h.adapter.advanceTo('2027-04-01');
    const third = await org();
    const bought = (await buy(third, 'makhzan.pro', 'k')).body as Subscription;
    expect(bought.nextCharge).toBeDefined();
    expect(bought.nextCharge).not.toHaveProperty('carriedMinor');
    expect((await buy(third, 'makhzan.pro', 'k')).body).toEqual(bought);
    expect((await get<Subscription>(`orgs/${third}/subscription`)).nextCharge).toEqual(bought.nextCharge);
  });

  it('a small bill held after Stripe took it is still owed, and holds nobody else’s', async () => {
    const { h, accountId, org, buy, memory } = await office();
    await h.adapter.advanceTo('2027-04-30');
    const orgId = await org(), other = await org();
    // While the card is asked, the operator gives the organization half off: the step no longer fits what was paid.
    h.collector.during = () => { h.collector.during = null; memory.amend((s) => { s.orgs[orgId]!.discount = { percent: 50, until: '2027-12-31' } as never; }); };
    const before = h.collector.charged.length, owed = () => memory.amend((s) => s.accounts[accountId]!.carriedMinor);
    expect((await buy(orgId, 'makhzan.basic')).status).toBe(503);
    expect(owed()).toBe(h.collector.owed.get(`cus_${accountId}`));
    expect(h.collector.charged.length).toBe(before);
    expect((await buy(other, 'makhzan.pro')).status).toBeLessThan(300);
  });

  it('a payment another server finished isn’t held by one that fails after it', async () => {
    const { h, accountId, org, buy, memory } = await office();
    await h.adapter.advanceTo('2027-04-01');
    const orgId = await org();
    // The other server writes it paid, and a later small bill leaves 77 owed, while this one still asks; then this one fails.
    const facts = h.options.facts.of;
    h.collector.during = () => {
      h.collector.during = null;
      memory.amend((s, payments) => { const p = [...payments.values()].find((x) => x.status === 'pending')!; p.status = 'paid'; s.accounts[accountId]!.carriedMinor = 77; });
      h.options.facts.of = async () => { h.options.facts.of = facts; throw new Error('database'); };
    };
    expect((await buy(orgId, 'makhzan.pro')).status).toBe(503);
    memory.amend((s, payments) => {
      expect([...payments.values()].map((p) => p.status)).toEqual(['paid', 'paid']);
      expect(s.accounts[accountId]!.carriedMinor).toBe(77);
    });
  });

  it('what Stripe took and the collector holds is owed too', async () => {
    const { h, accountId, org, buy, left, memory } = await office();
    await h.adapter.advanceTo('2027-04-30');
    h.collector.failBefore = new BillHeld('in somebody else’s name', { paid: true, stripeInvoiceId: 'in_x', carriedMinor: 0, leftMinor: left + 50 });
    expect((await buy(await org(), 'makhzan.basic')).status).toBe(503);
    memory.amend((s, payments) => {
      expect([...payments.values()].at(-1)).toMatchObject({ status: 'held', stripeInvoiceId: 'in_x' });
      expect(s.accounts[accountId]!.carriedMinor).toBe(left + 50);
    });
  });

  it('a next bill of nothing takes nothing from before, and doesn’t say it does', async () => {
    const { get, small, memory } = await office();
    memory.amend((s) => { s.orgs[small]!.discount = { percent: 100, until: '2027-12-31' } as never; });
    const { nextCharge } = await get<Subscription>(`orgs/${small}/subscription`);
    expect(nextCharge).toMatchObject({ totalMinor: 0 });
    expect(nextCharge).not.toHaveProperty('carriedMinor');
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
      // As one that serves only MTB3A: this one is kept, for it also pays for Makhzan.
      const d = decideSuiteClosure(footprintOf(s, payments, { uid, email }), '2027-03-31');
      closeOutState(s, payments, { ...d, shared: [], anonymize: [accountId] }, [], '2027-03-31');
      expect(s.accounts[accountId]!.carriedMinor).toBe(0);
    });
  });
});
