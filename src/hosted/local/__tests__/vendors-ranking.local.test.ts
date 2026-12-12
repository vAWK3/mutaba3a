import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';

/**
 * MUT-1029 (ADR-525) signed out: GET /v1/vendors runs in the browser over the memory store and ranks exactly like the
 * API (same route, same ranker): the Monday-morning vendor first on a Monday morning, the plain list below 8 expenses,
 * and each vendor's suggested category and usual amount.
 */
type Suggestion = { name: string; suggestedCategoryId: string | null; usualAmount: { amount: string; amountMinor: string; currency: string } | null };
type List = { ranking: 'context' | 'recent'; items: Suggestion[] };
type Profile = { id: string; type: string | null };

const MONDAYS = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'];
const SUNDAYS = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06'];

async function signedOut() {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date('2026-12-12T10:00:00.000Z') };
  const now = () => clock.now;
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now });
  let key = 0;
  let profile: Record<string, string> = {};
  const call = (path: string, init: { method?: string; body?: unknown } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, ...profile, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `vendor-rank-${++key}` } : {}) },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const personal = ((await (await call('/v1/me')).json()) as { profiles: Profile[] }).profiles.find((p) => p.type === 'PERSONAL')!.id;
  profile = { 'X-Mutaba3a-Profile': personal };
  const addExpense = async (body: Record<string, unknown>) => {
    clock.now = new Date(clock.now.getTime() + 1000);
    const res = await call('/v1/expenses', { method: 'POST', body: { occurredOn: '2026-12-01', amount: '18.00', currency: 'ILS', ...body } });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
  };
  const list = async (params: Record<string, string> = {}) => {
    const res = await call(`/v1/vendors?${new URLSearchParams(params).toString()}`);
    expect(res.status).toBe(200);
    return (await res.json()) as List;
  };
  return { clock, addExpense, list };
}

const names = (l: List) => l.items.map((i) => i.name);

describe('MUT-1029 vendor ranking signed out (local mode)', () => {
  it('ranks for the entry’s moment like the API: Monday 08:00 puts the Monday-morning vendor first', async () => {
    const s = await signedOut();
    for (const on of MONDAYS) await s.addExpense({ vendor: 'Aroma Morning', occurredOn: on, occurredTime: '08:00' });
    for (const on of SUNDAYS) await s.addExpense({ vendor: 'Aroma Night', occurredOn: on, occurredTime: '20:00', amount: '60.00' });
    expect(names(await s.list())).toEqual(['Aroma Night', 'Aroma Morning']);
    s.clock.now = new Date('2026-12-14T06:00:00Z');
    const monday = await s.list({ on: '2026-12-14' });
    expect(monday.ranking).toBe('context');
    expect(names(monday)).toEqual(['Aroma Morning', 'Aroma Night']);
    expect(monday.items[0]!.usualAmount).toEqual({ amount: '18.00', amountMinor: '1800', currency: 'ILS' });
    s.clock.now = new Date('2026-12-13T18:00:00Z');
    expect(names(await s.list({ on: '2026-12-13' }))[0]).toBe('Aroma Night');
  });

  it('below 8 vendor expenses: the plain recent list, ranking: recent', async () => {
    const s = await signedOut();
    for (const on of MONDAYS.slice(0, 3)) await s.addExpense({ vendor: 'Aroma Morning', occurredOn: on, occurredTime: '08:00' });
    await s.addExpense({ vendor: 'Aroma Night', occurredOn: '2026-12-06', occurredTime: '20:00' });
    s.clock.now = new Date('2026-12-14T06:00:00Z');
    const result = await s.list({ on: '2026-12-14', amountMinor: '1800', currency: 'ILS' });
    expect(result.ranking).toBe('recent');
    expect(names(result)).toEqual(['Aroma Night', 'Aroma Morning']);
  });
});
