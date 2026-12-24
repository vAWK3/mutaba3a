import { describe, expect, it } from 'vitest';
import type { ClientFeeEvents } from '../client-fees/fees.js';
import { deskKey } from '../client-records/records.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1727 (epic MUT-1368, ADR-512, design §17.2): an accountant office bills its client books on its own books. A fee
 * (monthly, every two months, yearly) posts owed income to the client's linked customer per period, once; a one-off
 * service is owed income too; billing lists every client's fee, next billing and owed. Never a document.
 */
type H = AccountantHarness;
const NOV_6 = new Date('2026-11-06T09:00:00Z');

function harness(options: { office?: boolean; fees?: boolean } = {}) {
  const events: string[] = [];
  const recorder: ClientFeeEvents = {
    feeSet: (e) => void events.push(`set:${e.cadence}`),
    feeBilled: (e) => void events.push(`billed:${e.cadence}`),
    chargeAdded: () => void events.push('charge'),
  };
  const h = accountantHarness({ accountantOffice: options.office ?? true, clientFees: options.fees ?? true, clientFeeEvents: recorder });
  h.setNow(NOV_6);
  return Object.assign(h, { events });
}

const newOffice = async (h: H, p: Person) => {
  const res = await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, p.auth, 'PUT'));
  expect(res.status).toBe(200);
  return (await read(res)).office.profileId as string;
};

/** A client book on an office's desk, linked to a customer on the office's books (MUT-1726). */
async function officeClient(h: H) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  const accountant = await shared(h, owner, profileId);
  const officeId = await newOffice(h, accountant);
  const customerId = (await h.store.clientRecords.get(deskKey(accountant.userId, officeId, true), profileId))!.customerId!;
  await h.store.vatRates.upsert(officeId, 1800, '2020-01-01', h.now());
  return { owner, profileId, accountant, officeId, customerId };
}

const fee = (amount: string, cadence: string, startMonth: string, billingDay = 1) => ({ fee: { amount, currency: 'ILS', cadence, startMonth, billingDay } });
const putFee = (h: H, p: Person, profileId: string, body: unknown) => h.app.request(`/v1/clients/${profileId}/fee`, json(body, p.auth, 'PUT'));
type Row = { profileId: string; fee: Record<string, unknown> | null; owed: Array<{ currency: string; balance: string }> | null };
const billing = async (h: H, p: Person) => (await read(await h.app.request('/v1/clients/billing', { headers: p.auth }))).clients as Row[];
const chargesOf = async (h: H, officeId: string, agreementId: string) => (await h.store.agreements.listCharges(officeId, agreementId)).map((c) => c.serviceMonth);
const owedNet = async (h: H, officeId: string, customerId: string) => {
  const page = await h.store.receivables.list(officeId, { customerId }, { limit: 100, cursor: null });
  return page.items.map((r) => r.netMinor);
};

describe('flags', () => {
  it('CLIENT_FEES off, or ACCOUNTANT_OFFICE off: every client-fee route is 404', async () => {
    for (const options of [{ fees: false }, { office: false }]) {
      const h = harness(options);
      const p = await person(h);
      expect((await h.app.request('/v1/clients/billing', { headers: p.auth })).status).toBe(404);
      expect((await putFee(h, p, '00000000-0000-4000-8000-000000000000', fee('100.00', 'MONTHLY', '2026-11'))).status).toBe(404);
    }
  });
});

