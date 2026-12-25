import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, expenseOn, idem, inviteAccountant, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1725 (epic MUT-1368, ADR-512 d5, design §16): the office writes in its clients' books. With ACCOUNTANT_WRITE on
 * and the grant's write switch on, an accountant records and amends the client's expenses, income, owed and customers
 * through the ordinary profile routes; issuing, Sharing, settings and moving to another profile stay refused. Each entry
 * carries "Added by ‹office›" for the client, and the client's audit names the office. Off: exactly as before.
 */
type H = AccountantHarness;
const harness = (write = true) => accountantHarness({ accountantWrite: write, accountantOffice: true });

/** An owner's client profile shared with an accountant whose office is "Dar Accounting". */
async function officeClient(h: H) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  const accountant = await shared(h, owner, profileId);
  const res = await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, accountant.auth, 'PUT'));
  expect(res.status).toBe(200);
  const officeId = (await read(res)).office.profileId as string;
  return { owner, profileId, accountant, officeId };
}

const as = (p: Person, profileId: string) => ({ ...p.on(profileId), ...idem() });
const post = (h: H, p: Person, profileId: string, path: string, body: unknown) => h.app.request(path, json(body, as(p, profileId)));
const grantOf = async (h: H, owner: Person, profileId: string) => ((await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }))).items as Array<{ id: string; canWrite?: boolean }>)[0]!;
const refusedReadOnly = async (res: Response) => {
  const body = await read(res);
  return res.status === 403 && body.error?.details?.reason === 'ACCOUNTANT_READ_ONLY';
};

