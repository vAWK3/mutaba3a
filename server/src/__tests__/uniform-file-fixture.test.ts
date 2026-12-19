import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { UNIFORM_FILE_HOUSE_PLACEHOLDER } from '../jurisdictions/il/uniform-file/export.js';
import { expectStreamedFile } from './helpers/uniform-reference.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-569 (AC1): the fixture Basel uploads to the Tax Authority's simulator, which wants at least 2,000 records and a
 * BKMVDATA of at most 4 MB. A business issues a year of every document type through the real routes, with Hebrew,
 * Arabic and English customers and lines, discounts, VAT-inclusive and exempt lines, cash and bank payments, receipts
 * with no customer and credit notes. With UNIFORM_FILE_FIXTURE_OUT=<dir> the files are written there for the upload:
 *
 *   UNIFORM_FILE_FIXTURE_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture" \
 *   SOFTWARE_HOUSE_VAT_ID=517108775 SOFTWARE_HOUSE_NAME='נאראבנד סטודיו בע"מ' npx vitest run src/__tests__/uniform-file-fixture.test.ts
 *
 * The software house fields come from the same variables the API reads (config.ts), so the file carries the registering
 * owner (Narabnd Studio Ltd, MUT-700) without the code naming it; unset, the placeholders.
 */
const OUT = process.env.UNIFORM_FILE_FIXTURE_OUT;
const HOUSE = {
  registrationNumber: process.env.UNIFORM_FILE_REGISTRATION_NUMBER ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.registrationNumber,
  houseVatId: process.env.SOFTWARE_HOUSE_VAT_ID ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseVatId,
  houseName: process.env.SOFTWARE_HOUSE_NAME ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseName,
};
const DAYS = 365;
const ISSUER = { legalName: 'סטודיו לדוגמה בע״מ', vatId: '515151512', dealerType: 'COMPANY', address: 'שדרות יפו 12', city: 'נצרת', phone: '0501234567' };
const CUSTOMERS = [
  { name: 'שירותי ענן הגליל בע״מ', taxId: '514713288' },
  { name: 'شركة النور للتطوير', taxId: '039337761' },
  { name: 'Acme Digital Ltd.' },
  { name: 'محمد عبد الله' },
  { name: 'יוסי כהן ייעוץ' },
];
const LINES = ['פיתוח אפליקציה – ספרינט', 'تصميم واجهة المستخدم', 'Hosting and maintenance', 'ייעוץ טכני (שעות)', 'تدريب الفريق', 'SHAAM API integration'];

const day = (offset: number) => new Date(Date.UTC(2025, 10, 7 + offset)).toISOString().slice(0, 10);
const line = (i: number, over: Record<string, unknown> = {}) => ({ description: `${LINES[i % LINES.length]} ${i}`, kind: i % 4 === 0 ? 'GOODS' : 'SERVICE', quantity: String(1 + (i % 3)), unitPrice: `${100 + (i % 7) * 35}.50`, ...over });

