import { describe, expect, it } from 'vitest';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import type { ReportedInvoice } from '../jurisdictions/il/tax-authority/client.js';
import { ADMIN, ORIGIN, issuingHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-574 (ADR-553): checking a received allocation number with the Tax Authority (a scripted fake) and the fill it
 * answers. The profile is the customer: its own VAT number goes as Customer_VAT_Number.
 */
const box = new TokenBox('route-test-secret-with-at-least-32-characters');
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const SUPPLIER = '516123452';
const REPORTED: ReportedInvoice = {
  invoiceType: 305,
  vatNumber: Number(SUPPLIER),
  referenceNumber: '1043',
  customerVatNumber: 777777715,
  customerName: 'Barmajiyat',
  invoiceDate: '2026-11-05',
  amountBeforeDiscount: 6000,
  discount: 0,
  paymentAmount: 6000,
  vatAmount: 1080,
  paymentAmountIncludingVat: 7080,
};

function harness() {
  const client = new FakeTaxAuthority();
  client.knownInvoices.set('245024664', REPORTED);
  const h = issuingHarness({ taxAuthority: { client, box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 } });
  return { h, client };
}

async function profile(h: AccountantHarness, connect = true) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  if (connect) {
    const started = await read(await h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: { ...on, origin: ORIGIN } }));
    const state = new URL(started.authorizeUrl).searchParams.get('state')!;
    expect((await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(state)}`)).status).toBe(302);
  }
  return { owner, profileId, on };
}

const check = (h: AccountantHarness, on: Record<string, string>, body: unknown) => h.app.request('/v1/allocation-numbers/check', json(body, on));

describe('POST /v1/allocation-numbers/check (MUT-574)', () => {
  it('AC1 + More: a known number with nothing typed is checked and answers the fill; nothing is written', async () => {
    const { h, client } = harness();
    const w = await profile(h);
    const res = await check(h, w.on, { allocationNumber: '245 024 664', entry: 'more' });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({
      status: 'checked',
      reason: null,
      mismatches: [],
      invoice: { allocationNumber: '245024664', supplierTaxId: SUPPLIER, supplierName: null, vendorId: null, invoiceType: 305, referenceNumber: '1043', invoiceDate: '2026-11-05', currency: 'ILS', amountMinor: '708000', netMinor: '600000', vatMinor: '108000' },
    });
    expect(client.detailRequests[0]!.request).toEqual({ customerVatNumber: 777777715, confirmationNumber: '245024664' });
    const audit = await h.store.audit.listByOrganization(w.profileId, 100);
    const line = audit.find((e) => e.action === 'expense.allocation_checked');
    expect(line?.metadata).toEqual({ status: 'checked', entry: 'more' });
    expect(JSON.stringify(audit)).not.toContain('245024664');
  });

  it('names the profile’s supplier with that number when there is one', async () => {
    const { h } = harness();
    const w = await profile(h);
    expect((await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-01', amount: '10.00', currency: 'ILS', vendor: 'Acme Digital', vendorDetails: { registrationNo: SUPPLIER } }, { ...w.on, ...idem() }))).status).toBe(201);
    const vendor = await h.store.vendors.findByRegistration(w.profileId, SUPPLIER);
    const body = await read(await check(h, w.on, { allocationNumber: '245024664' }));
    expect(body.invoice).toMatchObject({ supplierName: vendor?.canonicalName, vendorId: vendor?.id });
  });

  it('AC1 + AC3: a typed amount that differs is a mismatch naming the field, with the reported value next to it', async () => {
    const { h } = harness();
    const w = await profile(h);
    const body = await read(await check(h, w.on, { allocationNumber: '245024664', entry: 'expense', expected: { supplierTaxId: '514713288', currency: 'ILS', amountMinor: '650000', occurredOn: '2026-11-05' } }));
    expect(body.status).toBe('mismatch');
    expect(body.mismatches).toEqual([
      { field: 'issuer', expected: '514713288', reported: SUPPLIER },
      { field: 'amount', expected: '650000', reported: '708000' },
    ]);
    expect(body.invoice.amountMinor).toBe('708000');
  });

  it('AC2: an unknown number and a service that is down are couldnt_check, never mismatch', async () => {
    const { h, client } = harness();
    const w = await profile(h);
    expect(await read(await check(h, w.on, { allocationNumber: '111111111', expected: { amountMinor: '1', currency: 'ILS' } }))).toEqual({ status: 'couldnt_check', reason: 'unknown', mismatches: [], invoice: null });
    client.detailAnswers.push({ kind: 'unavailable', status: 503, message: null });
    expect(await read(await check(h, w.on, { allocationNumber: '245024664' }))).toMatchObject({ status: 'couldnt_check', reason: 'unavailable' });
  });

  it('AC4: a profile that isn’t connected sends nothing (409)', async () => {
    const { h, client } = harness();
    const w = await profile(h, false);
    const res = await check(h, w.on, { allocationNumber: '245024664' });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'TAX_AUTHORITY_NOT_CONNECTED' });
    expect(client.detailRequests).toHaveLength(0);
  });

  it('refuses a number that is not 9 to 30 digits', async () => {
    const { h } = harness();
    const w = await profile(h);
    const res = await check(h, w.on, { allocationNumber: '12345' });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALLOCATION_NUMBER_INVALID' });
  });

  it('is 404 on a server without the Tax Authority configured', async () => {
    const h = issuingHarness();
    const w = await profile(h, false);
    expect((await check(h, w.on, { allocationNumber: '245024664' })).status).toBe(404);
  });
});

describe('POST /v1/expenses/{expenseId}/allocation-check (MUT-574)', () => {
  it('compares the saved expense (vendor number, date, amounts) and keeps only the outcome (phase 2, ADR-622)', async () => {
    const { h } = harness();
    const w = await profile(h);
    const created = await read(
      await h.app.request(
        '/v1/expenses',
        json({ occurredOn: '2026-11-05', amount: '7080.00', currency: 'ILS', vendor: 'Acme Digital', vendorDetails: { registrationNo: SUPPLIER }, vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 }, allocationNumber: '245024664' }, { ...w.on, ...idem() }),
      ),
    );
    const before = await h.store.expenses.getById(w.profileId, created.id);
    const res = await h.app.request(`/v1/expenses/${created.id}/allocation-check`, json({ entry: 'review' }, w.on));
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'checked', mismatches: [] });
    const after = await h.store.expenses.getById(w.profileId, created.id);
    // Not an edit: same version, same updatedAt, every other column as it was.
    const { allocationCheckStatus, allocationCheckReason, allocationCheckFields, allocationCheckedAt, ...rest } = after!;
    expect(rest).toEqual(Object.fromEntries(Object.entries(before!).filter(([k]) => !k.startsWith('allocationCheck'))));
    expect({ allocationCheckStatus, allocationCheckReason, allocationCheckFields }).toEqual({ allocationCheckStatus: 'checked', allocationCheckReason: null, allocationCheckFields: [] });
    expect(allocationCheckedAt).toBeInstanceOf(Date);
  });

  const saved = async (h: AccountantHarness, on: Record<string, string>, amount = '6500.00') =>
    read(
      await h.app.request(
        '/v1/expenses',
        json({ occurredOn: '2026-11-05', amount, currency: 'ILS', vendor: 'Acme Digital', vendorDetails: { registrationNo: SUPPLIER }, allocationNumber: '245024664' }, { ...on, ...idem() }),
      ),
    );

  it('phase 2: a mismatch is kept on the expense and read back on GET and the list, fields only, never the number or an amount', async () => {
    const { h } = harness();
    const w = await profile(h);
    const created = await saved(h, w.on);
    expect(created.allocationCheck).toBeNull();
    expect(await read(await h.app.request(`/v1/expenses/${created.id}/allocation-check`, { method: 'POST', headers: w.on }))).toMatchObject({ status: 'mismatch' });
    const one = await read(await h.app.request(`/v1/expenses/${created.id}`, { headers: w.on }));
    expect(one.allocationCheck).toEqual({ status: 'mismatch', reason: null, fields: ['amount'], checkedAt: expect.any(String) });
    expect(one.version).toBe(created.version);
    const list = await read(await h.app.request('/v1/expenses', { headers: w.on }));
    expect(list.items.find((e: { id: string }) => e.id === created.id).allocationCheck).toMatchObject({ status: 'mismatch', fields: ['amount'] });
    expect(JSON.stringify(one.allocationCheck)).not.toMatch(/245024664|6500|7080/);
  });

  it('phase 2: couldnt_check keeps its reason; the next check replaces the last', async () => {
    const { h, client } = harness();
    const w = await profile(h);
    const created = await saved(h, w.on, '7080.00');
    client.detailAnswers.push({ kind: 'unavailable', status: 503, message: null });
    await h.app.request(`/v1/expenses/${created.id}/allocation-check`, { method: 'POST', headers: w.on });
    expect((await read(await h.app.request(`/v1/expenses/${created.id}`, { headers: w.on }))).allocationCheck).toMatchObject({ status: 'couldnt_check', reason: 'unavailable', fields: [] });
    await h.app.request(`/v1/expenses/${created.id}/allocation-check`, { method: 'POST', headers: w.on });
    expect((await read(await h.app.request(`/v1/expenses/${created.id}`, { headers: w.on }))).allocationCheck).toMatchObject({ status: 'checked', reason: null, fields: [] });
  });

  it('phase 2: editing the amount (a compared field) clears the kept check; editing the notes keeps it', async () => {
    const { h } = harness();
    const w = await profile(h);
    const created = await saved(h, w.on);
    await h.app.request(`/v1/expenses/${created.id}/allocation-check`, { method: 'POST', headers: w.on });
    const notes = await read(await h.app.request(`/v1/expenses/${created.id}`, json({ notes: 'kept' }, { ...w.on, 'if-match': String(created.version) }, 'PATCH')));
    expect(notes.allocationCheck).toMatchObject({ status: 'mismatch' });
    const amount = await read(await h.app.request(`/v1/expenses/${created.id}`, json({ amount: '7080.00', currency: 'ILS' }, { ...w.on, 'if-match': String(notes.version) }, 'PATCH')));
    expect(amount.allocationCheck).toBeNull();
  });

  it('phase 2: a draft check (no expense) keeps nothing anywhere', async () => {
    const { h } = harness();
    const w = await profile(h);
    const created = await saved(h, w.on);
    await check(h, w.on, { allocationNumber: '245024664', entry: 'expense', expected: { amountMinor: '650000', currency: 'ILS' } });
    expect((await read(await h.app.request(`/v1/expenses/${created.id}`, { headers: w.on }))).allocationCheck).toBeNull();
  });

  it('422 ALLOCATION_NUMBER_MISSING when the expense has none', async () => {
    const { h } = harness();
    const w = await profile(h);
    const created = await read(await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-05', amount: '10.00', currency: 'ILS' }, { ...w.on, ...idem() })));
    const res = await h.app.request(`/v1/expenses/${created.id}/allocation-check`, { method: 'POST', headers: w.on });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALLOCATION_NUMBER_MISSING' });
  });
});
