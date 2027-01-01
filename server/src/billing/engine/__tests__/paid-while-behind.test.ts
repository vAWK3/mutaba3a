import { describe, expect, it } from 'vitest';
import { SUITE_CATALOG } from '../catalog.js';
import { Ledger, type OrgState, type State } from '../ledger.js';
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
});