async function business(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Sample Studio');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customers: string[] = [];
  for (const c of CUSTOMERS) {
    const res = await h.app.request('/v1/customers', json(c, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    customers.push((await read(res)).id);
  }
  return { on, customers, profileId, userId: owner.userId as string };
}

describe('uniform file simulator fixture (MUT-569, AC1)', () => {
  it('a year of every document type passes 2,000 records and stays under 4 MB', { timeout: 120_000 }, async () => {
    const h = accountantHarness({ uniformFileSoftware: HOUSE });
    h.setNow(new Date('2026-11-06T09:00:00Z'));
    const { on, customers, profileId, userId } = await business(h);
    const issue = async (body: Record<string, unknown>) => {
      const res = await h.app.request('/v1/issued-documents', json({ currency: 'ILS', language: 'he', ...body }, { ...on, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(201);
      return read(res);
    };

    const open: string[] = [];
    const requests: { id: string; customerId: string }[] = [];
    let n = 0;
    for (let d = 0; d < DAYS; d += 1) {
      const documentDate = day(d);
      const customerId = customers[d % customers.length]!;
      const invoice = await issue({
        docType: 'TAX_INVOICE',
        documentDate,
        customerId,
        pricesIncludeVat: d % 5 === 0,
        ...(d % 3 === 0 ? { discount: '25.00' } : {}),
        lines: [line(n++), line(n++, d % 6 === 0 ? { vatExempt: true } : { discount: '5.00' }), ...(d % 2 ? [line(n++)] : [])],
      });
      open.push(invoice.id);
      if (d % 2 === 0) {
        await issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate, customerId, payment: { method: d % 4 ? 'BANK' : 'CASH', receivedOn: documentDate }, lines: [line(n++), ...(d % 4 ? [line(n++)] : [])] });
      }
      if (d % 3 === 0) {
        await issue({ docType: 'RECEIPT', documentDate, ...(d % 6 ? { customerId } : { skipCustomer: true }), payment: { method: d % 2 ? 'BANK' : 'CASH', receivedOn: documentDate }, lines: [{ description: d % 2 ? 'تسديد دفعة' : 'תשלום', kind: 'SERVICE', quantity: '1', unitPrice: '350.00' }] });
      }
      if (d % 4 === 1 && open.length > 1) {
        await issue({ docType: 'CREDIT_NOTE', documentDate, customerId, originalId: open[open.length - 1], lines: [{ description: d % 8 === 1 ? 'خصم متفق عليه' : 'זיכוי מוסכם', kind: 'SERVICE', quantity: '1', unitPrice: '20.00' }] });
      }
      // MUT-662: a payment request (300) every week; every other one is paid a week later by an invoice-receipt that
      // points back to it (appliesToDocumentId), the rest stay unpaid.
      if (d % 7 === 2) {
        const last = requests.at(-1);
        if (last && requests.length % 2 === 1) {
          await issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate, customerId: last.customerId, appliesToDocumentId: last.id, payment: { method: 'BANK', receivedOn: documentDate }, lines: [{ description: d % 2 ? 'دفعة على طلب الدفع' : 'תשלום על דרישת תשלום', kind: 'SERVICE', quantity: '1', unitPrice: '150.00' }] });
        }
        const request = await issue({ docType: 'PAYMENT_REQUEST', documentDate, customerId, dueDate: day(d + 14), lines: [line(n++), line(n++)] });
        requests.push({ id: request.id, customerId });
      }
    }

    // MUT-1156: a year of expenses (about 300, some with VAT, some uncategorised, a few in dollars) for the journal.
    const categories = await Promise.all(['משרד', 'נסיעות', 'استضافة وخوادم'].map((name) => h.store.expenseCategories.create(profileId, { name, color: null }, h.now())));
    for (let i = 0; i < 300; i += 1) {
      const gross = BigInt(5_000 + (i % 11) * 1_300);
      const vat = i % 3 === 0 ? null : (gross * 18n) / 118n;
      await h.store.expenses.create(
        { organizationId: profileId, occurredOn: day(i + 5), amountMinor: gross, currency: i % 40 === 0 ? 'USD' : 'ILS', title: `Expense ${i}`, vendor: i % 2 ? 'ספק א' : 'مورد ب', categoryId: i % 4 === 3 ? null : categories[i % 3]!.id, customerId: null, projectId: null, notes: null, createdByUserId: userId, vatTreatment: vat === null ? null : 'STANDARD_RATED', vatRateBasisPoints: vat === null ? null : 1800, netMinor: vat === null ? null : gross - vat, vatMinor: vat, allocationNumber: null },
        h.now(),
      );
    }

    const res = await h.app.request(`/v1/issuing/uniform-file?from=${day(0)}&to=${day(DAYS - 1)}&lang=ar`, { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    const zip = new Uint8Array(await res.arrayBuffer());
    const entries = unzipSync(zip);
    const folder = Object.keys(entries).find((k) => k.endsWith('/INI.TXT'))!.replace(/\/INI\.TXT$/, '');
    const ini = Buffer.from(entries[`${folder}/INI.TXT`]!);
    const bkmv = Buffer.from(unzipSync(entries[`${folder}/BKMVDATA.zip`]!)['BKMVDATA.TXT']!);
    const records = bkmv.toString('latin1').split('\r\n').filter(Boolean);
    const codes = new Set(records.map((r) => r.slice(0, 4)));
    const types = new Set(records.filter((r) => r.startsWith('C100')).map((r) => r.slice(22, 25)));

    expect(records.length).toBeGreaterThanOrEqual(2_000);
    expect(bkmv.length).toBeLessThan(4 * 1024 * 1024);
    expect([...codes].sort()).toEqual(['A100', 'B100', 'B110', 'C100', 'D110', 'D120', 'M100', 'Z900']);
    expect([...types].sort()).toEqual(['300', '305', '320', '330', '400']);
    // Hebrew letters (0xE0–0xFA) in the names and lines, Arabic ones written in them.
    expect([...bkmv].some((b) => b >= 0xe0 && b <= 0xfa)).toBe(true);
    expect(Number(res.headers.get('x-uniform-file-records'))).toBe(records.length);
    // Every line adds up to the agora (field 1267 = 1264 × 1265 − 1266), VAT-inclusive lines included.
    for (const r of records.filter((x) => x.startsWith('D110'))) {
      const n = (start: number, width: number) => BigInt(r.slice(start - 1, start - 1 + width));
      expect((n(224, 17) * n(241, 15) + 5_000n) / 10_000n + n(256, 15), r.slice(0, 50)).toBe(n(271, 15));
    }

    // MUT-1156: double-entry books that balance, per transaction and in the trial balance.
    expect(ini.toString('latin1').slice(184, 186)).toBe('21');
    const b100 = records.filter((r) => r.startsWith('B100'));
    const b110 = records.filter((r) => r.startsWith('B110'));
    expect(b100.length).toBeGreaterThan(1_000);
    const perTransaction = new Map<string, bigint>();
    for (const r of b100) {
      expect(r.length).toBe(317);
      const amount = BigInt(r.slice(206, 221));
      perTransaction.set(r.slice(22, 32), (perTransaction.get(r.slice(22, 32)) ?? 0n) + (r[202] === '1' ? amount : -amount));
    }
    for (const [transaction, balance] of perTransaction) expect(balance, transaction).toBe(0n);
    const total = (start: number) => b110.reduce((sum, r) => sum + BigInt(r.slice(start, start + 15)), 0n);
    expect(total(292)).toBe(total(307));
    expect(total(277)).toBe(0n);

    // MUT-875: byte for byte the file the in-memory builder makes of the same documents, and again for a later range, whose opening balances come from the history.
    await expectStreamedFile(h.store, profileId, { zip, range: { from: day(0), to: day(DAYS - 1) }, producedAt: h.now(), house: HOUSE });
    const later = new Uint8Array(await (await h.app.request(`/v1/issuing/uniform-file?from=${day(200)}&to=${day(DAYS - 1)}&lang=he`, { headers: on })).arrayBuffer());
    const laterFile = await expectStreamedFile(h.store, profileId, { zip: later, range: { from: day(200), to: day(DAYS - 1) }, producedAt: h.now(), house: HOUSE });
    expect(laterFile.reference.trialBalance?.rows.some((r) => r.opening !== 0n)).toBe(true);

    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, 'INI.TXT'), ini);
      writeFileSync(join(OUT, 'BKMVDATA.TXT'), bkmv);
      writeFileSync(join(OUT, 'OPENFRMT-fixture.zip'), zip);
      writeFileSync(join(OUT, 'report.html'), entries['report.html']!);
    }
  });
});
