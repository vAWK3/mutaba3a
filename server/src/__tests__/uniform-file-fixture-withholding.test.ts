import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { UNIFORM_FILE_HOUSE_PLACEHOLDER } from '../jurisdictions/il/uniform-file/export.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read } from './helpers/accountants.js';

/**
 * MUT-1322 (ADR-705, AC3): the simulator fixture with withholding tax (ניכוי במקור): a ₪10,000 tax invoice paid by a
 * receipt of ₪9,500 with ₪500 withheld (5%), an invoice-receipt with 10% withheld, a USD invoice-receipt with 5% withheld,
 * and plain documents beside them. C100 1224 holds what was withheld; D120 the money and then the withholding as its own
 * line (1306 9, MUT-2306, ADR-713), so the lines add up to 1223; B100 debits the withholding account (WHTREC). With UNIFORM_FILE_FIXTURE_WHT_OUT=<dir> the files are written there for the upload:
 *
 *   UNIFORM_FILE_FIXTURE_WHT_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture-withholding" \
 *     SOFTWARE_HOUSE_VAT_ID=517108775 SOFTWARE_HOUSE_NAME='נאראבנד סטודיו בע"מ' npx vitest run src/__tests__/uniform-file-fixture-withholding.test.ts
 *
 * The frozen MUT-875 reference builder predates 1224, so this fixture is checked on its own fields, not byte for byte.
 */
const OUT = process.env.UNIFORM_FILE_FIXTURE_WHT_OUT;
const HOUSE = {
  registrationNumber: process.env.UNIFORM_FILE_REGISTRATION_NUMBER ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.registrationNumber,
  houseVatId: process.env.SOFTWARE_HOUSE_VAT_ID ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseVatId,
  houseName: process.env.SOFTWARE_HOUSE_NAME ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseName,
};
const ISSUER = { legalName: 'סטודיו לדוגמה בע״מ', vatId: '515151512', dealerType: 'COMPANY', address: 'שדרות יפו 12', city: 'נצרת', phone: '0501234567' };
const field = (line: string, start: number, width: number) => line.slice(start - 1, start - 1 + width);

