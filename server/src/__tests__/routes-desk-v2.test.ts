import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, receiptOnExpense, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-762 (accountant desk v2, `.claude/designs/accountant-desk-v2.md` parts A and D), through the real app: the
 * client row's owner email and phones, the last filed VAT period, the counts since it, and the two places a phone
 * number is set (the person's own, the accountant's note for a client).
 */
/** With MUTABA3A_TEST_DATABASE_URL the same scenarios run on Postgres (the counting SQL), else on the memory store. */
const dbUrl = process.env.MUTABA3A_TEST_DATABASE_URL;
const pg = dbUrl ? PrismaLedgerStore.connect(dbUrl) : null;
afterAll(() => pg?.disconnect());
const harness = () => accountantHarness(pg ? { store: pg as never } : {});
const clientsList = async (h: AccountantHarness, p: Person) => (await read(await h.app.request('/v1/clients', { headers: p.auth }))).items as Loose[];
const setOwnPhone = (h: AccountantHarness, p: Person, phone: string | null) => h.app.request('/v1/me/phone', json({ phone }, p.auth, 'PUT'));
const setNote = (h: AccountantHarness, acc: Person, profileId: string, contactPhone: string | null) => h.app.request(`/v1/clients/${profileId}`, json({ contactPhone }, acc.auth, 'PATCH'));
const me = async (h: AccountantHarness, p: Person) => read(await h.app.request('/v1/me', { headers: p.auth }));

async function firmProfile(h: AccountantHarness, owner: Person, name = 'Haddad Studio') {
  const profileId = await businessOf(h, owner, name);
  await h.store.organizations.setTeam(profileId, { enabled: true, ownerUserIds: [owner.userId] }, h.now(), { actorId: null, requestId: null });
  return profileId;
}

async function expense(h: AccountantHarness, p: Person, profileId: string, body: Record<string, unknown>, receipt = true): Promise<string> {
  const res = await h.app.request('/v1/expenses', json({ currency: 'ILS', title: 'Supplies', ...body }, { ...p.on(profileId), ...idem() }));
  if (res.status !== 201) throw new Error(`expense failed: ${res.status} ${await res.text()}`);
  const id = (await read(res)).id as string;
  if (receipt) await receiptOnExpense(h, p, profileId, id);
  return id;
}

async function owed(h: AccountantHarness, p: Person, profileId: string, occurredOn: string): Promise<string> {
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Rana' }, { ...p.on(profileId), ...idem() })));
  const res = await h.app.request('/v1/income', json({ kind: 'owed', amount: '80.00', currency: 'ILS', occurredOn, customerId: customer.id }, { ...p.on(profileId), ...idem() }));
  if (res.status !== 201) throw new Error(`owed failed: ${res.status} ${await res.text()}`);
  return (await read(res)).id as string;
}

async function received(h: AccountantHarness, p: Person, profileId: string, occurredOn: string): Promise<string> {
  const res = await h.app.request('/v1/income', json({ kind: 'received', amount: '50.00', currency: 'ILS', occurredOn }, { ...p.on(profileId), ...idem() }));
  if (res.status !== 201) throw new Error(`received failed: ${res.status} ${await res.text()}`);
  return (await read(res)).id as string;
}

/** The accountant confirms a period as filed (the store, as the review route does). */
async function fileWith(h: AccountantHarness, accountant: Person, profileId: string, periodKey: string) {
  await h.store.vatPeriods.announce({ organizationId: profileId, periodKey, at: h.now(), followUpDueAt: h.now() });
  expect(await h.store.vatPeriods.review({ organizationId: profileId, periodKey, userId: accountant.userId, decision: 'CONFIRMED', note: null, at: h.now(), followUpDueAt: null })).toBe('ok');
}

const VAT = { vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 } };

