import { describe, expect, it } from 'vitest';
import { CURRENT_STORE_SNAPSHOT_VERSION, MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';
import { addPaymentAccounts, LOCAL_FORMAT_VERSION, migrate } from '../migrations/index.js';
import { decodeRecordsFile, encodeRecordsFile } from '../recordsFile.js';

/**
 * MUT-1472 (epic MUT-1402, ADR-482) signed out. The payment-account routes run in the browser over the memory store:
 * cards and bank accounts by their last 4 digits, an expense names one (the default when absent), and a vendor's last
 * payment answers. The snapshot moves to format 31 (a new `paymentAccounts` map); an older snapshot gains it empty.
 */
type Account = { id: string; kind: string; tail: string; isDefault: boolean; version: number };
type Expense = { id: string; version: number; vendorId: string | null; paidWith: string | null; paymentAccountId: string | null; paymentAccount: { tail: string } | null };

async function signedOut(businessDetails = false) {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-08T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now, businessDetails });
  const auth = { Authorization: `Bearer ${token}` };
  let key = 0;
  let profile: Record<string, string> = {};
  const call = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { ...auth, ...profile, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `accounts-${++key}` } : {}), ...init.headers },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const personal = ((await (await call('/v1/me')).json()) as { profiles: Array<{ id: string; type: string | null }> }).profiles.find((p) => p.type === 'PERSONAL')!.id;
  profile = { 'X-Mutaba3a-Profile': personal };
  return { store, call, personal };
}

