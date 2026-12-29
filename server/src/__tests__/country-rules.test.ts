import { describe, expect, it } from 'vitest';
import { rulesOf } from '../jurisdictions/index.js';
import { newBooks } from '../general-ledger/service.js';
import { expenseContextOf } from '../serializers.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { PEPPER } from './helpers/payroll.js';
import { accountantHarness, businessOf, json, person, read } from './helpers/accountants.js';

/**
 * MUT-911, MUT-2639 (ADR-785): a business whose confirmed billing country has no layer gets the core rules, never Israel's;
 * one that confirmed nothing works as before. Every case makes the same call on both.
 */
const UK = { legalName: 'Olive Ltd', line1: '1 High St', city: 'Leeds', postalCode: 'LS1 1AA', country: 'GB', taxNumber: 'GB 12' };

async function setup() {
  const h = accountantHarness({ invoicingJurisdictions: ['IL', 'CORE'], clientIdentity: { vault: profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER) }, accountingExport: true });
  const owner = await person(h);
  const [uk, before] = [await businessOf(h, owner), await businessOf(h, owner)];
  expect((await h.app.request(`/v1/profiles/${uk}/billing-details`, json(UK, owner.auth, 'PUT'))).status).toBe(200);
  return { h, owner, uk, before };
}

describe('the rules follow the confirmed billing country', () => {
  it('core for GB, Israel’s for an unconfirmed business and for one confirmed in Israel', async () => {
    const { h, owner, uk, before } = await setup();
    const core = await rulesOf(h.store, uk);
    expect({ country: core.country, statutory: core.vat.statutory, filed: core.vat.periods.filed, offers: core.offers, clearance: core.clearance, file: core.statutoryFile }).toEqual({
      country: 'GB', statutory: false, filed: false, offers: { payroll: false, accountingExport: false, withholding: false, bankList: false, taxFormLines: false }, clearance: undefined, file: undefined,
    });
    expect((await rulesOf(h.store, before)).country).toBe('IL');
    expect((await h.app.request(`/v1/profiles/${before}/billing-details`, json({ ...UK, country: 'IL', taxNumber: null }, owner.auth, 'PUT'))).status).toBe(200);
    expect((await rulesOf(h.store, before)).vat.statutory).toBe(true);
  });

  it('a customer’s tax number is free text; Israel’s is still checked', async () => {
    const { h, owner, uk, before } = await setup();
    const add = (id: string) => h.app.request('/v1/customers', json({ name: 'Acme', kind: 'BUSINESS', taxId: 'GB 999 9999 73' }, { ...owner.on(id), 'idempotency-key': `c-${id}` }));
    const made = await add(uk);
    expect(made.status).toBe(201);
    expect((await read(made)).taxId).toBe('GB 999 9999 73');
    expect((await add(before)).status).toBe(422);
  });

  it('Israel’s registration fields are refused outside it; the legal name is not', async () => {
    const { h, owner, uk, before } = await setup();
    const put = (id: string, body: unknown) => h.app.request(`/v1/profiles/${id}/tax-identity`, json(body, owner.auth, 'PUT'));
    const refused = await put(uk, { companyNumber: '515251312' });
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'FIELD_NOT_FOR_COUNTRY', field: 'companyNumber' });
    expect((await put(uk, { legalName: 'Olive Ltd', businessType: 'COMPANY' })).status).toBe(200);
    expect((await h.store.taxIdentities.get(uk))!.incomeTaxTrack).toBeNull();
    expect((await put(before, { legalName: 'Olive', businessType: 'COMPANY', companyNumber: '515251312' })).status).toBe(200);
    expect((await h.store.taxIdentities.get(before))!.incomeTaxTrack).toBe('COMPANY');
  });

  it('an expense never waits for an allocation number', async () => {
    const { h, uk, before } = await setup();
    const big = { currency: 'ILS', netMinor: 5_000_000n, vatMinor: 900_000n, date: '2026-12-01' };
    const asks = async (id: string) => expenseContextOf((await h.store.organizations.getById(id))!, await rulesOf(h.store, id)).rules.expense.allocationNumberRequired(big as never);
    expect(await asks(uk)).toBe(false);
    expect((await rulesOf(h.store, uk)).expense.normalizeAllocationNumber('123456789')).toBeNull();
    expect((await rulesOf(h.store, before)).expense.normalizeAllocationNumber('123456789')).toBe('123456789');
  });

  it('the accounting export exists only where its software does', async () => {
    const { h, owner, uk, before } = await setup();
    const cards = (id: string) => h.app.request(`/v1/profiles/${id}/accounting-export/card-map`, { headers: owner.auth });
    const [outside, israel] = [await cards(uk), await cards(before)];
    expect([outside.status, israel.status]).toEqual([404, 200]);
  });

  it('new books carry no Form 6111 line and no VAT name', async () => {
    const { h, uk } = await setup();
    const organization = (await h.store.organizations.getById(uk))!;
    const chart = (taxFormLines: boolean) => newBooks(organization, 'EUR', 'COMPANY', { at: h.now(), status: 'ACTIVE', taxFormLines }).accounts;
    expect(chart(false).filter((a) => a.form6111Code !== null || /VAT|מע״מ/.test(`${a.nameEn}${a.nameHe}`))).toEqual([]);
    expect(chart(false).map((a) => a.code)).toEqual(chart(true).map((a) => a.code));
    expect(chart(true).every((a) => a.form6111Code !== null)).toBe(true);
  });

  it('the issuer’s country can’t differ from the confirmed one', async () => {
    const { h, owner, uk } = await setup();
    await h.store.features.grant({ userId: owner.userId, feature: 'invoicing', grantedBy: 'test', at: h.now(), audit: [] });
    const saved = await h.app.request('/v1/issuer', json({ legalName: 'Olive', vatId: '515251312', dealerType: 'COMPANY', country: 'IL' }, owner.on(uk), 'PUT'));
    expect(saved.status).toBe(409);
    expect((await read(saved)).error.details).toMatchObject({ reason: 'COUNTRY_FROM_BILLING', country: 'GB' });
  });
});