describe('the client row: owner contact, last filed period, counts since (part A)', () => {
  it('carries the owner email and phone, the accountant’s own note, and nothing filed yet', async () => {
    const h = harness();
    const owner = await person(h, { displayName: 'Basel Sader' });
    const profileId = await businessOf(h, owner);
    expect((await setOwnPhone(h, owner, '+972 50 123 4567')).status).toBe(200);
    const acc = await shared(h, owner, profileId);
    const [row] = await clientsList(h, acc);
    expect(row).toMatchObject({ profileId, ownerEmail: owner.email, ownerPhone: '+972 50 123 4567', contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, overdueBills: 0 });
  });

  it('counts receipts, invoices and the ones that cannot claim VAT since the last filed period, and a filing resets them', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await firmProfile(h, owner);
    const acc = await shared(h, owner, profileId);

    // Before the period ends: Sep-Oct 2026 is filed, so these three are behind the cutoff (2026-10-31).
    await expense(h, owner, profileId, { amount: '5900.00', occurredOn: '2026-10-20', ...VAT });
    await owed(h, owner, profileId, '2026-10-25');
    await received(h, owner, profileId, '2026-10-30');
    await fileWith(h, acc, profileId, '2026-B5');

    // After it: two receipts (one big with VAT and no allocation number), a receipt-less expense (not counted), an owed and a direct payment.
    await expense(h, owner, profileId, { amount: '5900.00', occurredOn: '2026-11-02', ...VAT });
    await expense(h, owner, profileId, { amount: '20.00', occurredOn: '2026-11-03' });
    await expense(h, owner, profileId, { amount: '30.00', occurredOn: '2026-11-04' }, false);
    await owed(h, owner, profileId, '2026-11-05');
    await received(h, owner, profileId, '2026-11-06');

    const [row] = await clientsList(h, acc);
    expect(row.lastFiled).toMatchObject({ kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 });
    expect(row).toMatchObject({ receiptsSince: 2, receiptsCantClaim: 1, invoicesSince: 2 });

    await fileWith(h, acc, profileId, '2026-B6');
    expect((await clientsList(h, acc))[0]).toMatchObject({ lastFiled: { firstMonth: 11, lastMonth: 12 }, receiptsSince: 0, receiptsCantClaim: 0, invoicesSince: 0 });
  });

  it('carries the overdue bills count: open bills past their due date, not paid, deleted or still due (MUT-1197)', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await firmProfile(h, owner);
    const acc = await shared(h, owner, profileId);
    const vendor = (await h.store.vendors.resolve({ organizationId: profileId, name: 'Supplier' }, h.now()))!;
    const bill = async (dueDate: string) => {
      const result = await h.store.bills.create(
        { organizationId: profileId, vendorId: vendor.id, vendor: vendor.canonicalName, currency: 'ILS', grossMinor: 1000n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, issueDate: '2020-01-01', dueDate, title: null, reference: null, notes: null, categoryId: null, createdByUserId: owner.userId, receiptId: null },
        h.now(),
        () => [],
      );
      if (result.kind !== 'created') throw new Error(result.kind);
      return result.bill;
    };
    expect((await clientsList(h, acc))[0]).toMatchObject({ overdueBills: 0 });
    await bill('2020-02-01');
    await bill('2020-03-01');
    await bill('2999-01-01');
    const gone = await bill('2020-04-01');
    await h.store.bills.softDelete(profileId, gone.id, h.now(), []);
    expect((await clientsList(h, acc))[0]).toMatchObject({ overdueBills: 2 });
  });

  it('a payment that settles an owed is counted once, with the owed', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const acc = await shared(h, owner, profileId);
    const id = await owed(h, owner, profileId, '2026-11-05');
    // Settle is the owner's one-step receipt: it posts the payment and allocates it to the owed.
    expect((await h.app.request(`/v1/receivables/${id}/settle`, json({}, { ...owner.on(profileId), ...idem() }))).status).toBe(201);
    expect((await clientsList(h, acc))[0].invoicesSince).toBe(1);
  });

  it('ended rows carry null for every desk field, and one call per store method serves every client', async () => {
    const h = harness();
    const acc = await person(h);
    for (let i = 0; i < 4; i++) {
      const owner = await person(h);
      await shared(h, owner, owner.personalId, acc);
    }
    const calls = { counts: 0, confirmed: 0 };
    const { entries, vatPeriods } = h.store;
    const counts = entries.clientDeskCounts;
    const confirmed = vatPeriods.confirmedOf;
    entries.clientDeskCounts = (...args) => (calls.counts++, counts.apply(entries, args));
    vatPeriods.confirmedOf = (...args) => (calls.confirmed++, confirmed.apply(vatPeriods, args));
    expect(await clientsList(h, acc)).toHaveLength(4);
    expect(calls).toEqual({ counts: 1, confirmed: 1 });
  });

  it('keeps /v1/me clients lean: none of the desk fields', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const acc = await shared(h, owner, profileId);
    const [row] = (await me(h, acc)).clients;
    for (const key of ['ownerEmail', 'ownerPhone', 'contactPhone', 'lastFiled', 'invoicesSince', 'receiptsSince', 'receiptsCantClaim', 'writtenOffInvoiced', 'overdueBills']) expect(key in row).toBe(false);
  });
});

