import { describe, expect, it } from 'vitest';
import { BillingEngine } from '../service.js';
import { CARD, harness } from './harness.js';

/** ADR-811: PAYMENTS_OPEN. Closed, the engine sells nothing and asks no card; everything else goes on. */
const BILL_TO = { legalName: 'Olive Studio', email: 'pay@olive.example.test', address: { country: 'IL' } };
const NEW_ACCOUNT = { name: 'Olive', currency: 'ILS', billTo: BILL_TO };
const NO_PRICE = { status: 409, body: { error: { code: 'NO_PRICE' } } };

/** Somebody who paid while payments were open. */
async function payer(start = '2027-03-10') {
  const h = harness(start);
  h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'mthool'] }]));
  const { uid } = await h.adapter.seedPerson();
  const orgId = await h.adapter.seedOrg(uid);
  const accountId = ((await h.call('POST', '/engine/v1/accounts', { uid, body: NEW_ACCOUNT })).body as { id: string }).id;
  await h.engine.saveCard(accountId, CARD);
  await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
  const at = `/engine/v1/orgs/${orgId}`;
  const buy = (line: string) => h.call('PUT', `${at}/lines/${line}`, { uid, body: {} });
  const close = () => { h.options.paymentsOpen = false; h.collector.bills.length = 0; };
  return { h, uid, orgId, accountId, at, buy, close };
}

describe('payments closed: nothing is sold', () => {
  it('a missing setting is closed', async () => {
    const { h, at, uid, buy } = await payer();
    const { paymentsOpen: _, ...unset } = h.options;
    const engine = new BillingEngine(unset);
    await expect(engine.write({ op: 'putLine', args: [at.split('/').at(-1), { line: 'mtb3a.solo' }], person: { uid }, key: 'k', request: {}, orgId: at.split('/').at(-1)! })).rejects.toMatchObject({ code: 'NO_PRICE' });
    expect((await buy('mtb3a.solo')).status).toBe(200);
  });

  it('every call that sells answers NO_PRICE, and no card is asked', async () => {
    const { h, uid, orgId, accountId, at, close } = await payer();
    const asked = (await h.call('PUT', `/engine/v1/orgs/${await h.adapter.seedOrg(uid)}/payer`, { uid, body: { email: 'other@example.test', name: 'Other' } })).body as { id?: string };
    close();
    const calls: [string, string, object?, boolean?][] = [
      ['POST', '/engine/v1/accounts', NEW_ACCOUNT],
      ['POST', `/engine/v1/accounts/${accountId}/payment-method/session`, { returnTo: 'https://business.example.test/' }],
      ['PUT', `${at}/payer`, { accountId }],
      ['POST', `${at}/payer/preview`, { accountId }],
      ['PUT', `${at}/payer/keep`],
      ['POST', `${at}/payer/requests/${asked.id ?? 'req_1'}/approve`, { accountId }],
      ['PUT', `${at}/lines/mtb3a.solo`, {}],
      ['PUT', `${at}/lines/mtb3a.pack_documents`, { quantity: 2 }],
      ['PUT', `${at}/lines/mthool.employees`, {}],
      ['POST', `${at}/lines/mtb3a.solo/preview`, {}],
      ['PUT', `${at}/setup-fees/mthool`, { amountMinor: 50_000, currency: 'ILS', month: '2027-04' }, true],
    ];
    for (const [method, path, body, operator] of calls) {
      const r = await h.call(method as 'POST', path, { ...(operator ? { operator } : { uid }), ...(body ? { body } : {}) });
      expect(r, `${method} ${path}`).toMatchObject(NO_PRICE);
    }
    expect(h.collector.bills).toEqual([]);
    expect((await h.engine.entitlements(orgId)).items).toEqual([]);
  });

  it('asking somebody else to pay is refused too', async () => {
    const { h, uid, at, close } = await payer();
    close();
    expect(await h.call('PUT', `${at}/payer`, { uid, body: { email: 'other@example.test' } })).toMatchObject(NO_PRICE);
  });
});

describe('whether sales are open is said, always yes or no (BAR-341)', () => {
  const said = async (h: Awaited<ReturnType<typeof payer>>['h'], uid: string, at: string, accountId: string) => {
    const read = async (path: string) => (await h.call('GET', path, { uid })).body as never;
    return [
      (await read(`${at}/subscription`) as { salesOpen?: boolean }).salesOpen,
      (await read(`/engine/v1/accounts/${accountId}`) as { salesOpen?: boolean }).salesOpen,
      (await read(`/engine/v1/people/${uid}/accounts`) as { salesOpen?: boolean }[])[0]!.salesOpen,
      (await read(`/engine/v1/people/${uid}/payer-requests`) as { salesOpen?: boolean }[])[0]!.salesOpen,
    ];
  };
  it('on the bill, the account and a request to pay, and it is what the server takes', async () => {
    const { h, uid, at, accountId, buy, close } = await payer();
    const asker = await h.adapter.seedPerson(), org = await h.adapter.seedOrg(asker.uid);
    const email = h.people.get(uid)!.email;
    expect((await h.call('PUT', `/engine/v1/orgs/${org}/payer`, { uid: asker.uid, body: { email, lines: [{ line: 'mtb3a.solo' }] } })).status).toBe(202);
    expect(await said(h, uid, at, accountId)).toEqual([true, true, true, true]);
    expect(await buy('mtb3a.solo')).toMatchObject({ status: 200, body: { salesOpen: true } });
    close();
    expect(await said(h, uid, at, accountId)).toEqual([false, false, false, false]);
    expect(await buy('mtb3a.solo')).toMatchObject(NO_PRICE);
  });
  it('a missing setting is said as closed', async () => {
    const { h, orgId } = await payer();
    const { paymentsOpen: _, ...unset } = h.options;
    expect(await new BillingEngine(unset).look({ orgIds: [orgId] }, (l) => l.subscription(orgId))).toMatchObject({ salesOpen: false });
  });
});