describe('PUT /v1/clients/{id}/fee', () => {
  it('a monthly fee posts each month already due, once, to the linked customer; the same fee again changes nothing', async () => {
    const h = harness();
    const { profileId, accountant, officeId, customerId } = await officeClient(h);
    const res = await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-09'));
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.fee).toMatchObject({ amount: '1000.00', currency: 'ILS', cadence: 'MONTHLY', startMonth: '2026-09', billingDay: 1, nextBillingDate: '2026-12-01' });
    expect(await chargesOf(h, officeId, body.fee.agreementId)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(await owedNet(h, officeId, customerId)).toEqual([100000n, 100000n, 100000n]);
    expect((await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-09')))).fee.agreementId).toBe(body.fee.agreementId);
    expect((await read(await h.app.request(`/v1/clients/${profileId}/fee`, { headers: accountant.auth }))).fee.agreementId).toBe(body.fee.agreementId);
    expect(await chargesOf(h, officeId, body.fee.agreementId)).toHaveLength(3);
    expect(h.events).toEqual(['set:monthly', 'billed:monthly', 'billed:monthly', 'billed:monthly']);
  });

  it('every two months and yearly: one charge per period, across the year boundary', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const bi = await read(await putFee(h, accountant, profileId, fee('500.00', 'BIMONTHLY', '2026-01')));
    expect(await chargesOf(h, officeId, bi.fee.agreementId)).toEqual(['2026-01', '2026-03', '2026-05', '2026-07', '2026-09', '2026-11']);
    expect(bi.fee.nextBillingDate).toBe('2027-01-01');

    const h2 = harness();
    const c2 = await officeClient(h2);
    const yearly = await read(await putFee(h2, c2.accountant, c2.profileId, fee('6000.00', 'YEARLY', '2025-12', 10)));
    expect(await chargesOf(h2, c2.officeId, yearly.fee.agreementId)).toEqual(['2025-12']);
    expect(yearly.fee.nextBillingDate).toBe('2026-12-10');
    h2.setNow(new Date('2026-12-10T09:00:00Z'));
    await billing(h2, c2.accountant);
    await billing(h2, c2.accountant);
    expect(await chargesOf(h2, c2.officeId, yearly.fee.agreementId)).toEqual(['2025-12', '2026-12']);
  });

  it('a new amount starts after what the current fee covered; charges already posted keep their amount', async () => {
    const h = harness();
    const { profileId, accountant, officeId, customerId } = await officeClient(h);
    const first = await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-10')));
    const covered = await putFee(h, accountant, profileId, fee('1500.00', 'MONTHLY', '2026-11'));
    expect(covered.status).toBe(422);
    expect((await read(covered)).error.details).toMatchObject({ reason: 'START_MONTH_COVERED', from: '2026-12' });
    const second = await read(await putFee(h, accountant, profileId, fee('1500.00', 'MONTHLY', '2026-12')));
    expect(second.fee.agreementId).not.toBe(first.fee.agreementId);
    h.setNow(new Date('2027-01-02T09:00:00Z'));
    await billing(h, accountant);
    expect(await chargesOf(h, officeId, first.fee.agreementId)).toEqual(['2026-10', '2026-11']);
    expect(await chargesOf(h, officeId, second.fee.agreementId)).toEqual(['2026-12', '2027-01']);
    expect(await owedNet(h, officeId, customerId)).toEqual([100000n, 100000n, 150000n, 150000n]);
  });

  it('null stops the fee: nothing more is charged, what was posted stays', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const set = await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-11')));
    const stopped = await putFee(h, accountant, profileId, { fee: null });
    expect(stopped.status).toBe(200);
    expect((await read(stopped)).fee).toBeNull();
    h.setNow(new Date('2027-02-02T09:00:00Z'));
    expect((await billing(h, accountant))[0]!.fee).toBeNull();
    expect(await chargesOf(h, officeId, set.fee.agreementId)).toEqual(['2026-11']);
    expect(h.events).toContain('set:none');
  });

  it('refuses a client that is not linked (422) and one the person does not open (404)', async () => {
    const h = harness();
    const { profileId, accountant, owner } = await officeClient(h);
    expect((await h.app.request(`/v1/clients/${profileId}/customer-link`, json({ customerId: null }, accountant.auth, 'PUT'))).status).toBe(200);
    const unlinked = await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-11'));
    expect(unlinked.status).toBe(422);
    expect((await read(unlinked)).error.details.reason).toBe('CLIENT_NOT_LINKED');
    expect((await putFee(h, owner, profileId, fee('1000.00', 'MONTHLY', '2026-11'))).status).toBe(404);
  });
});