describe('recording and amending for a client (MUT-1725 AC2, AC3)', () => {
  it('records an expense, amends it, and the client sees it Added by the office', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const created = await post(h, accountant, profileId, '/v1/expenses', { amount: '40.00', currency: 'ILS', occurredOn: '2026-11-02', title: 'Printer paper' });
    expect(created.status).toBe(201);
    const expense = await read(created);
    const amended = await h.app.request(`/v1/expenses/${expense.id}`, json({ amount: '45.00' }, { ...accountant.on(profileId), 'if-match': String(expense.version) }, 'PATCH'));
    expect(amended.status).toBe(200);
    // The client's own reads: the detail, the list, and the entries feed.
    const detail = await read(await h.app.request(`/v1/expenses/${expense.id}`, { headers: owner.on(profileId) }));
    expect(detail).toMatchObject({ amount: '45.00', createdBy: { kind: 'office', name: 'Dar Accounting' } });
    const list = await read(await h.app.request('/v1/expenses', { headers: owner.on(profileId) }));
    expect(list.items.find((e: { id: string }) => e.id === expense.id).createdBy).toEqual({ kind: 'office', name: 'Dar Accounting' });
    const feed = await read(await h.app.request(`/v1/entries?profileId=${profileId}`, { headers: owner.auth }));
    expect(feed.items.find((e: { kind: string; expense?: { id: string } }) => e.kind === 'expense' && e.expense?.id === expense.id).createdBy).toEqual({ kind: 'office', name: 'Dar Accounting' });
    // Never the staff member: the writer is the office, by name only.
    expect(JSON.stringify(detail.createdBy)).not.toContain(accountant.userId);
  });

  it('the owner’s own entries carry no createdBy', async () => {
    const h = harness();
    const { owner, profileId } = await officeClient(h);
    const id = await expenseOn(h, owner, profileId, 'Owner lunch');
    const detail = await read(await h.app.request(`/v1/expenses/${id}`, { headers: owner.on(profileId) }));
    expect(detail.createdBy).toBeUndefined();
  });

  it('sees every expense of the client, not only those with a receipt (ADR-258 lifts for a writing grant, AC6)', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const id = await expenseOn(h, owner, profileId, 'No paper');
    expect((await h.app.request(`/v1/expenses/${id}`, { headers: accountant.on(profileId) })).status).toBe(200);
  });

  it('MUT-1656: a writing office also sees which expenses need a receipt', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const id = await expenseOn(h, owner, profileId, 'No paper');
    const body = await read(await h.app.request('/v1/expenses/needs-receipt', { headers: accountant.on(profileId) }));
    expect(body.groups.flatMap((g: { items: Array<{ id: string }> }) => g.items.map((e) => e.id))).toEqual([id]);
  });

  it('records income received and owed, and a customer, each Added by the office', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const customer = await post(h, accountant, profileId, '/v1/customers', { name: 'Nasser Trading' });
    expect(customer.status).toBe(201);
    const customerId = (await read(customer)).id as string;
    const received = await post(h, accountant, profileId, '/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: '2026-11-03', customerId, method: 'BANK' });
    expect(received.status).toBe(201);
    const owed = await post(h, accountant, profileId, '/v1/income', { kind: 'owed', amount: '120.00', currency: 'ILS', occurredOn: '2026-11-04', customerId });
    expect(owed.status).toBe(201);
    const feed = (await read(await h.app.request(`/v1/entries?profileId=${profileId}`, { headers: owner.auth }))).items as Array<{ kind: string; createdBy?: unknown }>;
    expect(feed.filter((e) => e.kind === 'received' || e.kind === 'owed').map((e) => e.createdBy)).toEqual([
      { kind: 'office', name: 'Dar Accounting' },
      { kind: 'office', name: 'Dar Accounting' },
    ]);
    const customers = await read(await h.app.request('/v1/customers', { headers: owner.on(profileId) }));
    expect(customers.items.find((c: { id: string }) => c.id === customerId).createdBy).toEqual({ kind: 'office', name: 'Dar Accounting' });
  });

  it('the owner’s Owed and Payments lists and reads carry Added by the office (MUT-1777 AC2)', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const customerId = (await read(await post(h, accountant, profileId, '/v1/customers', { name: 'Nasser Trading' }))).id as string;
    const received = await read(await post(h, accountant, profileId, '/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: '2026-11-03', customerId, method: 'BANK' }));
    const owed = await read(await post(h, accountant, profileId, '/v1/income', { kind: 'owed', amount: '120.00', currency: 'ILS', occurredOn: '2026-11-04', customerId }));
    const office = { kind: 'office', name: 'Dar Accounting' };
    const owedId = (owed.receivable?.id ?? owed.id) as string;
    const paymentId = (received.payment?.id ?? received.id) as string;
    const receivables = await read(await h.app.request('/v1/receivables', { headers: owner.on(profileId) }));
    expect(receivables.items.find((r: { id: string }) => r.id === owedId).createdBy).toEqual(office);
    expect((await read(await h.app.request(`/v1/receivables/${owedId}`, { headers: owner.on(profileId) }))).createdBy).toEqual(office);
    const payments = await read(await h.app.request('/v1/payments', { headers: owner.on(profileId) }));
    expect(payments.items.find((p: { id: string }) => p.id === paymentId).createdBy).toEqual(office);
    expect((await read(await h.app.request(`/v1/payments/${paymentId}`, { headers: owner.on(profileId) }))).createdBy).toEqual(office);
  });

  it('the owner’s own income carries no createdBy (MUT-1777)', async () => {
    const h = harness();
    const { owner, profileId } = await officeClient(h);
    const own = await read(await post(h, owner, profileId, '/v1/income', { kind: 'owed', amount: '50.00', currency: 'ILS', occurredOn: '2026-11-05' }));
    const id = (own.receivable?.id ?? own.id) as string;
    expect((await read(await h.app.request(`/v1/receivables/${id}`, { headers: owner.on(profileId) }))).createdBy).toBeUndefined();
  });

  it('audits accountant.recorded / amended / deleted on the client with the office (AC4)', async () => {
    const h = harness();
    const { profileId, accountant, officeId } = await officeClient(h);
    const expense = await read(await post(h, accountant, profileId, '/v1/expenses', { amount: '10.00', currency: 'ILS', occurredOn: '2026-11-02', title: 'Stamps' }));
    await h.app.request(`/v1/expenses/${expense.id}`, json({ title: 'Postage' }, { ...accountant.on(profileId), 'if-match': String(expense.version) }, 'PATCH'));
    expect((await h.app.request(`/v1/expenses/${expense.id}`, { method: 'DELETE', headers: { ...accountant.on(profileId), 'if-match': String(expense.version + 1) } })).status).toBe(204);
    const rows = (await h.store.audit.listByOrganization(profileId, 200)).filter((r) => r.action.startsWith('accountant.') && r.entityId === expense.id);
    expect(rows.map((r) => r.action).sort()).toEqual(['accountant.amended', 'accountant.deleted', 'accountant.recorded']);
    for (const row of rows) expect(row.metadata).toMatchObject({ area: 'expenses', officeId });
  });
});

