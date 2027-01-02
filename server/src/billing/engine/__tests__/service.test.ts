import { describe, expect, it } from 'vitest';
import { StripeGatewayError } from '../../stripe/errors.js';
import { BillHeld } from '../collector.js';
import { WITH_ZZ } from '../../jurisdictions/__tests__/fake-layer.js';
import { billingTaxes, NO_BILLING_TAXES } from '../../jurisdictions/index.js';
import { SUITE_CATALOG, SUITE_JURISDICTIONS } from '../catalog.js';
import type { JurisdictionTable } from '../contract/jurisdictions.js';
import { RULES } from '../ledger.js';
import { engineRoutes } from '../routes.js';
import { lineName, taxesInTable } from '../start.js';
import type { MemoryEngineStore } from '../store.js';
import { CARD, harness, OPERATOR, TOKEN } from './harness.js';

const ACCOUNT = { name: 'Olive', currency: 'ILS', billTo: { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } } };

async function paying(vat?: Record<string, number>, country = 'IL', jurisdictions?: JurisdictionTable) {
  const h = harness('2027-03-10', { ...(vat ? { vat } : {}), ...(jurisdictions ? { jurisdictions } : {}) });
  // The trial is behind them, so a plan is paid for at once.
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a'] }]));
  const p = await h.adapter.seedPerson();
  const orgId = await h.adapter.seedOrg(p.uid);
  const account = await h.call('POST', '/engine/v1/accounts', { uid: p.uid, body: { ...ACCOUNT, billTo: { ...ACCOUNT.billTo, address: { country } } } });
  const accountId = (account.body as { id: string }).id;
  await h.engine.saveCard(accountId, CARD);
  expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid: p.uid, body: { accountId } })).status).toBe(200);
  const buy = (key: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/mtb3a.solo`, { uid: p.uid, key, body: {} });
  return { h, orgId, accountId, buy };
}

describe('when the money and the answer come apart', () => {
  it('Stripe didn’t answer: 503, and the same key finishes it with one charge', async () => {
    const { h, buy } = await paying();
    h.collector.failAfter = new StripeGatewayError({ code: null, type: 'StripeConnectionError', requestId: null, transient: true });
    expect((await buy('k1')).status).toBe(503);
    h.collector.failAfter = null;
    const done = await buy('k1');
    expect(done.status).toBeLessThan(300);
    expect(h.collector.bills).toHaveLength(1);
  });
  it('the server stopped after the money was taken: the job finishes the purchase', async () => {
    const { h, buy, orgId } = await paying();
    h.collector.failAfter = new StripeGatewayError({ code: null, type: 'StripeConnectionError', requestId: null, transient: true });
    await buy('k1');
    h.collector.failAfter = null;
    h.setNow(new Date('2027-03-10T12:10:00Z'));
    expect((await h.engine.job()).finished).toBe(1);
    expect(h.collector.bills).toHaveLength(1);
    expect((await h.engine.entitlements(orgId)).items).not.toEqual([]);
  });
  it('a bill that can’t be asked for is held: no card asked, the operator told, and nothing else charged there', async () => {
    const alerts: string[] = [];
    const { h, buy } = await paying();
    (h.options as { alert?: (id: string) => void }).alert = (id) => { alerts.push(id); };
    h.collector.failBefore = new BillHeld('total');
    expect((await buy('k1')).status).toBe(503);
    h.collector.failBefore = null;
    expect((await buy('k2')).status).toBe(503);
    expect(h.collector.bills).toHaveLength(0);
    expect(alerts).toHaveLength(1);
  });
  it('a month of a plan whose upgrade is held isn’t asked again under the smaller plan’s name (MUT-2878)', async () => {
    const { h, orgId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'makhzan'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const take = (line: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: {} });
    expect((await take('makhzan.basic')).status).toBeLessThan(300);
    h.setNow(new Date('2027-04-02T05:00:00Z')); await h.engine.job();
    h.collector.failBefore = new BillHeld('total');
    expect((await take('makhzan.plus')).status).toBe(503);
    h.collector.failBefore = null;
    const asked = h.collector.charged.length, [held] = await h.store.heldPayments();
    expect(held!.lines.map((l) => [l.line, l.month])).toContainEqual(['makhzan.plus', '2027-04']);
    h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job();
    expect(h.collector.charged).toHaveLength(asked);
    expect((h.store as MemoryEngineStore).amend((state) => state.charges[`${orgId}|makhzan.basic|2027-04`]?.status)).toBe('due');
    // The operator found nothing was kept: the month is asked for, once.
    await h.engine.closeHeld(held!.id, { reason: 'test', facts: {} });
    h.setNow(new Date('2027-04-05T12:00:00Z')); await h.engine.job();
    h.setNow(new Date('2027-04-06T12:00:00Z')); await h.engine.job();
    expect(h.collector.charged).toHaveLength(asked + 1);
  });
  it('an add-on that a held bigger plan includes isn’t asked on its own for that month (MUT-2878)', async () => {
    const { h, orgId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const take = (line: string, body: object = {}) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body });
    expect((await take('malafat.starter', { interval: 'year' })).status).toBeLessThan(300);
    expect((await take('malafat.custom_domain')).status).toBeLessThan(300);
    h.setNow(new Date('2027-04-02T05:00:00Z')); await h.engine.job();
    h.collector.failBefore = new BillHeld('total');
    expect((await take('malafat.professional', { interval: 'year' })).status).toBe(503);
    h.collector.failBefore = null;
    const asked = h.collector.charged.length, [held] = await h.store.heldPayments();
    h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job();
    expect(h.collector.charged).toHaveLength(asked);
    await h.engine.closeHeld(held!.id, { reason: 'test', facts: {} });
    h.setNow(new Date('2027-04-05T12:00:00Z')); await h.engine.job();
    expect(h.collector.charged).toHaveLength(asked + 1);
  });
  // MUT-2885: a yearly Starter with the custom domain by the month, and an upgrade to Professional, which includes it, that is held.
  async function heldUpgrade(on: string) {
    const { h, orgId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const take = (line: string, body: object = {}) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body });
    expect((await take('malafat.starter', { interval: 'year' })).status).toBeLessThan(300);
    expect((await take('malafat.custom_domain')).status).toBeLessThan(300);
    h.setNow(new Date(`${on}T05:00:00Z`)); await h.engine.job();
    h.collector.failBefore = new BillHeld('total');
    expect((await take('malafat.professional', { interval: 'year' })).status).toBe(503);
    h.collector.failBefore = null;
    const asked = h.collector.charged.length, [held] = await h.store.heldPayments();
    const memory = h.store as MemoryEngineStore;
    const addOn = () => memory.charges.filter((c) => c.line === 'malafat.custom_domain' && c.month >= '2027-04');
    const day = async (d: string) => { h.setNow(new Date(`${d}T12:00:00Z`)); await h.engine.job(); };
    // The operator saw in Stripe that it was paid.
    const retry = async () => {
      h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
      await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
      await h.engine.job();
      expect((await h.store.heldPayments()).map((p) => p.id)).toEqual([]);
    };
    return { h, orgId, held: held!, asked, memory, addOn, day, retry };
  }
  for (const [name, on] of [['in the month of the add-on’s charge', '2027-04-02'], ['the month before it', '2027-03-20']] as const) {
    it(`a held upgrade retried, taken ${name}, never charges the add-on it includes (MUT-2885)`, async () => {
      const { h, orgId, asked, memory, addOn, day, retry } = await heldUpgrade(on);
      await day('2027-04-04');
      expect(h.collector.charged).toHaveLength(asked);
      await retry();
      await day('2027-04-05');
      await day('2027-05-04');
      expect(h.collector.charged).toHaveLength(asked);
      expect(addOn()).toEqual([]);
      // No document is left waiting for money that isn't owed.
      expect(memory.amend((s) => Object.values(s.invoices).filter((i) => i.status === 'due' || i.status === 'open'))).toEqual([]);
      expect(memory.amend((s) => s.orgs[orgId]!.lines.map((l) => l.line))).toContain('malafat.professional');
    });
    it(`a held upgrade closed, taken ${name}, leaves the add-on’s April to be asked once (MUT-2885)`, async () => {
      const { h, held, asked, addOn, day } = await heldUpgrade(on);
      await day('2027-04-04');
      await h.engine.closeHeld(held.id, { reason: 'test', facts: {} });
      await day('2027-04-05');
      await day('2027-04-06');
      expect(h.collector.charged).toHaveLength(asked + 1);
      expect(addOn().map((c) => [c.month, c.status])).toEqual([['2027-04', 'paid']]);
    });
  }
  it.each(['2027-04-20', '2027-05-02'])('an add-on its owner had ended before the held upgrade, retried %s, is not asked for again (MUT-2885)', async (back) => {
    const { h, orgId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const call = (m: 'PUT' | 'DELETE', line: string, body?: object) => h.call(m, `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, ...(body ? { body } : {}) });
    const at = async (d: string, t = '12') => { h.setNow(new Date(`${d}T${t}:00:00Z`)); await h.engine.job(); };
    expect((await call('PUT', 'malafat.starter', { interval: 'year' })).status).toBeLessThan(300);
    expect((await call('PUT', 'malafat.custom_domain', {})).status).toBeLessThan(300);
    await at('2027-04-02', '05');
    expect((await call('DELETE', 'malafat.custom_domain')).status).toBeLessThan(300);
    h.collector.failBefore = new BillHeld('total');
    expect((await call('PUT', 'malafat.professional', { interval: 'year' })).status).toBe(503);
    h.collector.failBefore = null;
    const [held] = await h.store.heldPayments();
    await at('2027-04-04');
    const asked = h.collector.charged.length;
    await at(back);
    h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
    await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
    await h.engine.job();
    await at(`${back.slice(0, 8)}28`);
    expect(h.collector.charged.slice(asked)).toEqual([]);
  });
  it.each(['retried', 'closed'] as const)('a held upgrade retried leaves an add-on charge the card is already asked for, and that bill %s takes it once (MUT-2885)', async (end) => {
    const { h, orgId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const take = (line: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: {} });
    const memory = h.store as MemoryEngineStore;
    const hold = async (fn: () => Promise<unknown>) => { h.collector.failBefore = new BillHeld('total'); await fn(); h.collector.failBefore = null; };
    const retry = async (id: string) => {
      h.collector.results.set(id, { paid: true, stripeInvoiceId: `in_${id}` });
      await h.engine.retryHeld(id, { stripeInvoiceId: `in_${id}` }, { reason: 'test', facts: {} });
      await h.engine.job();
    };
    expect((await take('malafat.starter')).status).toBeLessThan(300);
    expect((await take('malafat.custom_domain')).status).toBeLessThan(300);
    h.setNow(new Date('2027-03-20T05:00:00Z')); await h.engine.job();
    await hold(() => take('malafat.professional'));
    const [upgrade] = await h.store.heldPayments();
    // April is past what the monthly upgrade pays for, so its bill is asked, and is held too.
    await hold(async () => { h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job().catch(() => undefined); });
    const april = (await h.store.heldPayments()).find((p) => p.id !== upgrade!.id)!;
    expect(april.lines.map((l) => l.line)).toContain('malafat.custom_domain');
    await retry(upgrade!.id);
    const asked = h.collector.charged.length;
    if (end === 'retried') {
      // The job takes up a payment once it has been left a while.
      h.setNow(new Date('2027-04-04T13:00:00Z'));
      await retry(april.id);
    } else {
      // Nothing of it was kept: April, add-on and all, was never paid for, and is asked for the first time that takes money.
      await h.engine.closeHeld(april.id, { reason: 'test', facts: {} });
      for (const d of ['2027-04-05', '2027-04-06']) { h.setNow(new Date(`${d}T12:00:00Z`)); await h.engine.job(); }
    }
    expect(h.collector.charged.slice(asked)).toEqual(end === 'retried' ? [] : [april.totalMinor]);
    expect(await h.store.heldPayments()).toEqual([]);
    const bill = memory.amend((s) => s.invoices[april.documentId!]!);
    expect([bill.status, bill.totalMinor]).toEqual(['paid', april.totalMinor]);
  });
  // MUT-2886: Starter by the month (240), and an upgrade to Professional (720) that is held. VAT 18%.
  async function heldMonthly(on: string, o: { addOn?: string; interval?: 'year'; endFirst?: true; nextPayer?: true } = {}) {
    const { h, orgId, accountId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const take = (line: string, body: object = {}) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body });
    const memory = h.store as MemoryEngineStore;
    const at = async (d: string, t = '12') => { h.setNow(new Date(`${d}T${t}:00:00Z`)); await h.engine.job(); };
    const by = o.interval ? { interval: o.interval } : {};
    expect((await take('malafat.starter', by)).status).toBeLessThan(300);
    if (o.addOn) expect((await take(o.addOn)).status).toBeLessThan(300);
    for (const d of ['2027-04-04', '2027-05-04', '2027-06-04']) if (d < on) await at(d);
    await at(on, '05');
    if (o.endFirst) expect((await h.call('DELETE', `/engine/v1/orgs/${orgId}/lines/malafat.starter`, { uid })).status).toBeLessThan(300);
    if (o.nextPayer) {
      const next = ((await h.call('POST', '/engine/v1/accounts', { uid, body: { ...ACCOUNT, name: 'Next' } })).body as { id: string }).id;
      await h.engine.saveCard(next, CARD);
      const set = await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId: next } });
      expect([set.status, set.body]).toEqual([200, expect.anything()]);
    }
    h.collector.failBefore = new BillHeld('total');
    expect((await take('malafat.professional', by)).status).toBe(503);
    h.collector.failBefore = null;
    const [held] = await h.store.heldPayments(), asked = h.collector.charged.length;
    const retry = async () => {
      h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
      await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
      await h.engine.job();
      return h.store.heldPayments();
    };
    const plans = () => memory.charges.filter((c) => /malafat\.(starter|professional)$/.test(c.line)).map((c) => [c.line.slice(8), c.month, c.status, c.totalMinor]);
    const waits = () => memory.amend((s) => Object.values(s.invoices).filter((i) => i.status === 'due' || i.status === 'open'));
    const line = () => memory.amend((s) => structuredClone(s.orgs[orgId]!.lines.filter((l) => l.plan)));
    return { h, orgId, accountId, uid, take, memory, at, held: held!, asked, retry, plans, waits, line };
  }
  const PRO = Math.round(72000 * 1.18), STARTER = Math.round(24000 * 1.18), UPGRADE = Math.round(Math.round((72000 * 29) / 30) * 1.18);
  const since = (h: Awaited<ReturnType<typeof heldMonthly>>) => h.h.collector.charged.slice(h.asked);

  it.each(['2027-04-04', '2027-04-20', '2027-05-03'])('a monthly upgrade held before the charge day and retried on %s is on, and April is paid for once (MUT-2886)', async (back) => {
    const t = await heldMonthly('2027-04-02');
    expect(t.held.totalMinor).toBe(UPGRADE);
    await t.at('2027-04-04');
    expect(t.plans()).toContainEqual(['starter', '2027-04', 'due', STARTER]);
    await t.at(back);
    expect(await t.retry()).toEqual([]);
    expect(t.plans().filter(([, month]) => month === '2027-04')).toEqual([['professional', '2027-04', 'paid', UPGRADE]]);
    expect(t.line()).toMatchObject([{ line: 'malafat.professional', paid: { from: '2027-04-02', to: '2027-04-30' } }]);
    expect(t.waits()).toEqual([]);
    expect(since(t)).toEqual([]);
    await t.at('2027-05-04');
    await t.at('2027-06-04');
    expect(since(t)).toEqual([PRO, PRO]);
  });
  it.each(['2027-05-04', '2027-05-20'])('retried on %s, after May was asked for under the smaller plan, neither month is asked for again (MUT-2886)', async (back) => {
    const t = await heldMonthly('2027-04-02');
    await t.at('2027-04-04');
    await t.at('2027-05-04');
    expect(since(t)).toEqual([STARTER]);
    await t.at(back);
    expect(await t.retry()).toEqual([]);
    expect(t.plans().slice(-3).sort()).toEqual([['professional', '2027-04', 'paid', UPGRADE], ['starter', '2027-03', 'paid', expect.any(Number)], ['starter', '2027-05', 'paid', STARTER]]);
    expect(t.line()).toMatchObject([{ line: 'malafat.professional', paid: { from: '2027-04-02', to: '2027-05-31' } }]);
    await t.at('2027-05-28');
    expect(since(t)).toEqual([STARTER]);
    await t.at('2027-06-04');
    expect(since(t)).toEqual([STARTER, PRO]);
  });
  it('retried on the morning of May’s charge day, before the card is asked, May is asked for once (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-02');
    await t.at('2027-04-04');
    await t.at('2027-05-04', '05');
    expect(since(t)).toEqual([]);
    expect(await t.retry()).toEqual([]);
    await t.at('2027-05-04');
    await t.at('2027-05-05');
    expect(since(t)).toEqual([STARTER]);
  });
  it('closed instead, April is asked for once under the smaller plan (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-02');
    await t.at('2027-04-04');
    await t.h.engine.closeHeld(t.held.id, { reason: 'test', facts: {} });
    await t.at('2027-04-05');
    await t.at('2027-04-06');
    expect(since(t)).toEqual([STARTER]);
    expect(t.line()).toMatchObject([{ line: 'malafat.starter' }]);
  });
  it('held after the month was paid, it is retried past the next charge day as before: the credit stays (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-20');
    await t.at('2027-05-04');
    expect(await t.retry()).toEqual([]);
    expect(t.plans().filter(([line]) => line === 'professional')).toEqual([['professional', '2027-04', 'paid', t.held.totalMinor]]);
    expect(since(t)).toEqual([STARTER]);
    await t.at('2027-06-04');
    expect(since(t)).toEqual([STARTER, PRO]);
  });
  it('an add-on on the same bill that the bigger plan includes goes with it, and the bill is void (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-02', { addOn: 'malafat.custom_domain' });
    await t.at('2027-04-04');
    expect(t.waits()).toHaveLength(1);
    expect(await t.retry()).toEqual([]);
    await t.at('2027-04-05');
    expect(t.waits()).toEqual([]);
    expect(since(t)).toEqual([]);
  });
  it('what else is on the bill stays on it, and is asked for alone, with its own VAT (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-02', { addOn: 'mtb3a.solo' });
    await t.at('2027-04-04');
    const [bill] = t.waits();
    const solo = bill!.lines.find((l) => l.line === 'mtb3a.solo')!;
    expect(bill!.lines).toHaveLength(2);
    expect(await t.retry()).toEqual([]);
    await t.at('2027-04-05');
    expect(since(t)).toEqual([solo.totalMinor]);
    expect(t.memory.amend((s) => s.invoices[bill!.id])).toMatchObject({ status: 'paid', amountMinor: solo.amountMinor, taxMinor: solo.taxMinor, totalMinor: solo.totalMinor });
  });
  it.each(['2027-04-20', '2027-05-02', '2027-05-20'])('the smaller plan ended by its owner before the upgrade, retried %s: April is paid for once (MUT-2886)', async (back) => {
    const t = await heldMonthly('2027-04-02', { endFirst: true });
    await t.at('2027-04-04');
    await t.at(back);
    expect(await t.retry()).toEqual([]);
    await t.at('2027-05-28');
    const may = back < '2027-05-04' ? [PRO] : [];
    expect(since(t)).toEqual(may);
    expect(t.plans().filter(([, month]) => month === '2027-04')).toEqual([['professional', '2027-04', 'paid', UPGRADE]]);
    expect(t.waits()).toEqual([]);
    await t.at('2027-06-04');
    expect(since(t)).toEqual([...may, PRO]);
  });
  it('a second upgrade after the retry credits what was paid for May, not the bigger plan’s price (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-02');
    await t.at('2027-04-04');
    await t.at('2027-05-04');
    await t.at('2027-05-10');
    expect(await t.retry()).toEqual([]);
    expect(t.line()).toMatchObject([{ paid: { to: '2027-05-31', as: { line: 'malafat.starter' } } }]);
    expect((await t.take('malafat.firm')).status).toBeLessThan(300);
    const firm = SUITE_CATALOG.apps.flatMap((a) => a.lines).find((l) => l.line === 'malafat.firm')!.prices.find((p) => p.currency === 'ILS' && p.interval === 'month')!.amountMinor!;
    const net = Math.round((firm * 22) / 31) - Math.round((24000 * 22) / 31);
    expect(since(t)).toEqual([STARTER, net + Math.round(net * 0.18)]);
  });
  it.each([
    ['in its first year', '2027-02-02', ['2027-01-04'], ['2027-02-04', '2027-03-04', '2027-03-10'], '2027-03', 3920, '2027-04-04'],
    ['its first year over since', '2027-12-02', ['2027-11-04'], ['2027-12-04', '2028-01-04', '2028-01-10'], '2028-01', 4900, '2028-02-04'],
  ] as const)('that credit is what the smaller plan was charged at, %s (MUT-2886)', async (_, on, before, after, month, charged, next) => {
    const h = harness('2026-12-28');
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'makhzan'] }]));
    const { uid } = await h.adapter.seedPerson(), orgId = await h.adapter.seedOrg(uid);
    const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: ACCOUNT })).body as { id: string }).id;
    await h.engine.saveCard(accountId, CARD);
    await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
    const take = (line: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: {} });
    const at = async (d: string, t = '12') => { h.setNow(new Date(`${d}T${t}:00:00Z`)); await h.engine.job(); };
    const memory = h.store as MemoryEngineStore;
    expect((await take('makhzan.basic')).status).toBeLessThan(300);
    for (const d of before) await at(d);
    await at(on, '05');
    h.collector.failBefore = new BillHeld('total');
    expect((await take('makhzan.plus')).status).toBe(503);
    h.collector.failBefore = null;
    const [held] = await h.store.heldPayments();
    for (const d of after) await at(d);
    const small = memory.charges.find((c) => c.line === 'makhzan.basic' && c.month === month)!;
    h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
    await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
    await h.engine.job();
    expect(await h.store.heldPayments()).toEqual([]);
    expect((await take('makhzan.pro')).status).toBeLessThan(300);
    const pro = memory.charges.find((c) => c.line === 'makhzan.pro')!;
    await at(next);
    const full = memory.charges.find((c) => c.line === 'makhzan.pro' && c.month === next.slice(0, 7))!;
    expect(small.amountMinor).toBe(charged);
    expect(pro.amountMinor).toBe(Math.round((full.amountMinor * 22) / 31) - Math.round((small.amountMinor * 22) / 31));
  });
  it('extra users of the month already charged under the smaller plan: it stays held, and nothing changes (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-02');
    await t.at('2027-04-04');
    await t.at('2027-05-04', '05');
    expect((await t.h.call('PUT', `/engine/v1/orgs/${t.orgId}/lines/malafat.extra_users_starter/quantity/2027-04`, { body: { quantity: 8, digest: 'a'.repeat(64) } })).status).toBeLessThan(300);
    await t.at('2027-05-04');
    const before = t.plans();
    expect(await t.retry()).toHaveLength(1);
    expect(t.plans()).toEqual(before);
    expect(t.line()).toMatchObject([{ line: 'malafat.starter' }]);
  });
  it('a year charged to a new payer under the smaller plan: it stays held, and no year is given away (MUT-2886)', async () => {
    const t = await heldMonthly('2028-03-02', { interval: 'year', nextPayer: true });
    await t.at('2028-03-04');
    await t.at('2028-04-04');
    await t.at('2028-04-20');
    const before = t.plans();
    expect(before.filter(([, month]) => month >= '2028')).toEqual([['starter', '2028-03', 'due', expect.any(Number)], ['starter', '2028-04', 'paid', 288864]]);
    expect(await t.retry()).toHaveLength(1);
    expect(t.plans()).toEqual(before);
    expect(t.line()).toMatchObject([{ line: 'malafat.starter', interval: 'year' }]);
  });
  it('a yearly plan that was to renew while its upgrade was held: the year’s charge goes too (MUT-2886)', async () => {
    const { h, orgId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const take = (line: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: { interval: 'year' } });
    const at = async (d: string, t = '12') => { h.setNow(new Date(`${d}T${t}:00:00Z`)); await h.engine.job(); };
    expect((await take('malafat.starter')).status).toBeLessThan(300);
    await at('2028-03-02', '05');
    h.collector.failBefore = new BillHeld('total');
    expect((await take('malafat.professional')).status).toBe(503);
    h.collector.failBefore = null;
    const [held] = await h.store.heldPayments(), asked = h.collector.charged.length, memory = h.store as MemoryEngineStore;
    await at('2028-03-04');
    expect(memory.charges.filter((c) => c.status === 'due').map((c) => [c.line, c.month])).toEqual([['malafat.starter', '2028-03']]);
    h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
    await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
    for (const d of ['2028-03-05', '2028-04-04']) await at(d);
    expect(await h.store.heldPayments()).toEqual([]);
    expect(h.collector.charged).toHaveLength(asked);
    expect(memory.charges.filter((c) => c.month === '2028-03').map((c) => [c.line, c.status])).toEqual([['malafat.professional', 'paid']]);
    expect(memory.amend((s) => s.orgs[orgId]!.lines.filter((l) => l.plan))).toMatchObject([{ line: 'malafat.professional', interval: 'year', paid: { from: '2028-03-02', to: '2029-02-28' } }]);
  });
  it('a yearly plan upgraded in its last month, its next year charged since, is held again and nothing changes (MUT-2886)', async () => {
    const { h, orgId } = await paying();
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const uid = Object.values((await h.store.read()).accounts)[0]!.ownerUid;
    const take = (line: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: { interval: 'year' } });
    const at = async (d: string, t = '12') => { h.setNow(new Date(`${d}T${t}:00:00Z`)); await h.engine.job(); };
    expect((await take('malafat.starter')).status).toBeLessThan(300);
    await at('2028-02-10');
    h.collector.failBefore = new BillHeld('total');
    expect((await take('malafat.professional')).status).toBe(503);
    h.collector.failBefore = null;
    await at('2028-03-04');
    const [held] = await h.store.heldPayments(), asked = h.collector.charged.length;
    h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
    await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
    await h.engine.job();
    expect(await h.store.heldPayments()).toHaveLength(1);
    expect(h.collector.charged).toHaveLength(asked);
    expect((h.store as MemoryEngineStore).amend((s) => s.orgs[orgId]!.lines.filter((l) => l.plan).map((l) => l.line))).toEqual(['malafat.starter']);
  });
  it('with an unpaid bill of a later month it is held again, and nothing is taken back (MUT-2886)', async () => {
    const t = await heldMonthly('2027-04-02');
    await t.at('2027-04-04');
    t.h.collector.declining.add(`cus_${t.accountId}`);
    await t.at('2027-05-04');
    expect(await t.retry()).toHaveLength(1);
    expect(t.plans()).toContainEqual(['starter', '2027-04', 'due', STARTER]);
    expect(t.line()).toMatchObject([{ line: 'malafat.starter' }]);
  });
  it('a refused card is an answer, and buys nothing', async () => {
    const { h, buy, accountId, orgId } = await paying();
    h.collector.declining.add(`cus_${accountId}`);
    expect(await buy('k1')).toMatchObject({ status: 409, body: { error: { code: 'PAYMENT_FAILED' } } });
    expect((await h.engine.entitlements(orgId)).items).toEqual([]);
  });
});

