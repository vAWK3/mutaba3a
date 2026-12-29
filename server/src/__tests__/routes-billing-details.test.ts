import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { apiKeyOn, coOwnerOf, memberAs } from './helpers/payroll.js';

/** MUT-2418 (ADR-785): a business's billing details through the owner's door. */
const UK = { legalName: 'Olive Ltd', line1: '1 High St', city: 'Leeds', postalCode: 'LS1 1AA', country: 'GB', taxNumber: 'GB 12' };
const path = (id: string) => `/v1/profiles/${id}/billing-details`;
const get = (h: AccountantHarness, p: Person, id: string) => h.app.request(path(id), { headers: p.auth });
const put = (h: AccountantHarness, p: Person, id: string, body: unknown, version?: number) => h.app.request(path(id), json(body, { ...p.auth, ...(version === undefined ? {} : { 'if-match': String(version) }) }, 'PUT'));

/** Core issuing is on unless a test says otherwise: off, only a country with rules of its own is accepted. */
async function setup(invoicingJurisdictions: readonly string[] = ['IL', 'CORE']) {
  const h = accountantHarness({ invoicingJurisdictions });
  const owner = await person(h);
  return { h, owner, id: await businessOf(h, owner) };
}

describe('billing details', () => {
  it('owners and co-owners only; a personal profile has none', async () => {
    const { h, owner, id } = await setup();
    expect((await put(h, await coOwnerOf(h as never, id), id, UK)).status).toBe(200);
    const bookkeeper = await memberAs(h as never, id, 'BOOKKEEPER');
    expect([(await get(h, bookkeeper, id)).status, (await put(h, bookkeeper, id, UK, 1)).status]).toEqual([403, 403]);
    const accountant = await shared(h, owner, id);
    expect([(await get(h, accountant, id)).status, (await put(h, accountant, id, UK, 1)).status]).toEqual([404, 404]);
    expect((await get(h, await person(h), id)).status).toBe(404);
    expect([(await get(h, owner, owner.personalId)).status, (await put(h, owner, owner.personalId, UK)).status]).toEqual([404, 404]);
    expect([401, 403]).toContain((await h.app.request(path(id), { headers: await apiKeyOn(h as never) })).status);
  });

  it('starts with no country, confirms on save, and refuses an old version', async () => {
    const { h, owner, id } = await setup();
    expect(await read(await get(h, owner, id))).toEqual({ legalName: null, line1: null, city: null, postalCode: null, country: null, taxNumber: null, confirmedAt: null, countryLocked: false, version: 0 });
    expect(await read(await put(h, owner, id, UK))).toMatchObject({ ...UK, confirmedAt: expect.any(String), countryLocked: false, version: 1 });
    const stale = await put(h, owner, id, UK);
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 1 });
    expect(await read(await put(h, owner, id, { ...UK, country: 'EE' }, 1))).toMatchObject({ country: 'EE', version: 2 });
  });

  it('always asks for a real country and an address', async () => {
    const { h, owner, id } = await setup();
    const bad = await put(h, owner, id, { ...UK, country: 'UK' });
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details).toMatchObject({ reason: 'COUNTRY_INVALID', field: 'country' });
    for (const missing of ['legalName', 'line1', 'city', 'country']) expect((await put(h, owner, id, { ...UK, [missing]: undefined })).status).toBeGreaterThanOrEqual(400);
    expect((await read(await get(h, owner, id))).version).toBe(0);
  });

  it('refuses a country with no rules of its own while core issuing is off, and writes nothing', async () => {
    const { h, owner, id } = await setup(['IL']);
    const refused = await put(h, owner, id, UK);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'JURISDICTION_NOT_LIVE', field: 'country', country: 'GB' });
    expect(await h.store.billingDetails.get(id)).toBeNull();
    expect((await put(h, owner, id, { ...UK, country: 'IL' })).status).toBe(200);
    expect((await put(h, owner, id, UK, 1)).status).toBe(422);
    expect(await h.store.billingDetails.get(id)).toMatchObject({ country: 'IL', version: 1 });
  });

  it('leaves the issuer’s own country alone', async () => {
    const { h, owner, id } = await setup();
    await put(h, owner, id, UK);
    expect(await h.store.issuing.getIssuer(id)).toBeNull();
    expect((await h.store.organizations.getById(id))!.addressCountry ?? null).toBeNull();
  });
});
