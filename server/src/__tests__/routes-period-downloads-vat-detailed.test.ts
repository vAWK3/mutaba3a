import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { periodDownloadStoreGuard } from '../auth/store-guard.js';
import { ADMIN, businessOf, idem, json, person, read, setIssuesElsewhere, shared, type Person } from './helpers/accountants.js';
import { downloadHarness, linkMint, mintRequest, receiptOn, streamRequest, type DownloadHarness } from './helpers/period-downloads.js';
import { reroleMember } from './helpers/roles.js';
import { linkOn, viewerOf } from './helpers/share-links.js';

/**
 * MUT-1323: the detailed VAT report (PCN874) as a period download, `type=vat-detailed`, through the real app: the months
 * name one VAT period of the profile, the ticket is offered only to an Israeli licensed dealer or company issuing in
 * MTB3A for an ended period (AC2), owners, bookkeepers and accountants download the same file (AC7), and the rows the
 * portal offers it on (period status, the desk) name the latest ended period. Clock at T0 = 2026-11-06: a company files
 * monthly, so October 2026 has ended and November is open. The file's layout is pinned by pcn874/__tests__.
 */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const VAT_ID = '123456782';
const CUSTOMER_TAX_ID = '513257907';
const SUPPLIER = '516144813';
const STD17 = { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 };
const OCT = { type: 'vat-detailed', from: '2026-10', to: '2026-10' } as const;

function harness(overrides: Partial<AppDependencies> = {}): DownloadHarness {
  // MUT-710: issuing needs a session past the second step; `twoStep` makes person() sign in with it.
  return { ...downloadHarness({ twoFactorIssuingGate: true, vatDetailedReport: true, vatPeriodReminders: true, ...overrides }), twoStep: true as const } as DownloadHarness;
}

interface Dealer {
  owner: Person;
  profileId: string;
  on: Record<string, string>;
  customerId: string;
}