describe('a person’s own phone (part D)', () => {
  it('is set, trimmed, read back on /v1/me and cleared with null', async () => {
    const h = harness();
    const p = await person(h);
    expect((await me(h, p)).user.phone).toBeNull();
    const res = await setOwnPhone(h, p, '  +972 (50) 123-4567 ');
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ phone: '+972 (50) 123-4567' });
    expect((await me(h, p)).user.phone).toBe('+972 (50) 123-4567');
    expect(await read(await setOwnPhone(h, p, null))).toEqual({ phone: null });
    expect((await me(h, p)).user.phone).toBeNull();
  });

  it.each(['12345', 'call me', '+', '1'.repeat(21), '+972-abc-123456', '0501234567;'])('refuses %j with 422 VALIDATION_FAILED', async (phone) => {
    const h = harness();
    const p = await person(h);
    const res = await setOwnPhone(h, p, phone);
    expect(res.status).toBe(422);
    expect((await read(res)).error.code).toBe('VALIDATION_FAILED');
    expect((await me(h, p)).user.phone).toBeNull();
  });

  it('needs a session', async () => {
    const h = harness();
    expect((await h.app.request('/v1/me/phone', json({ phone: '0501234567' }, {}, 'PUT'))).status).toBe(401);
  });
});

describe('the accountant’s note for a client (part D)', () => {
  it('is set on the grant, shows on the row beside the owner’s own, and is never the owner’s to see', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const acc = await shared(h, owner, profileId);
    const res = await setNote(h, acc, profileId, '052-765-4321');
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ contactPhone: '052-765-4321' });
    expect((await clientsList(h, acc))[0]).toMatchObject({ contactPhone: '052-765-4321', ownerPhone: null });
    // The owner's list of accountants never carries it, and no audit row holds it.
    expect(JSON.stringify(await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth })))).not.toContain('765-4321');
    expect(JSON.stringify(await h.store.audit.listByOrganization(profileId, 200))).not.toContain('765-4321');
    expect((await read(await setNote(h, acc, profileId, null))).contactPhone).toBeNull();
    expect((await clientsList(h, acc))[0].contactPhone).toBeNull();
  });

  it('validates like a person’s own phone', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const acc = await shared(h, owner, profileId);
    expect((await setNote(h, acc, profileId, 'not a phone')).status).toBe(422);
  });

  it('answers 404 for a profile that is not theirs, one they left or one that ended', async () => {
    const h = harness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const acc = await shared(h, owner, profileId);
    const stranger = await person(h);
    expect((await setNote(h, stranger, profileId, '0521234567')).status).toBe(404);
    const grants = (await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }))).items as Loose[];
    for (const g of grants) await h.app.request(`/v1/profiles/${profileId}/accountants/${g.id}`, { method: 'DELETE', headers: owner.auth });
    expect((await setNote(h, acc, profileId, '0521234567')).status).toBe(404);
  });
});
