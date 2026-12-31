import { afterAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.MORE_CURRENCIES = 'true';
});

import { CachedFxRates, crossRates, FrankfurterSource } from '../fx-rates.js';
import { rateOn, storeMissingDays, type FxHistoryDeps } from '../fx-history.js';
import { rateFor } from '../general-ledger/fx.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, idem, json, person, read, type Loose } from './helpers/accountants.js';

/**
 * MUT-2421: EGP, LBP and KWD from the provider's blended v2 feed. The answers below are trimmed from real ones read on
 * 31 December 2026; no test calls the provider.
 */

afterAll(() => {
  delete process.env.MORE_CURRENCIES;
});

const LATEST = 'https://api.frankfurter.dev/v1/latest';
const NOW = new Date('2026-12-31T12:00:00Z');

type Contributor = { key: string; date: string; rate: number; excluded?: boolean };
const row = (date: string, quote: string, rate: number, providers: Contributor[]) => ({ date, base: 'USD', quote, rate, providers });
const three = (date: string, seen: string, egp: number, kwd: number, lbp: number) => {
  const of = (rate: number): Contributor[] => [
    { key: 'ONE', date: seen, rate },
    { key: 'TWO', date: seen, rate },
    { key: 'THREE', date: seen, rate },
    { key: 'OUT', date: '2026-12-31', rate: rate * 2, excluded: true },
  ];
  return [row(date, 'EGP', egp, of(egp)), row(date, 'KWD', kwd, of(kwd)), row(date, 'LBP', lbp, of(lbp))];
};

