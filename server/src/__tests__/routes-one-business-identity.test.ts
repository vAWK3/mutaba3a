import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { ADMIN, JOB, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-1962 (MUT-1949, ADR-554): one business identity, behind ONE_BUSINESS_IDENTITY (with CLIENT_IDENTITY).
 *   - Business details own the legal name, type and printed number; the profile owns its address;
 *   - the issuer details hold a copy every owner write keeps equal, in the same transaction;
 *   - PUT /v1/issuer (old phone builds) writes through to the owners; a body without the identity takes it from them;
 *   - the setup read carries `identity`; a change to what prints needs the second step once invoicing is set up;
 *   - the drift job counts profiles whose copy differs.
 * Off, none of it.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const ID = '123456782';
const VAT_FILE = '300000007';
const COMPANY_NO = '515251312';
const ISSUER = { legalName: 'Samer Haddad', vatId: ID, dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' };

type H = AccountantHarness;
const harness = (options: { on?: boolean; gate?: boolean } = {}) => accountantHarness({ clientIdentity: { vault: VAULT }, ...(options.on !== false ? { oneBusinessIdentity: true } : {}), ...(options.gate ? { twoFactorIssuingGate: true } : {}) });

async function business(h: H) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  return { owner, profileId, on: owner.on(profileId) };
}

const identityOf = async (h: H, owner: Person, profileId: string) => read(await h.app.request(`/v1/profiles/${profileId}/tax-identity`, { headers: owner.auth }));
async function putIdentity(h: H, owner: Person, profileId: string, body: Record<string, unknown>) {
  const current = await identityOf(h, owner, profileId);
  return h.app.request(`/v1/profiles/${profileId}/tax-identity`, json(body, { ...owner.auth, ...(current.version ? { 'if-match': String(current.version) } : {}) }, 'PUT'));
}
async function patchAddress(h: H, owner: Person, profileId: string, address: Record<string, unknown>) {
  const version = (await h.store.organizations.getById(profileId))!.version;
  return h.app.request(`/v1/profiles/${profileId}`, json({ address }, { ...owner.auth, 'if-match': String(version) }, 'PATCH'));
}
const issuerOf = (h: H, profileId: string) => h.store.issuing.getIssuer(profileId);
const putIssuer = async (h: H, on: Record<string, string>, body: Record<string, unknown>) => {
  const res = await h.app.request('/v1/issuer', { headers: on });
  const version = res.status === 200 ? String((await read(res)).version) : null;
  return h.app.request('/v1/issuer', json(body, { ...on, ...(version ? { 'if-match': version } : {}) }, 'PUT'));
};
const details = async (res: Response) => (await read(res)).error.details as Record<string, unknown>;
const drift = async (h: H) => h.app.request('/jobs/v1/business-identity/drift', { method: 'POST', headers: JOB });

describe('the flag', () => {
  it('names one_business_identity in /v1/me only when on, and only with CLIENT_IDENTITY', async () => {
    for (const [deps, expected] of [[{ clientIdentity: { vault: VAULT }, oneBusinessIdentity: true }, true], [{ clientIdentity: { vault: VAULT } }, false], [{ oneBusinessIdentity: true }, false]] as const) {
      const h = accountantHarness(deps);
      const p = await person(h);
      expect((await read(await h.app.request('/v1/me', { headers: p.auth }))).user.features.includes('one_business_identity')).toBe(expected);
    }
  });
});

describe('PUT /v1/issuer writes through to the owners (old phone builds)', () => {
  it('a full body fills Business details and the profile address, and the details print the same', async () => {
    const h = harness();
    const w = await business(h);
    const res = await putIssuer(h, w.on, ISSUER);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await identityOf(h, w.owner, w.profileId)).toMatchObject({ legalName: 'Samer Haddad', businessType: 'LICENSED', idNumber: { last4: '6782' } });
    expect(await h.store.organizations.getById(w.profileId)).toMatchObject({ addressLine1: 'Main St 1', city: 'Nazareth', addressCountry: 'IL' });
    expect(await issuerOf(h, w.profileId)).toMatchObject({ legalName: 'Samer Haddad', vatId: ID, dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' });
  });

  it('a body without the identity takes it from the owners; without a printable number yet, 409 TAX_IDENTITY', async () => {
    const h = harness();
    const w = await business(h);
    const contacts = { phone: '0501234567' };
    const refused = await putIssuer(h, w.on, contacts);
    expect(refused.status).toBe(409);
    expect(await details(refused)).toMatchObject({ reason: 'ISSUING_SETUP_INCOMPLETE', missing: ['TAX_IDENTITY'], taxIdentityFields: ['businessType', 'legalName'] });
    expect((await putIdentity(h, w.owner, w.profileId, { businessType: 'COMPANY', legalName: 'Haddad Ltd', companyNumber: COMPANY_NO })).status).toBe(200);
    expect((await patchAddress(h, w.owner, w.profileId, { line1: 'Main St 1', city: 'Nazareth', country: 'IL' })).status).toBe(200);
    const saved = await putIssuer(h, w.on, contacts);
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect(await read(saved)).toMatchObject({ legalName: 'Haddad Ltd', vatId: COMPANY_NO, dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth' });
  });

  it('a different number goes where the type keeps it; a refusal names the issuer field', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    expect((await putIssuer(h, w.on, { ...ISSUER, vatId: VAT_FILE })).status).toBe(200);
    expect(await identityOf(h, w.owner, w.profileId)).toMatchObject({ vatFileNumber: VAT_FILE, idNumber: { last4: '6782' } });
    expect((await issuerOf(h, w.profileId))!.vatId).toBe(VAT_FILE);
    const refused = await putIssuer(h, w.on, { ...ISSUER, vatId: COMPANY_NO });
    expect(refused.status).toBe(422);
    expect(await details(refused)).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE', field: 'vatId' });
  });

  it('a stale If-Match is 409 before anything is written', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    const res = await h.app.request('/v1/issuer', json({ ...ISSUER, legalName: 'Other' }, { ...w.on, 'if-match': '99' }, 'PUT'));
    expect(res.status).toBe(409);
    expect((await identityOf(h, w.owner, w.profileId)).legalName).toBe('Samer Haddad');
  });

  it('off: today’s behaviour (the identity fields are required, the number is not written through)', async () => {
    const h = harness({ on: false });
    const w = await business(h);
    expect(await details(await putIssuer(h, w.on, { phone: '0501234567' }))).toMatchObject({ field: 'vatId' });
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    expect(await identityOf(h, w.owner, w.profileId)).toMatchObject({ legalName: 'Samer Haddad', businessType: 'LICENSED' });
    expect((await identityOf(h, w.owner, w.profileId)).idNumber).toBeNull();
    expect((await h.store.organizations.getById(w.profileId))!.addressLine1).toBeNull();
  });
});

describe('every owner write keeps the copy equal', () => {
  it('Business details: a new number, name or type reaches the details printed on documents', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    expect((await putIdentity(h, w.owner, w.profileId, { vatFileNumber: VAT_FILE })).status).toBe(200);
    expect((await issuerOf(h, w.profileId))!.vatId).toBe(VAT_FILE);
    expect((await putIdentity(h, w.owner, w.profileId, { businessType: 'COMPANY', idNumber: null, vatFileNumber: null, companyNumber: COMPANY_NO, legalName: 'Haddad Ltd' })).status).toBe(200);
    expect(await issuerOf(h, w.profileId)).toMatchObject({ vatId: COMPANY_NO, dealerType: 'COMPANY', legalName: 'Haddad Ltd' });
  });

  it('a write that changes nothing printed leaves the details’ version alone', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    const before = (await issuerOf(h, w.profileId))!.version;
    expect((await putIdentity(h, w.owner, w.profileId, { tradeName: 'Studio H' })).status).toBe(200);
    expect((await issuerOf(h, w.profileId))!.version).toBe(before);
  });

  it('the profile address: PATCH /v1/profiles writes it and the copy', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    const res = await patchAddress(h, w.owner, w.profileId, { line1: 'Harbour Rd 9', city: 'Haifa', postalCode: '33000', country: 'IL' });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await issuerOf(h, w.profileId)).toMatchObject({ address: 'Harbour Rd 9', city: 'Haifa' });
    expect(await h.store.organizations.getById(w.profileId)).toMatchObject({ addressLine1: 'Harbour Rd 9', city: 'Haifa', postalCode: '33000' });
  });

  it('the address is refused on a personal profile (409 NOT_BUSINESS) and while off (422 FEATURE_OFF)', async () => {
    const h = harness();
    const p = await person(h);
    const personal = await patchAddress(h, p, p.personalId, { line1: 'Main St 1', city: 'Nazareth', country: 'IL' });
    expect(personal.status).toBe(409);
    expect(await details(personal)).toMatchObject({ reason: 'NOT_BUSINESS' });
    const off = harness({ on: false });
    const w = await business(off);
    expect(await details(await patchAddress(off, w.owner, w.profileId, { line1: 'Main St 1', city: 'Nazareth', country: 'IL' }))).toMatchObject({ reason: 'FEATURE_OFF', field: 'address' });
  });

  it('off: Business details mirror only the name and type (ADR-474)', async () => {
    const h = harness({ on: false });
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    expect((await putIdentity(h, w.owner, w.profileId, { vatFileNumber: VAT_FILE, legalName: 'Samer H.' })).status).toBe(200);
    expect(await issuerOf(h, w.profileId)).toMatchObject({ vatId: ID, legalName: 'Samer H.' });
  });
});