describe('MUT-1472 signed out (local mode)', () => {
  it('L1: accounts are added and listed; an expense names the default; the vendor’s last payment answers it', async () => {
    const { call } = await signedOut();
    const added = await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'CARD', tail: '4417', label: 'Isracard' } });
    expect(added.status).toBe(201);
    const card = (await added.json()) as Account;
    expect(card).toMatchObject({ kind: 'CARD', tail: '4417', isDefault: true });
    const refused = await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'CARD', tail: '4580 1234 5678 9012' } });
    expect(refused.status).toBe(422);
    const res = await call('/v1/expenses', { method: 'POST', body: { occurredOn: '2026-12-01', amount: '42.00', currency: 'ILS', vendor: 'Ramallah Taxi', paidWith: 'CARD' } });
    const e = (await res.json()) as Expense;
    expect(e).toMatchObject({ paymentAccountId: card.id, paymentAccount: { tail: '4417' } });
    const last = await (await call(`/v1/vendors/${e.vendorId}/last-payment`)).json();
    expect(last).toMatchObject({ paidWith: 'CARD', paymentAccountId: card.id });
    expect((await call(`/v1/payment-accounts/${card.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(((await (await call('/v1/payment-accounts?includeArchived=true')).json()) as { items: Array<{ archived: boolean }> }).items).toEqual([expect.objectContaining({ archived: true })]);
  });

  it('L4: settling an Owed names the bank account (MUT-1476); a mismatch is 422', async () => {
    const { call } = await signedOut();
    const bank = (await (await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'BANK', tail: '0042', bankCode: '12' } })).json()) as Account;
    const client = (await (await call('/v1/customers', { method: 'POST', body: { name: 'Rami Haddad' } })).json()) as { id: string };
    const owed = async () => ((await (await call('/v1/income', { method: 'POST', body: { kind: 'owed', amount: '100.00', currency: 'ILS', occurredOn: '2026-12-01', customerId: client.id } })).json()) as { id: string }).id;
    const settled = await call(`/v1/receivables/${await owed()}/settle`, { method: 'POST', body: { method: 'CARD' } });
    expect(settled.status).toBe(201);
    expect(((await settled.json()) as { payment: { paymentAccountId: string; paymentAccount: { tail: string } } }).payment).toMatchObject({ paymentAccountId: bank.id, paymentAccount: { tail: '0042' } });
    const refused = await call(`/v1/receivables/${await owed()}/settle`, { method: 'POST', body: { method: 'CASH', paymentAccountId: bank.id } });
    expect(refused.status).toBe(422);
  });

  it('L2: the accounts survive the snapshot round trip at the current format and the records file', async () => {
    const { store, call, personal } = await signedOut();
    const card = (await (await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'BANK', tail: '0042', bankCode: '12' } })).json()) as Account;
    const saved = structuredClone(store.snapshot());
    expect(saved.formatVersion).toBe(CURRENT_STORE_SNAPSHOT_VERSION);
    expect(LOCAL_FORMAT_VERSION).toBe(49);
    const restored = new MemoryLedgerStore();
    restored.restore(saved);
    expect(await restored.paymentAccounts.getById(personal, card.id)).toMatchObject({ tail: '0042', bankCode: '12' });
    const decoded = decodeRecordsFile(encodeRecordsFile({ formatVersion: LOCAL_FORMAT_VERSION, stateVersion: 1, savedAt: new Date('2026-12-08T09:00:00.000Z'), maps: store.snapshot().maps }));
    expect(decoded.maps.paymentAccounts.get(card.id)?.tail).toBe('0042');
  });

  it('L3: a format 30 snapshot migrates on (31, 32) with an empty paymentAccounts map', async () => {
    const { store } = await signedOut();
    const current = store.snapshot();
    const { paymentAccounts: _dropped, ...older } = current.maps;
    void _dropped;
    const v30 = { formatVersion: 30, maps: older as unknown as typeof current.maps };
    expect(addPaymentAccounts(v30).maps.paymentAccounts.size).toBe(0);
    const migrated = migrate(v30);
    expect(migrated.formatVersion).toBe(49);
    expect(migrated.maps.paymentAccounts).toBeInstanceOf(Map);
  });

  it('L5 (MUT-1606, ADR-488): the printed account and the transfer answer work signed out, and survive the snapshot and the records file', async () => {
    const { store, call, personal } = await signedOut(true);
    const added = await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'BANK', bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: 'IL720125320000000284417', onDocuments: true } });
    expect(added.status).toBe(201);
    const printed = (await added.json()) as Account & { accountNumber: string };
    expect(printed).toMatchObject({ tail: '4417', accountNumber: '284417', onDocuments: true });
    const refused = await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'BANK', bankCode: '12', branchCode: '5320', accountNumber: '284417', onDocuments: true } });
    expect(refused.status).toBe(422);
    const business = await call('/v1/profiles', { method: 'POST', body: { name: 'Saleh Design', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', customersPayByTransfer: false } });
    expect(business.status).toBe(201);
    const profile = (await business.json()) as { id: string; customersPayByTransfer: boolean | null };
    expect(profile.customersPayByTransfer).toBe(false);
    const restored = new MemoryLedgerStore();
    restored.restore(structuredClone(store.snapshot()));
    expect(await restored.paymentAccounts.getById(personal, printed.id)).toMatchObject({ accountNumber: '284417', onDocuments: true });
    expect((await restored.organizations.getById(profile.id))?.customersPayByTransfer).toBe(false);
    const decoded = decodeRecordsFile(encodeRecordsFile({ formatVersion: LOCAL_FORMAT_VERSION, stateVersion: 1, savedAt: new Date('2026-12-09T09:00:00.000Z'), maps: store.snapshot().maps }));
    expect(decoded.maps.paymentAccounts.get(printed.id)).toMatchObject({ accountNumber: '284417', iban: 'IL720125320000000284417', onDocuments: true });
  });

  it('L6 (MUT-1606): a format 31 snapshot migrates to 32 with every account unprinted and without details', async () => {
    const { store, call } = await signedOut();
    const bank = (await (await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'BANK', tail: '0042', bankCode: '12' } })).json()) as Account;
    const current = store.snapshot();
    const added = new Set(['bankName', 'branchCode', 'accountNumber', 'holderName', 'iban', 'onDocuments']);
    const older = new Map([...current.maps.paymentAccounts].map(([id, a]) => [id, Object.fromEntries(Object.entries(a).filter(([key]) => !added.has(key)))]));
    const v31 = { formatVersion: 31, maps: { ...current.maps, paymentAccounts: older } as unknown as typeof current.maps };
    const migrated = migrate(v31);
    expect(migrated.formatVersion).toBe(49);
    expect(migrated.maps.paymentAccounts.get(bank.id)).toMatchObject({ tail: '0042', bankName: null, branchCode: null, accountNumber: null, holderName: null, iban: null, onDocuments: false });
  });

  it('L8 (MUT-1639): a card keeps its issuer on the device, and a format 34 snapshot migrates to 35 with none', async () => {
    const { store, call } = await signedOut();
    const card = (await (await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'CARD', tail: '4417', issuer: 'Isracard' } })).json()) as Account & { issuer: string | null };
    expect(card.issuer).toBe('Isracard');
    const current = store.snapshot();
    const older = new Map([...current.maps.paymentAccounts].map(([id, a]) => [id, Object.fromEntries(Object.entries(a).filter(([key]) => key !== 'issuer'))]));
    const v34 = { formatVersion: 34, maps: { ...current.maps, paymentAccounts: older } as unknown as typeof current.maps };
    const migrated = migrate(v34);
    expect(migrated.formatVersion).toBe(49);
    expect(migrated.maps.paymentAccounts.get(card.id)).toMatchObject({ tail: '4417', issuer: null });
  });

  it('L7 (MUT-1621): a format 32 snapshot migrates to 33 with every customer a person without a contact; a business round-trips', async () => {
    const { store, call } = await signedOut();
    const business = (await (await call('/v1/customers', { method: 'POST', body: { name: 'Acme Ltd', kind: 'BUSINESS', contactName: 'Dana Levi' } })).json()) as { id: string; kind: string; contactName: string | null };
    expect(business).toMatchObject({ kind: 'BUSINESS', contactName: 'Dana Levi' });
    const current = store.snapshot();
    const older = new Map([...current.maps.custs].map(([id, c]) => [id, Object.fromEntries(Object.entries(c).filter(([key]) => key !== 'kind' && key !== 'contactName'))]));
    const migrated = migrate({ formatVersion: 32, maps: { ...current.maps, custs: older } as unknown as typeof current.maps });
    expect(migrated.formatVersion).toBe(49);
    expect(migrated.maps.custs.get(business.id)).toMatchObject({ kind: 'PERSON', contactName: null });
    const restored = new MemoryLedgerStore();
    restored.restore(structuredClone(current));
    expect(await restored.customers.getById(current.maps.custs.get(business.id)!.organizationId, business.id)).toMatchObject({ kind: 'BUSINESS', contactName: 'Dana Levi' });
  });

  it('L9 (MUT-1654): a format 35 snapshot migrates to 36 with no Books check period chosen', async () => {
    const { store } = await signedOut();
    const current = store.snapshot();
    const older = new Map([...current.maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([key]) => key !== 'booksCheckWindow'))]));
    const migrated = migrate({ formatVersion: 35, maps: { ...current.maps, people: older } as unknown as typeof current.maps });
    expect(migrated.formatVersion).toBe(49);
    for (const person of migrated.maps.people.values()) expect(person).toMatchObject({ booksCheckWindow: null });
  });

  it('MUT-2088 (format 42): a chosen statement day round-trips on the device, and a format 41 snapshot migrates with every account learning', async () => {
    const { store, call } = await signedOut();
    const card = (await (await call('/v1/payment-accounts', { method: 'POST', body: { kind: 'CARD', tail: '4417' } })).json()) as Account & { version: number };
    const patched = await call(`/v1/payment-accounts/${card.id}`, { method: 'PATCH', body: { statementDay: 9 }, headers: { 'if-match': String(card.version) } });
    expect(await patched.json()).toMatchObject({ statementDay: 9 });
    const current = store.snapshot();
    expect(current.maps.paymentAccounts.get(card.id)).toMatchObject({ statementDay: 9 });
    const older = new Map([...current.maps.paymentAccounts].map(([id, a]) => [id, Object.fromEntries(Object.entries(a).filter(([key]) => key !== 'statementDay'))]));
    const migrated = migrate({ formatVersion: 41, maps: { ...current.maps, paymentAccounts: older } as unknown as typeof current.maps });
    expect(migrated.formatVersion).toBe(49);
    expect(migrated.maps.paymentAccounts.get(card.id)).toMatchObject({ tail: '4417', statementDay: null });
  });
});
