import { describe, expect, it } from 'vitest';
import { stripe } from '../../billing/engine/__tests__/fake-invoices.js';
import { CARD, harness, noon } from '../../billing/engine/__tests__/harness.js';
import { stripeHeldReader } from '../../billing/engine/held.js';
import type { MemoryEngineStore, Payment } from '../../billing/engine/store.js';
import { runHeld, usageError, type HeldOptions } from '../billing-held.js';

type Stripe = ReturnType<typeof stripe>;

/** An account that pays for organizations, on the engine with Stripe's real collector over a stand-in of Stripe. */
async function office(s: Stripe = stripe(), start = '2027-03-10') {
  const h = harness(start, { vat: {} });
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'makhzan', 'mthool', 'malafat'] }]));
  (h.options as { collector: unknown }).collector = s.collector;
  const store = h.store as MemoryEngineStore;
  const { uid } = await h.adapter.seedPerson();
  const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Office', currency: 'ILS', billTo: { legalName: 'Secret Name', email: 'pay@office.example.test', address: { country: 'IL' } } } })).body as { id: string }).id;
  await h.engine.saveCard(accountId, CARD);
  const org = async () => { const id = await h.adapter.seedOrg(uid); await h.call('PUT', `/engine/v1/orgs/${id}/payer`, { uid, body: { accountId } }); return id; };
  const buy = async (orgId: string, line = 'makhzan.pro') => (await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: {} })).status;
  const on = async (orgId: string) => (await h.engine.entitlements(orgId)).items.some((i) => i.on && i.sources.some((x) => JSON.stringify(x).includes('makhzan.pro')));
  const held = () => store.allPayments.filter((p) => p.status === 'held');
  let clock = noon(start).getTime() + 3_600_000;
  const lines: string[] = [];
  let lacking = false;
  const run = async (o: HeldOptions = {}, keyed = true) => {
    lines.length = 0;
    const before = s.seen.length;
    const code = await runHeld({ store, engine: h.engine, stripe: keyed ? stripeHeldReader({ secretKey: 'rk_test_x', httpClient: s.httpClient }) : null, settings: o.close !== undefined && lacking ? 'settings' : null, now: () => new Date(clock), out: (l) => { lines.push(l); } }, o);
    // Whatever it was asked, it only ever reads.
    expect(s.seen.slice(before).map((r) => r.method).filter((m) => m !== 'GET')).toEqual([]);
    expect(lines.join('\n')).not.toMatch(/Secret Name|@/);
    return code;
  };
  const text = () => lines.join('\n');
  const carried = async () => (await store.read()).accounts[accountId]!.carriedMinor ?? 0;
  const advance = async (day: string) => { await h.adapter.advanceTo(day); clock = noon(day).getTime() + 3_600_000; };
  const lack = (x: boolean) => { lacking = x; };
  return { h, s, lack, store, accountId, uid, org, buy, on, held, run, text, carried, advance };
}
type Office = Awaited<ReturnType<typeof office>>;

/** A purchase whose money was taken, and the server then couldn't finish it. */
async function takenAndHeld(o: Office, line?: string, of?: string): Promise<{ orgId: string; p: Payment }> {
  const orgId = of ?? await o.org();
  const collect = o.s.collector.collect, write = o.store.write.bind(o.store);
  let taken = false;
  o.s.collector.collect = async (bill) => { const r = await collect(bill); taken = true; return r; };
  o.store.write = (fn) => write(async (tx) => { const r = await fn(tx); if (taken) { taken = false; throw new Error('the step changed after it was paid'); } return r; });
  expect(await o.buy(orgId, line)).toBe(503);
  o.s.collector.collect = collect;
  o.store.write = write;
  const p = o.held().find((x) => x.orgIds.includes(orgId))!;
  expect(p).toBeDefined();
  return { orgId, p };
}
/** Stripe's total isn't ours: a draft is left, and no card was asked. */
async function draftAndHeld() {
  const o = await office(stripe({ total: 1 }));
  const orgId = await o.org();
  expect(await o.buy(orgId)).toBe(503);
  return { ...o, orgId, p: o.held()[0]! };
}
const WHY = { apply: true, reason: 'seen in Stripe' };

