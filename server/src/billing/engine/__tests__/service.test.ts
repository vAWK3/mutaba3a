import { describe, expect, it } from 'vitest';
import { StripeGatewayError } from '../../stripe/errors.js';
import { BillHeld } from '../collector.js';
import { CARD, harness, OPERATOR, TOKEN } from './harness.js';

const ACCOUNT = { name: 'Olive', currency: 'ILS', billTo: { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } } };

async function paying() {
  const h = harness('2027-03-10');
  // The trial is behind them, so a plan is paid for at once.
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a'] }]));
  const p = await h.adapter.seedPerson();
  const orgId = await h.adapter.seedOrg(p.uid);
  const account = await h.call('POST', '/engine/v1/accounts', { uid: p.uid, body: ACCOUNT });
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
  it('a refused card is an answer, and buys nothing', async () => {
    const { h, buy, accountId, orgId } = await paying();
    h.collector.declining.add(`cus_${accountId}`);
    expect(await buy('k1')).toMatchObject({ status: 409, body: { error: { code: 'PAYMENT_FAILED' } } });
    expect((await h.engine.entitlements(orgId)).items).toEqual([]);
  });
});

describe('who may ask', () => {
  it('takes the billing service’s key alone, and the operator’s for the list alone', async () => {
    const h = harness('2027-03-10');
    const ask = async (path: string, key?: string) => (await h.app.request(path, { headers: key ? { 'x-service-key': key } : {} })).status;
    const org = '/engine/v1/orgs/00000000-0000-4000-9000-000000000001/entitlements';
    expect(await ask(org)).toBe(401);
    expect(await ask(org, OPERATOR)).toBe(401);
    expect(await ask(org, TOKEN)).toBe(200);
    expect(await ask('/engine/v1/orgs', TOKEN)).toBe(401);
    expect(await ask('/engine/v1/orgs', OPERATOR)).toBe(200);
  });
  it('a card page finished for another customer changes nobody’s card', async () => {
    const { h, accountId } = await paying();
    h.collector.pages.set('cs_1', { accountId, customer: 'cus_someone_else', method: { ...CARD, last4: '0000' } });
    expect(await h.engine.cardPageDone('cs_1')).toBe(false);
    expect((await h.store.read({ accountIds: [accountId] })).accounts[accountId]!.paymentMethod?.last4).toBe('4242');
  });
});
