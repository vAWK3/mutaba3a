import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/** MUT-2028 (epic MUT-2025, ADR-571): an Owed recorded VAT included or Plus VAT, and the tax invoice issued from it. */
async function profile(h: AccountantHarness, dealerType: 'COMPANY' | 'EXEMPT', owner?: Person) {
  const who = owner ?? (await person(h));
  expect((await h.app.request(`/admin/v1/users/${who.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, who, `Studio ${dealerType}`);
  const on = who.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Studio Ltd.', vatId: '123456782', dealerType, address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const client = (await read(await h.app.request('/v1/customers', json({ name: 'Rami Haddad' }, { ...on, ...idem() })))) as { id: string; version: number };
  const prefer = await h.app.request(`/v1/customers/${client.id}`, json({ documentsPreference: 'TAX_INVOICE_FIRST' }, { ...on, 'if-match': String(client.version) }, 'PATCH'));
  expect(prefer.status).toBe(200);
  return { owner: who, profileId, on, clientId: client.id };
}

type Headers = Record<string, string>;
const owed = (h: AccountantHarness, on: Headers, amount: string, customerId: string | null, extra: Record<string, unknown> = {}) =>
  h.app.request('/v1/income', json({ kind: 'owed', amount, currency: 'ILS', occurredOn: '2026-11-04', ...(customerId ? { customerId } : {}), ...extra }, { ...on, ...idem() }));
const vatDefault = async (h: AccountantHarness, p: Person, profileId: string) => ((await read(await h.app.request('/v1/me', { headers: p.on(profileId) }))).profiles as Array<{ id: string; income: { owedVatDefault?: boolean | null } }>).find((x) => x.id === profileId)!.income.owedVatDefault;
const issue = async (h: AccountantHarness, on: Headers, customerId: string, id: string) =>
  (await read(await h.app.request('/v1/documents-due/issue', json({ customerId, items: [{ kind: 'owed', id }] }, { ...on, ...idem() })))).results[0].document;

describe('Owed VAT included / Plus VAT (MUT-2028)', () => {
  it('AC1+AC3: Plus VAT stores net 1,000 + VAT 180 = 1,180, and its tax invoice totals 1,180', async () => {
    const h = accountantHarness();
    const w = await profile(h, 'COMPANY');
    expect(await vatDefault(h, w.owner, w.profileId)).toBe(false);
    const res = await owed(h, w.on, '1000.00', w.clientId, { pricesIncludeVat: false });
    expect(res.status, await res.clone().text()).toBe(201);
    const entry = await read(res);
    expect(entry).toMatchObject({ amount: '1180.00', vat: { pricesIncludeVat: false, rateBasisPoints: 1800, net: '1000.00', vat: '180.00', gross: '1180.00' } });
    expect(await read(await h.app.request(`/v1/receivables/${entry.id}`, { headers: w.on }))).toMatchObject({ net: '1000.00', vat: '180.00', gross: '1180.00', vatTreatment: 'STANDARD_RATED', pricesIncludeVat: false, outstanding: '1180.00' });
    // A choice on one Owed does not move the profile's default.
    expect(await vatDefault(h, w.owner, w.profileId)).toBe(false);
    expect(await issue(h, w.on, w.clientId, entry.id)).toMatchObject({ docType: 'TAX_INVOICE', net: '1000.00', vat: '180.00', gross: '1180.00' });
  });

  it('VAT included: ₪1,180 stores 1,000 + 180 and issues ₪1,180 with VAT ₪180', async () => {
    const h = accountantHarness();
    const w = await profile(h, 'COMPANY');
    const entry = await read(await owed(h, w.on, '1180.00', w.clientId, { pricesIncludeVat: true }));
    expect(entry).toMatchObject({ amount: '1180.00', vat: { pricesIncludeVat: true, net: '1000.00', vat: '180.00' } });
    expect(await issue(h, w.on, w.clientId, entry.id)).toMatchObject({ net: '1000.00', vat: '180.00', gross: '1180.00' });
  });

  it('no choice sent (an older client): today\'s Owed, and its invoice reads the amount VAT included', async () => {
    const h = accountantHarness();
    const w = await profile(h, 'COMPANY');
    const entry = await read(await owed(h, w.on, '1180.00', w.clientId));
    expect(entry.vat).toBeUndefined();
    expect(await read(await h.app.request(`/v1/receivables/${entry.id}`, { headers: w.on }))).toMatchObject({ vatTreatment: 'OUT_OF_SCOPE', gross: '1180.00', pricesIncludeVat: null });
    expect(await issue(h, w.on, w.clientId, entry.id)).toMatchObject({ vat: '180.00', gross: '1180.00' });
  });

  it('an exempt dealer (עוסק פטור) is never asked and never charges VAT, whatever is sent', async () => {
    const h = accountantHarness();
    const w = await profile(h, 'EXEMPT');
    expect(await vatDefault(h, w.owner, w.profileId)).toBeNull();
    const entry = await read(await owed(h, w.on, '1000.00', w.clientId, { pricesIncludeVat: false }));
    expect(entry).toMatchObject({ amount: '1000.00' });
    expect(entry.vat).toBeUndefined();
  });

  it('a personal profile: never asked, unchanged; pricesIncludeVat on Received is refused', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    expect(await vatDefault(h, owner, owner.personalId)).toBeNull();
    const on = owner.on(owner.personalId);
    const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Nadia' }, { ...on, ...idem() })))) as { id: string };
    const entry = await read(await owed(h, on, '100.00', customer.id, { pricesIncludeVat: false }));
    expect(entry).toMatchObject({ amount: '100.00' });
    expect(entry.vat).toBeUndefined();
    const received = await h.app.request('/v1/income', json({ kind: 'received', amount: '5.00', currency: 'ILS', occurredOn: '2026-11-04', pricesIncludeVat: true }, { ...on, ...idem() }));
    expect(received.status).toBe(422);
    expect((await read(received)).error.details).toMatchObject({ reason: 'VAT_MODE_ON_RECEIVED', field: 'pricesIncludeVat' });
  });

  it('an Owed\'s VAT is no output VAT; its tax invoice\'s is', async () => {
    const h = accountantHarness();
    const w = await profile(h, 'COMPANY');
    const summary = async () => (await read(await h.app.request('/v1/summaries/vat?from=2026-11-01&to=2026-11-30', { headers: w.on }))).currencies;
    const entry = await read(await owed(h, w.on, '1000.00', w.clientId, { pricesIncludeVat: false }));
    expect((await summary()).find((c: { currency: string }) => c.currency === 'ILS')?.outputVat ?? '0.00').toBe('0.00');
    await issue(h, w.on, w.clientId, entry.id);
    expect(await read(await h.app.request(`/v1/receivables/${entry.id}`, { headers: w.on }))).toMatchObject({ origin: 'ISSUED_DOCUMENT', gross: '1180.00' });
    expect((await summary()).find((c: { currency: string }) => c.currency === 'ILS')).toMatchObject({ outputVat: '180.00' });
  });

  it('the owner changes the profile\'s default; a personal profile cannot', async () => {
    const h = accountantHarness();
    const w = await profile(h, 'COMPANY');
    const patch = async (on: Headers, id: string) => {
      const me = (await read(await h.app.request('/v1/me', { headers: on }))).profiles as Array<{ id: string; version: number }>;
      const v = { profile: { version: me.find((p) => p.id === id)!.version } };
      return h.app.request(`/v1/profiles/${id}`, json({ owedPricesIncludeVat: true }, { ...on, 'if-match': String(v.profile.version) }, 'PATCH'));
    };
    const res = await patch(w.on, w.profileId);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await vatDefault(h, w.owner, w.profileId)).toBe(true);
    const owner = await person(h);
    expect((await patch(owner.on(owner.personalId), owner.personalId)).status).toBe(409);
  });
});