describe('BAR-326: pilot invoices aren’t issued here yet', () => {
  it('answers 404 to the operator and 401 to anyone else, and issues nothing', async () => {
    const { h, orgId } = await paying();
    const body = { currency: 'ILS', language: 'en', note: 'n', lines: [{ app: 'mtb3a', line: 'mtb3a.solo', listMinor: 3900 }] };
    for (const [method, path, opts] of [['GET', '/engine/v1/pilot-invoices/2027-01', {}], ['PUT', `/engine/v1/orgs/${orgId}/pilot-invoices/2027-01`, { body }]] as const) {
      expect(await h.call(method, path, { ...opts, operator: true })).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
      expect((await h.call(method, path, opts)).status).toBe(401);
    }
    expect(h.collector.bills).toEqual([]);
  });
});

describe('BAR-350: one business that can’t pass its days', () => {
  it('stops no other: the rest are charged and written to, it is logged, and passes once it is put right', async () => {
    const { h, buy, orgId, accountId } = await paying();
    expect((await buy('k1')).status).toBeLessThan(300);
    const uid = [...h.people.values()][0]!.uid, other = await h.adapter.seedOrg(uid);
    await h.call('PUT', `/engine/v1/orgs/${other}/payer`, { uid, body: { accountId } });
    expect((await h.call('PUT', `/engine/v1/orgs/${other}/lines/mtb3a.solo`, { uid, key: 'k2', body: {} })).status).toBeLessThan(300);
    const memory = h.store as MemoryEngineStore;
    const since = (day?: string) => memory.amend((state) => { const l = state.orgs[orgId]!.lines.find((x) => x.line === 'mtb3a.solo')!, was = l.since; if (day) l.since = day; return was; });
    // A line with no price on its first day.
    const was = since('2020-01-01');
    h.setNow(new Date('2027-04-04T12:00:00Z'));
    await h.engine.job();
    const april = () => memory.charges.filter((c) => c.month === '2027-04').map((c) => c.orgId).sort();
    expect(april()).toEqual([other]);
    expect(h.errors).toHaveLength(1);
    expect((await h.call('PUT', `/engine/v1/orgs/${other}/payer`, { uid, body: { accountId } })).status).toBe(200);
    // Nothing is changed or charged there meanwhile, and the operator's list still answers.
    expect((await h.call('DELETE', `/engine/v1/orgs/${orgId}/lines/mtb3a.solo`, { uid })).status).toBe(503);
    expect((await h.engine.orgsToday()).items.map((o) => o.orgId)).toContain(other);
    since(was);
    await h.engine.job();
    expect(april()).toEqual([orgId, other].sort());
  });
  /** A firm that pays for two clients on one document. The first can't pass its days from `bad()` on. */
  async function firm() {
    const h = harness('2027-03-10');
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
    const { uid } = await h.adapter.seedPerson();
    const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: ACCOUNT })).body as { id: string }).id;
    await h.engine.saveCard(accountId, CARD);
    const [group, stuck, healthy] = [await h.adapter.seedOrg(uid), await h.adapter.seedOrg(uid), await h.adapter.seedOrg(uid)];
    for (const o of [stuck, healthy]) {
      expect((await h.call('PUT', `/engine/v1/orgs/${o}/payer`, { uid, body: { accountId, group } })).status).toBe(200);
      expect((await h.call('PUT', `/engine/v1/orgs/${o}/lines/mtb3a.solo`, { uid, body: {} })).status).toBeLessThan(300);
    }
    const memory = h.store as MemoryEngineStore;
    const bad = () => memory.amend((state) => { state.orgs[stuck]!.lines.push({ line: 'malafat.hr_compliance', kind: 'flat', interval: 'month', since: '2020-01-01', trialEndsOn: '2027-04-04' }); });
    return { h, uid, accountId, stuck, healthy, memory, bad };
  }
  it('on a firm’s document, doesn’t keep the other client from being paid for', async () => {
    const { h, uid, accountId, healthy, bad } = await firm();
    h.collector.declining.add(`cus_${accountId}`);
    h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job();
    bad();
    h.setNow(new Date('2027-04-05T12:00:00Z')); await h.engine.job();
    h.collector.declining.delete(`cus_${accountId}`);
    await h.engine.saveCard(accountId, CARD);
    h.setNow(new Date('2027-04-25T12:00:00Z')); await h.engine.job();
    const bill = (await h.call('GET', `/engine/v1/orgs/${healthy}/subscription`, { uid })).body as { status: string };
    expect(bill.status).toBe('active');
    expect(bill).not.toHaveProperty('readOnlyFrom');
  });
  it('on a firm’s document that is still due, doesn’t stop a change to the other client', async () => {
    const { h, uid, healthy, bad } = await firm();
    h.setNow(new Date('2027-04-04T05:00:00Z')); await h.engine.job();
    bad();
    h.setNow(new Date('2027-04-05T05:00:00Z')); await h.engine.job();
    expect((await h.call('PUT', `/engine/v1/orgs/${healthy}/lines/mtb3a.pack_receipts`, { uid, body: {} })).status).toBeLessThan(300);
  });
  it('on a firm’s document, is marked paid while it is off and stuck, and is on and charged from that day once put right', async () => {
    const { h, uid, accountId, stuck, healthy, memory, bad } = await firm();
    h.collector.declining.add(`cus_${accountId}`);
    h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job();
    bad();
    h.setNow(new Date('2027-04-20T12:00:00Z')); await h.engine.job();
    h.collector.declining.delete(`cus_${accountId}`);
    const paid = h.collector.charged.length;
    await h.engine.saveCard(accountId, CARD);
    expect(h.collector.charged).toHaveLength(paid + 1);
    const status = async (o: string) => ((await h.call('GET', `/engine/v1/orgs/${o}/subscription`, { uid })).body as { status: string }).status;
    expect(await status(healthy)).toBe('active');
    expect((await h.call('PUT', `/engine/v1/orgs/${healthy}/lines/mtb3a.pack_receipts`, { uid, body: {} })).status).toBeLessThan(300);
    memory.amend((state) => { const o = state.orgs[stuck]!; o.lines = o.lines.filter((l) => l.line !== 'malafat.hr_compliance'); });
    h.setNow(new Date('2027-05-05T12:00:00Z')); await h.engine.job();
    expect(await status(stuck)).toBe('active');
    const months = memory.charges.filter((c) => c.orgId === stuck && c.status === 'paid').map((c) => c.month).sort();
    expect(months).toEqual([...new Set(months)]);
    expect(months).toEqual(expect.arrayContaining(['2027-04', '2027-05']));
    expect((await memory.waitingPayments(new Date('2100-01-01'))).length).toBe(0);
  });
  it('on a firm’s document with a month another payer’s held payment has, only who pays waits, and it is asked once it is closed (MUT-2878)', async () => {
    const { h, uid, accountId, stuck: x, healthy: y, memory } = await firm();
    h.setNow(new Date('2027-04-04T05:00:00Z')); await h.engine.job();
    await memory.write((tx) => tx.putPayment({
      id: 'pay_other', kind: 'step', accountId: 'ba_other', orgIds: [x], documentId: null, command: null, billTo: null, currency: 'ILS', taxMinor: 0, totalMinor: 3900, carriedMinor: 0,
      lines: [{ orgId: x, line: 'mtb3a.solo', month: '2027-04', amountMinor: 3900, taxMinor: 0 }], status: 'held', stripeInvoiceId: null, createdAt: new Date('2027-04-04T05:00:00Z'), finishedAt: null,
    }));
    const asked = h.collector.charged.length;
    h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job().catch(() => undefined);
    const org = `/engine/v1/orgs/${y}`;
    expect((await h.call('PUT', `${org}/discount`, { operator: true, body: { percent: 10, until: '2027-06-30' } })).status).toBeLessThan(300);
    expect((await h.call('PUT', `${org}/payer`, { uid, body: { accountId } })).status).toBe(503);
    expect(h.collector.charged).toHaveLength(asked);
    await h.engine.closeHeld('pay_other', { reason: 'test', facts: {} });
    h.setNow(new Date('2027-04-05T12:00:00Z')); await h.engine.job();
    expect(h.collector.charged).toHaveLength(asked + 1);
  });
  it('on a firm’s document whose payment could not be written down, asks no card, and who pays waits for it', async () => {
    const { h, uid, accountId, stuck, healthy, memory } = await firm();
    h.setNow(new Date('2027-04-04T05:00:00Z')); await h.engine.job();
    memory.amend((state) => { state.orgs[stuck]!.lines.push({ line: 'nope.nope', kind: 'flat', interval: 'month', since: '2027-04-01', endsAt: '2027-12-31' }); });
    const paid = h.collector.charged.length;
    h.setNow(new Date('2027-04-05T12:00:00Z')); await h.engine.job().catch(() => undefined);
    expect(h.collector.charged).toHaveLength(paid);
    expect((await h.call('PUT', `/engine/v1/orgs/${healthy}/payer`, { uid, body: { accountId } })).status).toBe(503);
    expect((await h.call('PUT', `/engine/v1/orgs/${healthy}/lines/mtb3a.pack_receipts`, { uid, body: {} })).status).toBeLessThan(300);
    memory.amend((state) => { const o = state.orgs[stuck]!; o.lines = o.lines.filter((l) => l.line !== 'nope.nope'); });
    await h.engine.job();
    expect(memory.charges.filter((c) => c.month === '2027-04').every((c) => c.status === 'paid')).toBe(true);
  });
  it('on a firm’s document, paid while it is off on a day it can’t be charged for: the other client is on, and it is paid for too (BAR-354)', async () => {
    const { h, uid, accountId, stuck, healthy, memory, bad } = await firm();
    h.collector.declining.add(`cus_${accountId}`);
    h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job();
    // Both are off, so their days pass and nothing is charged. Only coming back on needs the price that isn't there.
    h.setNow(new Date('2027-04-20T12:00:00Z')); await h.engine.job();
    bad();
    h.collector.declining.delete(`cus_${accountId}`);
    const paid = h.collector.charged.length;
    await h.engine.saveCard(accountId, CARD);
    expect(h.collector.charged).toHaveLength(paid + 1);
    const bill = async (o: string) => (await h.call('GET', `/engine/v1/orgs/${o}/subscription`, { uid })).body as { status: string };
    for (const o of [healthy, stuck]) {
      // The stuck one has no bill to show while its line has no price.
      if (o === healthy) {
        expect((await bill(o)).status).toBe('active');
        for (const k of ['readOnlyFrom', 'unpaid']) expect(await bill(o)).not.toHaveProperty(k);
      }
      const on = (await h.call('GET', `/engine/v1/orgs/${o}/entitlements`)).body as { items: unknown[]; states?: { state: string }[] };
      expect(on.items.length).toBeGreaterThan(0);
      expect(on.states ?? []).toEqual([]);
    }
    await h.engine.saveCard(accountId, CARD);
    expect(h.collector.charged).toHaveLength(paid + 1);
    memory.amend((state) => { const o = state.orgs[stuck]!; o.lines = o.lines.filter((l) => l.line !== 'malafat.hr_compliance'); });
    h.setNow(new Date('2027-05-05T12:00:00Z')); await h.engine.job();
    const months = memory.charges.filter((c) => c.orgId === stuck && c.status === 'paid').map((c) => c.month).sort();
    expect(months).toEqual(['2027-03', '2027-04', '2027-05']);
    expect((await bill(stuck)).status).toBe('active');
  });
  it('on a firm’s document whose payment could not be written down, only who pays waits: the other client’s other changes go on (BAR-354)', async () => {
    const { h, uid, accountId, stuck, healthy, memory } = await firm();
    h.setNow(new Date('2027-04-04T05:00:00Z')); await h.engine.job();
    memory.amend((state) => { state.orgs[stuck]!.lines.push({ line: 'nope.nope', kind: 'flat', interval: 'month', since: '2027-04-01', endsAt: '2027-12-31' }); });
    h.setNow(new Date('2027-04-05T05:00:00Z')); await h.engine.job().catch(() => undefined);
    const org = `/engine/v1/orgs/${healthy}`, party = { legalName: 'Healthy', taxNumber: '514000001', address: { country: 'IL', line1: '1 Road', city: 'Haifa', postalCode: '3100000' } };
    expect((await h.call('POST', `${org}/gift`, { operator: true, body: { app: 'malafat', plan: 'starter', reason: 'test', by: 'op' } })).status).toBeLessThan(300);
    expect((await h.call('PUT', `${org}/discount`, { operator: true, body: { percent: 10, until: '2027-06-30' } })).status).toBeLessThan(300);
    expect((await h.call('PUT', `${org}/sold-to`, { body: { soldTo: party } })).status).toBeLessThan(300);
    expect((await h.call('POST', `${org}/document-issued`, { body: {} })).status).toBeLessThan(300);
    expect((await h.call('PUT', `${org}/lines/mtb3a.pack_receipts`, { uid, body: {} })).status).toBeLessThan(300);
    expect((await h.call('DELETE', `${org}/lines/mtb3a.pack_receipts`, { uid })).status).toBeLessThan(300);
    expect((await h.call('PUT', `${org}/payer`, { uid, body: { accountId } })).status).toBe(503);
  });
  it('a business whose day is behind for a moment only passes it and gets its answer', async () => {
    const { h, orgId, buy } = await paying();
    expect((await buy('k1')).status).toBeLessThan(300);
    h.setNow(new Date('2027-03-11T12:00:00Z')); await h.engine.job();
    (h.store as MemoryEngineStore).amend((state) => { state.orgs[orgId]!.day = '2027-03-10'; });
    expect((await buy('k2')).status).toBeLessThan(300);
  });
});