describe('closing the month (MUT-1725 AC5, decision #8)', () => {
  it('the office closes a client month, the closed month refuses its writes, and the office may reopen it', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    // Month close is a team feature: the client owner holds team access.
    await h.store.features.grant({ userId: owner.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
    const close = await h.app.request('/v1/close', json({ month: '2026-10' }, as(accountant, profileId)));
    expect(close.status).toBe(200);
    const late = await post(h, accountant, profileId, '/v1/expenses', { amount: '5.00', currency: 'ILS', occurredOn: '2026-10-20', title: 'Late' });
    expect(late.status).toBe(409);
    const reopen = await h.app.request('/v1/close/reopen', json({ month: '2026-10', reason: 'A late bill' }, as(accountant, profileId)));
    expect(reopen.status).toBe(200);
    expect((await post(h, accountant, profileId, '/v1/expenses', { amount: '5.00', currency: 'ILS', occurredOn: '2026-10-20', title: 'Late' })).status).toBe(201);
  });
});

describe('what the office never writes (MUT-1725 AC2)', () => {
  it('refuses issuing, conversions, Sharing and moving to another profile with ACCOUNTANT_READ_ONLY', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const id = await expenseOn(h, owner, profileId, 'Owner rent');
    expect(await refusedReadOnly(await post(h, accountant, profileId, '/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-01', currency: 'ILS', language: 'en', lines: [] }))).toBe(true);
    expect(await refusedReadOnly(await post(h, accountant, profileId, `/v1/expenses/${id}/move`, { toProfileId: accountant.personalId }))).toBe(true);
    expect(await refusedReadOnly(await post(h, accountant, profileId, '/v1/conversions', { occurredOn: '2026-11-01', amount: '1.00', currency: 'USD', toAmount: '3.60', toCurrency: 'ILS' }))).toBe(true);
    // A route that names its profile in the path is the owner's; the accountant has no membership there.
    expect((await inviteAccountant(h, accountant, profileId, 'another@studio.ps')).status).not.toBe(201);
  });
});

describe('the write switch (MUT-1725 AC1)', () => {
  it('new invites are writing by default; the owner can invite read-only and switch it later', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const grant = await grantOf(h, owner, profileId);
    expect(grant.canWrite).toBe(true);
    const off = await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}/write`, json({ canWrite: false }, owner.auth, 'PUT'));
    expect(off.status).toBe(200);
    expect((await read(off)).canWrite).toBe(false);
    expect(await refusedReadOnly(await post(h, accountant, profileId, '/v1/expenses', { amount: '1.00', currency: 'ILS', occurredOn: '2026-11-02', title: 'Refused' }))).toBe(true);
    // Read-only again: the narrow is back (an expense without a receipt is hidden).
    const hidden = await expenseOn(h, owner, profileId, 'No paper');
    expect((await h.app.request(`/v1/expenses/${hidden}`, { headers: accountant.on(profileId) })).status).toBe(404);
    const audit = (await h.store.audit.listByOrganization(profileId, 100)).map((r) => r.action);
    expect(audit).toContain('accountant.write_off');
    // The desk row says so.
    const clients = await read(await h.app.request('/v1/clients', { headers: accountant.auth }));
    expect(clients.items[0].canWrite).toBe(false);
    const invite = await h.app.request(`/v1/profiles/${profileId}/accountants`, json({ email: 'second@ledger.ps', canWrite: false }, owner.auth));
    expect(invite.status).toBe(201);
    expect((await read(invite)).canWrite).toBe(false);
  });

  it('only the owner switches it; another person gets 404', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    const grant = await grantOf(h, owner, profileId);
    const res = await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}/write`, json({ canWrite: false }, accountant.auth, 'PUT'));
    expect(res.status).toBe(404);
  });
});

