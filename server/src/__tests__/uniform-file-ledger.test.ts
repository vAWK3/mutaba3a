import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { UNIFORM_FILE_HOUSE_PLACEHOLDER } from '../jurisdictions/il/uniform-file/export.js';
import { LAYOUTS, type RecordCode } from '../jurisdictions/il/uniform-file/layout.js';
import { enableMemoryPosting, memoryJournalOf } from '../repositories/memory-gl-posting.js';
import { ADMIN, accountantHarness, businessOf, idem, JOB, json, person, read, shared } from './helpers/accountants.js';

/**
 * MUT-1289 (ADR-564 d11): with books open the uniform file carries them: B100 the journal as posted, B110 the chart with the
 * trial balance's own figures. Today is 2026-11-06.
 *
 * The fixture for the Tax Authority's simulator is written with UNIFORM_FILE_FIXTURE_OUT=<dir>, like uniform-file-fixture.test.ts:
 *   UNIFORM_FILE_FIXTURE_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture-ledger" npx vitest run src/__tests__/uniform-file-ledger.test.ts
 */
const OUT = process.env.UNIFORM_FILE_FIXTURE_OUT;
const HOUSE = {
  registrationNumber: process.env.UNIFORM_FILE_REGISTRATION_NUMBER ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.registrationNumber,
  houseVatId: process.env.SOFTWARE_HOUSE_VAT_ID ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseVatId,
  houseName: process.env.SOFTWARE_HOUSE_NAME ?? UNIFORM_FILE_HOUSE_PLACEHOLDER.houseName,
};
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '515151512', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function setup(posting = true) {
  const h = accountantHarness({ generalLedger: posting ? { activateWithoutReplay: true } : { accountantOpens: true }, accountantWrite: true, uniformFileSoftware: HOUSE });
  if (posting) enableMemoryPosting(h.store, { now: h.now });
  else h.store.generalLedger.journal = memoryJournalOf(h.store);
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const ok = async (res: Response | Promise<Response>) => {
    const answer = await res;
    expect(answer.status, await answer.clone().text()).toBeLessThan(300);
    return read(answer);
  };
  await ok(h.app.request('/v1/issuer', json(ISSUER, on, 'PUT')));
  await ok(h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT')));
  const accountant = await shared(h, owner, profileId);
  const grants = await ok(h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  await ok(h.app.request(`/v1/profiles/${profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: true }, owner.auth, 'PUT')));
  const ledger = (path: string, body?: unknown) => ok(h.app.request(`/v1/clients/${profileId}/ledger${path}`, body === undefined ? { headers: accountant.auth } : json(body, { ...accountant.auth, ...idem() })));
  const post = (path: string, body: unknown) => ok(h.app.request(path, json(body, { ...on, ...idem() })));
  const issue = (body: Record<string, unknown>) => post('/v1/issued-documents', { currency: 'ILS', language: 'he', ...body });
  const customer = (await post('/v1/customers', { name: 'שירותי ענן הגליל', taxId: '514713288' })).id as string;
  const file = async (from: string, to: string) => {
    const res = await h.app.request(`/v1/issuing/uniform-file?from=${from}&to=${to}&lang=en`, { headers: on });
    expect(res.status, await res.clone().text()).toBe(200);
    const all = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const at = (name: string) => all[Object.keys(all).find((k) => k.endsWith(name))!]!;
    const bkmv = Buffer.from(unzipSync(at('/BKMVDATA.zip'))['BKMVDATA.TXT']!);
    const records = bkmv.toString('latin1').split('\r\n').filter(Boolean).map(fieldsOf);
    return { records, of: (code: RecordCode) => records.filter((r) => r.code === code), bkmv, ini: Buffer.from(at('/INI.TXT')), report: Buffer.from(at('report.html')).toString('utf8') };
  };
  return { h, on, owner, profileId, ledger, post, issue, customer, file };
}

/** A record's fields by the spec's numbers, trimmed. */
function fieldsOf(record: string): { code: string; f: (field: number) => string } {
  const code = record.slice(0, 4) as RecordCode;
  const values = new Map<number, string>();
  let at = 0;
  for (const { field, width } of LAYOUTS[code]) {
    values.set(field, record.slice(at, at + width).trim());
    at += width;
  }
  expect(record.length, code).toBe(at);
  return { code, f: (field) => values.get(field)! };
}
const minor = (text: string) => BigInt(text.replace('+', ''));
const agorot = (text: string) => BigInt(Math.round(Number(text) * 100));
const lineOf = (unitPrice: string, description = 'ייעוץ') => ({ description, kind: 'SERVICE', quantity: '1', unitPrice });

type File = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['file']>>;
/** Every transaction balances, and each account's movement is what its B100 lines add up to. */
function expectWhole(file: File) {
  const perEntry = new Map<string, bigint>();
  const moved = new Map<string, { debit: bigint; credit: bigint }>();
  for (const { f } of file.of('B100')) {
    const debit = f(1366) === '1';
    perEntry.set(f(1353), (perEntry.get(f(1353)) ?? 0n) + (debit ? minor(f(1368)) : -minor(f(1368))));
    const sum = moved.get(f(1364)) ?? { debit: 0n, credit: 0n };
    if (debit) sum.debit += minor(f(1368));
    else sum.credit += minor(f(1368));
    moved.set(f(1364), sum);
  }
  expect([...perEntry.values()].every((v) => v === 0n)).toBe(true);
  const rows = new Map(file.of('B110').map(({ f }) => [f(1403), f]));
  for (const [key, sum] of moved) expect([minor(rows.get(key)!(1415)), minor(rows.get(key)!(1416))], key).toEqual([sum.debit, sum.credit]);
  // Every document's customer has its account.
  for (const { f } of file.of('C100')) expect(rows.has(f(1225)) || f(1225) === '', f(1225)).toBe(true);
}
async function expectTrialBalance(s: Awaited<ReturnType<typeof setup>>, file: File, from: string, to: string) {
  const trial = await s.ledger(`/reports/trial-balance?from=${from}&to=${to}`);
  const codes = new Set(trial.rows.map((r: { code: string }) => r.code));
  const sums = new Map<string, [bigint, bigint, bigint]>();
  for (const { f } of file.of('B110')) {
    const code = codes.has(f(1403)) ? f(1403) : '1300';
    const sum = sums.get(code) ?? [0n, 0n, 0n];
    sums.set(code, [sum[0] + minor(f(1414)), sum[1] + minor(f(1415)), sum[2] + minor(f(1416))]);
  }
  for (const r of trial.rows as Array<{ code: string; opening: string; debit: string; credit: string }>) {
    const expected = [agorot(r.opening), agorot(r.debit), agorot(r.credit)];
    if (expected.some((v) => v !== 0n)) expect(sums.get(r.code), r.code).toEqual(expected);
  }
}

describe('the uniform file from the stored books (MUT-1289)', () => {
  it('carries the journal as posted, the chart with form 6111 lines, and the trial balance’s figures', async () => {
    const s = await setup();
    await s.ledger('/books', {});
    const invoice = await s.issue({ docType: 'TAX_INVOICE', documentDate: '2026-10-05', customerId: s.customer, lines: [lineOf('1000.00')] });
    await s.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-10-06', customerId: s.customer, payment: { method: 'CASH', receivedOn: '2026-10-06' }, lines: [lineOf('200.00')] });
    const credit = await s.issue({ docType: 'CREDIT_NOTE', documentDate: '2026-10-07', customerId: s.customer, originalId: invoice.id, lines: [lineOf('100.00')] });
    await s.post('/v1/expenses', { amount: '118.00', currency: 'ILS', occurredOn: '2026-10-08', vendor: 'Paz', paidWith: 'BANK' });
    const { items } = await s.ledger('/accounts');
    const id = (code: string) => items.find((a: { code: string }) => a.code === code).id;
    await s.ledger('/entries', { entryDate: '2026-10-31', memo: 'استهلاك المعدات', lines: [{ accountId: id('5600'), debit: '50.00', currency: 'ILS' }, { accountId: id('1200'), credit: '50.00', currency: 'ILS' }] });

    const file = await s.file('2026-10-01', '2026-10-31');
    expectWhole(file);
    await expectTrialBalance(s, file, '2026-10-01', '2026-10-31');
    const accounts = new Map(file.of('B110').map(({ f }) => [f(1403), f]));
    expect(['5600', '1200', '4000'].map((code) => Number(accounts.get(code)!(1417)))).toEqual([3580, 7110, 1030]);
    // The open invoice is income already: the books are accrual.
    expect(minor(accounts.get('4000')!(1416))).toBe(120_000n);
    // An entry names its document; a credit note's names the invoice it credits too.
    const refs = file.of('B100').map(({ f }) => [Number(f(1358)), f(1357), Number(f(1360)), f(1359)].join(' '));
    expect(refs).toContain(`305 ${invoice.number} 0 `);
    expect(refs).toContain(`330 ${credit.number} 305 ${invoice.number}`);
    expect(file.report).toContain('Trial balance');
  });

  it('opens with what came before, and a closed month exported again after a late payment is the same', async () => {
    const s = await setup();
    await s.ledger('/books', {});
    const invoice = await s.issue({ docType: 'TAX_INVOICE', documentDate: '2026-09-05', customerId: s.customer, lines: [lineOf('1000.00')] });
    await s.issue({ docType: 'TAX_INVOICE', documentDate: '2026-10-05', customerId: s.customer, lines: [lineOf('300.00')] });
    await s.post('/v1/close', { month: '2026-10' });
    const books = (file: File) => ['B100', 'B110'].map((code) => file.of(code as RecordCode).map(({ f }) => LAYOUTS[code as RecordCode].map(({ field }) => f(field)).join('|')));
    const before = await s.file('2026-10-01', '2026-10-31');
    await expectTrialBalance(s, before, '2026-10-01', '2026-10-31');
    expect(minor(before.of('B110').find(({ f }) => f(1403) === '4000')!.f(1414))).toBe(-100_000n);
    await s.issue({ docType: 'RECEIPT', documentDate: '2026-11-06', customerId: s.customer, appliesToDocumentId: invoice.id, payment: { method: 'BANK', receivedOn: '2026-11-06' }, lines: [lineOf('1180.00', 'תשלום')] });
    expect((await s.ledger('/entries?sourceType=payment')).items).toHaveLength(1);
    expect(books(await s.file('2026-10-01', '2026-10-31'))).toEqual(books(before));
  });

  it('reads the records as before for a range that starts earlier than the books, and on a business with none', async () => {
    const s = await setup(false);
    await s.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2025-12-30', customerId: s.customer, payment: { method: 'CASH', receivedOn: '2025-12-30' }, lines: [lineOf('100.00')] });
    await s.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-10-06', customerId: s.customer, payment: { method: 'CASH', receivedOn: '2026-10-06' }, lines: [lineOf('200.00')] });
    const keys = (file: File) => file.of('B110').map(({ f }) => f(1403));
    const plain = await s.file('2025-12-01', '2026-10-31');
    expect(keys(plain)).toContain('CASH');
    await s.ledger('/books', {});
    // Still being brought in: not the books' to answer yet.
    expect(keys(await s.file('2026-01-01', '2026-10-31'))).toContain('CASH');
    await s.h.app.request('/jobs/v1/background/run', { method: 'POST', headers: JOB });
    expect(keys(await s.file('2025-12-01', '2026-10-31'))).toEqual(keys(plain));
    const stored = await s.file('2026-01-01', '2026-10-31');
    expect(keys(stored)).toContain('1100');
    expect(keys(stored)).not.toContain('CASH');
    expectWhole(stored);
    // The opening entry is the opening balance: December's cash, and its income in retained earnings.
    const opening = new Map(stored.of('B110').map(({ f }) => [f(1403), minor(f(1414))]));
    expect([opening.get('1100'), opening.get('3800'), opening.get('4000')]).toEqual([11_800n, -10_000n, 0n]);
    await expectTrialBalance(s, stored, '2026-01-01', '2026-10-31');
  });

  it('a year of every document type makes the simulator’s fixture: over 2,000 records, under 4 MB', { timeout: 120_000 }, async () => {
    const s = await setup(false);
    const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
    for (let d = 0; d < 300; d += 1) {
      const documentDate = day(d);
      const invoice = await s.issue({ docType: 'TAX_INVOICE', documentDate, customerId: s.customer, lines: [lineOf(`${100 + (d % 9) * 35}.50`, `פיתוח ${d}`), lineOf('80.00', 'تصميم')] });
      if (d % 2 === 0) await s.issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate, ...(d % 4 ? { customerId: s.customer } : { walkIn: { name: 'סמי' } }), payment: { method: d % 4 ? 'BANK' : 'CASH', receivedOn: documentDate }, lines: [lineOf('250.00')] });
      if (d % 5 === 0) await s.issue({ docType: 'CREDIT_NOTE', documentDate, customerId: s.customer, originalId: invoice.id, lines: [lineOf('20.00', 'זיכוי')] });
      if (d % 3 === 0) await s.issue({ docType: 'RECEIPT', documentDate, skipCustomer: true, payment: { method: 'CASH', receivedOn: documentDate }, lines: [lineOf('350.00', 'תשלום')] });
      if (d % 2 === 1) await s.post('/v1/expenses', { amount: '59.00', currency: 'ILS', occurredOn: documentDate, vendor: d % 3 ? 'ספק א' : 'مورد ب', paidWith: 'CASH' });
    }
    await s.ledger('/books', {});
    expect(await read(await s.h.app.request('/jobs/v1/background/run', { method: 'POST', headers: JOB }))).toMatchObject({ finished: 1, failed: 0 });
    const file = await s.file(day(0), day(299));
    expect(file.records.length).toBeGreaterThanOrEqual(2_000);
    expect(file.bkmv.length).toBeLessThan(4 * 1024 * 1024);
    expectWhole(file);
    await expectTrialBalance(s, file, day(0), day(299));
    // Records number themselves from 1, and the last one counts them.
    expect(Number(file.of('Z900')[0]!.f(1155))).toBe(file.records.length);
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, 'BKMVDATA.TXT'), file.bkmv);
      writeFileSync(join(OUT, 'INI.TXT'), file.ini);
    }
  });
});
