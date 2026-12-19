import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { UNIFORM_FILE_HOUSE_PLACEHOLDER } from '../jurisdictions/il/uniform-file/export.js';
import { expectStreamedFile } from './helpers/uniform-reference.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read } from './helpers/accountants.js';

/**
 * MUT-1867 (MUT-667/MUT-1866, AC6): the simulator fixture for documents in a foreign currency and export: a USD tax
 * invoice to an Israeli dealer (with its allocation number), a USD zero-rated export to a client abroad, a JOD receipt,
 * and ILS documents beside them. With UNIFORM_FILE_FIXTURE_FX_OUT=<dir> the files are written there for the upload:
 *
 *   UNIFORM_FILE_FIXTURE_FX_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture-fx" \
 *     SOFTWARE_HOUSE_VAT_ID=517108775 SOFTWARE_HOUSE_NAME='נאראבנד סטודיו בע"מ' npx vitest run src/__tests__/uniform-file-fixture-fx.test.ts
 */
const OUT = process.env.UNIFORM_FILE_FIXTURE_FX_OUT;
const HOUSE = {
  registrationNumber: process.env.UNIFORM_FILE_REGISTRATION_NUMBER ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.registrationNumber,
  houseVatId: process.env.SOFTWARE_HOUSE_VAT_ID ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseVatId,
  houseName: process.env.SOFTWARE_HOUSE_NAME ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseName,
};
const ISSUER = { legalName: 'סטודיו לדוגמה בע״מ', vatId: '515151512', dealerType: 'COMPANY', address: 'שדרות יפו 12', city: 'נצרת', phone: '0501234567' };

describe('uniform file simulator fixture in a foreign currency (MUT-1867, AC6)', () => {
  it('USD to an Israeli dealer, a USD export, a JOD receipt and ILS documents: shekel figures, every record counted', async () => {
    const h = accountantHarness({ uniformFileSoftware: HOUSE });
    const owner = await person(h);
    for (const feature of ['invoicing', 'issuing_foreign_currency']) expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/${feature}`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(h, owner, 'Sample Studio');
    const on = owner.on(profileId);
    expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
    await h.store.representativeRates.putMany([
      { currency: 'USD', publishedOn: '2026-11-04', rate: '3.70100000', source: 'BOI', fetchedAt: new Date() },
      { currency: 'JOD', publishedOn: '2026-11-04', rate: '5.21900000', source: 'BOI', fetchedAt: new Date() },
    ]);
    const client = async (body: Record<string, unknown>) => (await read(await h.app.request('/v1/customers', json(body, { ...on, ...idem() })))).id as string;
    const dealer = await client({ name: 'שירותי ענן הגליל בע״מ', taxId: '514713288', kind: 'BUSINESS' });
    const abroad = await client({ name: 'Acme Digital GmbH', taxId: 'DE811569869', country: 'DE', kind: 'BUSINESS' });
    const amman = await client({ name: 'شركة النور للتطوير', country: 'JO', kind: 'BUSINESS' });
    const issue = async (body: Record<string, unknown>) => {
      const res = await h.app.request('/v1/issued-documents', json({ language: 'he', documentDate: '2026-11-05', ...body }, { ...on, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(201);
      return read(res);
    };
    const line = (description: string, unitPrice: string, quantity = '1') => ({ description, kind: 'SERVICE', quantity, unitPrice });

    await issue({ docType: 'TAX_INVOICE', currency: 'ILS', customerId: dealer, lines: [line('ייעוץ טכני', '1200.00')] });
    // $2,000 at 3.701 = ₪7,402: above the threshold, so it carries an allocation number (entered by hand here).
    const usd = await issue({ docType: 'TAX_INVOICE', currency: 'USD', customerId: dealer, manualAllocation: { number: '123456789', forNumber: 2 }, lines: [line('פיתוח אפליקציה', '1000.00', '2')] });
    expect(usd.fx).toMatchObject({ netBase: '7402.00', vatBase: '1332.36' });
    const exported = await issue({ docType: 'TAX_INVOICE', currency: 'USD', customerId: abroad, lines: [line('App development sprint', '3500.00'), line('Hosting', '120.50')] });
    expect(exported).toMatchObject({ vatTreatment: 'ZERO_RATED_EXPORT', vat: '0.00', allocationNumber: null });
    await issue({ docType: 'TAX_INVOICE_RECEIPT', currency: 'JOD', customerId: amman, payment: { method: 'BANK', receivedOn: '2026-11-05' }, lines: [line('تصميم واجهة المستخدم', '450.750')] });
    await issue({ docType: 'RECEIPT', currency: 'JOD', customerId: amman, payment: { method: 'BANK', receivedOn: '2026-11-05' }, lines: [line('تسديد دفعة', '200.000')] });
    await issue({ docType: 'RECEIPT', currency: 'ILS', skipCustomer: true, payment: { method: 'CASH', receivedOn: '2026-11-05' }, lines: [line('תשלום', '350.00')] });

    const res = await h.app.request('/v1/issuing/uniform-file?from=2026-11-01&to=2026-11-06&lang=he', { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    const zip = new Uint8Array(await res.arrayBuffer());
    const entries = unzipSync(zip);
    const folder = Object.keys(entries).find((k) => k.endsWith('/INI.TXT'))!.replace(/\/INI\.TXT$/, '');
    const ini = Buffer.from(entries[`${folder}/INI.TXT`]!);
    const bkmv = Buffer.from(unzipSync(entries[`${folder}/BKMVDATA.zip`]!)['BKMVDATA.TXT']!);
    const records = bkmv.toString('latin1').split('\r\n').filter(Boolean);
    expect(records.filter((r) => r.startsWith('C100'))).toHaveLength(6);
    expect(records.some((r) => r.startsWith('C100') && r.includes('USD'))).toBe(true);
    expect(records.some((r) => r.startsWith('C100') && r.includes('JOD'))).toBe(true);
    // MUT-875: byte for byte the file the in-memory builder makes of the same documents.
    await expectStreamedFile(h.store, profileId, { zip, range: { from: '2026-11-01', to: '2026-11-06' }, producedAt: h.now(), house: HOUSE });
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, 'INI.TXT'), ini);
      writeFileSync(join(OUT, 'BKMVDATA.TXT'), bkmv);
      writeFileSync(join(OUT, 'OPENFRMT-fixture-fx.zip'), zip);
    }
  });
});
