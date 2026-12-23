import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp';
import { LOCAL_FORMAT_VERSION, migrate, type StoredSnapshot } from '../migrations';
import { mintLocalSession } from '../mintLocalSession';

/** MUT-1518 (ADR-743): budgets signed out: the server's own routes over this device's store, and the local format's step. */
const NOW = new Date('2026-12-19T09:00:00.000Z');

async function device(budget: boolean) {
  const store = new MemoryLedgerStore();
  const { token } = await mintLocalSession(store, () => NOW);
  const [profile] = store.snapshot().maps.orgs.values();
  const app = createLocalApp({ store, now: () => NOW, budget });
  let key = 0;
  const call = (method: string, path: string, body?: unknown, version?: number) =>
    app.request(path, { method, headers: { authorization: `Bearer ${token}`, 'x-mutaba3a-profile': profile!.id, 'content-type': 'application/json', 'idempotency-key': `local-budget-${(key += 1)}`, ...(version ? { 'if-match': String(version) } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { store, call, profileId: profile!.id };
}

describe('budgets signed out', () => {
  it('is off until the build turns it on', async () => {
    const { call } = await device(false);
    expect((await call('GET', '/v1/budgets')).status).toBe(404);
  });

  it('asks the personal questions, builds, approves and survives a reload', async () => {
    const { store, call, profileId } = await device(true);
    const { sets } = await (await call('GET', '/v1/budgets/question-sets')).json();
    expect(sets.map((s: { key: string }) => s.key)).toEqual(['home', 'transport', 'family', 'income']);
    const categoryId = sets[0].questions[0].categoryId as string;
    const created = await call('POST', '/v1/budgets', { fiscalYear: 2027, lines: [{ direction: 'OUT', categoryId, currency: 'ILS', amounts: { '2027-01': '3200.00' }, source: 'QUESTION' }] });
    expect(created.status).toBe(201);
    const { budget, lineLimit } = await created.json();
    expect(lineLimit.used).toBe(1);
    expect((await call('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1)).status).toBe(200);
    const reloaded = new MemoryLedgerStore();
    reloaded.restore(structuredClone(store.snapshot()));
    const [kept] = await reloaded.budgets.list(profileId);
    expect(kept).toMatchObject({ status: 'APPROVED', fiscalYear: 2027 });
    expect((await reloaded.budgets.linesOf(kept!))[0]!.amounts).toEqual({ '2027-01': 320_000n });
  });

  it('46 → 47 adds the empty maps to an older device', () => {
    const { maps } = new MemoryLedgerStore().snapshot();
    const older = Object.fromEntries(Object.entries(maps).filter(([name]) => !name.startsWith('budget')));
    const after = migrate({ formatVersion: 46, stateVersion: 1, savedAt: NOW, maps: older } as unknown as StoredSnapshot, false);
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([after.maps.budgets.size, after.maps.budgetLines.size, after.maps.budgetLineChanges.size, after.maps.budgetSettings.size]).toEqual([0, 0, 0, 0]);
  });
});
