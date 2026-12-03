import { describe, expect, it } from 'vitest';
import { fxPairKey, prefetchRates, rateOn, type FxHistoryDeps } from '../fx-history.js';
import { MemoryLedgerStore } from '../repositories/memory.js';

/** MUT-1093 (epic MUT-1055): the ECB rate on a past day, with the provider stubbed (never a real call). */
const NOW = new Date('2026-12-03T10:00:00Z');
const URL = 'https://api.frankfurter.dev/v1/latest';

interface Stub {
  calls: string[];
  fetch: typeof fetch;
}

/** `answers`: requested date → provider answer ({ date, USD, ILS }), or a status number, or 'throw' / 'hang'. */
function stub(answers: Record<string, { date: string; USD: number; ILS: number } | number | 'throw' | 'hang'>): Stub {
  const calls: string[] = [];
  const fetchStub = (async (input: URL | string, init?: RequestInit) => {
    const url = new globalThis.URL(String(input));
    const date = url.pathname.split('/').pop() ?? '';
    calls.push(date);
    const a = answers[date];
    if (a === 'throw') throw new Error('network down');
    if (a === 'hang') return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    if (typeof a === 'number' || a === undefined) return new Response('{}', { status: a ?? 404 });
    return new Response(JSON.stringify({ base: 'EUR', date: a.date, rates: { USD: a.USD, ILS: a.ILS } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, fetch: fetchStub };
}

const deps = (s: Stub, store = new MemoryLedgerStore(), timeoutMs = 3000): FxHistoryDeps & { store: MemoryLedgerStore } => ({ store, url: URL, timeoutMs, fetch: s.fetch, now: () => NOW });

const FRIDAY = { date: '2026-11-27', USD: 1.1573, ILS: 3.7845 };

describe('rateOn', () => {
  it('a hit: derives the pair from the day\'s EUR rates, as an 8-decimal string, and says which day published it', async () => {
    const s = stub({ '2026-11-20': { date: '2026-11-20', USD: 1.25, ILS: 4 } });
    const rate = await rateOn(deps(s), '2026-11-20', 'USD', 'ILS');
    expect(rate).toEqual({ date: '2026-11-20', from: 'USD', to: 'ILS', rate: '3.20000000', publishedOn: '2026-11-20', derived: false });
    expect((await rateOn(deps(s), '2026-11-20', 'EUR', 'USD'))?.rate).toBe('1.25000000');
  });

  it('a miss then a hit: the first ask fetches and stores both rows, the second reads the table', async () => {
    const s = stub({ '2026-11-20': { date: '2026-11-20', USD: 1.25, ILS: 4 } });
    const d = deps(s);
    await rateOn(d, '2026-11-20', 'USD', 'ILS');
    expect(await d.store.fxDaily.get('2026-11-20', 'EUR', 'USD')).toMatchObject({ rate: '1.25000000', publishedOn: '2026-11-20', source: 'ECB' });
    expect(await d.store.fxDaily.get('2026-11-20', 'EUR', 'ILS')).toMatchObject({ rate: '4.00000000' });
    await rateOn(d, '2026-11-20', 'ILS', 'USD');
    expect(s.calls).toEqual(['2026-11-20']);
  });

  it('a weekend: the provider answers with Friday; both the Saturday and the Friday are stored, so neither is fetched again', async () => {
    const s = stub({ '2026-11-28': FRIDAY });
    const d = deps(s);
    const rate = await rateOn(d, '2026-11-28', 'EUR', 'ILS');
    expect(rate).toMatchObject({ rate: '3.78450000', publishedOn: '2026-11-27' });
    expect(await d.store.fxDaily.get('2026-11-27', 'EUR', 'ILS')).toMatchObject({ publishedOn: '2026-11-27' });
    await rateOn(d, '2026-11-28', 'USD', 'EUR');
    await rateOn(d, '2026-11-27', 'USD', 'EUR');
    expect(s.calls).toEqual(['2026-11-28']);
  });

  it('JOD goes through the USD peg, on either side, and is marked derived', async () => {
    const s = stub({ '2026-11-20': { date: '2026-11-20', USD: 1.25, ILS: 4 } });
    const usdToJod = await rateOn(deps(s), '2026-11-20', 'USD', 'JOD');
    expect(usdToJod).toMatchObject({ rate: '0.70900000', derived: true });
    const jodToIls = await rateOn(deps(s), '2026-11-20', 'JOD', 'ILS');
    // 4 ILS per EUR / (0.709 × 1.25 JOD per EUR) = 4.5133...
    expect(jodToIls).toMatchObject({ rate: (4 / (0.709 * 1.25)).toFixed(8), derived: true });
  });

  it('the same currency is 1 with no lookup', async () => {
    const s = stub({});
    expect(await rateOn(deps(s), '2026-11-20', 'ILS', 'ILS')).toMatchObject({ rate: '1.00000000', publishedOn: null });
    expect(s.calls).toEqual([]);
  });

  it('keeps the provider\'s precision (no float noise) in what it stores', async () => {
    const s = stub({ '2026-11-20': { date: '2026-11-20', USD: 1.1573, ILS: 3.78451234 } });
    const d = deps(s);
    await rateOn(d, '2026-11-20', 'EUR', 'ILS');
    expect((await d.store.fxDaily.get('2026-11-20', 'EUR', 'ILS'))?.rate).toBe('3.78451234');
    expect((await d.store.fxDaily.get('2026-11-20', 'EUR', 'USD'))?.rate).toBe('1.15730000');
  });

  it('a 5xx, a network failure, a malformed answer, a timeout: null, never a throw, nothing stored', async () => {
    for (const answer of [500, 'throw', 'hang'] as const) {
      const s = stub({ '2026-11-20': answer });
      const d = deps(s, new MemoryLedgerStore(), 50);
      expect(await rateOn(d, '2026-11-20', 'USD', 'ILS')).toBeNull();
      expect(await d.store.fxDaily.get('2026-11-20', 'EUR', 'USD')).toBeNull();
    }
    const bad = { calls: [] as string[], fetch: (async () => new Response(JSON.stringify({ base: 'EUR', date: 'nope', rates: {} }), { status: 200 })) as unknown as typeof fetch };
    expect(await rateOn(deps(bad), '2026-11-20', 'USD', 'ILS')).toBeNull();
  });

  it('an answer dated after the day asked for is refused (the ECB never publishes ahead)', async () => {
    const s = stub({ '2026-11-20': { date: '2026-11-21', USD: 1.25, ILS: 4 } });
    expect(await rateOn(deps(s), '2026-11-20', 'USD', 'ILS')).toBeNull();
  });

  it('the future and a day that is not a date have no rate and are not fetched', async () => {
    const s = stub({});
    expect(await rateOn(deps(s), '2026-12-04', 'USD', 'ILS')).toBeNull();
    expect(await rateOn(deps(s), '2026-02-30', 'USD', 'ILS')).toBeNull();
    expect(s.calls).toEqual([]);
  });

  it('today and yesterday are answered but not stored (the ECB may not have published yet)', async () => {
    const s = stub({ '2026-12-03': { date: '2026-12-02', USD: 1.25, ILS: 4 } });
    const d = deps(s);
    expect(await rateOn(d, '2026-12-03', 'USD', 'ILS')).toMatchObject({ publishedOn: '2026-12-02' });
    expect(await d.store.fxDaily.get('2026-12-03', 'EUR', 'USD')).toBeNull();
  });
});

describe('prefetchRates', () => {
  it('one provider call per distinct day, deduplicates pairs, returns the map and nothing missing', async () => {
    const s = stub({ '2026-11-20': { date: '2026-11-20', USD: 1.25, ILS: 4 }, '2026-11-19': { date: '2026-11-19', USD: 1.2, ILS: 4.2 } });
    const pairs = [
      { date: '2026-11-20', from: 'USD', to: 'ILS' },
      { date: '2026-11-20', from: 'USD', to: 'ILS' },
      { date: '2026-11-20', from: 'EUR', to: 'ILS' },
      { date: '2026-11-19', from: 'USD', to: 'ILS' },
    ] as const;
    const out = await prefetchRates(deps(s), pairs);
    expect(out.missing).toEqual([]);
    expect([...out.rates.keys()].sort()).toEqual(['2026-11-19|USD|ILS', '2026-11-20|EUR|ILS', '2026-11-20|USD|ILS']);
    expect(out.rates.get(fxPairKey(pairs[0]))?.rate).toBe('3.20000000');
    expect([...s.calls].sort()).toEqual(['2026-11-19', '2026-11-20']);
  });

  it('a failing day is reported missing and does not stop the others; it never throws', async () => {
    const s = stub({ '2026-11-20': { date: '2026-11-20', USD: 1.25, ILS: 4 }, '2026-11-19': 503 });
    const out = await prefetchRates(deps(s), [
      { date: '2026-11-20', from: 'USD', to: 'ILS' },
      { date: '2026-11-19', from: 'USD', to: 'ILS' },
    ]);
    expect(out.rates.size).toBe(1);
    expect(out.missing).toEqual([{ date: '2026-11-19', from: 'USD', to: 'ILS' }]);
  });

  it('the budget ends the wait: a hanging provider leaves every pair missing, quickly', async () => {
    const s = stub({ '2026-11-20': 'hang', '2026-11-19': 'hang' });
    const started = Date.now();
    const out = await prefetchRates(deps(s, new MemoryLedgerStore(), 10_000), [
      { date: '2026-11-20', from: 'USD', to: 'ILS' },
      { date: '2026-11-19', from: 'USD', to: 'ILS' },
    ], { budgetMs: 80 });
    expect(out.rates.size).toBe(0);
    expect(out.missing).toHaveLength(2);
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('at most four days are in flight at once', async () => {
    let live = 0;
    let peak = 0;
    const fetchStub = (async (input: URL | string) => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 10));
      live -= 1;
      const date = new globalThis.URL(String(input)).pathname.split('/').pop()!;
      return new Response(JSON.stringify({ base: 'EUR', date, rates: { USD: 1.2, ILS: 4 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const pairs = Array.from({ length: 12 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, from: 'USD' as const, to: 'ILS' as const }));
    const out = await prefetchRates({ store: new MemoryLedgerStore(), url: URL, timeoutMs: 3000, fetch: fetchStub, now: () => NOW }, pairs);
    expect(out.missing).toEqual([]);
    expect(peak).toBeLessThanOrEqual(4);
  });
});