// BAR-360 case 4. No pack is sold by the number yet, so the contract's suite can't ask it: this one is, in a catalog of its own.
describe('more of a pack, said yes to by the payer who starts next month (BAR-360)', () => {
  it.each([['they come', true, 3], ['they don’t', false, 1]] as const)('waits for them (%s)', async (_, comes, after) => {
    const catalog = structuredClone(SUITE_CATALOG), mtb3a = catalog.apps.find((a) => a.app === 'mtb3a')!;
    mtb3a.lines.push({ ...structuredClone(mtb3a.lines.find((l) => l.line === 'mtb3a.pack_documents')!), line: 'mtb3a.pack_many', many: true });
    const h = harness('2027-01-01', { catalog });
    const person = async () => {
      const p = await h.adapter.seedPerson();
      const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid: p.uid, body: ACCOUNT })).body as { id: string }).id;
      await h.engine.saveCard(accountId, CARD);
      return { ...p, accountId };
    };
    const ada = await person(), bo = await person(), org = `/engine/v1/orgs/${await h.adapter.seedOrg(ada.uid)}`;
    const ok = async (method: 'PUT' | 'POST', path: string, uid: string, body: object) => {
      const r = await h.call(method, `${org}${path}`, { uid, body });
      expect(r.status).toBeLessThan(300);
      return r.body as { request: { id: string } };
    };
    await ok('PUT', '/payer', ada.uid, { accountId: ada.accountId });
    await ok('PUT', '/lines/mtb3a.solo', ada.uid, {});
    h.setNow(new Date('2027-01-31T12:00:00Z')); await h.engine.job();
    await ok('PUT', '/lines/mtb3a.pack_many', ada.uid, { quantity: 1 });
    const { request } = await ok('PUT', '/payer', ada.uid, { email: bo.email, lines: [{ line: 'mtb3a.pack_many', quantity: 3 }] });
    await ok('POST', `/payer/requests/${request.id}/approve`, bo.uid, { accountId: bo.accountId });
    if (!comes) await ok('PUT', '/payer', ada.uid, { accountId: ada.accountId });
    h.setNow(new Date('2027-02-04T12:00:00Z')); await h.engine.job();
    const february = (h.store as MemoryEngineStore).charges.filter((c) => c.line === 'mtb3a.pack_many' && c.month === '2027-02');
    expect(february.reduce((n, c) => n + (c.quantity ?? 1), 0)).toBe(after);
    expect(february.reduce((n, c) => n + c.amountMinor, 0)).toBe(after * 1900);
    expect(february.map((c) => c.accountId)).toEqual(february.map(() => (comes ? bo.accountId : ada.accountId)));
  });
});