describe('POST /v1/clients/{id}/charges and GET /v1/clients/billing', () => {
  it('a one-off service is owed by the client’s customer; billing shows the fee, next billing and owed', async () => {
    const h = harness();
    const { profileId, accountant, officeId, customerId } = await officeClient(h);
    await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-11', 5));
    const res = await h.app.request(`/v1/clients/${profileId}/charges`, json({ amount: '250.00', label: 'Annual report', date: '2026-11-06' }, { ...accountant.auth, ...idem() }));
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ profileId, currency: 'ILS', label: 'Annual report', date: '2026-11-06' });
    expect((await owedNet(h, officeId, customerId)).sort()).toEqual([100000n, 25000n].sort());
    const rows = await billing(h, accountant);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ profileId, name: 'Haddad Studio', customerId, fee: { cadence: 'MONTHLY', nextBillingDate: '2026-12-05' } });
    expect(rows[0]!.owed).toEqual([{ currency: 'ILS', balance: expect.any(String) }]);
    expect(h.events).toContain('charge');
  });

  it('a person with no office gets 404', async () => {
    const h = harness();
    const p = await person(h);
    expect((await h.app.request('/v1/clients/billing', { headers: p.auth })).status).toBe(404);
  });
});

describe('GET /v1/clients: what a client owes the office (MUT-1779)', () => {
  type DeskRow = { profileId: string; officeOwed: Array<{ currency: string; balance: string }> | null };
  const desk = async (h: H, p: Person) => (await read(await h.app.request('/v1/clients', { headers: p.auth }))).items as DeskRow[];

  it('a fee that came due is posted before the desk reads it: the desk row and the Fees tab show the same figure, billed once', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const set = await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-11')));
    h.setNow(new Date('2027-01-02T09:00:00Z'));
    const [row] = await desk(h, accountant);
    expect(row!.officeOwed).toEqual([{ currency: 'ILS', balance: '3540.00' }]);
    expect((await billing(h, accountant))[0]!.owed).toEqual(row!.officeOwed);
    expect((await desk(h, accountant))[0]!.officeOwed).toEqual(row!.officeOwed);
    expect(await chargesOf(h, officeId, set.fee.agreementId)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(h.events).toEqual(['set:monthly', 'billed:monthly', 'billed:monthly', 'billed:monthly']);
  });

  it('with CLIENT_FEES off the desk posts nothing', async () => {
    const h = harness({ fees: false });
    const { accountant, officeId, customerId, profileId } = await officeClient(h);
    const projectId = (await h.store.projects.create({ organizationId: officeId, customerId, name: 'Fees', currency: 'ILS' }, h.now())).id;
    const agreement = await h.store.agreements.create(
      { organizationId: officeId, projectId, customerId, type: 'RECURRING', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, amountMinor: 100000n, netMinor: 100000n, vatMinor: 18000n, grossMinor: 118000n, agreementDate: '2026-11-01', description: null, paymentTerms: 'IMMEDIATE', startMonth: '2026-11', billingDay: 1, endMonth: null, officeClientId: profileId, installments: [], approveProposal: null },
      h.now(),
    );
    expect((await desk(h, accountant))[0]!.officeOwed).toEqual([]);
    expect(await chargesOf(h, officeId, agreement.agreement.id)).toEqual([]);
  });
});