describe('payments closed: the jobs go on without a failure', () => {
  it('the collection job asks no card, fails nothing and logs no error; what is due waits', async () => {
    const { h, buy, close } = await payer();
    await buy('mtb3a.solo');
    close();
    await h.adapter.advanceTo('2027-04-05');
    expect(await h.engine.job()).toEqual({ finished: 0, tried: 0, busy: 0 });
    expect(h.collector.bills).toEqual([]);
    expect(h.errors).toEqual([]);
    h.options.paymentsOpen = true;
    expect((await h.engine.job()).tried).toBe(1);
    expect(h.collector.bills).toHaveLength(1);
  });

  it('the month’s close is answered for every business, and that month is never charged', async () => {
    const { h, orgId, at, buy, close } = await payer();
    expect((await buy('mthool.employees')).status).toBe(200);
    close();
    await h.adapter.advanceTo('2027-04-04');
    const count = () => h.call('PUT', `${at}/lines/mthool.employees/quantity/2027-03`, { body: { quantity: 40, digest: 'd1' } });
    expect(await count()).toMatchObject({ status: 200, body: { line: 'mthool.employees', month: '2027-03', quantity: 40, charged: false } });
    h.options.paymentsOpen = true;
    expect(await count()).toMatchObject({ status: 200, body: { charged: false } });
    await h.engine.job();
    expect(h.collector.bills.flatMap((b) => b.lines).filter((l) => l.orgId === orgId && l.line === 'mthool.employees')).toEqual([]);
    expect(h.errors).toEqual([]);
  });

  it('a card page finished after closing is answered, and keeps no card', async () => {
    const { h, accountId, uid, close } = await payer();
    await h.call('POST', `/engine/v1/accounts/${accountId}/payment-method/session`, { uid, body: { returnTo: 'https://business.example.test/' } });
    close();
    h.collector.pages.set('cs_1', { accountId, customer: `cus_${accountId}`, method: { ...CARD, last4: '1111' } });
    expect(await h.engine.cardPageDone('cs_1')).toBe(true);
    expect(await h.engine.cardPageDone('cs_other')).toBe(false);
    expect((await h.call('GET', `/engine/v1/accounts/${accountId}`, { uid })).body).toMatchObject({ paymentMethod: { last4: '4242' } });
  });
});

describe('payments closed: ending, reading and operator grants keep working', () => {
  it('a plan ends without collecting what is due', async () => {
    const { h, uid, at, buy, close } = await payer();
    await buy('mtb3a.solo');
    close();
    h.setNow(new Date('2027-04-04T12:00:00Z'));
    expect((await h.call('DELETE', `${at}/lines/mtb3a.solo`, { uid })).status).toBe(200);
    expect(h.collector.bills).toEqual([]);
  });
  it('somebody stops paying', async () => {
    const { h, uid, at, buy, close } = await payer();
    await buy('mtb3a.solo');
    close();
    expect((await h.call('DELETE', `${at}/payer`, { uid })).status).toBe(200);
  });
  it('the bill, the account, its documents and what is on are read', async () => {
    const { h, uid, accountId, at, buy, close } = await payer();
    await buy('mtb3a.solo');
    close();
    for (const path of [`${at}/subscription`, `${at}/entitlements`, `${at}/payer`, `${at}/invoices`, `${at}/charges?month=2027-03`, `/engine/v1/accounts/${accountId}`, `/engine/v1/accounts/${accountId}/invoices`, `/engine/v1/people/${uid}/accounts`])
      expect((await h.call('GET', path, { uid })).status, path).toBe(200);
  });
  it('an operator moves a grant and takes it back', async () => {
    const h = harness('2027-03-10', { paymentsOpen: false });
    const p = await h.adapter.seedPerson();
    const orgId = await h.adapter.seedOrg(p.uid);
    const grantRef = await h.adapter.grantPerson(p.uid, 'mtb3a', 'solo', [orgId]);
    const at = `/engine/v1/orgs/${orgId}/cover/move`;
    expect((await h.call('POST', at, { operator: true, body: { grantRef, until: '2027-06-30' } })).status).toBe(200);
    expect((await h.engine.entitlements(orgId)).items).not.toEqual([]);
    expect((await h.call('POST', `${at}/undo`, { operator: true, body: { grantRef } })).status).toBe(200);
  });
});