describe('the second sign-in step', () => {
  async function setUp(h: H) {
    const w = await business(h);
    // Before invoicing is set up, nothing prints yet: no second step.
    expect((await putIdentity(h, w.owner, w.profileId, { businessType: 'LICENSED', legalName: 'Samer Haddad', idNumber: ID })).status).toBe(200);
    await h.store.issuing.putIssuer(w.profileId, { legalName: 'Samer Haddad', vatId: ID, vatIdScheme: 'IL_TAX_ID', country: 'IL', dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth', phone: '0501234567', email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, defaultDocumentsPreference: 'ON_PAYMENT', offerSendAfterIssue: false, accent: null, signLine: false, signerName: null }, null, h.now());
    return w;
  }

  it('is needed for a change to what prints, once invoicing is set up; not for the rest', async () => {
    const h = harness({ gate: true });
    const w = await setUp(h);
    const name = await putIdentity(h, w.owner, w.profileId, { legalName: 'Samer H.' });
    expect(name.status).toBe(403);
    expect((await read(name)).error.code).toBe('TWO_FACTOR_SETUP_REQUIRED');
    expect((await putIdentity(h, w.owner, w.profileId, { tradeName: 'Studio H' })).status).toBe(200);
    expect((await patchAddress(h, w.owner, w.profileId, { line1: 'Harbour Rd 9', city: 'Haifa', country: 'IL' })).status).toBe(403);
    expect((await issuerOf(h, w.profileId))!.legalName).toBe('Samer Haddad');
  });
});

describe('the setup read', () => {
  it('carries what Business details and the profile hold (an ID as its last 4), only when on', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    const setup = await read(await h.app.request('/v1/issuing/setup', { headers: w.on }));
    expect(setup.identity).toEqual({ legalName: 'Samer Haddad', businessType: 'LICENSED', number: { kind: 'idNumber', value: null, last4: '6782' }, address: { line1: 'Main St 1', city: 'Nazareth' }, gaps: [], addressMissing: false, complete: true });
    expect(JSON.stringify(setup)).not.toContain(ID);
    const off = harness({ on: false });
    const o = await business(off);
    expect((await putIssuer(off, o.on, ISSUER)).status).toBe(200);
    expect(await read(await off.app.request('/v1/issuing/setup', { headers: o.on }))).not.toHaveProperty('identity');
  });

  it('names a missing number as TAX_IDENTITY, whatever TAX_DETAILS_REQUIRED says', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIdentity(h, w.owner, w.profileId, { businessType: 'COMPANY', legalName: 'Haddad Ltd' })).status).toBe(200);
    const setup = await read(await h.app.request('/v1/issuing/setup', { headers: w.on }));
    expect(setup.missing).toContain('TAX_IDENTITY');
    expect(setup.taxIdentityFields).toEqual(['companyNumber']);
    expect(setup.identity).toMatchObject({ number: null, gaps: ['companyNumber'], addressMissing: true, complete: false });
  });
});