describe('MUT-2740: the tax on our price is the live countries’', () => {
  const taxOf = async (vat: Record<string, number>, country: string, table?: JurisdictionTable) => {
    const { h, buy } = await paying(vat, country, table);
    expect((await buy('k1')).status).toBeLessThan(300);
    const [bill] = h.collector.bills;
    return { price: bill!.totalMinor - bill!.taxMinor, tax: bill!.taxMinor };
  };
  it('off: an Israeli bill is the price alone', async () => expect(await taxOf({}, 'IL')).toMatchObject({ tax: 0 }));
  it('on: 18% on top, as before', async () => {
    const { price, tax } = await taxOf({ IL: 18 }, 'IL');
    expect(tax).toBe(Math.round(price * 0.18));
  });
  it('a second country needs its rate and its row, and neither alone', async () => {
    const table = { ...SUITE_JURISDICTIONS, rows: [...SUITE_JURISDICTIONS.rows, { ...SUITE_JURISDICTIONS.rows.find((r) => r.country === 'IL')!, country: 'ZZ', tax: { addedBy: 'us' as const, name: 'ZZ tax', percent: 7.5 } }] };
    const { price, tax } = await taxOf({ ZZ: 7.5 }, 'ZZ', table);
    expect(tax).toBe(Math.round(price * 0.075));
    expect(await taxOf({ ZZ: 7.5 }, 'ZZ')).toMatchObject({ tax: 0 });
    expect(await taxOf({}, 'ZZ', table)).toMatchObject({ tax: 0 });
  });
  it('the server doesn’t start with a tax on that the table doesn’t add, or adds at another percent', () => {
    expect(() => taxesInTable(NO_BILLING_TAXES)).not.toThrow();
    expect(() => taxesInTable(billingTaxes(['IL']))).not.toThrow();
    expect(() => taxesInTable(billingTaxes(['ZZ'], WITH_ZZ))).toThrow('ZZ');
    const at17 = { ...SUITE_JURISDICTIONS, rows: SUITE_JURISDICTIONS.rows.map((r) => (r.country === 'IL' ? { ...r, tax: { addedBy: 'us' as const, name: 'VAT', percent: 17 } } : r)) };
    expect(() => taxesInTable(billingTaxes(['IL']), at17)).toThrow('18%');
  });
  it('the engine has no rate of its own', () => expect(RULES.vat).toEqual({}));
});

