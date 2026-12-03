import { describe, expect, it } from 'vitest';
import type { FxDailyRateRecord, LedgerStore } from '../ports.js';

/** MUT-1093 storage contract: past ECB rates, written once per (date, base, quote), read back as exact decimal strings. */
export function describeLedgerStoreFxDailyContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => `${1900 + Math.floor(Math.random() * 90)}-0${1 + Math.floor(Math.random() * 9)}-1${Math.floor(Math.random() * 9)}`;
  const row = (date: string, over: Partial<FxDailyRateRecord> = {}): FxDailyRateRecord => ({ date, base: 'EUR', quote: 'USD', rate: '1.15730000', publishedOn: date, source: 'ECB', fetchedAt: new Date('2026-12-03T09:00:00Z'), ...over });

  describe(`${name} LedgerStore past FX rates contract (MUT-1093)`, () => {
    it('get is null before a put, then returns exactly what was put (the rate as a string, 8 decimals)', async () => {
      const store = await makeStore();
      const date = unique();
      expect(await store.fxDaily.get(date, 'EUR', 'USD')).toBeNull();
      await store.fxDaily.put(row(date));
      expect(await store.fxDaily.get(date, 'EUR', 'USD')).toEqual(row(date));
      expect(await store.fxDaily.get(date, 'EUR', 'ILS')).toBeNull();
    });

    it('a day asked for on a weekend keeps the published day; putting the same key again replaces, never duplicates', async () => {
      const store = await makeStore();
      const date = unique();
      await store.fxDaily.put(row(date, { publishedOn: '1999-01-01' }));
      expect((await store.fxDaily.get(date, 'EUR', 'USD'))?.publishedOn).toBe('1999-01-01');
      await store.fxDaily.put(row(date, { rate: '1.16000000', publishedOn: '1999-01-02' }));
      expect(await store.fxDaily.get(date, 'EUR', 'USD')).toMatchObject({ rate: '1.16000000', publishedOn: '1999-01-02' });
    });

    it('keeps eight decimals exactly', async () => {
      const store = await makeStore();
      const date = unique();
      await store.fxDaily.put(row(date, { quote: 'ILS', rate: '3.78451234' }));
      expect((await store.fxDaily.get(date, 'EUR', 'ILS'))?.rate).toBe('3.78451234');
    });
  });
}