/** v1 answers as ever; v2 answers with the blend for the day asked. */
function provider(options: { blend?: (date: string | null) => unknown; blendStatus?: number } = {}) {
  const asked: URL[] = [];
  const fetch = vi.fn(async (input: URL | string) => {
    const url = new URL(String(input));
    asked.push(url);
    if (url.pathname.startsWith('/v2/')) {
      if (options.blendStatus) return new Response('no', { status: options.blendStatus });
      const date = url.searchParams.get('date');
      return Response.json((options.blend ?? ((d) => three(d ?? '2026-12-31', d ?? '2026-12-31', 53.515, 0.31167, 89762)))(date));
    }
    const day = url.pathname.split('/').pop()!;
    return Response.json({ base: 'EUR', date: day === 'latest' ? '2026-12-31' : day, rates: { USD: 1.25, ILS: 4, GBP: 0.8 } });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, asked };
}
const latest = (p: ReturnType<typeof provider>) => new FrankfurterSource({ url: LATEST, timeoutMs: 1000, fetch: p.fetch, now: () => NOW }).latest();
const of = (rates: ReturnType<typeof crossRates>, code: string) => rates.find((r) => r.currency === code);

describe('MUT-2421 blended rates: today', () => {
  it('asks v2 for the three only, with nothing about us', async () => {
    const p = provider();
    await latest(p);
    expect(p.asked.map((u) => `${u.pathname}?${u.searchParams}`).sort()).toEqual([
      '/v1/latest?base=EUR&symbols=USD%2CILS%2CGBP',
      '/v2/rates?base=USD&quotes=EGP%2CLBP%2CKWD&expand=providers',
    ]);
  });

  it('adds their rows with their own source and date, and changes no other row by a digit', async () => {
    const snapshot = await latest(provider());
    const without = { rateDate: snapshot.rateDate, perEur: snapshot.perEur };
    for (const base of ['USD', 'ILS', 'EUR', 'JOD', 'GBP'] as const) {
      const rows = crossRates(snapshot, base);
      expect(rows.filter((r) => !['EGP', 'LBP', 'KWD'].includes(r.currency))).toEqual(crossRates(without, base));
    }
    const usd = crossRates(snapshot, 'USD');
    expect(of(usd, 'EGP')).toEqual({ currency: 'EGP', rate: 53.515, derived: false, source: 'BLEND', rateDate: '2026-12-31' });
    expect(of(usd, 'LBP')?.rate).toBe(89762);
    expect(of(usd, 'KWD')?.rate).toBe(0.31167);
    const lbp = crossRates(snapshot, 'LBP');
    expect(of(lbp, 'USD')).toMatchObject({ source: 'BLEND', rateDate: '2026-12-31' });
  });

  it('dates a rate by the newest source used, not by the day asked', async () => {
    const snapshot = await latest(provider({ blend: () => three('2026-12-31', '2026-12-27', 53.886, 0.3112, 89768) }));
    expect(of(crossRates(snapshot, 'USD'), 'KWD')?.rateDate).toBe('2026-12-27');
  });

  it.each([
    ['the provider refuses', { blendStatus: 500 }],
    ['the answer is not the expected shape', { blend: () => ({ message: 'x' }) }],
    ['the newest source is more than 7 days old', { blend: () => three('2026-12-31', '2026-12-23', 53, 0.31, 89000) }],
    ['fewer than three sources are used', { blend: () => ['EGP', 'KWD', 'LBP'].map((q) => row('2026-12-31', q, 2, [{ key: 'ONE', date: '2026-12-31', rate: 2 }])) }],
  ])('gives the three no rate when %s, and the others are served', async (_why, options) => {
    const rows = crossRates(await latest(provider(options)), 'USD');
    expect(rows.map((r) => r.currency)).toEqual(['ILS', 'USD', 'EUR', 'JOD', 'GBP']);
  });

  it('drops a blended figure that has aged past 7 days while the cache serves stale rates', async () => {
    let now = NOW;
    let down = false;
    const snapshot = { rateDate: '2026-12-31', perEur: { USD: 1.25, ILS: 4 }, blend: { EGP: { perUsd: '53', rateDate: '2026-12-26' } } };
    const cache = new CachedFxRates({ source: { latest: async () => (down ? Promise.reject(new Error('down')) : snapshot) }, ttlMs: 1, now: () => now });
    expect(of(crossRates((await cache.get()).snapshot, 'USD'), 'EGP')).toBeDefined();
    down = true;
    now = new Date('2027-01-03T12:00:00Z');
    expect(of(crossRates((await cache.get()).snapshot, 'USD'), 'EGP')).toBeUndefined();
  });
});

describe('MUT-2421 blended rates: a past day', () => {
  const deps = (p: ReturnType<typeof provider>, store = new MemoryLedgerStore()): FxHistoryDeps => ({ store, url: LATEST, timeoutMs: 1000, fetch: p.fetch, now: () => NOW });

  it('reads the pair from that day, stores it, and asks nothing the second time', async () => {
    const p = provider();
    const d = deps(p);
    expect(await rateOn(d, '2026-11-16', 'USD', 'LBP')).toEqual({ date: '2026-11-16', from: 'USD', to: 'LBP', rate: '89762.00000000', publishedOn: '2026-11-16', derived: false });
    expect((await rateOn(d, '2026-11-16', 'ILS', 'EGP'))?.rate).toBe((53.515 / (4 / 1.25)).toFixed(8));
    const calls = p.asked.length;
    await rateOn(d, '2026-11-16', 'USD', 'KWD');
    expect(p.asked).toHaveLength(calls);
    expect(await d.store.fxDaily.get('2026-11-16', 'USD', 'LBP')).toMatchObject({ rate: '89762.00000000', source: 'BLEND', publishedOn: '2026-11-16' });
  });

  it('never gives the old official pound: nothing for LBP before March 2024', async () => {
    const d = deps(provider({ blend: (date) => three(date!, date!, 30.9, 0.307, 15084) }));
    expect(await rateOn(d, '2023-06-15', 'USD', 'LBP')).toBeNull();
    expect((await rateOn(d, '2023-06-15', 'USD', 'KWD'))?.rate).toBe('0.30700000');
  });

  it('leaves the ECB pairs as they were: no v2 call', async () => {
    const p = provider();
    expect((await rateOn(deps(p), '2026-11-16', 'USD', 'ILS'))?.rate).toBe('3.20000000');
    expect(p.asked.every((u) => u.pathname.startsWith('/v1/'))).toBe(true);
  });

  it('stores the three for the ledger’s days, which posts them as BLEND', async () => {
    const d = deps(provider());
    await storeMissingDays(d, ['2026-11-16']);
    const stored = await d.store.fxDaily.get('2026-11-16', 'USD', 'EGP');
    expect(stored).toMatchObject({ rate: '53.51500000', source: 'BLEND' });
    const ecb = { publishedOn: '2026-11-16', usd: '1.25000000', ils: '4.00000000', blend: { EGP: { perUsd: stored!.rate, publishedOn: '2026-11-15' } } };
    expect(rateFor({ ecb, boi: null }, 'USD', 'EGP', '2026-11-16')).toEqual({ rate: '53.51500000', date: '2026-11-15', source: 'BLEND' });
    expect(rateFor({ ecb, boi: null }, 'USD', 'ILS', '2026-11-16')).toEqual({ rate: '3.20000000', date: '2026-11-16', source: 'ECB' });
    expect(rateFor({ ecb, boi: null }, 'LBP', 'ILS', '2026-11-16')).toBeNull();
  });
});

describe('MUT-2421 blended rates: a savings goal', () => {
  it('keeps the source and date of the rate an amount was read at', async () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const rates = new CachedFxRates({ source: { latest: async () => ({ rateDate: '2026-12-09', perEur: { USD: 1, ILS: 4 }, blend: { EGP: { perUsd: '50', rateDate: '2026-12-08' } } }) }, ttlMs: 60_000, now: () => now });
    const h = accountantHarness({ savingsGoals: true, fxRates: rates });
    h.setNow(now);
    const lina = await person(h, { displayName: 'Lina' });
    const post = async (path: string, body: unknown) => read(await h.app.request(path, json(body, { ...lina.auth, ...idem() }, 'POST')));
    const goal = (await post('/v1/savings-goals', { name: 'Cairo', kind: 'TRIP', currency: 'ILS', amount: '7000.00', opening: '0.00', targetDate: '2027-08-15' })).goal as Loose;
    const { entry } = await post(`/v1/savings-goals/${goal.id}/entries`, { kind: 'ADD', amount: '100.00', currency: 'EGP' });
    expect(entry).toMatchObject({ amount: '8.00', original: { rate: { rate: 12.5, source: 'BLEND', date: '2026-12-08' } } });
  });
});