describe('the drift count', () => {
  it('counts profiles whose details differ from their owners, by field; 404 while off', async () => {
    const h = harness();
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    expect(await read(await drift(h))).toEqual({ checked: 1, drifted: 0, byField: { legalName: 0, dealerType: 0, vatId: 0, address: 0, city: 0 }, partnersLagging: { MALAFAT: 0, MTHOOL: 0, SONDOK: 0 } });
    const issuer = (await issuerOf(h, w.profileId))!;
    // A write behind the app's back (the owners' doors never do this).
    await h.store.issuing.putIssuer(w.profileId, { ...issuer, vatId: VAT_FILE, city: 'Haifa' }, issuer.version, h.now());
    expect(await read(await drift(h))).toMatchObject({ checked: 1, drifted: 1, byField: { vatId: 1, city: 1 } });
    expect((await drift(harness({ on: false }))).status).toBe(404);
  });
});

describe('the reconcile (MUT-1963)', () => {
  const reconcile = (h: H, dryRun?: boolean) => h.app.request(`/jobs/v1/business-identity/reconcile${dryRun === false ? '?dryRun=false' : ''}`, { method: 'POST', headers: JOB });

  it('a profile set up before: a dry run writes nothing, the run fills the owners, a second run finds nothing; issued documents never change', async () => {
    // Set up while the flag was off: the issuer holds the number and address; Business details only the name and type.
    const h = harness({ on: false });
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, w.on, 'PUT'))).status).toBe(200);
    const customer = await read(await h.app.request('/v1/customers', json({ name: 'Dana' }, { ...w.on, ...idem() })));
    const issued = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] }, { ...w.on, ...idem() }));
    expect(issued.status, await issued.clone().text()).toBe(201);
    const documentId = (await read(issued)).id as string;
    const before = await (await h.app.request(`/v1/issued-documents/${documentId}`, { headers: w.on })).text();

    const dry = await read(await reconcile(h));
    expect(dry).toMatchObject({ dryRun: true, checked: 1, changed: 1, filled: { number: 1, address: 1 }, review: { count: 0 } });
    expect((await identityOf(h, w.owner, w.profileId)).idNumber).toBeNull();

    const run = await read(await reconcile(h, false));
    expect(run).toMatchObject({ dryRun: false, changed: 1, filled: { number: 1, address: 1 }, stale: 0 });
    const identity = await identityOf(h, w.owner, w.profileId);
    expect(identity).toMatchObject({ idNumber: { last4: '6782' }, fieldChanges: { legalName: expect.anything() } });
    expect(identity.fieldChanges).not.toHaveProperty('idNumber');
    expect(await h.store.organizations.getById(w.profileId)).toMatchObject({ addressLine1: 'Main St 1', city: 'Nazareth' });

    expect(await read(await reconcile(h, false))).toMatchObject({ checked: 1, unchanged: 1, changed: 0 });
    expect(await (await h.app.request(`/v1/issued-documents/${documentId}`, { headers: w.on })).text()).toBe(before);
    // With the flag turned on afterwards, nothing has drifted.
    expect(await read(await drift(accountantHarness({ store: h.store, clientIdentity: { vault: VAULT }, oneBusinessIdentity: true })))).toMatchObject({ checked: 1, drifted: 0 });
  });

  it('a difference without documents: the later write wins (a tie goes to the issuer); the answer never holds a value', async () => {
    const h = harness({ on: false });
    const w = await business(h);
    expect((await putIssuer(h, w.on, ISSUER)).status).toBe(200);
    h.setNow(new Date(h.now().getTime() + 60_000));
    expect((await putIdentity(h, w.owner, w.profileId, { idNumber: ID, vatFileNumber: VAT_FILE })).status).toBe(200);
    const res = await reconcile(h, false);
    const text = await res.clone().text();
    expect(text).not.toContain(ID);
    expect(text).not.toContain(VAT_FILE);
    // No document yet: the identity's write is newer than the issuer's, so the owner wins and the copy follows.
    expect(await read(res)).toMatchObject({ toOwner: { number: 1 } });
    expect((await issuerOf(h, w.profileId))!.vatId).toBe(VAT_FILE);
  });

  it('404 while CLIENT_IDENTITY is off; available while ONE_BUSINESS_IDENTITY is still off', async () => {
    expect((await reconcile(accountantHarness({}))).status).toBe(404);
    expect((await reconcile(harness({ on: false }))).status).toBe(200);
  });
});
