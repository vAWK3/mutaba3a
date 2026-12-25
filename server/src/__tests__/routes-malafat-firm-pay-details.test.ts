import { describe, expect, it } from 'vitest';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { idem } from './helpers/accountants.js';
import { json, read } from './helpers/oauth-agent.js';
import type { MalafatRole } from '../repositories/ports.js';

/**
 * MUT-2605: the phone's `editsTransferDetails` states the same rule. A firm Malafat syncs keeps its clients in Malafat,
 * but what customers pay to, and which ways one of them is shown, are MTB3A's: its partners write them.
 */

const PRINTED = { kind: 'BANK', tail: '4417', bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Sader', onDocuments: true };

async function firm() {
  const h = await delegatedHarness({ app: { businessDetails: true, howToPay: true } });
  const office = await malafatFirm(h);
  const as = async (role: MalafatRole) => ({ ...(await lawyer(h, office, role)).cookie, 'x-mutaba3a-profile': office.organizationId });
  const partner = await as('PARTNER');
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme' }, { authorization: `Bearer ${office.orgKey}`, ...idem() })));
  const version = async () => String((await h.store.organizations.getById(office.organizationId))!.version);
  return { h, office, as, partner, customerId: customer.id as string, version };
}
type Firm = Awaited<ReturnType<typeof firm>>;

/** The four writes, as one person; the statuses in order. */
async function writes(f: Firm, headers: Record<string, string>, methodId: string, accountId: string) {
  const request = (path: string, body: unknown, extra: Record<string, string>, method: string) => f.h.app.request(path, json(body as Record<string, unknown>, { ...headers, ...extra }, method));
  const account = await f.h.store.paymentAccounts.getById(f.office.organizationId, accountId);
  return [
    (await request(`/v1/payment-accounts/${accountId}`, { holderName: 'Sader Law' }, { 'if-match': String(account!.version) }, 'PATCH')).status,
    (await request(`/v1/profiles/${f.office.organizationId}`, { customersPayByTransfer: true }, { 'if-match': await f.version() }, 'PATCH')).status,
    (await request('/v1/pay-methods', { methods: [{ kind: 'CASH', onByDefault: true }] }, { 'if-match': '2' }, 'PUT')).status,
    (await request(`/v1/customers/${f.customerId}/pay-methods`, { payMethodIds: [methodId] }, {}, 'PUT')).status,
    (await f.h.app.request(`/v1/customers/${f.customerId}/pay-methods`, { method: 'DELETE', headers })).status,
  ];
}

async function setUp(f: Firm) {
  const created = await f.h.app.request('/v1/payment-accounts', json(PRINTED, { ...f.partner, ...idem() }));
  expect(created.status, await created.clone().text()).toBe(201);
  const ways = await f.h.app.request('/v1/pay-methods', json({ methods: [{ kind: 'CASH', onByDefault: true }] }, { ...f.partner, 'if-match': '1' }, 'PUT'));
  expect(ways.status, await ways.clone().text()).toBe(200);
  return { accountId: (await read(created)).id as string, methodId: (await read(ways)).methods[0].id as string };
}

describe('owners and co-owners write what customers pay to (ADR-488 Q8), a Malafat firm’s partners included', () => {
  it('a Partner writes the printed account, the answer, the business’s ways and a client’s ways', async () => {
    const f = await firm();
    const { accountId, methodId } = await setUp(f);
    const me = await read(await f.h.app.request('/v1/me', { headers: f.partner }));
    const profile = me.profiles.find((p: { id: string }) => p.id === f.office.organizationId);
    // The phone's three inputs, on a firm whose clients Malafat writes.
    expect(profile).toMatchObject({ owned: true, type: 'BUSINESS', role: 'OWNER', managedInMalafat: true, access: { customers: 'read' } });
    expect(await writes(f, f.partner, methodId, accountId)).toEqual([200, 200, 200, 200, 204]);
  });

  it.each(['BOOKKEEPER', 'ASSOCIATE'] as const)('a %s writes none of them', async (role) => {
    const f = await firm();
    const { accountId, methodId } = await setUp(f);
    expect(await writes(f, await f.as(role), methodId, accountId)).toEqual([403, 403, 403, 403, 403]);
  });

  it('a client’s name stays Malafat’s: the Partner still cannot change it', async () => {
    const f = await firm();
    const res = await f.h.app.request(`/v1/customers/${f.customerId}`, json({ name: 'Renamed' }, { ...f.partner, 'if-match': '1' }, 'PATCH'));
    expect(res.status).toBe(403);
  });
});