describe('PUT /v1/clients/{id}/fee: a price change is a new version of the same fee (MUT-1785, ADR-512)', () => {
  const agreementsOf = async (h: H, officeId: string) => (await h.store.agreements.list(officeId, { type: 'RECURRING' }, { limit: 50, cursor: null })).items;
  const versionsOf = async (h: H, officeId: string, agreementId: string) => (await h.store.agreements.listVersions(officeId, agreementId)).map((v) => [v.version, v.effectiveMonth, v.netMinor, v.grossMinor, v.billingDay, v.pricingBasis]);
  const chargedNet = async (h: H, officeId: string, agreementId: string) => (await h.store.agreements.listCharges(officeId, agreementId)).map((c) => [c.serviceMonth, c.netMinor, c.version]);
  const readFee = async (h: H, p: Person, profileId: string) => (await read(await h.app.request(`/v1/clients/${profileId}/fee`, { headers: p.auth }))).fee;

  it('a new amount mid-period keeps one fee: charged months keep the old price, the next one takes the new one; the same change again is a no-op', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const first = await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-10')));
    const id = first.fee.agreementId as string;
    const res = await putFee(h, accountant, profileId, fee('1500.00', 'MONTHLY', '2026-10'));
    expect(res.status).toBe(200);
    const changed = { agreementId: id, amount: '1500.00', startMonth: '2026-10', nextBillingDate: '2026-12-01' };
    expect((await read(res)).fee).toMatchObject(changed);
    expect((await read(await putFee(h, accountant, profileId, fee('1500.00', 'MONTHLY', '2026-10')))).fee).toMatchObject(changed);
    expect(await readFee(h, accountant, profileId)).toMatchObject(changed);
    expect((await agreementsOf(h, officeId)).map((a) => [a.id, a.status])).toEqual([[id, 'ACTIVE']]);
    expect(await versionsOf(h, officeId, id)).toEqual([[2, '2026-12', 150000n, 177000n, 1, 'VAT_EXCLUSIVE']]);
    h.setNow(new Date('2027-01-02T09:00:00Z'));
    await billing(h, accountant);
    await billing(h, accountant);
    expect(await chargedNet(h, officeId, id)).toEqual([['2026-10', 100000n, 1], ['2026-11', 100000n, 1], ['2026-12', 150000n, 2], ['2027-01', 150000n, 2]]);
    expect(h.events).toEqual(['set:monthly', 'billed:monthly', 'billed:monthly', 'set:monthly', 'billed:monthly', 'billed:monthly']);
  });

  it.each([
    ['every two months', 'BIMONTHLY', '2026-09', 1, '2027-01', new Date('2027-03-02T09:00:00Z'), [['2026-09', 100000n, 1], ['2026-11', 100000n, 1], ['2027-01', 150000n, 2], ['2027-03', 150000n, 2]]],
    ['yearly', 'YEARLY', '2025-12', 10, '2026-12', new Date('2027-12-10T09:00:00Z'), [['2025-12', 100000n, 1], ['2026-12', 150000n, 2], ['2027-12', 150000n, 2]]],
  ])('%s: the version takes effect at the next period, not the next month', async (_name, cadence, start, day, effective, later, charges) => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const id = (await read(await putFee(h, accountant, profileId, fee('1000.00', cadence, start, day)))).fee.agreementId as string;
    expect((await read(await putFee(h, accountant, profileId, fee('1500.00', cadence, start, day)))).fee.agreementId).toBe(id);
    expect((await versionsOf(h, officeId, id)).map((v) => v[1])).toEqual([effective]);
    h.setNow(later);
    await billing(h, accountant);
    expect(await chargedNet(h, officeId, id)).toEqual(charges);
  });

  it('before anything is charged the version takes effect at the start month; the last of two changes wins', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const id = (await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2027-01')))).fee.agreementId as string;
    await putFee(h, accountant, profileId, fee('1500.00', 'MONTHLY', '2027-01'));
    const last = await read(await putFee(h, accountant, profileId, fee('1600.00', 'MONTHLY', '2027-01', 5)));
    expect(last.fee).toMatchObject({ agreementId: id, amount: '1600.00', billingDay: 5, nextBillingDate: '2027-01-05' });
    expect((await versionsOf(h, officeId, id)).map((v) => [v[0], v[1]])).toEqual([[2, '2027-01'], [3, '2027-01']]);
    h.setNow(new Date('2027-01-06T09:00:00Z'));
    await billing(h, accountant);
    expect(await chargedNet(h, officeId, id)).toEqual([['2027-01', 160000n, 3]]);
  });

  it('the pricing basis alone is a version too: the next period splits the same amount VAT included', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const id = (await read(await putFee(h, accountant, profileId, fee('1180.00', 'MONTHLY', '2026-11')))).fee.agreementId as string;
    const res = await putFee(h, accountant, profileId, { fee: { ...fee('1180.00', 'MONTHLY', '2026-11').fee, pricingBasis: 'VAT_INCLUSIVE' } });
    expect((await read(res)).fee).toMatchObject({ agreementId: id, pricingBasis: 'VAT_INCLUSIVE' });
    expect(await versionsOf(h, officeId, id)).toEqual([[2, '2026-12', 100000n, 118000n, 1, 'VAT_INCLUSIVE']]);
  });

  it('a new cadence still stops the fee and starts another: no period charged twice', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const id = (await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-11')))).fee.agreementId as string;
    const next = await read(await putFee(h, accountant, profileId, fee('1800.00', 'BIMONTHLY', '2026-12')));
    expect(next.fee.agreementId).not.toBe(id);
    h.setNow(new Date('2027-02-02T09:00:00Z'));
    await billing(h, accountant);
    expect(await chargesOf(h, officeId, id)).toEqual(['2026-11']);
    expect(await chargesOf(h, officeId, next.fee.agreementId)).toEqual(['2026-12', '2027-02']);
  });

  it('after the client is linked to another customer, a change starts a new fee on that customer', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const id = (await read(await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-11')))).fee.agreementId as string;
    const other = await h.store.customers.create({ organizationId: officeId, name: 'Other payer', email: null, phone: null, notes: null }, h.now());
    expect((await h.app.request(`/v1/clients/${profileId}/customer-link`, json({ customerId: other.id }, accountant.auth, 'PUT'))).status).toBe(200);
    const next = await read(await putFee(h, accountant, profileId, fee('1500.00', 'MONTHLY', '2026-12')));
    expect(next.fee.agreementId).not.toBe(id);
    expect((await h.store.agreements.getById(officeId, next.fee.agreementId))!.customerId).toBe(other.id);
  });
});

