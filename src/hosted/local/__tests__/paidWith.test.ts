import { describe, expect, it } from 'vitest';
import { CURRENT_STORE_SNAPSHOT_VERSION, MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';
import { LOCAL_FORMAT_VERSION } from '../migrations/index.js';
import { decodeRecordsFile, encodeRecordsFile } from '../recordsFile.js';

/**
 * MUT-1468 (epic MUT-1402) signed out. The expense routes run in the browser over the memory store, so `paidWith` is
 * accepted, answered and kept in the local snapshot and the records file, with no snapshot version bump (the field is
 * optional and an older record reads not answered). Bills stay off on a device: make-bill is not mounted. A Business
 * profile reads its bill due days (30) like a signed-in one.
 */
type Expense = { id: string; version: number; paidWith: string | null };
type Profile = { id: string; type: string | null; version: number; billTermDays: number };

async function signedOut() {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-08T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now });
  const auth = { Authorization: `Bearer ${token}` };
  let key = 0;
  let profile: Record<string, string> = {};
  const call = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { ...auth, ...profile, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `paid-with-${++key}` } : {}), ...init.headers },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const personal = ((await (await call('/v1/me')).json()) as { profiles: Profile[] }).profiles.find((p) => p.type === 'PERSONAL')!.id;
  profile = { 'X-Mutaba3a-Profile': personal };
  const addExpense = async (body: Record<string, unknown> = {}, headers: Record<string, string> = {}) => {
    const res = await call('/v1/expenses', { method: 'POST', body: { occurredOn: '2026-12-01', amount: '42.00', currency: 'ILS', title: 'Taxi', vendor: 'Ramallah Taxi', ...body }, headers });
    const out = await res.json();
    expect(res.status, JSON.stringify(out)).toBe(201);
    return out as Expense;
  };
  return { store, call, addExpense, personal };
}

describe('MUT-1468 signed out (local mode)', () => {
  it('L1: POST and PATCH take paidWith and the reads answer it; without it the answer is null', async () => {
    const { call, addExpense } = await signedOut();
    const card = await addExpense({ paidWith: 'CARD' });
    expect(card.paidWith).toBe('CARD');
    const plain = await addExpense();
    expect(plain.paidWith).toBeNull();
    const patched = await call(`/v1/expenses/${plain.id}`, { method: 'PATCH', body: { paidWith: 'CHEQUE' }, headers: { 'If-Match': String(plain.version) } });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as Expense).paidWith).toBe('CHEQUE');
    expect(((await (await call(`/v1/expenses/${card.id}`)).json()) as Expense).paidWith).toBe('CARD');
  });

  it('L2: survives the snapshot round trip at the same format version; an older record without it reads null', async () => {
    const { store, addExpense, personal: org } = await signedOut();
    const e = await addExpense({ paidWith: 'BANK' });
    const saved = structuredClone(store.snapshot());
    expect(saved.formatVersion).toBe(CURRENT_STORE_SNAPSHOT_VERSION);
    const restored = new MemoryLedgerStore();
    restored.restore(saved);
    expect((await restored.expenses.getById(org, e.id))?.paidWith).toBe('BANK');
    const older = structuredClone(store.snapshot());
    delete (older.maps.exps.get(e.id) as { paidWith?: string }).paidWith;
    const fromOlder = new MemoryLedgerStore();
    fromOlder.restore(older);
    expect((await fromOlder.expenses.getById(org, e.id))?.paidWith ?? null).toBeNull();
  });

  it('L3: the records file carries it', async () => {
    const { store, addExpense } = await signedOut();
    const e = await addExpense({ paidWith: 'CASH' });
    const { maps } = store.snapshot();
    const decoded = decodeRecordsFile(encodeRecordsFile({ formatVersion: LOCAL_FORMAT_VERSION, stateVersion: 1, savedAt: new Date('2026-12-08T09:00:00.000Z'), maps }));
    expect(decoded.maps.exps.get(e.id)?.paidWith).toBe('CASH');
  });

  it('L4: make-bill is not mounted on a device; a local Business profile reads 30 bill due days', async () => {
    const { call, addExpense } = await signedOut();
    const shop = (await (await call('/v1/profiles', { method: 'POST', body: { name: 'Shop', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } })).json()) as Profile;
    expect(shop.billTermDays).toBe(30);
    const e = await addExpense({}, { 'X-Mutaba3a-Profile': shop.id });
    const res = await call(`/v1/expenses/${e.id}/make-bill`, { method: 'POST', body: { dueDate: '2026-12-31' }, headers: { 'If-Match': String(e.version), 'X-Mutaba3a-Profile': shop.id } });
    expect(res.status).toBe(404);
  });
});