describe('“Keep paying” is offered only where there is a stop to take back (MUT-2727)', () => {
  const paysFor = async (h: Awaited<ReturnType<typeof paying>>['h'], accountId: string, uid: string) =>
    ((await h.call('GET', `/engine/v1/accounts/${accountId}`, { uid })).body as { paysFor: unknown[] }).paysFor;
  it('a stopped one can be kept, one ending through a change of payer can’t', async () => {
    const { h, orgId, accountId, buy } = await paying();
    await buy('k1');
    const uid = [...h.people.keys()][0]!;
    expect(await paysFor(h, accountId, uid)).not.toMatchObject([{ canKeep: expect.anything() }]);
    await h.call('DELETE', `/engine/v1/orgs/${orgId}/payer`, { uid });
    expect(await paysFor(h, accountId, uid)).toMatchObject([{ status: 'until', canKeep: true }]);
    const other = (await h.call('POST', '/engine/v1/accounts', { uid, body: ACCOUNT })).body as { id: string };
    await h.engine.saveCard(other.id, CARD);
    expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId: other.id } })).status).toBe(200);
    expect(await paysFor(h, accountId, uid)).toMatchObject([{ status: 'until', canKeep: false }]);
  });
});

describe('what an operator gives', () => {
  const FEE = (orgId: string) => `/engine/v1/orgs/${orgId}/setup-fees/mthool`;
  it('a setup fee is on the 4th’s one payment with the plan, and never charged twice', async () => {
    const { h, buy, orgId } = await paying();
    await buy('k1');
    const given = await h.call('PUT', FEE(orgId), { operator: true, key: 'fee', body: { amountMinor: 50_000, currency: 'ILS', month: '2027-04' } });
    expect(given).toMatchObject({ status: 200, body: { line: 'mthool.setup_fee', charged: false } });
    await h.adapter.advanceTo('2027-05-05');
    const fees = h.collector.bills.flatMap((b) => b.lines.filter((l) => l.line === 'mthool.setup_fee').map((l) => [b.id, l] as const));
    expect(fees).toMatchObject([[expect.any(String), { orgId, month: '2027-04', amountMinor: 50_000, taxMinor: 9_000 }]]);
    expect(h.collector.bills.find((b) => b.id === fees[0]![0])!.lines.map((l) => l.line).sort()).toEqual(['mtb3a.solo', 'mthool.setup_fee']);
    expect((await h.call('DELETE', FEE(orgId), { operator: true })).body).toMatchObject({ error: { code: 'ALREADY_CHARGED' } });
  });
  it('one refused by the card is unpaid like any charge', async () => {
    const { h, orgId, accountId } = await paying();
    await h.call('PUT', FEE(orgId), { operator: true, body: { amountMinor: 50_000, currency: 'ILS', month: '2027-04' } });
    h.collector.declining.add(`cus_${accountId}`);
    await h.adapter.advanceTo('2027-04-05');
    expect((await h.call('GET', `/engine/v1/orgs/${orgId}/subscription`)).body).toMatchObject({ status: 'past_due', unpaid: { totalMinor: 59_000 } });
  });
  it('an app that isn’t ours has no fee', async () => {
    const { h, orgId } = await paying();
    expect(await h.call('PUT', `/engine/v1/orgs/${orgId}/setup-fees/other`, { operator: true, body: { amountMinor: 1, currency: 'ILS', month: '2027-04' } })).toMatchObject({ status: 400, body: { error: { fields: ['/path/app'] } } });
  });
  it('the month’s minimum is said on the line the card pays', async () => {
    const { h, orgId } = await paying();
    await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/mthool.employees`, { uid: [...h.people.keys()][0]!, body: {} });
    await h.adapter.advanceTo('2027-04-04');
    await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/mthool.employees/quantity/2027-03`, { body: { quantity: 1, digest: 'd' } });
    await h.engine.job();
    expect(h.collector.bills.at(-1)!.lines).toMatchObject([{ line: 'mthool.employees', quantity: 1, minimumMinor: 2400, amountMinor: 2400 }]);
  });
  it('a grant isn’t moved when its owner was charged years ago on an account of theirs', async () => {
    const { h, buy, orgId } = await paying();
    await buy('k1');
    const uid = [...h.people.keys()][0]!;
    const other = await h.adapter.seedOrg(uid);
    const facts = h.options.facts.of;
    h.options.facts.of = async (ids) => new Map([...(await facts(ids, h.options.now()))].map(([id, f]) => [id, { ...f, ...(id === other ? { given: [{ grantRef: 'g', app: 'mtb3a' as const, plan: 'solo', uid }] } : {}) }]));
    await h.call('DELETE', `/engine/v1/orgs/${orgId}/lines/mtb3a.solo`, { uid });
    h.setNow(new Date('2029-01-10T10:00:00Z'));
    expect(await h.call('POST', `/engine/v1/orgs/${other}/cover/move`, { operator: true, body: { grantRef: 'g', until: '2029-02-01' } })).toMatchObject({ status: 409, body: { error: { code: 'HAS_PAID_PLAN' } } });
  });
  it('a grant of the organization’s own, or of somebody with no Barmajiyat account, can’t be moved', async () => {
    const h = harness('2027-03-10');
    const orgId = await h.adapter.seedOrg('');
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], given: [{ grantRef: 'g', app: 'mtb3a' as const, plan: 'solo' }] }]));
    expect(await h.call('POST', `/engine/v1/orgs/${orgId}/cover/move`, { operator: true, body: { grantRef: 'g', until: '2027-04-01' } })).toMatchObject({ status: 404, body: { error: { code: 'GRANT_NOT_FOUND' } } });
    expect((await h.call('GET', `/engine/v1/orgs/${orgId}/subscription`)).body).toMatchObject({ covered: [{ app: 'mtb3a', plan: 'solo', coveredBy: 'grant' }] });
  });
});