describe('the office’s fee matter is hidden from its projects (MUT-1780)', () => {
  const as = (p: Person, officeId: string) => ({ ...p.auth, 'x-mutaba3a-profile': officeId });
  const get = async (h: H, p: Person, officeId: string, path: string) => read(await h.app.request(path, { headers: as(p, officeId) }));

  it('a fee and a charge go to one matter that the projects list never shows, even renamed; the charges stay on the customer and its statement', async () => {
    const h = harness();
    const { profileId, accountant, officeId, customerId } = await officeClient(h);
    await putFee(h, accountant, profileId, fee('1000.00', 'MONTHLY', '2026-11'));
    const matterId = (await h.store.receivables.list(officeId, { customerId }, { limit: 10, cursor: null })).items[0]!.projectId!;
    const matter = (await h.store.projects.getById(officeId, matterId))!;
    await h.store.projects.update(officeId, matterId, matter.version, { name: 'Renamed' }, h.now());
    const charge = await h.app.request(`/v1/clients/${profileId}/charges`, json({ amount: '250.00', label: 'Annual report' }, { ...accountant.auth, ...idem() }));
    expect(charge.status).toBe(201);
    await putFee(h, accountant, profileId, fee('900.00', 'BIMONTHLY', '2026-12'));
    const receivables = (await h.store.receivables.list(officeId, { customerId }, { limit: 10, cursor: null })).items;
    expect(receivables.map((r) => r.projectId)).toEqual([matterId, matterId]);
    expect((await get(h, accountant, officeId, '/v1/projects')).items).toEqual([]);
    const summary = await get(h, accountant, officeId, `/v1/summaries/customers/${customerId}`);
    expect(summary.currencies).toEqual([expect.objectContaining({ currency: 'ILS', outstanding: '1475.00', projects: [] })]);
    const statement = await h.app.request(`/v1/customers/${customerId}/statement?currency=ILS`, { headers: as(accountant, officeId) });
    expect(statement.status).toBe(200);
    const lines = JSON.stringify(await read(statement));
    for (const r of receivables) expect(lines).toContain(r.number);
  });
});