describe('where income may be recorded (MUT-2527)', () => {
  const clientOnMe = async (h: H, who: Person) => (await read(await h.app.request('/v1/me', { headers: who.auth }))).clients[0] as { canWrite?: boolean; canRecordIncome?: boolean };

  it('says so per client: a writing grant yes, a read-only one no, a client Malafat feeds no', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await officeClient(h);
    expect(await clientOnMe(h, accountant)).toMatchObject({ canWrite: true, canRecordIncome: true });
    const real = h.store.integrations.findByOrganizationAndProvider;
    h.store.integrations.findByOrganizationAndProvider = async (id, provider) => (id === profileId ? ({ status: 'CONNECTED' } as never) : real.call(h.store.integrations, id, provider));
    expect(await clientOnMe(h, accountant)).toMatchObject({ canWrite: true, canRecordIncome: false });
    h.store.integrations.findByOrganizationAndProvider = real;
    const { id } = await grantOf(h, owner, profileId);
    await h.app.request(`/v1/profiles/${profileId}/accountants/${id}/write`, json({ canWrite: false }, owner.auth, 'PUT'));
    expect(await clientOnMe(h, accountant)).toMatchObject({ canWrite: false, canRecordIncome: false });
  });

  it('is not published while ACCOUNTANT_WRITE is off', async () => {
    const h = harness(false);
    const { accountant } = await officeClient(h);
    expect(await clientOnMe(h, accountant)).not.toHaveProperty('canRecordIncome');
  });
});

describe('ACCOUNTANT_WRITE off (MUT-1725 AC7)', () => {
  it('an accountant only reads, the switch route is 404 and no canWrite is published', async () => {
    const h = harness(false);
    const { owner, profileId, accountant } = await officeClient(h);
    expect(await refusedReadOnly(await post(h, accountant, profileId, '/v1/expenses', { amount: '1.00', currency: 'ILS', occurredOn: '2026-11-02', title: 'Refused' }))).toBe(true);
    const grant = await grantOf(h, owner, profileId);
    expect(grant.canWrite).toBeUndefined();
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}/write`, json({ canWrite: false }, owner.auth, 'PUT'))).status).toBe(404);
    const clients = await read(await h.app.request('/v1/clients', { headers: accountant.auth }));
    expect(clients.items[0].canWrite).toBeUndefined();
  });
});

describe('the write switch on a lapsed profile (Basel, 2026-12-12)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  /** A profile whose owner's trial started `daysAgo` days back (30-day trial, locked from day 46), the grant made while it ran. */
  async function lapsedClient(daysAgo: number, canWrite: boolean) {
    const h = accountantHarness({ accountantWrite: true, accountantOffice: true, billingGate: true });
    const owner = await person(h, { displayName: 'Samer Haddad' });
    const profileId = owner.personalId;
    await h.store.billing.setTrialStart(owner.userId, new Date(h.now().getTime() - 3 * DAY));
    await shared(h, owner, profileId);
    const grant = await grantOf(h, owner, profileId);
    if (!canWrite) expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}/write`, json({ canWrite: false }, owner.auth, 'PUT'))).status).toBe(200);
    await h.store.billing.setTrialStart(owner.userId, new Date(h.now().getTime() - daysAgo * DAY));
    const put = (canWriteNow: boolean) => h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}/write`, json({ canWrite: canWriteNow }, owner.auth, 'PUT'));
    return { put };
  }

  it('switching off is allowed on a locked profile and on a read-only one', async () => {
    for (const daysAgo of [35, 50]) {
      const { put } = await lapsedClient(daysAgo, true);
      const res = await put(false);
      expect(res.status, `day ${daysAgo}`).toBe(200);
      expect((await read(res)).canWrite).toBe(false);
    }
  });

  it('switching on is refused on a locked profile and on a read-only one, with the lapse gate’s 402', async () => {
    for (const daysAgo of [35, 50]) {
      const { put } = await lapsedClient(daysAgo, false);
      const res = await put(true);
      expect(res.status, `day ${daysAgo}`).toBe(402);
      expect((await read(res)).error.code).toBe('SUBSCRIPTION_LAPSED');
    }
  });

  it('switching on is allowed on an active profile', async () => {
    const { put } = await lapsedClient(5, false);
    const res = await put(true);
    expect(res.status).toBe(200);
    expect((await read(res)).canWrite).toBe(true);
  });
});