describe('MUT-2748: the list', () => {
  it('shows our side without a key and both with one, and writes nothing', async () => {
    const o = await office(), { p } = await takenAndHeld(o);
    const before = JSON.stringify(o.store.allPayments);
    expect(await o.run({}, false)).toBe(0);
    expect(o.text()).toContain(p.id);
    expect(o.text()).toContain('held: 1. Nothing written.');
    expect(o.text()).not.toContain('Stripe:');
    expect(await o.run()).toBe(0);
    expect(o.text()).toMatch(/Stripe: in_1 is paid/);
    expect(o.text()).toContain('retry: possible');
    expect(o.text()).toContain('close: no, invoice in_1 was paid and not refunded in full');
    expect(JSON.stringify(o.store.allPayments)).toBe(before);
    expect(o.store.notes).toEqual([]);
  });
});

describe('MUT-2748: retry', () => {
  it('shows, then finishes what was paid: the plan is on, no money is taken again, and the business can buy', async () => {
    const o = await office(), { orgId, p } = await takenAndHeld(o);
    expect(await o.on(orgId)).toBe(false);
    expect(await o.buy(orgId, 'mtb3a.solo')).toBe(503);
    expect(await o.run({ retry: p.id })).toBe(0);
    expect(o.text()).toContain('dry run: nothing written');
    expect(o.held()).toHaveLength(1);
    expect(await o.run({ retry: p.id, ...WHY })).toBe(0);
    expect(o.store.notes).toMatchObject([{ action: 'billing.payment_retried', orgIds: [orgId], paymentId: p.id, reason: WHY.reason, facts: { totalMinor: p.totalMinor, paidMinor: p.totalMinor, otherName: false } }]);
    expect(await o.run()).toBe(0);
    expect(o.text()).toContain('held: 0; retried and not finished: 1.');
    const posts = o.s.seen.filter((r) => r.method === 'POST').length;
    await o.advance('2027-03-11');
    await o.h.engine.job();
    expect(await o.store.payment(p.id)).toMatchObject({ status: 'paid', stripeInvoiceId: 'in_1' });
    expect(o.s.seen.filter((r) => r.method === 'POST')).toHaveLength(posts);
    expect(o.s.charged).toEqual([p.totalMinor]);
    expect(await o.on(orgId)).toBe(true);
    expect(await o.buy(orgId, 'mtb3a.solo')).toBeLessThan(300);
    expect(await o.run({ retry: p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain('it is paid, not held');
  });

  it.each([
    ['money given back', (o: Office) => o.s.refunds.set('in_1', 1), 'some of it was given back'],
    ['a dispute', (o: Office) => o.s.disputed.set('in_1', 'under_review'), 'disputes'],
    ['a lost dispute', (o: Office) => o.s.disputed.set('in_1', 'lost'), 'some of it was given back'],
    ['a credit note', (o: Office) => Object.assign(o.s.invoices.get('in_1')!, { post_payment_credit_notes_amount: 1 }), 'some of it was given back'],
    ['money that came outside Stripe', (o: Office) => Object.assign(o.s.invoices.get('in_1')!, { amount_paid: 0, amount_paid_off_stripe: 5 }), 'outside Stripe'],
    ['another total', (o: Office) => { o.s.invoices.get('in_1')!.total += 1; }, "Stripe's total is not ours"],
    ['another currency', (o: Office) => { o.s.invoices.get('in_1')!.currency = 'usd'; }, "Stripe's total is not ours"],
    ['more from before than was shown', (o: Office) => { o.s.invoices.get('in_1')!.starting_balance = 5; }, 'beside the total'],
    ['part of it paid', (o: Office) => { o.s.invoices.get('in_1')!.amount_paid -= 1; }, "don't add up"],
    ['an open invoice', (o: Office) => { o.s.invoices.get('in_1')!.status = 'open'; }, 'no paid invoice'],
    ['a second invoice', (o: Office) => { o.s.invoices.set('in_2', { ...o.s.invoices.get('in_1')!, id: 'in_2', status: 'draft' }); }, 'another invoice'],
  ])('refuses %s', async (_, spoil, why) => {
    const o = await office(), { p } = await takenAndHeld(o);
    spoil(o);
    expect(await o.run({ retry: p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain(why);
    expect(o.held()).toHaveLength(1);
    expect(o.store.notes).toEqual([]);
  });

  it('refuses one held a moment ago: another server may still be asking', async () => {
    const o = await office(), { p } = await takenAndHeld(o);
    await o.store.write((tx) => tx.putPayment({ ...p, finishedAt: new Date(noon('2027-03-10').getTime() + 3_500_000) }));
    expect(await o.run({ retry: p.id, ...WHY })).toBe(1);
    expect(await o.run({ close: p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain('less than 10 minutes');
  });

  it('in another name: only when the operator says so, and then it is finished and not held again', async () => {
    const o = await office(), { orgId, p } = await takenAndHeld(o);
    Object.assign(o.s.invoices.get('in_1')!, { customer_name: 'Someone' });
    expect(await o.run({ retry: p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain('another name');
    expect(await o.run({ retry: p.id, otherName: true, ...WHY })).toBe(0);
    await o.advance('2027-03-11');
    await o.h.engine.job();
    expect(await o.store.payment(p.id)).toMatchObject({ status: 'paid' });
    expect(await o.on(orgId)).toBe(true);
  });

  it('what the account owes now stays, whatever the old bill left', async () => {
    const o = await office(), { p } = await takenAndHeld(o);
    expect(await o.carried()).toBe(0);
    // Another bill of the account, too small to charge, after it was held.
    o.s.move('invoice_too_small', 20);
    await o.store.write(async (tx) => { const b = await tx.load({}), a = structuredClone(b); a.accounts[o.accountId]!.carriedMinor = 20; await tx.save(b, a, new Date()); });
    await o.run({ retry: p.id, ...WHY });
    await o.advance('2027-03-11');
    await o.h.engine.job();
    expect((await o.store.payment(p.id))!.status).toBe('paid');
    expect(await o.carried()).toBe(20);
  });

  it('held with no invoice known: what is owed comes from Stripe, and never more than our bills left', async () => {
    const o = await office(), { p } = await takenAndHeld(o);
    await o.store.write(async (tx) => { const b = await tx.load({}), a = structuredClone(b); a.accounts[o.accountId]!.carriedMinor = 30; await tx.save(b, a, new Date()); await tx.putPayment({ ...p, stripeInvoiceId: null }); });
    o.s.move('adjustment', 500);
    expect(await o.run({ retry: p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain('no bill of ours left');
    o.s.move('adjustment', -490);
    expect(await o.run({ retry: p.id, ...WHY })).toBe(0);
    expect(await o.carried()).toBe(10);
  });

  it('a small bill an older server held: what it left is on the account, and the next purchase is not held', async () => {
    const o = await office(), { orgId, p } = await takenAndHeld(o);
    Object.assign(o.s.invoices.get('in_1')!, { amount_paid: 0, amount_due: 0 });
    o.s.move('invoice_too_small', p.totalMinor, 'in_1');
    expect(await o.run({ retry: p.id, ...WHY })).toBe(0);
    await o.advance('2027-03-11');
    await o.h.engine.job();
    expect((await o.store.payment(p.id))!.status).toBe('paid');
    expect(await o.carried()).toBe(p.totalMinor);
    expect(await o.buy(orgId, 'mtb3a.solo')).toBeLessThan(300);
  });

  it('a dispute that was won is no reason to refuse', async () => {
    const o = await office(), { p } = await takenAndHeld(o);
    o.s.disputed.set('in_1', 'won');
    expect(await o.run({ retry: p.id })).toBe(0);
  });

  it.each([['given back', (s: Stripe) => s.refunds.set('in_1', 5)], ['no longer paid', (s: Stripe) => { s.invoices.get('in_1')!.status = 'void'; }]])('%s before the job: held again, nothing on, and nothing asked of the card', async (_, change) => {
    const o = await office(), { orgId, p } = await takenAndHeld(o);
    await o.run({ retry: p.id, ...WHY });
    change(o.s);
    const posts = o.s.seen.filter((r) => r.method === 'POST').length;
    await o.h.engine.job();
    await o.advance('2027-03-11');
    await o.h.engine.job();
    expect(o.held().map((x) => x.id)).toEqual([p.id]);
    expect(await o.on(orgId)).toBe(false);
    expect(o.s.seen.filter((r) => r.method === 'POST')).toHaveLength(posts);
  });

  it('is finished while payments are closed, and asks no card', async () => {
    const o = await office(), { orgId, p } = await takenAndHeld(o);
    await o.run({ retry: p.id, ...WHY });
    (o.h.options as { paymentsOpen: boolean }).paymentsOpen = false;
    await o.advance('2027-03-11');
    await o.h.engine.job();
    expect((await o.store.payment(p.id))!.status).toBe('paid');
    expect(await o.on(orgId)).toBe(true);
  });

  it('another bill of the organization is unpaid: held again and listed, and the job ends', async () => {
    const o = await office(), orgId = await o.org();
    expect(await o.buy(orgId)).toBeLessThan(300);
    const { p } = await takenAndHeld(o, 'mtb3a.solo', orgId);
    const good = o.s.collector.collect;
    o.s.collector.collect = async (bill) => (bill.paidBy !== undefined ? good(bill) : { paid: false });
    await o.advance('2027-04-05');
    expect(await o.run({ retry: p.id, ...WHY })).toBe(0);
    await o.h.engine.job();
    expect(o.held().map((x) => x.id)).toEqual([p.id]);
    // Put right, it goes through.
    o.s.collector.collect = good;
    await o.h.engine.saveCard(o.accountId, CARD);
    await o.advance('2027-04-06');
    expect(await o.run({ retry: p.id, ...WHY })).toBe(0);
    await o.h.engine.job();
    expect((await o.store.payment(p.id))!.status).toBe('paid');
  });

  it('weeks later: finished as it was paid, and no month is charged twice', async () => {
    const o = await office(), { orgId, p } = await takenAndHeld(o);
    await o.advance('2027-04-10');
    expect(o.s.charged).toEqual([p.totalMinor]);
    expect(await o.run({ retry: p.id, ...WHY })).toBe(0);
    await o.h.engine.job();
    expect(await o.store.payment(p.id)).toMatchObject({ status: 'paid' });
    expect(await o.on(orgId)).toBe(true);
    await o.advance('2027-05-05');
    expect(o.held()).toEqual([]);
    const months = o.store.charges.filter((c) => c.orgId === orgId).map((c) => c.month);
    // April began while it was held: on, and not charged.
    expect(months).toEqual(['2027-03', '2027-05']);
  });
});

describe('MUT-2748: close', () => {
  it('nothing was taken: refused while a draft is there, then the business can buy again', async () => {
    const o = await draftAndHeld();
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain('is draft: delete it in Stripe first');
    o.s.invoices.clear();
    expect(await o.run({ close: o.p.id })).toBe(0);
    expect(o.held()).toHaveLength(1);
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(0);
    expect(await o.store.payment(o.p.id)).toMatchObject({ status: 'declined', command: null, billTo: null });
    expect(o.store.notes).toMatchObject([{ action: 'billing.payment_closed', orgIds: [o.orgId], reason: WHY.reason }]);
    expect(await o.on(o.orgId)).toBe(false);
    (o.h.options as { collector: unknown }).collector = stripe().collector;
    expect(await o.buy(o.orgId)).toBeLessThan(300);
    expect(await o.on(o.orgId)).toBe(true);
  });

  it('paid: only after all of it was given back', async () => {
    const o = await office(), { orgId, p } = await takenAndHeld(o);
    for (const back of [0, p.totalMinor - 1]) {
      o.s.refunds.set('in_1', back);
      expect(await o.run({ close: p.id, ...WHY })).toBe(1);
      expect(o.text()).toContain('not refunded in full');
    }
    o.s.refunds.set('in_1', p.totalMinor);
    o.s.move('adjustment', -5);
    expect(await o.run({ close: p.id })).toBe(0);
    expect(o.text()).toContain('WARNING: the customer has a credit in Stripe');
    o.s.move('adjustment', 5);
    expect(await o.run({ close: p.id, ...WHY })).toBe(0);
    expect(o.text()).toContain('can buy again');
    expect(await o.buy(orgId)).toBeLessThan(300);
  });

  it.each([['open', 'void it in Stripe first'], ['uncollectible', 'void it in Stripe first']])('refuses an invoice that is %s', async (status, why) => {
    const o = await draftAndHeld();
    o.s.invoices.get('in_1')!.status = status;
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain(why);
  });

  it('too small to charge: owed on the balance, so it is retried and not closed', async () => {
    const o = await office(), { p } = await takenAndHeld(o);
    Object.assign(o.s.invoices.get('in_1')!, { amount_paid: 0, amount_due: 0 });
    o.s.move('invoice_too_small', p.totalMinor, 'in_1');
    expect(await o.run({ close: p.id, ...WHY })).toBe(1);
    expect(o.text()).toContain('was too small to charge');
    // Taken off the balance by hand, naming it.
    o.s.move('adjustment', -p.totalMinor, null, `for ${p.id}`);
    expect(await o.run({ retry: p.id, ...WHY })).toBe(1);
    expect(await o.run({ close: p.id, ...WHY })).toBe(0);
    expect(await o.carried()).toBe(0);
  });

  /** April's bill, held on the 5th. Bought on 10 March, no whole month was paid for before it; on the 1st, one was. */
  async function monthHeld(start?: string) {
    const s = stripe(), o = await office(s, start), orgId = await o.org();
    expect(await o.buy(orgId)).toBeLessThan(300);
    const good = s.collector.collect, asked: string[] = [];
    s.collector.collect = async () => { const { BillHeld } = await import('../../billing/engine/collector.js'); throw new BillHeld('no'); };
    await o.advance('2027-04-05');
    const [p] = o.held();
    expect(p).toMatchObject({ kind: 'document' });
    const answers = (paid: boolean) => { s.collector.collect = async (bill) => { asked.push(bill.id); return paid ? good(bill) : { paid: false }; }; };
    const doc = async () => (await o.store.read()).invoices[p!.documentId!]!;
    const readOnlyFrom = async () => (await o.store.read()).orgs[orgId]!.pastDue?.readOnlyFrom;
    return { ...o, orgId, p: p!, asked, answers, doc, readOnlyFrom };
  }

  it('a month’s bill: it is open again and unpaid, and says the card is asked again', async () => {
    const o = await monthHeld();
    o.lack(true);
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(1);
    o.lack(false);
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(0);
    expect(o.text()).toContain('ASKS THE CARD FOR IT AGAIN');
    expect((await o.doc()).status).toBe('open');
    expect((await o.doc()).paymentId).toBeUndefined();
    o.answers(true);
    await o.h.engine.job();
    expect(o.asked).toHaveLength(0);
    await o.advance('2027-04-06');
    await o.h.engine.job();
    await o.advance('2027-04-20');
    expect((await o.doc()).status).toBe('paid');
    expect(o.asked).toHaveLength(1);
    expect(await o.readOnlyFrom()).toBeUndefined();
    expect(await o.on(o.orgId)).toBe(true);
    expect(o.store.charges.filter((c) => c.month === '2027-04')).toHaveLength(1);
  });

  it('MUT-2878: refused before one whole month was paid for, it is asked once, and off from the day after until the business pays', async () => {
    const o = await monthHeld();
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(0);
    o.answers(false);
    await o.advance('2027-04-06');
    await o.h.engine.job();
    expect([await o.readOnlyFrom(), await o.on(o.orgId)]).toEqual(['2027-04-07', true]);
    await o.advance('2027-04-20');
    await o.h.engine.job();
    expect(o.asked).toHaveLength(1);
    expect(await o.on(o.orgId)).toBe(false);
    o.answers(true);
    await o.h.engine.saveCard(o.accountId, CARD);
    await o.h.engine.job();
    expect([(await o.doc()).status, o.asked.length, await o.on(o.orgId)]).toEqual(['paid', 2, true]);
  });

  it('MUT-2878: paid by the business on the day it is closed, it isn’t asked for again the next day', async () => {
    const o = await monthHeld();
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(0);
    o.answers(true);
    await o.h.engine.saveCard(o.accountId, CARD);
    await o.advance('2027-04-07');
    await o.h.engine.job();
    expect([(await o.doc()).status, o.asked.length]).toEqual(['paid', 1]);
  });

  it.each(['held', 'pending'] as const)('MUT-2878: a new payer asked for it, and that payment is %s: the first one’s card is not asked as well', async (status) => {
    const o = await monthHeld();
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(0);
    const other = ((await o.h.call('POST', '/engine/v1/accounts', { uid: o.uid, body: { name: 'New', currency: 'ILS', billTo: { legalName: 'New', email: 'new@office.example.test', address: { country: 'IL' } } } })).body as { id: string }).id;
    await o.h.engine.saveCard(other, CARD);
    o.s.collector.collect = async () => { throw new Error('no answer'); };
    expect((await o.h.call('PUT', `/engine/v1/orgs/${o.orgId}/payer`, { uid: o.uid, body: { accountId: other } })).status).toBe(503);
    const step = o.store.allPayments.find((p) => p.accountId === other && p.status === 'pending')!;
    expect(step.lines.map((l) => l.month)).toContain('2027-04');
    if (status === 'held') await o.store.write((tx) => tx.putPayment({ ...step, status, finishedAt: new Date() }));
    await o.advance('2027-04-07');
    await o.h.engine.job();
    expect(await o.store.payment(step.id)).toMatchObject({ status });
    const ofFirst = () => o.store.allPayments.filter((p) => p.documentId === o.p.documentId && p.id !== o.p.id);
    expect(ofFirst()).toEqual([]);
    // Settled: paid by the new one, the first owes nothing; closed, the first is asked after all.
    if (status === 'held') await o.h.engine.closeHeld(step.id, { reason: WHY.reason, facts: {} });
    o.answers(true);
    await o.h.engine.job();
    expect([(await o.doc()).status, ofFirst().map((p) => p.status)]).toEqual(status === 'held' ? ['paid', ['paid']] : ['void', []]);
    expect(o.store.charges.filter((c) => c.month === '2027-04')).toMatchObject([{ status: 'paid', accountId: status === 'held' ? o.accountId : other }]);
    await o.advance('2027-04-20');
    expect(ofFirst()).toHaveLength(status === 'held' ? 1 : 0);
  });

  it('MUT-2878: held when another card was tried: closing it is no refusal of that card, so nothing is off at once', async () => {
    const s = stripe(), o = await office(s), orgId = await o.org();
    expect(await o.buy(orgId)).toBeLessThan(300);
    const good = s.collector.collect;
    s.collector.collect = async () => ({ paid: false });
    await o.advance('2027-04-04');
    await o.h.engine.job();
    s.collector.collect = async () => { const { BillHeld } = await import('../../billing/engine/collector.js'); throw new BillHeld('no'); };
    await o.advance('2027-04-05');
    await o.h.engine.saveCard(o.accountId, CARD);
    const [p] = o.held();
    expect(await o.run({ close: p!.id, ...WHY })).toBe(0);
    expect((await o.store.read()).orgs[orgId]!.pastDue).toEqual({ since: '2027-04-04', readOnlyFrom: '2027-04-06', first: true });
    s.collector.collect = good;
    await o.advance('2027-04-06');
    await o.h.engine.job();
    expect([(await o.store.read()).invoices[p!.documentId!]!.status, await o.on(orgId)]).toEqual(['paid', true]);
  });

  it('MUT-2878: after one whole month was paid for, it is asked every day and there are 14 days', async () => {
    const o = await monthHeld('2027-03-01');
    expect(await o.run({ close: o.p.id, ...WHY })).toBe(0);
    expect(await o.readOnlyFrom()).toBe('2027-04-19');
    o.answers(false);
    // The jobs of the 5th, 6th and 7th: not that day, then each day.
    await o.advance('2027-04-08');
    expect(o.asked).toHaveLength(2);
    o.answers(true);
    await o.advance('2027-04-10');
    expect([(await o.doc()).status, o.asked.length]).toEqual(['paid', 3]);
  });
});

describe('MUT-2748: before anything is read', () => {
  const live = 'rk_live_x', test = 'rk_test_x';
  it.each([
    ['both at once', { retry: 'a', close: 'b' }, test],
    ['--apply alone', { apply: true, reason: 'because' }, test],
    ['no reason', { retry: 'a', apply: true }, test],
    ['a blank reason', { close: 'a', apply: true, reason: '      ' }, test],
    ['--other-name on a close', { close: 'a', otherName: true }, test],
    ['no key to settle', { retry: 'a' }, undefined],
    ['a live key without --live', { retry: 'a' }, live],
    ['--live with a test key', { retry: 'a', live: true }, test],
  ])('refuses %s', (_, o, key) => { expect(usageError(o, key)).not.toBeNull(); });
  it('takes the rest', () => {
    expect(usageError({}, undefined)).toBeNull();
    expect(usageError({ live: true }, live)).toBeNull();
    expect(usageError({ retry: 'a', otherName: true, apply: true, reason: 'because' }, test)).toBeNull();
  });
  it('Stripe does not know the customer: an error, never "no invoice"', async () => {
    const s = stripe({ on: (r) => (r.method === 'GET' && r.path.startsWith('/v1/customers/') ? { status: 404, body: { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'x' } } } : undefined) });
    const o = await office(s), { p } = await takenAndHeld(o);
    await expect(o.run({ close: p.id, ...WHY })).rejects.toThrow('resource_missing');
    expect(o.held()).toHaveLength(1);
  });
});
