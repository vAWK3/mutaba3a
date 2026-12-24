import { describe, expect, it } from 'vitest';
import { CachedFxRates } from '../../../../server/src/fx-rates.js';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp';
import { LOCAL_FORMAT_VERSION, migrate, type StoredSnapshot } from '../migrations';
import { mintLocalSession } from '../mintLocalSession';

/** MUT-2456 (ADR-750): goals signed out: the server's own routes over this device's store, and the local format's step. */
const NOW = new Date('2026-12-10T09:00:00.000Z');
const RATES = new CachedFxRates({ source: { latest: async () => ({ rateDate: '2026-12-09', perEur: { USD: 1, ILS: 4 } }) }, ttlMs: 60_000, now: () => NOW });

async function device(savingsGoals: boolean) {
  const store = new MemoryLedgerStore();
  const { token } = await mintLocalSession(store, () => NOW);
  const [profile] = store.snapshot().maps.orgs.values();
  const app = createLocalApp({ store, now: () => NOW, savingsGoals, fxRates: RATES });
  let key = 0;
  const call = (method: string, path: string, body?: unknown, version?: number) =>
    app.request(path, { method, headers: { authorization: `Bearer ${token}`, 'x-mutaba3a-profile': profile!.id, 'content-type': 'application/json', 'idempotency-key': `local-goal-${(key += 1)}`, ...(version ? { 'if-match': String(version) } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { store, call, profileId: profile!.id };
}

describe('goals signed out', () => {
  it('are off until the build turns them on', async () => {
    const { call } = await device(false);
    expect((await call('GET', '/v1/savings-goals')).status).toBe(404);
  });

  it('are set, saved for, bought, and survive a reload', async () => {
    const { store, call, profileId } = await device(true);
    const created = await call('POST', '/v1/savings-goals', { name: 'Istanbul', kind: 'TRIP', currency: 'ILS', amount: '7000.00', opening: '3400.00', targetDate: '2027-08-15' });
    expect(created.status).toBe(201);
    const { goal } = await created.json();
    expect(goal).toMatchObject({ main: true, percent: 49, plan: { monthly: '450.00' } });
    expect((await call('POST', `/v1/savings-goals/${goal.id}/entries`, { kind: 'MONTH', amount: '450.00' })).status).toBe(201);
    expect((await (await call('POST', `/v1/savings-goals/${goal.id}/entries`, { kind: 'ADD', amount: '100.00', currency: 'USD' })).json()).goal.saved).toBe('4250.00');
    const expense = await (await call('POST', '/v1/expenses', { occurredOn: '2026-12-09', amount: '6500.00', currency: 'ILS', title: 'Flight' })).json();
    expect((await call('POST', `/v1/savings-goals/${goal.id}/bought`, { expenseId: expense.id }, 1)).status).toBe(200);
    const reloaded = new MemoryLedgerStore();
    reloaded.restore(structuredClone(store.snapshot()));
    expect(await reloaded.savingsGoals.list(profileId)).toMatchObject([{ name: 'Istanbul', status: 'CLOSED', boughtExpenseId: expense.id }]);
    expect((await reloaded.savingsGoals.entriesOf(profileId)).map((e) => `${e.amountMinor} ${e.original?.currency ?? 'as typed'}`).sort()).toEqual(['40000 USD', '45000 as typed']);
  });

  it('47 → 48 adds the empty maps to an older device', () => {
    const { maps } = new MemoryLedgerStore().snapshot();
    const older = Object.fromEntries(Object.entries(maps).filter(([name]) => !name.startsWith('savingsGoal')));
    const after = migrate({ formatVersion: 47, stateVersion: 1, savedAt: NOW, maps: older } as unknown as StoredSnapshot);
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([after.maps.savingsGoals.size, after.maps.savingsGoalEntries.size]).toEqual([0, 0]);
  });
});
