import { describe, expect, it } from 'vitest';
import { CURRENT_STORE_SNAPSHOT_VERSION, MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';
import { LOCAL_FORMAT_VERSION } from '../migrations/index.js';
import { decodeRecordsFile, encodeRecordsFile } from '../recordsFile.js';

/**
 * MUT-1296 (ADR-457): "I issue my invoices in another program" signed out. The profile routes run in the browser over the
 * memory store, so the switch is stored, answered on the local /v1/me and kept in the local snapshot and the records
 * file, with no snapshot version bump (the field is optional and reads off when absent).
 */
type Profile = { id: string; type: string | null; version: number; issuesInvoicesElsewhere: boolean };

async function signedOut() {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-06T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now });
  const auth = { Authorization: `Bearer ${token}` };
  let key = 0;
  const call = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { ...auth, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `elsewhere-${++key}` } : {}), ...init.headers },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const profiles = async () => ((await (await call('/v1/me')).json()) as { profiles: Profile[] }).profiles;
  return { store, call, profiles };
}

describe('MUT-1296 signed out (local mode)', () => {
  it('L1: PATCH turns it on for a local Business profile and the local /v1/me says so; a Personal one is 409 NOT_BUSINESS', async () => {
    const { call, profiles } = await signedOut();
    const created = await call('/v1/profiles', { method: 'POST', body: { name: 'Shop', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } });
    expect(created.status).toBe(201);
    const shop = (await created.json()) as Profile;
    expect(shop.issuesInvoicesElsewhere).toBe(false);
    const on = await call(`/v1/profiles/${shop.id}`, { method: 'PATCH', body: { issuesInvoicesElsewhere: true }, headers: { 'If-Match': String(shop.version) } });
    expect(on.status).toBe(200);
    expect((await profiles()).find((p) => p.id === shop.id)?.issuesInvoicesElsewhere).toBe(true);

    const personal = (await profiles()).find((p) => p.type === 'PERSONAL')!;
    const refused = await call(`/v1/profiles/${personal.id}`, { method: 'PATCH', body: { issuesInvoicesElsewhere: true }, headers: { 'If-Match': String(personal.version) } });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe('NOT_BUSINESS');
  });

  it('L2: survives the local snapshot round trip at the same format version; an older snapshot without it reads off', async () => {
    const { store, call } = await signedOut();
    const shop = (await (await call('/v1/profiles', { method: 'POST', body: { name: 'Shop', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', issuesInvoicesElsewhere: true } })).json()) as Profile;
    const saved = structuredClone(store.snapshot());
    expect(saved.formatVersion).toBe(CURRENT_STORE_SNAPSHOT_VERSION);
    const restored = new MemoryLedgerStore();
    restored.restore(saved);
    expect((await restored.organizations.getById(shop.id))?.issuesInvoicesElsewhere).toBe(true);

    const older = structuredClone(store.snapshot());
    delete (older.maps.orgs.get(shop.id) as { issuesInvoicesElsewhere?: boolean }).issuesInvoicesElsewhere;
    const fromOlder = new MemoryLedgerStore();
    fromOlder.restore(older);
    expect((await fromOlder.organizations.getById(shop.id))?.issuesInvoicesElsewhere === true).toBe(false);
  });

  it('L3: the records file carries it and Restore keeps it', async () => {
    const { store, call } = await signedOut();
    const shop = (await (await call('/v1/profiles', { method: 'POST', body: { name: 'Shop', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', issuesInvoicesElsewhere: true } })).json()) as Profile;
    const { maps } = store.snapshot();
    const decoded = decodeRecordsFile(encodeRecordsFile({ formatVersion: LOCAL_FORMAT_VERSION, stateVersion: 1, savedAt: new Date('2026-12-06T09:00:00.000Z'), maps }));
    expect(decoded.maps.orgs.get(shop.id)?.issuesInvoicesElsewhere).toBe(true);
  });

  it('L4: documents due stays 404 signed out, on or off', async () => {
    const { call } = await signedOut();
    const shop = (await (await call('/v1/profiles', { method: 'POST', body: { name: 'Shop', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } })).json()) as Profile;
    const at = { 'X-Mutaba3a-Profile': shop.id };
    expect((await call('/v1/documents-due', { headers: at })).status).toBe(404);
    await call(`/v1/profiles/${shop.id}`, { method: 'PATCH', body: { issuesInvoicesElsewhere: true }, headers: { 'If-Match': String(shop.version) } });
    expect((await call('/v1/documents-due', { headers: at })).status).toBe(404);
  });
});
