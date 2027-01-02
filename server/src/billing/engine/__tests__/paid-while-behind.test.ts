import { describe, expect, it } from 'vitest';
import { SUITE_CATALOG } from '../catalog.js';
import { Ledger, unpaidPlan, type OrgState, type State } from '../ledger.js';
import { CARD, harness } from './harness.js';

/**
 * BAR-348: a business that can't pass its days (one of its lines has no price, say) is still paid for, and may be refused again,
 * before it is put right. What was paid and what wasn't must both hold once its days pass.
 */
const ACCOUNT = { name: 'Olive', currency: 'ILS', billTo: { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } } };
const at = (state: State, day: string) => new Ledger({ state, now: new Date(`${day}T12:00:00Z`), catalog: SUITE_CATALOG, newId: (p) => `${p}-${Math.random()}` });

/** April is paid for, May was refused on 4 May, and the last day it passed is 10 May. */
async function unpaidMay() {
  const h = harness('2027-03-10');
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a'] }]));
  const { uid } = await h.adapter.seedPerson(), orgId = await h.adapter.seedOrg(uid);
  const { id: accountId } = (await h.call('POST', '/engine/v1/accounts', { uid, body: ACCOUNT })).body as { id: string };
  await h.engine.saveCard(accountId, CARD);
  expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } })).status).toBe(200);
  expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/mtb3a.solo`, { uid, body: {} })).status).toBeLessThan(300);
  await h.adapter.advanceTo('2027-04-20');
  await h.adapter.setCard(accountId, 'declines');
  await h.adapter.advanceTo('2027-05-10');
  await h.engine.job();
  const state = await h.store.read({ orgIds: [orgId] }), org: OrgState = state.orgs[orgId]!;
  const may = Object.values(state.charges).find((c) => c.month === '2027-05')!.invoiceId!;
  expect(org.pastDue).toEqual({ since: '2027-05-04', readOnlyFrom: '2027-05-18' });
  return { state, org, orgId, may };
}
/** Another bill of this business. */
function another(state: State, of: string): string {
  const charge = Object.values(state.charges).find((c) => c.invoiceId === of)!;
  const { paymentId: _p, tryOn: _t, stripeInvoiceId: _s, ...doc } = structuredClone(state.invoices[of]!);
  state.invoices.again = { ...doc, id: 'again', status: 'due' };
  state.charges[`${charge.orgId}|mtb3a.pack_receipts|2027-05`] = { ...structuredClone(charge), line: 'mtb3a.pack_receipts', invoiceId: 'again', status: 'due' };
  return 'again';
}

describe('paid while its days wait', () => {
  it('and refused again meanwhile: on again from the day it paid, with the days to pay counted from the second refusal', async () => {
    const { state, org, orgId, may } = await unpaidMay();
    at(state, '2027-05-20').collected(may, true);
    expect(org.pastDue).toMatchObject({ paidOn: '2027-05-20' });
    // Its bill and its apps both say it is on, and that nothing is left to pay (BAR-354).
    const seen = () => { const l = at(structuredClone(state), '2027-05-22'), { status, readOnlyFrom, unpaid } = l.subscription(orgId); return { status, readOnlyFrom, unpaid: unpaid?.since, states: l.entitlements(orgId).states ?? [], on: l.entitlements(orgId).items.length > 0 }; };
    expect(seen()).toEqual({ status: 'active', readOnlyFrom: undefined, unpaid: undefined, states: [], on: true });
    at(state, '2027-05-22').collected(another(state, may), false);
    expect(seen()).toEqual({ status: 'past_due', readOnlyFrom: '2027-06-05', unpaid: '2027-05-22', states: [], on: true });
    at(state, '2027-05-22').catchUp([orgId]);
    expect(org.pastDue).toEqual({ since: '2027-05-22', readOnlyFrom: '2027-06-05' });
  });
  it('and a second bill paid meanwhile: on again from the first day, and nothing is left unpaid', async () => {
    const { state, org, orgId, may } = await unpaidMay();
    const second = another(state, may);
    at(state, '2027-05-20').collected(may, true);
    org.pastDue = { since: '2027-05-04', readOnlyFrom: '2027-05-18', paidOn: '2027-05-20', next: { since: '2027-05-21', readOnlyFrom: '2027-06-04' } };
    at(state, '2027-05-23').collected(second, true);
    expect(org.pastDue).toEqual({ since: '2027-05-04', readOnlyFrom: '2027-05-18', paidOn: '2027-05-20' });
    at(state, '2027-05-23').catchUp([orgId]);
    expect(org.pastDue).toBeUndefined();
  });
  it.each([['2027-06-10', true], ['2027-06-30', true], ['2027-07-01', false], [undefined, false]])('a month it was off in until %s is counted: %s', async (paidOn, charged) => {
    const { state, org, orgId } = await unpaidMay();
    org.lines.push({ line: 'mthool.employees', kind: 'per_unit', interval: 'month', since: '2027-03-10' });
    org.pastDue = { since: '2027-05-04', readOnlyFrom: '2027-05-18', ...(paidOn ? { paidOn } : {}) };
    expect(at(state, '2027-07-04').setQuantity(orgId, 'mthool.employees', '2027-06', { quantity: 40, digest: 'd' }).charged).toBe(charged);
  });
  it('read-only a second time before its days could pass, and paid: the month it was closed all through is free, the one it was open in isn\'t (BAR-372)', async () => {
    const { state, org, orgId, may } = await unpaidMay();
    org.lines.push({ line: 'mthool.employees', kind: 'per_unit', interval: 'month', since: '2027-03-10' });
    at(state, '2027-05-20').collected(may, true);
    const second = another(state, may);
    at(state, '2027-05-22').collected(second, false);
    expect(org.pastDue!.next).toMatchObject({ readOnlyFrom: '2027-06-05' });
    at(state, '2027-08-02').collected(second, true);
    const charged = (month: string) => at(state, '2027-08-04').setQuantity(orgId, 'mthool.employees', month, { quantity: 40, digest: month }).charged;
    expect([charged('2027-06'), charged('2027-07')]).toEqual([true, false]);
  });
});

describe('two unpaid bills, each with its own days (BAR-369)', () => {
  const days = (state: State, orgId: string, day: string) => { const { status, readOnlyFrom, unpaid } = at(structuredClone(state), day).subscription(orgId); return [status, readOnlyFrom, unpaid?.since]; };

  it('the first is paid while the business can\'t pass its days: on from then, and the second keeps its own day', async () => {
    const { state, org, orgId, may } = await unpaidMay();
    at(state, '2027-05-16').collected(another(state, may), false);
    expect(days(state, orgId, '2027-05-17')).toEqual(['past_due', '2027-05-18', '2027-05-04']);
    at(state, '2027-05-20').collected(may, true);
    expect(org.pastDue).toEqual({ since: '2027-05-04', readOnlyFrom: '2027-05-18', paidOn: '2027-05-20', next: { since: '2027-05-16', readOnlyFrom: '2027-05-30' } });
    expect(days(state, orgId, '2027-05-20')).toEqual(['past_due', '2027-05-30', '2027-05-16']);
    at(state, '2027-05-22').catchUp([orgId]);
    expect(org.pastDue).toEqual({ since: '2027-05-16', readOnlyFrom: '2027-05-30' });
    expect(Object.keys(org.bills!)).toEqual(['again']);
  });
  it('both are past their days: paying one doesn\'t turn anything on', async () => {
    const { state, org, orgId, may } = await unpaidMay();
    at(state, '2027-05-16').collected(another(state, may), false);
    at(state, '2027-05-31').collected(may, true);
    expect(org.pastDue).toEqual({ since: '2027-05-16', readOnlyFrom: '2027-05-18' });
    expect(at(structuredClone(state), '2027-05-31').entitlements(orgId).states).toMatchObject([{ state: 'unpaid', since: '2027-05-18' }]);
  });
  it('a refusal again doesn\'t move its day, and neither does the other bill being paid', async () => {
    const { state, org, may } = await unpaidMay();
    const second = another(state, may);
    at(state, '2027-05-16').collected(second, false);
    at(state, '2027-05-17').collected(second, false);
    at(state, '2027-05-17').collected(may, true);
    expect(org.pastDue).toEqual({ since: '2027-05-16', readOnlyFrom: '2027-05-30' });
  });
  it('unpaid from before bills had their own days: they keep the day the business had', async () => {
    const { state, org, may } = await unpaidMay();
    const second = another(state, may);
    state.invoices[second]!.status = 'open';
    Object.values(state.charges).find((c) => c.invoiceId === second)!.status = 'open';
    delete org.bills;
    at(state, '2027-05-16').collected(second, false);
    at(state, '2027-05-17').collected(may, true);
    expect(org.pastDue).toEqual({ since: '2027-05-04', readOnlyFrom: '2027-05-18' });
  });
  it('the reviewers\' business owes nothing for either and is never off (MUT-2860)', async () => {
    const { state, org, orgId, may } = await unpaidMay();
    at(state, '2027-05-16').collected(another(state, may), false);
    const l = new Ledger({ state, now: new Date('2027-06-20T12:00:00Z'), catalog: SUITE_CATALOG, newId: (p) => `${p}-${Math.random()}`, exempt: (id) => id === orgId });
    expect([org.pastDue, org.bills, l.subscription(orgId).status]).toEqual([undefined, undefined, 'active']);
  });
  it('another card pays the first before a whole month was paid for: off still, and nothing is charged, until it answered for the second', async () => {
    const { state, org, orgId, may } = await unpaidMay();
    const second = another(state, may);
    at(state, '2027-05-20').catchUp([orgId]);
    at(state, '2027-05-20').collected(second, false);
    for (const b of Object.values(org.bills!)) b.first = true;
    const account = state.invoices[may]!.accountId, charges = Object.keys(state.charges).length;
    at(state, '2027-05-20').cardSaved(account, CARD);
    at(state, '2027-05-20').collected(may, true);
    expect([state.orgs[orgId]!.pastDue!.readOnlyFrom, Object.keys(state.charges).length]).toEqual(['2027-05-18', charges]);
    // Closed by the operator, so the card never answered: on again, and the second keeps its own day.
    const closed = structuredClone(state);
    at(closed, '2027-05-20').closed(second);
    expect(closed.orgs[orgId]!.pastDue).toEqual({ since: '2027-05-20', readOnlyFrom: '2027-06-03' });
    // Refused: off still, as of the day it went off.
    at(state, '2027-05-20').collected(second, false);
    expect(state.orgs[orgId]!.pastDue).toEqual({ since: '2027-05-20', readOnlyFrom: '2027-05-18' });
  });
});

describe('a refused pack beside a plan paid by the year (BAR-371)', () => {
  /** The plan is paid for the year, the pack was refused on 4 February and stopped on the 6th. The last day passed is 10 February. */
  async function stopped() {
    const h = harness('2027-01-10');
    const { uid } = await h.adapter.seedPerson(), orgId = await h.adapter.seedOrg(uid);
    const { id: accountId } = (await h.call('POST', '/engine/v1/accounts', { uid, body: ACCOUNT })).body as { id: string };
    await h.engine.saveCard(accountId, CARD);
    await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
    for (const [line, interval] of [['mtb3a.solo', 'year'], ['mtb3a.pack_receipts', 'month']]) expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: { interval } })).status).toBeLessThan(300);
    await h.adapter.setCard(accountId, 'declines');
    await h.adapter.advanceTo('2027-02-10');
    await h.engine.job();
    const state = await h.store.read({ orgIds: [orgId] }), org = state.orgs[orgId]!;
    const [id, bill] = Object.entries(org.bills!)[0]!;
    expect([org.pastDue, bill.alone, bill.keeps, bill.readOnlyFrom]).toEqual([undefined, ['mtb3a.pack_receipts'], undefined, '2027-02-06']);
    const packs = (day: string) => at(structuredClone(state), day).entitlements(orgId).items.some((i) => i.sources.some((x) => 'line' in x && x.line === 'mtb3a.pack_receipts'));
    return { state, orgId, id, packs, months: () => Object.values(state.charges).filter((c) => c.line === 'mtb3a.pack_receipts').map((c) => c.month).sort() };
  }
  it('paid while the business can\'t pass its days: on from that day, and the months before it aren\'t charged', async () => {
    const { state, orgId, id, packs, months } = await stopped();
    expect(packs('2027-04-20')).toBe(false);
    at(state, '2027-04-20').collected(id, true);
    expect(packs('2027-04-20')).toBe(true);
    at(state, '2027-04-21').catchUp([orgId]);
    expect([months(), state.orgs[orgId]!.linesOn, state.orgs[orgId]!.bills]).toEqual([['2027-01', '2027-02', '2027-04'], undefined, undefined]);
  });
  it('the payment is closed by the operator: the pack is still unpaid, and nothing is read-only', async () => {
    const { state, orgId, id, packs } = await stopped();
    at(state, '2027-02-12').closed(id);
    expect([packs('2027-02-12'), state.orgs[orgId]!.pastDue, at(structuredClone(state), '2027-02-12').entitlements(orgId).states]).toEqual([false, undefined, undefined]);
  });
});

describe('another app is unpaid beside a plan paid by the year (BAR-371)', () => {
  /** MTB3A by the year, Makhzan by the month and refused on 4 February. The last day passed is `day`. */
  async function unpaidMakhzan(day: string, pack = false) {
    const h = harness('2027-01-01');
    const { uid } = await h.adapter.seedPerson(), orgId = await h.adapter.seedOrg(uid);
    const { id: accountId } = (await h.call('POST', '/engine/v1/accounts', { uid, body: ACCOUNT })).body as { id: string };
    await h.engine.saveCard(accountId, CARD);
    await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
    for (const [line, interval] of [['mtb3a.solo', 'year'], ...(pack ? [['mtb3a.pack_receipts', 'month']] : []), ['makhzan.basic', 'month']]) expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: { interval } })).status).toBeLessThan(300);
    await h.adapter.setCard(accountId, 'declines');
    await h.adapter.advanceTo(day);
    await h.engine.job();
    const state = await h.store.read({ orgIds: [orgId] }), id = Object.keys(state.orgs[orgId]!.bills!)[0]!;
    const apps = (on: string) => at(structuredClone(state), on).entitlements(orgId).states?.map((x) => [x.app, x.since]) ?? [];
    const charged = (line: string) => Object.values(state.charges).filter((c) => c.line === line).map((c) => c.month).sort();
    return { state, org: () => state.orgs[orgId]!, orgId, id, apps, charged };
  }
  it('paid while its days wait, over the yearly renewal: the plan renews on its own day, and the other app is on and charged from the day it was paid', async () => {
    const { state, org, orgId, id, apps, charged } = await unpaidMakhzan('2027-12-20');
    expect([org().pastDue, apps('2027-12-20')]).toEqual([{ since: '2027-02-04', readOnlyFrom: '2027-02-18', kept: { mtb3a: null } }, [['makhzan', '2027-02-18']]]);
    at(state, '2028-01-10').collected(id, true);
    expect(apps('2028-01-10')).toEqual([]);
    at(state, '2028-01-11').catchUp([orgId]);
    expect([charged('mtb3a.solo'), charged('makhzan.basic'), org().pastDue, org().linesOn]).toEqual([['2027-01', '2028-01'], ['2027-01', '2027-02', '2028-01'], undefined, undefined]);
    expect(Object.values(state.charges).find((c) => c.line === 'mtb3a.solo' && c.month === '2028-01')).toMatchObject({ amountMinor: Object.values(state.charges).find((c) => c.line === 'mtb3a.solo' && c.month === '2027-01')!.amountMinor });
  });
  it('a pack on the same bill waits with it, and both are charged once from the day it was paid', async () => {
    const { state, org, orgId, id, charged } = await unpaidMakhzan('2027-03-10', true);
    expect(org().bills![id]).toMatchObject({ alone: ['mtb3a.pack_receipts'], keeps: ['mtb3a'] });
    at(state, '2027-04-20').collected(id, true);
    at(state, '2027-04-21').catchUp([orgId]);
    for (const line of ['mtb3a.pack_receipts', 'makhzan.basic']) expect(charged(line), line).toEqual(['2027-01', '2027-02', '2027-04']);
  });
  it('two bills paid on different days while its days wait: each line is on and charged from its own', async () => {
    const { state, org, orgId, id, charged } = await unpaidMakhzan('2027-03-10', true);
    // The pack is on a bill of its own.
    const { paymentId: _p, tryOn: _t, stripeInvoiceId: _s, ...doc } = structuredClone(state.invoices[id]!);
    state.invoices.packs = { ...doc, id: 'packs' };
    Object.values(state.charges).find((c) => c.line === 'mtb3a.pack_receipts' && c.month === '2027-02')!.invoiceId = 'packs';
    const { alone, ...rest } = org().bills![id]!, { keeps: _k, ...days } = rest;
    org().bills = { [id]: rest, packs: { ...days, alone: alone! } };
    at(state, '2027-04-20').collected('packs', true);
    at(state, '2027-06-05').collected(id, true);
    expect(org().linesOn).toEqual({ 'mtb3a.pack_receipts': '2027-04-20', 'makhzan.basic': '2027-06-05' });
    at(state, '2027-06-06').catchUp([orgId]);
    expect([charged('mtb3a.pack_receipts'), charged('makhzan.basic'), org().linesOn]).toEqual([['2027-01', '2027-02', '2027-04', '2027-05', '2027-06'], ['2027-01', '2027-02', '2027-06'], undefined]);
  });
  it('the plan ends while the other app is unpaid: the app is over, not read-only', async () => {
    const { state, org, orgId, apps } = await unpaidMakhzan('2027-12-20');
    org().lines.find((l) => l.line === 'mtb3a.solo')!.endsAt = '2027-12-31';
    at(state, '2028-01-10').catchUp([orgId]);
    expect(at(structuredClone(state), '2028-01-10').entitlements(orgId).states).toMatchObject([{ app: 'makhzan', state: 'unpaid' }, { app: 'mtb3a', state: 'ended' }]);
    expect([unpaidPlan(org(), 'mtb3a', '2028-01-10'), unpaidPlan(org(), 'makhzan', '2028-01-10'), apps('2028-01-10')]).toEqual([null, 'basic', [['makhzan', '2027-02-18'], ['mtb3a', '2028-01-01']]]);
  });
  it('unpaid from before: everything is off, whatever is paid by the year, until that bill is paid', async () => {
    const { state, org, orgId } = await unpaidMakhzan('2027-03-10');
    delete org().bills;
    org().pastDue = { since: '2027-02-04', readOnlyFrom: '2027-02-18' };
    at(state, '2027-03-11').catchUp([orgId]);
    expect(at(structuredClone(state), '2027-03-11').entitlements(orgId).states).toMatchObject([{ app: 'makhzan' }, { app: 'mtb3a', state: 'unpaid', since: '2027-02-18' }]);
  });
  it('the reviewers\' business owes nothing and nothing of it is off (MUT-2860)', async () => {
    const { state, orgId } = await unpaidMakhzan('2027-03-10', true);
    const l = new Ledger({ state, now: new Date('2027-06-20T12:00:00Z'), catalog: SUITE_CATALOG, newId: (p) => `${p}-${Math.random()}`, exempt: (id) => id === orgId });
    expect([l.subscription(orgId).status, l.entitlements(orgId).states, l.subscription(orgId).lines.some((x) => 'offFrom' in x)]).toEqual(['active', undefined, false]);
  });
});