async function dealer(h: DownloadHarness, dealerType = 'COMPANY'): Promise<Dealer> {
  const owner = await person(h, { displayName: 'Basel Sader' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: VAT_ID, dealerType, city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', taxId: CUSTOMER_TAX_ID }, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string };
}

async function issue(h: DownloadHarness, d: Dealer, body: Record<string, unknown> = {}) {
  const res = await h.app.request(
    '/v1/issued-documents',
    json({ docType: 'TAX_INVOICE', documentDate: '2026-10-05', currency: 'ILS', language: 'he', customerId: d.customerId, lines: [{ description: 'פיתוח Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }], ...body }, { ...d.on, ...idem() }),
  );
  if (res.status !== 201) throw new Error(`issue failed: ${res.status} ${await res.text()}`);
  return read(res);
}

async function expense(h: DownloadHarness, d: Dealer, body: Record<string, unknown>, receipt = true) {
  const res = await h.app.request('/v1/expenses', json({ amount: '117.00', currency: 'ILS', occurredOn: '2026-10-12', vat: STD17, ...body }, { ...d.on, ...idem() }));
  if (res.status !== 201) throw new Error(`expense failed: ${res.status} ${await res.text()}`);
  const created = await read(res);
  if (receipt) await receiptOn(h, d.owner, d.profileId, created.id as string, PNG);
  return created;
}

/** October: one tax invoice, one receipt (never in the file), two receipted expenses (one without a supplier number), one without a receipt. */
async function october(h: DownloadHarness, d: Dealer) {
  await issue(h, d);
  await issue(h, d, { docType: 'RECEIPT', documentDate: '2026-10-06', payment: { method: 'CASH', receivedOn: '2026-10-06' } });
  await expense(h, d, { vendor: 'Print shop', vendorDetails: { registrationNo: SUPPLIER } });
  await expense(h, d, { vendor: 'Corner kiosk' });
  await expense(h, d, { vendor: 'Office Depot', vendorDetails: { registrationNo: SUPPLIER }, occurredOn: '2026-10-20' }, false);
}

async function mintVat(h: DownloadHarness, p: Person, profileId: string, q: Record<string, string> = OCT) {
  return mintRequest(h, p, profileId, q as never);
}

const reasonOf = async (res: Response) => (await read(res)).error as { code: string; details?: { reason?: string } };

async function fileOf(h: DownloadHarness, p: Person, profileId: string) {
  const res = await mintVat(h, p, profileId);
  expect(res.status).toBe(200);
  const minted = await read(res);
  return { minted, res: await streamRequest(h, { ticket: minted.ticket as string }) };
}

describe('MUT-1323: the detailed VAT report download', () => {
  it('the owner downloads October as PCN874: plain ASCII, sales and receipted inputs, the left-out expense counted (AC1, AC4, AC5)', async () => {
    const h = harness();
    const d = await dealer(h);
    await october(h, d);
    const { minted, res } = await fileOf(h, d.owner, d.profileId);
    expect(minted).toMatchObject({ type: 'vat-detailed', filename: `PCN874-${VAT_ID}-202610.txt`, vatDetailed: { period: '2026-M10', sales: 1, inputs: 1, excluded: 1 } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=us-ascii');
    expect(res.headers.get('x-excluded-expenses')).toBe('1');
    expect(res.headers.get('content-disposition')).toContain(`PCN874-${VAT_ID}-202610.txt`);
    const text = await res.text();
    const lines = text.split('\r\n').filter(Boolean);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(lines.map((l) => l[0])).toEqual(['O', 'S', 'T', 'X']);
    expect(lines[0]!.startsWith(`O${VAT_ID}202610`)).toBe(true);
    expect(lines[1]!.startsWith(`S${CUSTOMER_TAX_ID}20261005`)).toBe(true);
    expect(lines[2]!.startsWith(`T${SUPPLIER}20261012`)).toBe(true);
    expect(lines[3]).toBe(`X${VAT_ID}`);
    expect(res.headers.get('content-length')).toBe(String(text.length));
  });

  it('MUT-2799: a number added after issuing is on its sales line, and in the accountant’s file too', async () => {
    const h = harness();
    const d = await dealer(h);
    // A business client with no number on record: MTB3A could ask for none, so the invoice issues without one.
    const client = await read(await h.app.request('/v1/customers', json({ name: 'No Number Ltd.', kind: 'BUSINESS' }, { ...d.on, ...idem() })));
    const invoice = await issue(h, d, { customerId: client.id, lines: [{ description: 'פיתוח', kind: 'SERVICE', quantity: '1', unitPrice: '30000.00' }] });
    // The sales line's entry type, the buyer's number and the allocation number.
    const line = async (p: Person) => {
      const sale = (await (await fileOf(h, p, d.profileId)).res.text()).split('\r\n')[1]!;
      return [sale[0], sale.slice(1, 10), sale.slice(-9)];
    };
    expect(await line(d.owner)).toEqual(['L', '000000000', '000000000']);
    const added = await h.app.request(`/v1/issued-documents/${invoice.id as string}/allocation-number`, json({ allocationNumber: '123456789', customerTaxId: CUSTOMER_TAX_ID }, { ...d.on, ...idem() }));
    expect(added.status, JSON.stringify(await added.clone().json())).toBe(200);
    expect(await line(d.owner)).toEqual(['S', CUSTOMER_TAX_ID, '123456789']);
    expect(await line(await shared(h, d.owner, d.profileId))).toEqual(['S', CUSTOMER_TAX_ID, '123456789']);
  });

  it('MUT-2874: a client marked abroad after a late number lends the line no number', async () => {
    const h = harness();
    const d = await dealer(h);
    const client = await read(await h.app.request('/v1/customers', json({ name: 'No Number Ltd.', kind: 'BUSINESS' }, { ...d.on, ...idem() })));
    const invoice = await issue(h, d, { customerId: client.id, lines: [{ description: 'A', kind: 'SERVICE', quantity: '1', unitPrice: '30000.00' }] });
    expect((await h.app.request(`/v1/issued-documents/${invoice.id as string}/allocation-number`, json({ allocationNumber: '123456789' }, { ...d.on, ...idem() }))).status).toBe(200);
    const moved = await h.app.request(`/v1/customers/${client.id as string}`, json({ country: 'CY', taxId: CUSTOMER_TAX_ID }, { ...d.on, 'If-Match': `"${client.version as number}"` }, 'PATCH'));
    expect(moved.status, await moved.clone().text()).toBe(200);
    const sale = (await (await fileOf(h, d.owner, d.profileId)).res.text()).split('\r\n')[1]!;
    expect([sale[0], sale.slice(1, 10), sale.slice(-9)]).toEqual(['L', '000000000', '123456789']);
  });

  it('MUT-2870: a USD invoice and its credit note are in the shekels frozen at issue, whatever the rate is later; a USD expense stays out', async () => {
    const h = harness();
    const d = await dealer(h);
    expect((await h.app.request(`/admin/v1/users/${d.owner.userId}/features/issuing_foreign_currency`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const rate = (publishedOn: string, value: string) => h.store.representativeRates.putMany([{ currency: 'USD', publishedOn, rate: value, source: 'BOI' as const, fetchedAt: new Date() }]);
    await rate('2026-10-05', '3.7');
    const invoice = await issue(h, d, { currency: 'USD', lines: [{ description: 'A', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] });
    await issue(h, d, { docType: 'CREDIT_NOTE', currency: 'USD', documentDate: '2026-10-08', originalId: invoice.id, lines: [{ description: 'A', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] });
    await expense(h, d, { currency: 'USD', vendor: 'Abroad', vendorDetails: { registrationNo: SUPPLIER } });
    const first = await (await fileOf(h, d.owner, d.profileId)).res.text();
    await rate('2026-10-06', '4.5');
    const later = await fileOf(h, d.owner, d.profileId);
    expect(later.res.headers.get('x-excluded-expenses')).toBe('1');
    expect(await later.res.text()).toBe(first);
    const [header, ...lines] = first.split('\r\n').filter(Boolean);
    // ₪3,700 + ₪666, less ₪370 + ₪67 (66.60 rounded).
    expect(lines.slice(0, 2).map((l) => [l.slice(-29, -20), l.slice(-20, -19), l.slice(-19, -9)])).toEqual([['000000666', '+', '0000003700'], ['000000067', '-', '0000000370']]);
    expect(header).toContain('+00000003330+000000599');
    expect(lines).toHaveLength(3);
  });

  it('MUT-2890: a supplier said to be abroad is never an input line; one with no country is written as before', async () => {
    const h = harness();
    const d = await dealer(h);
    await expense(h, d, { vendor: 'Print shop', vendorDetails: { registrationNo: SUPPLIER } });
    const lines = async () => (await (await fileOf(h, d.owner, d.profileId)).res.text()).split('\r\n').filter((l) => l.startsWith('T'));
    const before = await lines();
    expect(before).toHaveLength(1);
    const vendors = await read(await h.app.request('/v1/vendors', { headers: d.on }));
    const id = (vendors.items as Array<{ id: string }>)[0]!.id;
    const set = (country: string | null) => h.app.request(`/v1/vendors/${id}`, { method: 'PATCH', headers: { ...d.on, 'Content-Type': 'application/json' }, body: JSON.stringify({ country }) });
    for (const [country, expected] of [['IL', before], ['CY', []], ['PS', []], [null, before]] as const) {
      expect((await set(country)).status).toBe(200);
      expect(await lines()).toEqual(expected);
    }
    expect((await set('cyprus')).status).toBe(422);
    expect((await set('XX')).status).toBe(422);
  });

  it('an accountant gets the same file; audited as period.vat_detailed_downloaded with the counts; the stream only reads (AC7)', async () => {
    const h = harness();
    const d = await dealer(h);
    await october(h, d);
    const acc = await shared(h, d.owner, d.profileId);
    const owner = await (await fileOf(h, d.owner, d.profileId)).res.text();
    const theirs = await (await fileOf(h, acc, d.profileId)).res.text();
    // Made on the same day (the header's generation date), so the files agree byte for byte.
    expect(theirs).toBe(owner);
    const rows = (await h.store.audit.listByOrganization(d.profileId, 100)).filter((e) => e.action === 'period.vat_detailed_downloaded');
    // Both rows carry the same clock time, so their order is not the test's to pin.
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.metadata)).toEqual(
      expect.arrayContaining([
        { type: 'vat-detailed', kind: 'member', period: '2026-M10', sales: 1, inputs: 1, excluded: 1 },
        { type: 'vat-detailed', kind: 'accountant', period: '2026-M10', sales: 1, inputs: 1, excluded: 1 },
      ]),
    );
    for (const kind of ['member', 'accountant'] as const) {
      const guard = periodDownloadStoreGuard(kind);
      for (const [repo, method] of [['issuing', 'getIssuer'], ['issuing', 'inRange'], ['vatPeriods', 'viewsOf'], ['vendors', 'listByIds'], ['expenses', 'list']] as const) expect(() => guard.assertCanCall(repo, method)).not.toThrow();
    }
  });

  it('a bookkeeper downloads it; a submitter and a share link never get the type (AC7)', async () => {
    const h = harness();
    const d = await dealer(h);
    await october(h, d);
    const bookkeeper = await person(h, { displayName: 'A bookkeeper' });
    await h.store.memberships.grant(bookkeeper.userId, d.profileId, h.now());
    await reroleMember(h.store, bookkeeper.userId, d.profileId, 'BOOKKEEPER');
    expect((await fileOf(h, bookkeeper, d.profileId)).res.status).toBe(200);
    const submitter = await person(h, { displayName: 'A submitter' });
    await h.store.memberships.grant(submitter.userId, d.profileId, h.now());
    await reroleMember(h.store, submitter.userId, d.profileId, 'SUBMITTER');
    expect((await mintVat(h, submitter, d.profileId)).status).not.toBe(200);
    const link = await linkOn(h, d.owner, d.profileId);
    const viewer = await viewerOf(h, link.token);
    expect((await linkMint(h, { viewerToken: viewer, type: 'vat-detailed' })).status).toBe(422);
  });

  it('refuses with a reason: a period not ended, months that are not one period, issuing elsewhere, an exempt dealer, no issuer (AC2)', async () => {
    const h = harness();
    const d = await dealer(h);
    for (const [q, reason] of [
      [{ ...OCT, from: '2026-11', to: '2026-11' }, 'PERIOD_OPEN'],
      [{ ...OCT, from: '2026-09', to: '2026-10' }, 'NOT_A_VAT_PERIOD'],
    ] as const) {
      const res = await mintVat(h, d.owner, d.profileId, q);
      expect(res.status).toBe(422);
      expect(await reasonOf(res)).toMatchObject({ code: 'NOT_AVAILABLE', details: { reason } });
    }
    await setIssuesElsewhere(h, d.owner, d.profileId, true);
    expect(await reasonOf(await mintVat(h, d.owner, d.profileId))).toMatchObject({ details: { reason: 'ISSUES_ELSEWHERE' } });

    const exempt = await dealer(h, 'EXEMPT');
    expect(await reasonOf(await mintVat(h, exempt.owner, exempt.profileId))).toMatchObject({ code: 'NOT_AVAILABLE', details: { reason: 'NOT_LICENSED_DEALER' } });
    const plain = await person(h);
    expect(await reasonOf(await mintVat(h, plain, plain.personalId))).toMatchObject({ code: 'NOT_AVAILABLE', details: { reason: 'NOT_LICENSED_DEALER' } });
  });

  it('a licensed dealer files bimonthly: September and October together, never one month alone', async () => {
    const h = harness();
    const d = await dealer(h, 'LICENSED');
    await issue(h, d, { documentDate: '2026-09-14' });
    const res = await mintVat(h, d.owner, d.profileId, { ...OCT, from: '2026-09', to: '2026-10' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ filename: `PCN874-${VAT_ID}-202609.txt`, vatDetailed: { period: '2026-B5', sales: 1 } });
    expect(await reasonOf(await mintVat(h, d.owner, d.profileId))).toMatchObject({ details: { reason: 'NOT_A_VAT_PERIOD' } });
  });

  it('with VAT_DETAILED_REPORT off the type is refused at the mint, and a ticket minted while on dies at the stream', async () => {
    const off = harness({ vatDetailedReport: false });
    const d = await dealer(off);
    const res = await mintVat(off, d.owner, d.profileId);
    expect(res.status).toBe(422);
    expect(await reasonOf(res)).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'type' } });
    expect((await read(await off.app.request(`/v1/profiles/${d.profileId}/period-status`, { headers: d.owner.auth }))).vatDetailed).toBeNull();

    const on = harness();
    const e = await dealer(on);
    const { ticket } = await read(await mintVat(on, e.owner, e.profileId));
    const sameStore = harness({ store: on.store, vatDetailedReport: false });
    expect((await streamRequest(sameStore, { ticket: ticket as string })).status).toBe(404);
  });

  it('period status and the desk name the latest ended period it is offered for, and nothing otherwise', async () => {
    const h = harness();
    const d = await dealer(h);
    const status = await read(await h.app.request(`/v1/profiles/${d.profileId}/period-status`, { headers: d.owner.auth }));
    expect(status.vatDetailed).toEqual({ key: '2026-M10', from: '2026-10', to: '2026-10' });
    const acc = await shared(h, d.owner, d.profileId);
    const desk = await read(await h.app.request('/v1/clients/vat-periods', { headers: acc.auth }));
    expect(desk.items.find((i: { profileId: string }) => i.profileId === d.profileId).vatDetailed).toEqual({ key: '2026-M10', from: '2026-10', to: '2026-10' });

    await setIssuesElsewhere(h, d.owner, d.profileId, true);
    expect((await read(await h.app.request(`/v1/profiles/${d.profileId}/period-status`, { headers: d.owner.auth }))).vatDetailed).toBeNull();
    expect((await read(await h.app.request('/v1/clients/vat-periods', { headers: acc.auth }))).items[0].vatDetailed).toBeNull();
  });
});