describe('an answer the 0.7.0 engine gave', () => {
  it('is the same answer now for a business under a grant, with its plan\'s name (BAR-350): told once', async () => {
    const h = harness('2027-03-10');
    const orgId = await h.adapter.seedOrg('');
    const grants = SUITE_CATALOG.apps.flatMap((a) => a.lines).find((l) => l.line === 'mtb3a.business')!.grants;
    // As its facts told it: the grant's keys, and nothing of a plan.
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: grants.map((g) => ({ key: g.key, ...(g.limits ? { limits: g.limits } : {}) })) }]));
    const was = await h.engine.entitlements(orgId);
    expect(was).toMatchObject({ version: 1 });
    h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], given: [{ grantRef: 'g', app: 'mtb3a' as const, plan: 'business' }] }]));
    await h.engine.job();
    await h.engine.job();
    expect(await h.engine.entitlements(orgId)).toEqual({ ...was, version: 2, items: was.items.map((i) => ({ ...i, sources: i.sources.map((s) => ({ ...s, plan: 'business' })) })) });
    expect((h.store as MemoryEngineStore).events).toHaveLength(2);
  });
});

describe('who may ask', () => {
  it('takes the billing service’s key, and the operator’s for the operator’s own calls alone', async () => {
    const h = harness('2027-03-10');
    const ask = async (path: string, key?: string) => (await h.app.request(path, { headers: key ? { 'x-service-key': key } : {} })).status;
    const org = '/engine/v1/orgs/00000000-0000-4000-9000-000000000001/entitlements';
    expect(await ask(org)).toBe(401);
    expect(await ask(org, OPERATOR)).toBe(401);
    expect(await ask(org, TOKEN)).toBe(200);
    expect(await ask('/engine/v1/orgs', TOKEN)).toBe(401);
    expect(await ask('/engine/v1/orgs', OPERATOR)).toBe(200);
    const fees = '/engine/v1/orgs/00000000-0000-4000-9000-000000000001/setup-fees';
    expect([await ask(fees, TOKEN), await ask(fees, OPERATOR)]).toEqual([401, 200]);
    const plan = '/engine/v1/people/somebody/move-plan';
    expect([await ask(plan), await ask(plan, 'another'), await ask(plan, TOKEN), await ask(plan, OPERATOR)]).toEqual([401, 401, 200, 200]);
    const closed = engineRoutes({ engine: h.engine, token: TOKEN, verifier: { verify: async () => null } as never, logger: { error: () => undefined, warn: () => undefined } });
    for (const path of [fees, '/engine/v1/orgs']) expect((await closed.request(path, { headers: { 'x-service-key': TOKEN } })).status).toBe(401);
  });
  it('a card page finished for another customer changes nobody’s card', async () => {
    const { h, accountId } = await paying();
    h.collector.pages.set('cs_1', { accountId, customer: 'cus_someone_else', method: { ...CARD, last4: '0000' } });
    expect(await h.engine.cardPageDone('cs_1')).toBe(false);
    expect((await h.store.read({ accountIds: [accountId] })).accounts[accountId]!.paymentMethod?.last4).toBe('4242');
  });
});

describe('what a line is called on the invoice', () => {
  it.each([['makhzan.plus', 'Makhzan Plus'], ['mthool.employees', 'Mthool Employees'], ['mthool.setup_fee', 'Mthool Setup fee']])('%s', (line, name) => { expect(lineName(line)).toBe(name); });
});
