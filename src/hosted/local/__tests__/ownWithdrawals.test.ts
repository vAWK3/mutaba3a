import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp';
import { LOCAL_FORMAT_VERSION, migrate, type StoredSnapshot } from '../migrations';
import { mintLocalSession } from '../mintLocalSession';

/** MUT-2452 (ADR-750): Pay yourself signed out: the server's own routes over this device's store, and the local format's step. */
const NOW = new Date('2026-12-10T09:00:00.000Z');

async function device(ownWithdrawals: boolean) {
  const store = new MemoryLedgerStore();
  const { token } = await mintLocalSession(store, () => NOW);
  const [you] = store.snapshot().maps.orgs.values();
  const app = createLocalApp({ store, now: () => NOW, ownWithdrawals });
  let key = 0;
  const call = (method: string, path: string, body?: unknown, profileId = you!.id) =>
    app.request(path, { method, headers: { authorization: `Bearer ${token}`, 'x-mutaba3a-profile': profileId, 'content-type': 'application/json', 'idempotency-key': `local-pay-${(key += 1)}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { store, call, you: you! };
}

describe('Pay yourself signed out', () => {
  it('is off until the build turns it on', async () => {
    const { call } = await device(false);
    expect((await call('GET', '/v1/own-withdrawals')).status).toBe(404);
  });

  it('is recorded, read on both sides, and survives a reload', async () => {
    const { store, call, you } = await device(true);
    const business = (await (await call('POST', '/v1/profiles', { name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).json()).id as string;
    const pay = () => call('POST', '/v1/own-withdrawals', { businessId: business, amount: '10000.00', currency: 'ILS' });
    // A device has no Business details to give a type in, so it answers what a signed-in person without one gets.
    expect((await (await pay()).json()).error.details.reason).toBe('BUSINESS_TYPE_MISSING');
    await store.taxIdentities.put(business, { legalName: null, tradeName: null, businessType: 'EXEMPT', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, NOW);
    expect((await pay()).status).toBe(201);
    for (const side of [you.id, business]) expect((await (await call('GET', '/v1/own-withdrawals', undefined, side)).json()).items).toMatchObject([{ amount: '10000.00', business: { name: 'Studio' } }]);
    const reloaded = new MemoryLedgerStore();
    reloaded.restore(structuredClone(store.snapshot()));
    expect(await reloaded.ownWithdrawals.listByBusiness(business, {})).toMatchObject([{ amountMinor: 1_000_000n, personUserId: you.personalOwnerUserId }]);
  });

  it('48 → 49 adds the empty map to an older device', () => {
    const { maps } = new MemoryLedgerStore().snapshot();
    const older = Object.fromEntries(Object.entries(maps).filter(([name]) => name !== 'ownWithdrawals'));
    const after = migrate({ formatVersion: 48, stateVersion: 1, savedAt: NOW, maps: older } as unknown as StoredSnapshot);
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect(after.maps.ownWithdrawals.size).toBe(0);
  });
});
