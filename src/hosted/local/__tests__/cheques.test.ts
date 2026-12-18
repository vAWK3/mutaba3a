import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';
import { addChequeBankName, addChequeReturn, addCheques, LOCAL_FORMAT_VERSION, migrate } from '../migrations/index.js';
import { decodeRecordsFile, encodeRecordsFile } from '../recordsFile.js';

/**
 * MUT-1443 (epic MUT-1401, ADR-493) signed out. The cheque routes run in the browser over the memory store (typed
 * details only: no reader signed out); a bounce reopens the Owed. The snapshot moves to format 34 (a new `cheques`
 * map); an older snapshot gains it empty; the records file carries the cheques and their states (AC 11).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const CHEQUE = { number: '123', bankCode: '12', branch: '600', account: '987654', maturityOn: '2026-12-20' };

async function signedOut(cheques = true) {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-08T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now, cheques });
  const auth = { Authorization: `Bearer ${token}` };
  let key = 0;
  let profile: Record<string, string> = {};
  const call = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { ...auth, ...profile, ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(init.method === 'POST' ? { 'Idempotency-Key': `cheques-${++key}` } : {}), ...init.headers },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const personal = ((await (await call('/v1/me')).json()) as { profiles: Array<{ id: string; type: string | null }> }).profiles.find((p) => p.type === 'PERSONAL')!.id;
  profile = { 'X-Mutaba3a-Profile': personal };
  return { store, call, personal };
}

describe('MUT-1443 signed out (local mode)', () => {
  it('L1: a settle paid by cheque records it; bounce reopens the Owed; undo restores it', async () => {
    const { call } = await signedOut();
    const client = (await (await call('/v1/customers', { method: 'POST', body: { name: 'Rami Haddad' } })).json()) as Loose;
    const owed = (await (await call('/v1/income', { method: 'POST', body: { kind: 'owed', amount: '100.00', currency: 'ILS', occurredOn: '2026-12-01', customerId: client.id } })).json()) as Loose;
    const settled = await call(`/v1/receivables/${owed.id}/settle`, { method: 'POST', body: { method: 'CHEQUE', cheque: CHEQUE } });
    expect(settled.status).toBe(201);
    const [cheque] = ((await (await call('/v1/cheques?toClear=true')).json()) as Loose).items;
    expect(cheque).toMatchObject({ direction: 'RECEIVED', state: 'IN_HAND', amount: '100.00', postDated: true });
    const bounced = await call(`/v1/cheques/${cheque.id}/bounce`, { method: 'POST', headers: { 'If-Match': String(cheque.version) } });
    expect(bounced.status).toBe(200);
    const after = (await bounced.json()) as Loose;
    expect(after).toMatchObject({ paymentStatus: 'REVERSED', reopenedReceivableIds: [owed.id] });
    const undone = await call(`/v1/cheques/${cheque.id}/undo-bounce`, { method: 'POST', headers: { 'If-Match': String(after.cheque.version) } });
    expect(((await undone.json()) as Loose).cheque.state).toBe('IN_HAND');
  });

  it('L5 (MUT-1623): rows name the client, the duplicate lookup, the photo later and attach on the version work signed out', async () => {
    const { call } = await signedOut();
    const client = (await (await call('/v1/customers', { method: 'POST', body: { name: 'Rami Haddad' } })).json()) as Loose;
    const paid = (await (await call('/v1/income', { method: 'POST', body: { kind: 'received', amount: '40.00', currency: 'ILS', occurredOn: '2026-12-08', customerId: client.id, method: 'CHEQUE', cheque: CHEQUE } })).json()) as Loose;
    const [row] = ((await (await call('/v1/cheques?toClear=true')).json()) as Loose).items;
    expect(row).toMatchObject({ counterparty: { kind: 'CUSTOMER', name: 'Rami Haddad' }, opens: { kind: 'PAYMENT', id: paid.id } });
    expect(((await (await call('/v1/cheques?bankCode=12&branch=600&number=123')).json()) as Loose).items.map((c: Loose) => c.id)).toEqual([paid.cheque.id]);
    const cleared = ((await (await call(`/v1/cheques/${paid.cheque.id}/clear`, { method: 'POST', headers: { 'If-Match': '1' } })).json()) as Loose).cheque;
    const readId = '7c2b3a40-1d6e-4a2a-9e5d-0a1b2c3d4e5f';
    const patched = await call(`/v1/cheques/${cleared.id}`, { method: 'PATCH', body: { readId }, headers: { 'If-Match': String(cleared.version) } });
    expect(((await patched.json()) as Loose)).toMatchObject({ state: 'CLEARED', readId });
    const bare = (await (await call('/v1/income', { method: 'POST', body: { kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE' } })).json()) as Loose;
    const attached = await call('/v1/cheques', { method: 'POST', body: { paymentId: bare.id, ...CHEQUE, number: '124' }, headers: { 'If-Match': String(bare.version) } });
    expect(attached.status).toBe(201);
  });

  it('L2: off (the portal flag), the routes answer 404 here too', async () => {
    const { call } = await signedOut(false);
    expect((await call('/v1/cheques')).status).toBe(404);
  });

  it('L3 (AC 11): the cheques survive the snapshot and the records file with their states', async () => {
    const { store, call, personal } = await signedOut();
    const paid = (await (await call('/v1/income', { method: 'POST', body: { kind: 'received', amount: '40.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: CHEQUE } })).json()) as Loose;
    await call(`/v1/cheques/${paid.cheque.id}/deposit`, { method: 'POST', headers: { 'If-Match': '1' } });
    const saved = structuredClone(store.snapshot());
    expect(saved.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect(LOCAL_FORMAT_VERSION).toBe(45);
    const restored = new MemoryLedgerStore();
    restored.restore(saved);
    expect(await restored.cheques.getById(personal, paid.cheque.id)).toMatchObject({ state: 'DEPOSITED', account: '987654', amountMinor: 4_000n });
    const decoded = decodeRecordsFile(encodeRecordsFile({ formatVersion: LOCAL_FORMAT_VERSION, stateVersion: 1, savedAt: new Date('2026-12-08T09:00:00.000Z'), maps: store.snapshot().maps }));
    expect(decoded.maps.cheques.get(paid.cheque.id)).toMatchObject({ state: 'DEPOSITED', number: '123', maturityOn: '2026-12-20', amountMinor: 4_000n });
    const fromFile = new MemoryLedgerStore();
    fromFile.restore({ ...decoded, stateVersion: 1 } as Loose);
    expect((await fromFile.cheques.list(personal, { toClear: true }, { limit: 10, cursor: null })).items.map((c) => c.id)).toEqual([paid.cheque.id]);
  });

  it('L4: a format 33 snapshot migrates to 34 with an empty cheques map', async () => {
    const { store } = await signedOut();
    const current = store.snapshot();
    const { cheques: _dropped, ...older } = current.maps;
    void _dropped;
    const v33 = { formatVersion: 33, maps: older as unknown as typeof current.maps };
    expect(addCheques(v33).maps.cheques.size).toBe(0);
    const migrated = migrate(v33);
    expect(migrated.formatVersion).toBe(45);
    expect(migrated.maps.cheques).toBeInstanceOf(Map);
  });
  it('MUT-1825: a format 39 snapshot migrates to 40 with a null bank name on every cheque', async () => {
    const { store, call } = await signedOut();
    await call('/v1/income', { method: 'POST', body: { kind: 'received', amount: '40.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: CHEQUE } });
    const current = store.snapshot();
    const cheques = new Map([...current.maps.cheques].map(([id, c]) => { const { bankName: _drop, ...old } = c; void _drop; return [id, old]; }));
    const v39 = { formatVersion: 39, maps: { ...current.maps, cheques: cheques as unknown as typeof current.maps.cheques } };
    const migrated = addChequeBankName(v39);
    expect([...migrated.maps.cheques.values()].map((c) => c.bankName)).toEqual([null]);
  });

  it('MUT-2057: a format 44 snapshot migrates to 45 with no return recorded on any cheque', async () => {
    const { store, call } = await signedOut();
    await call('/v1/income', { method: 'POST', body: { kind: 'received', amount: '40.00', currency: 'ILS', occurredOn: '2026-12-08', method: 'CHEQUE', cheque: CHEQUE } });
    const current = store.snapshot();
    const fields = ['returnedOn', 'returnReasonCode', 'returnReasonNote', 'bankFeeMinor', 'bankFeeCurrency', 'feeExpenseId'];
    const cheques = new Map([...current.maps.cheques].map(([id, c]) => [id, Object.fromEntries(Object.entries(c).filter(([k]) => !fields.includes(k)))]));
    const v44 = { formatVersion: 44, maps: { ...current.maps, cheques: cheques as unknown as typeof current.maps.cheques } };
    const migrated = addChequeReturn(v44);
    expect([...migrated.maps.cheques.values()].map((c) => fields.map((k) => (c as unknown as Record<string, unknown>)[k]))).toEqual([[null, null, null, null, null, null]]);
  });

  it('MUT-1483: To confirm answers an empty list signed out (no email there); the item routes find nothing', async () => {
    const { call } = await signedOut();
    const list = await call('/v1/cheques/to-confirm');
    expect(list.status).toBe(200);
    expect(((await list.json()) as Loose).items).toEqual([]);
    const missing = await call('/v1/cheques/to-confirm/00000000-0000-4000-8000-000000000001/dismiss', { method: 'POST', headers: { 'If-Match': '1' } });
    expect(missing.status).toBe(404);
  });
});