describe('uniform file simulator fixture with withholding tax (MUT-1322, AC3)', () => {
  it('C100 1224 holds the withholding, D120 the money then the withholding (adding up to 1223), the journal balances on the withholding account', async () => {
    const h = accountantHarness({ uniformFileSoftware: HOUSE, paymentLines: true, withholdingTax: true });
    const owner = await person(h);
    for (const feature of ['invoicing', 'issuing_foreign_currency']) expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/${feature}`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const profileId = await businessOf(h, owner, 'Sample Studio');
    const on = owner.on(profileId);
    expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
    await h.store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-11-04', rate: '3.70100000', source: 'BOI', fetchedAt: new Date() }]);
    const client = async (body: Record<string, unknown>) => (await read(await h.app.request('/v1/customers', json(body, { ...on, ...idem() })))).id as string;
    const dealer = await client({ name: 'שירותי ענן הגליל בע״מ', taxId: '514713288', kind: 'BUSINESS' });
    const agency = await client({ name: 'وكالة الكرمل للتسويق', taxId: '513691451', kind: 'BUSINESS' });
    const issue = async (body: Record<string, unknown>) => {
      const res = await h.app.request('/v1/issued-documents', json({ language: 'he', documentDate: '2026-11-05', currency: 'ILS', ...body }, { ...on, ...idem() }));
      expect(res.status, `${String(body.docType)}: ${await res.clone().text()}`).toBe(201);
      return read(res);
    };
    const line = (description: string, unitPrice: string) => ({ description, kind: 'SERVICE', quantity: '1', unitPrice });

    // ₪10,000 (VAT included) tax invoice, paid by a receipt: ₪9,500 by bank, ₪500 withheld at 5%.
    const invoice = await issue({ docType: 'TAX_INVOICE', customerId: dealer, pricesIncludeVat: true, manualAllocation: { number: '123456780', forNumber: 1 }, lines: [line('פיתוח מערכת', '10000.00')] });
    const paid = await read(await h.app.request(`/v1/receivables/${invoice.receivableId}/settle-and-issue`, json({ paidAt: '2026-11-05', method: 'BANK', withholding: { percent: '5' } }, { ...on, ...idem() })));
    expect(paid.issue.document).toMatchObject({ docType: 'RECEIPT', gross: '10000.00', withheld: '500.00' });
    expect(paid.receivable).toMatchObject({ outstanding: '0.00' });
    // An invoice-receipt with 10% withheld, paid by cheque and cash, and a USD one with 5%.
    await issue({ docType: 'TAX_INVOICE_RECEIPT', customerId: agency, pricesIncludeVat: true, lines: [line('حملة تسويق رقمية', '2360.00')], withholding: { percent: '10' }, payments: [{ method: 'CASH', amount: '124.00', receivedOn: '2026-11-05' }, { method: 'BANK', amount: '2000.00', receivedOn: '2026-11-05' }] });
    await issue({ docType: 'TAX_INVOICE_RECEIPT', currency: 'USD', customerId: dealer, pricesIncludeVat: true, lines: [line('Cloud consulting', '1180.00')], withholding: { percent: '5' }, payment: { method: 'BANK', receivedOn: '2026-11-05' } });
    // Plain documents beside them.
    await issue({ docType: 'RECEIPT', documentDate: '2026-11-06', skipCustomer: true, payment: { method: 'CASH', receivedOn: '2026-11-06' }, lines: [line('תשלום', '350.00')] });

    const res = await h.app.request('/v1/issuing/uniform-file?from=2026-11-01&to=2026-11-06&lang=he', { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    const zip = new Uint8Array(await res.arrayBuffer());
    const entries = unzipSync(zip);
    const folder = Object.keys(entries).find((k) => k.endsWith('/INI.TXT'))!.replace(/\/INI\.TXT$/, '');
    const ini = Buffer.from(entries[`${folder}/INI.TXT`]!);
    const bkmv = Buffer.from(unzipSync(entries[`${folder}/BKMVDATA.zip`]!)['BKMVDATA.TXT']!);
    const records = bkmv.toString('latin1').split('\r\n').filter(Boolean);
    const c100 = records.filter((r) => r.startsWith('C100'));
    expect(c100).toHaveLength(5);
    const withheld = c100.map((r) => BigInt(field(r, 363, 12))).filter((v) => v > 0n).sort((a, b) => (a < b ? -1 : 1));
    // ₪236 (10% of 2,360), ₪218.36 (the shekel gross ₪4,367.18 less the shekel money ₪4,148.82), ₪500.
    expect(withheld).toEqual([21_836n, 23_600n, 50_000n]);
    // MUT-2306 (ADR-713): every 320/400's D120 lines add up to its 1223: the money, then the withholding as a line of its
    // own (1306 9, "other"). The Tax Authority simulator's totals check compares the two for receipts (2026-12-19).
    // C100 1203 type at 23 (3), 1204 number at 26 (20), 1223 at 348 (15); D120 1306 at 50 (1), 1312 at 104 (15).
    const key = (r: string) => `${field(r, 23, 3)}/${field(r, 26, 20).trim()}`;
    for (const header of c100.filter((r) => ['320', '400'].includes(field(r, 23, 3)))) {
      const lines = records.filter((r) => r.startsWith('D120') && key(r) === key(header));
      expect(lines.reduce((s, r) => s + BigInt(field(r, 104, 15)), 0n), key(header)).toBe(BigInt(field(header, 348, 15)));
      const wht = lines.filter((r) => field(r, 50, 1) === '9').map((r) => BigInt(field(r, 104, 15)));
      expect(wht, key(header)).toEqual(BigInt(field(header, 363, 12)) > 0n ? [BigInt(field(header, 363, 12))] : []);
    }
    // The journal balances, with the withholding account debited by every withholding.
    const b100 = records.filter((r) => r.startsWith('B100'));
    expect(b100.length).toBeGreaterThan(0);
    // 1364 account at 173 (15), 1366 side at 203 (1 debit), 1368 amount at 207 (15).
    const whtDebits = b100.filter((r) => field(r, 173, 15).trim() === 'WHTREC').map((r) => ({ side: field(r, 203, 1), amount: BigInt(field(r, 207, 15)) }));
    expect(whtDebits.map((d) => d.side)).toEqual(['1', '1', '1']);
    expect(whtDebits.reduce((s, d) => s + d.amount, 0n)).toBe(21_836n + 23_600n + 50_000n);
    expect(records.some((r) => r.startsWith('B110') && r.includes('WHTREC'))).toBe(true);
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, 'INI.TXT'), ini);
      writeFileSync(join(OUT, 'BKMVDATA.TXT'), bkmv);
      writeFileSync(join(OUT, 'OPENFRMT-fixture-withholding.zip'), zip);
    }
  });
});
