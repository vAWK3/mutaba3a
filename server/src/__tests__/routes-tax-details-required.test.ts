import { describe, expect, it } from 'vitest';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';
import { coOwnerOf, memberAs, PEPPER } from './helpers/payroll.js';

/**
 * MUT-1853 (epic MUT-1401, ADR-541): tax details are required, both ways, behind TAX_DETAILS_REQUIRED.
 *   - a BUSINESS customer at home is created (or switched to Business, or loses its number) only with its number;
 *   - a tax invoice, invoice-receipt or credit note to such a customer without one is 409 CUSTOMER_TAX_ID_REQUIRED (no
 *     number used); receipts and payment requests never are, and print a saved number;
 *   - a business profile issues once its tax identity holds the type, the legal name and the type's number (TAX_IDENTITY);
 *   - a business abroad (taxIdCountry) is never asked, prints "DE …", and is never sent to the Tax Authority;
 *   - a bookkeeper reminds the owners at most once a day.
 * Off, every one of these is absent. Today is 2026-11-06 in this harness.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const COMPANY_NO = '515251312';
const CUSTOMER_NO = '516123452';
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' };

type H = AccountantHarness;
const harness = (on = true) => accountantHarness({ clientIdentity: { vault: VAULT }, ...(on ? { taxDetailsRequired: true } : {}) });

async function invoicing(h: H, options: { identity?: boolean } = {}) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  // The issuer synced the type and the legal name; the company number completes the identity.
  if (options.identity !== false) await completeIdentity(h, owner, profileId);
  return { owner, profileId, on };
}

async function completeIdentity(h: H, owner: Person, profileId: string) {
  const current = await read(await h.app.request(`/v1/profiles/${profileId}/tax-identity`, { headers: owner.auth }));
  const res = await h.app.request(`/v1/profiles/${profileId}/tax-identity`, json({ companyNumber: COMPANY_NO }, { ...owner.auth, ...(current.version ? { 'if-match': String(current.version) } : {}) }, 'PUT'));
  expect(res.status, await res.clone().text()).toBe(200);
}

const create = (h: H, on: Record<string, string>, body: Record<string, unknown>) => h.app.request('/v1/customers', json(body, { ...on, ...idem() }));
const patch = (h: H, on: Record<string, string>, c: { id: string; version: number }, body: Record<string, unknown>) => h.app.request(`/v1/customers/${c.id}`, json(body, { ...on, 'if-match': String(c.version) }, 'PATCH'));
const doc = (docType: string, customerId: string, unitPrice = '1000.00') => ({ docType, documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId, lines: [{ description: 'Flutter', kind: 'SERVICE', quantity: '1', unitPrice }], ...(docType === 'RECEIPT' || docType === 'TAX_INVOICE_RECEIPT' ? { payment: { method: 'CASH', receivedOn: '2026-11-05' } } : {}) });
const issue = (h: H, on: Record<string, string>, body: Record<string, unknown>) => h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() }));
const pdfText = async (h: H, on: Record<string, string>, id: string) => pageText((await inspectPdf(new Uint8Array(await (await h.app.request(`/v1/issued-documents/${id}/pdf`, { headers: on })).arrayBuffer()))).pages[0]!).replace(/\s+/g, '');
const details = async (res: Response) => (await read(res)).error.details as Record<string, unknown>;

describe('the flag', () => {
  it('names tax_details_required in /v1/me features only when on', async () => {
    for (const on of [true, false]) {
      const h = harness(on);
      const p = await person(h);
      const res = await h.app.request('/v1/me', { headers: p.auth });
      const me = await read(res);
      expect(res.status, JSON.stringify(me).slice(0, 300)).toBe(200);
      expect(me.user.features.includes('tax_details_required')).toBe(on);
    }
  });
});

describe('a business customer’s number (save)', () => {
  it('on: a new business at home needs its number; a person, a business with one and a business abroad do not', async () => {
    const h = harness();
    const w = await invoicing(h);
    const refused = await create(h, w.on, { name: 'Acme Ltd', kind: 'BUSINESS' });
    expect(refused.status).toBe(422);
    expect(await details(refused)).toMatchObject({ field: 'taxId', reason: 'TAX_ID_REQUIRED' });
    expect((await create(h, w.on, { name: 'Acme Ltd', kind: 'BUSINESS', taxIdCountry: 'IL' })).status).toBe(422);
    expect((await create(h, w.on, { name: 'Dana' })).status).toBe(201);
    expect(await read(await create(h, w.on, { name: 'Acme Ltd', kind: 'BUSINESS', taxId: CUSTOMER_NO }))).toMatchObject({ taxId: CUSTOMER_NO, taxIdCountry: null });
    expect(await read(await create(h, w.on, { name: 'Berlin GmbH', kind: 'BUSINESS', taxIdCountry: 'de' }))).toMatchObject({ kind: 'BUSINESS', taxId: null, taxIdCountry: 'DE' });
    expect(await read(await create(h, w.on, { name: 'Paris SA', kind: 'BUSINESS', taxIdCountry: 'FR', taxId: ' fr 12-345.678 ' }))).toMatchObject({ taxId: 'FR 12-345.678', taxIdCountry: 'FR' });
  });

  it('on: a foreign number is free-form 1–32; a bad country is 422 COUNTRY_INVALID; IL keeps the check digit', async () => {
    const h = harness();
    const w = await invoicing(h);
    expect(await details(await create(h, w.on, { name: 'X', kind: 'BUSINESS', taxIdCountry: 'DE', taxId: 'ü#' }))).toMatchObject({ field: 'taxId', reason: 'TAX_ID_INVALID' });
    expect(await details(await create(h, w.on, { name: 'X', kind: 'BUSINESS', taxIdCountry: 'D1' }))).toMatchObject({ field: 'taxIdCountry', reason: 'COUNTRY_INVALID' });
    expect(await details(await create(h, w.on, { name: 'X', kind: 'BUSINESS', taxId: '123' }))).toMatchObject({ field: 'taxId', reason: 'TAX_ID_INVALID' });
  });

  it('on: PATCH refuses a switch to Business, a cleared number and a move home without one; any other edit saves (Q6)', async () => {
    const h = harness();
    const w = await invoicing(h);
    const dana = await read(await create(h, w.on, { name: 'Dana' }));
    expect(await details(await patch(h, w.on, dana, { kind: 'BUSINESS' }))).toMatchObject({ field: 'taxId', reason: 'TAX_ID_REQUIRED' });
    const acme = await read(await create(h, w.on, { name: 'Acme', kind: 'BUSINESS', taxId: CUSTOMER_NO }));
    expect(await details(await patch(h, w.on, acme, { taxId: null }))).toMatchObject({ reason: 'TAX_ID_REQUIRED' });
    const abroad = await read(await create(h, w.on, { name: 'Berlin GmbH', kind: 'BUSINESS', taxIdCountry: 'DE' }));
    expect(await details(await patch(h, w.on, abroad, { taxIdCountry: null }))).toMatchObject({ reason: 'TAX_ID_REQUIRED' });
    // An existing business without a number (saved before the flag): its phone saves, the same kind sent back too.
    const legacy = await h.store.customers.create({ organizationId: w.profileId, name: 'Old Ltd', email: null, phone: null, notes: null, kind: 'BUSINESS' }, h.now());
    expect((await patch(h, w.on, legacy, { phone: '0501234567', kind: 'BUSINESS' })).status).toBe(200);
  });

  it('on: moving a customer abroad or home re-checks its stored number against the new country', async () => {
    const h = harness();
    const w = await invoicing(h);
    const paris = await read(await create(h, w.on, { name: 'Paris SA', kind: 'BUSINESS', taxIdCountry: 'FR', taxId: 'FR12345' }));
    expect(await details(await patch(h, w.on, paris, { taxIdCountry: null }))).toMatchObject({ field: 'taxId', reason: 'TAX_ID_INVALID' });
    const moved = await patch(h, w.on, paris, { taxIdCountry: 'IL', taxId: CUSTOMER_NO });
    expect(await read(moved)).toMatchObject({ taxIdCountry: null, taxId: CUSTOMER_NO });
  });

  it('on: a bookkeeper and a co-owner are held to the same rule', async () => {
    const h = harness();
    const w = await invoicing(h);
    for (const member of [await coOwnerOf(h as never, w.profileId), await memberAs(h as never, w.profileId, 'BOOKKEEPER')]) {
      expect(await details(await create(h, member.on(w.profileId), { name: 'Acme', kind: 'BUSINESS' }))).toMatchObject({ reason: 'TAX_ID_REQUIRED' });
    }
  });

  it('off: a business saves without a number and taxIdCountry is 422 FEATURE_OFF', async () => {
    const h = harness(false);
    const w = await invoicing(h, { identity: false });
    expect(await read(await create(h, w.on, { name: 'Acme Ltd', kind: 'BUSINESS' }))).toMatchObject({ kind: 'BUSINESS', taxId: null, taxIdCountry: null });
    expect(await details(await create(h, w.on, { name: 'Berlin GmbH', kind: 'BUSINESS', taxIdCountry: 'DE' }))).toMatchObject({ field: 'taxIdCountry', reason: 'FEATURE_OFF' });
  });
});

describe('a business customer’s number (issue)', () => {
  it('on: a tax invoice, invoice-receipt and credit note to a business without its number are 409, and no number is used', async () => {
    const h = harness();
    const w = await invoicing(h);
    const legacy = await h.store.customers.create({ organizationId: w.profileId, name: 'Old Ltd', email: null, phone: null, notes: null, kind: 'BUSINESS' }, h.now());
    const before = await h.store.issuing.counters(w.profileId);
    for (const docType of ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT']) {
      const refused = await issue(h, w.on, doc(docType, legacy.id));
      expect(refused.status, docType).toBe(409);
      expect(await details(refused)).toMatchObject({ reason: 'CUSTOMER_TAX_ID_REQUIRED', customerId: legacy.id });
    }
    expect(await h.store.issuing.counters(w.profileId)).toEqual(before);
    // The preview is never refused: a draft can always be looked at.
    expect((await h.app.request('/v1/issued-documents/preview', json(doc('TAX_INVOICE', legacy.id), w.on))).status).toBe(200);
    // The number added, it issues, with the number the refusal never took.
    const fixed = await read(await patch(h, w.on, legacy, { taxId: CUSTOMER_NO }));
    const invoice = await read(await issue(h, w.on, doc('TAX_INVOICE', fixed.id)));
    expect(invoice.number).toBe(before.find((k) => k.docType === 'TAX_INVOICE')?.next ?? 1);
    // A credit note to it after the number is cleared on the store (saved elsewhere before the flag) is refused too.
    await h.store.customers.update(w.profileId, fixed.id, fixed.version, { taxId: null }, h.now());
    const credit = await issue(h, w.on, { ...doc('CREDIT_NOTE', fixed.id, '100.00'), originalId: invoice.id });
    expect(credit.status).toBe(409);
    expect(await details(credit)).toMatchObject({ reason: 'CUSTOMER_TAX_ID_REQUIRED' });
  });

  it('on: a receipt to a business without a number issues and prints none; with one it prints it (Q2)', async () => {
    const h = harness();
    const w = await invoicing(h);
    const legacy = await h.store.customers.create({ organizationId: w.profileId, name: 'Old Ltd', email: null, phone: null, notes: null, kind: 'BUSINESS' }, h.now());
    const plain = await issue(h, w.on, doc('RECEIPT', legacy.id));
    expect(plain.status, await plain.clone().text()).toBe(201);
    expect(await pdfText(h, w.on, (await read(plain)).id)).not.toContain(CUSTOMER_NO);
    const acme = await read(await create(h, w.on, { name: 'Acme', kind: 'BUSINESS', taxId: CUSTOMER_NO }));
    const numbered = await read(await issue(h, w.on, doc('RECEIPT', acme.id)));
    expect(await pdfText(h, w.on, numbered.id)).toContain(CUSTOMER_NO);
  });

  it('on: a business abroad gets a tax invoice without a number; its number prints after the country and is never sent for allocation', async () => {
    const h = harness();
    const w = await invoicing(h);
    const berlin = await read(await create(h, w.on, { name: 'Berlin GmbH', kind: 'BUSINESS', taxIdCountry: 'DE' }));
    expect((await issue(h, w.on, doc('TAX_INVOICE', berlin.id))).status).toBe(201);
    // Above the allocation threshold: a home business needs an allocation number (no Tax Authority here: entered by hand) …
    const acme = await read(await create(h, w.on, { name: 'Acme', kind: 'BUSINESS', taxId: CUSTOMER_NO }));
    const home = await issue(h, w.on, doc('TAX_INVOICE', acme.id, '20000.00'));
    expect(await details(home)).toMatchObject({ reason: 'ALLOCATION_NUMBER_REQUIRED' });
    // … a business abroad never does, even with a 9-digit number.
    const paris = await read(await create(h, w.on, { name: 'Paris SA', kind: 'BUSINESS', taxIdCountry: 'FR', taxId: '123456782' }));
    const abroad = await issue(h, w.on, doc('TAX_INVOICE', paris.id, '20000.00'));
    expect(abroad.status, await abroad.clone().text()).toBe(201);
    const issued = await read(abroad);
    expect(issued.allocationNumber ?? null).toBeNull();
    expect(await pdfText(h, w.on, issued.id)).toContain('FR123456782');
  });

  it('on: Issue all refuses a tax invoice item of a business without a number per item, never the whole call', async () => {
    const h = harness();
    const w = await invoicing(h);
    const legacy = await h.store.customers.create({ organizationId: w.profileId, name: 'Old Ltd', email: null, phone: null, notes: null, kind: 'BUSINESS' }, h.now());
    await h.store.customers.update(w.profileId, legacy.id, legacy.version, { documentsPreference: 'TAX_INVOICE_FIRST' }, h.now());
    const income = async (kind: string) => read(await h.app.request('/v1/income', json({ kind, amount: '500.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: legacy.id }, { ...w.on, ...idem() })));
    const owed = await income('owed');
    const received = await income('received');
    const call = await h.app.request('/v1/documents-due/issue', json({ customerId: legacy.id, items: [{ kind: 'owed', id: owed.id }, { kind: 'received', id: received.id }] }, { ...w.on, ...idem() }));
    expect(call.status).toBe(200);
    const res = await read(call);
    expect(res.results).toHaveLength(2);
    expect(res.results.find((r: { entry: { id: string } }) => r.entry.id === owed.id)).toMatchObject({ status: 'refused', reason: 'CUSTOMER_TAX_ID_REQUIRED' });
  });

  it('off: a tax invoice to a business without a number issues as before', async () => {
    const h = harness(false);
    const w = await invoicing(h, { identity: false });
    const acme = await read(await create(h, w.on, { name: 'Acme', kind: 'BUSINESS' }));
    expect((await issue(h, w.on, doc('TAX_INVOICE', acme.id))).status).toBe(201);
  });
});

describe('the business profile’s own tax details', () => {
  it('on: setup and issue say TAX_IDENTITY with the missing fields until the company number is in', async () => {
    const h = harness();
    const w = await invoicing(h, { identity: false });
    const setup = await read(await h.app.request('/v1/issuing/setup', { headers: w.on }));
    expect(setup).toMatchObject({ canIssue: false, missing: ['TAX_IDENTITY'], taxIdentityFields: ['companyNumber'], ownerRemindedAt: null });
    const dana = await read(await create(h, w.on, { name: 'Dana' }));
    const refused = await issue(h, w.on, doc('RECEIPT', dana.id));
    expect(refused.status).toBe(409);
    expect(await details(refused)).toMatchObject({ reason: 'ISSUING_SETUP_INCOMPLETE', missing: ['TAX_IDENTITY'], taxIdentityFields: ['companyNumber'] });
    const bookkeeper = await memberAs(h as never, w.profileId, 'BOOKKEEPER');
    expect(await details(await issue(h, bookkeeper.on(w.profileId), doc('RECEIPT', dana.id)))).toMatchObject({ missing: ['TAX_IDENTITY'] });
    await completeIdentity(h, w.owner, w.profileId);
    expect(await read(await h.app.request('/v1/issuing/setup', { headers: w.on }))).toMatchObject({ canIssue: true, missing: [] });
    expect((await issue(h, w.on, doc('RECEIPT', dana.id))).status).toBe(201);
  });

  it('on: a licensed dealer is complete with its ID number or its VAT file number; the income-tax track is never asked (Q3)', async () => {
    const h = harness();
    const w = await invoicing(h, { identity: false });
    const put = async (body: Record<string, unknown>) => {
      const current = await read(await h.app.request(`/v1/profiles/${w.profileId}/tax-identity`, { headers: w.owner.auth }));
      const res = await h.app.request(`/v1/profiles/${w.profileId}/tax-identity`, json(body, { ...w.owner.auth, 'if-match': String(current.version) }, 'PUT'));
      expect(res.status, await res.clone().text()).toBe(200);
    };
    await put({ businessType: 'LICENSED', incomeTaxTrack: null });
    expect(await read(await h.app.request('/v1/issuing/setup', { headers: w.on }))).toMatchObject({ missing: ['TAX_IDENTITY'], taxIdentityFields: ['idNumber'] });
    await put({ vatFileNumber: '123456782' });
    expect(await read(await h.app.request('/v1/issuing/setup', { headers: w.on }))).toMatchObject({ canIssue: true });
  });

  it('off: setup and issue never name TAX_IDENTITY nor carry the new fields', async () => {
    const h = harness(false);
    const w = await invoicing(h, { identity: false });
    const setup = await read(await h.app.request('/v1/issuing/setup', { headers: w.on }));
    expect(setup).toMatchObject({ canIssue: true, missing: [] });
    expect(setup).not.toHaveProperty('taxIdentityFields');
    expect(setup).not.toHaveProperty('ownerRemindedAt');
  });
});

describe('remind the owners (Q4)', () => {
  const remind = (h: H, p: Person, profileId: string) => h.app.request(`/v1/profiles/${profileId}/tax-identity/remind`, { method: 'POST', headers: p.auth });
  const reminders = (h: H, to: string) => h.transport.list({ to }).filter((m) => m.template === 'tax-details-reminder');

  it('a bookkeeper reminds every owner once a day, by mail naming the missing fields only; owners and submitters may not', async () => {
    const h = harness();
    const w = await invoicing(h, { identity: false });
    const coOwner = await coOwnerOf(h as never, w.profileId);
    const bookkeeper = await memberAs(h as never, w.profileId, 'BOOKKEEPER');
    const submitter = await memberAs(h as never, w.profileId, 'SUBMITTER');
    for (const p of [w.owner, coOwner, submitter]) {
      const refused = await remind(h, p, w.profileId);
      expect(refused.status).toBe(403);
      expect(await details(refused)).toMatchObject({ reason: 'ROLE' });
    }
    const first = await read(await remind(h, bookkeeper, w.profileId));
    expect(first).toEqual({ remindedAt: h.now().toISOString(), sent: true });
    expect(reminders(h, w.owner.email)).toHaveLength(1);
    expect(reminders(h, coOwner.email)).toHaveLength(1);
    expect(reminders(h, bookkeeper.email)).toHaveLength(0);
    expect(JSON.stringify(reminders(h, w.owner.email)[0])).not.toContain(COMPANY_NO);
    expect(await read(await h.app.request('/v1/issuing/setup', { headers: w.on }))).toMatchObject({ ownerRemindedAt: first.remindedAt });
    // Within 24 hours: the earlier stamp, nothing sent.
    h.setNow(new Date(h.now().getTime() + 23 * 3600_000));
    expect(await read(await remind(h, bookkeeper, w.profileId))).toEqual({ remindedAt: first.remindedAt, sent: false });
    expect(reminders(h, w.owner.email)).toHaveLength(1);
    // The next day it goes again.
    h.setNow(new Date(h.now().getTime() + 2 * 3600_000));
    expect(await read(await remind(h, bookkeeper, w.profileId))).toMatchObject({ sent: true });
    expect(reminders(h, w.owner.email)).toHaveLength(2);
    // Complete: nothing to remind.
    await completeIdentity(h, w.owner, w.profileId);
    expect(await details(await remind(h, bookkeeper, w.profileId))).toMatchObject({ reason: 'NOTHING_MISSING' });
  });

  it('is 404 while TAX_DETAILS_REQUIRED is off, and for a stranger or a personal profile', async () => {
    const off = harness(false);
    const w = await invoicing(off, { identity: false });
    const bookkeeper = await memberAs(off as never, w.profileId, 'BOOKKEEPER');
    expect((await remind(off, bookkeeper, w.profileId)).status).toBe(404);
    const h = harness();
    const v = await invoicing(h, { identity: false });
    expect((await remind(h, await person(h), v.profileId)).status).toBe(404);
    expect((await remind(h, v.owner, v.owner.personalId)).status).toBe(404);
  });
});
