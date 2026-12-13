import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import { daysBefore, parseBoiCsv, perOneUnit, representativeRateOn, RATE_REPLY_CAP_BYTES, type RepresentativeRateDeps } from '../representative-rate.js';

/** MUT-667 (ADR-544, plan T2/T3): the Bank of Israel representative rate, fetched, stored and chosen by date. */

const HEADER = 'SERIES_CODE,FREQ,BASE_CURRENCY,COUNTER_CURRENCY,UNIT_MEASURE,DATA_TYPE,DATA_SOURCE,TIME_COLLECT,CONF_STATUS,PUB_WEBSITE,UNIT_MULT,COMMENTS,TIME_PERIOD,OBS_VALUE,RELEASE_STATUS';
const row = (cur: string, day: string, value: string, mult = 0) => `RER_${cur}_ILS,D,${cur},ILS,ILS,OF00,BOI_MRKT,V,F,Y,${mult},,${day},${value},YP`;
const csv = (...rows: string[]) => [HEADER, ...rows].join('\n');

function deps(over: Partial<RepresentativeRateDeps> & { answers?: string[]; status?: number } = {}) {
  const calls: string[] = [];
  const answers = [...(over.answers ?? [])];
  const store = new MemoryLedgerStore();
  const fake = (async (url: URL | string) => {
    calls.push(String(url));
    const body = answers.shift();
    if (body === undefined) throw new TypeError('fetch failed');
    return new Response(body, { status: over.status ?? 200 });
  }) as typeof fetch;
  const d: RepresentativeRateDeps = { store, url: 'https://edge.boi.gov.il/sdmx/', timeoutMs: 1000, fetch: fake, now: () => new Date('2026-12-14T10:00:00Z'), attempts: new Map(), ...over };
  return { d, calls, store };
}

describe('perOneUnit', () => {
  it('divides by the unit multiplier, 8 decimals, half up', () => {
    expect(perOneUnit('3.326', 0)).toBe('3.32600000');
    expect(perOneUnit('2.0359', 2)).toBe('0.02035900');
    expect(perOneUnit('1.234567891', 2)).toBe('0.01234568');
    expect(perOneUnit('abc', 0)).toBeNull();
    expect(perOneUnit('0', 0)).toBeNull();
  });
});

describe('parseBoiCsv', () => {
  it('reads the rows of the pair by column name and normalises the unit', () => {
    expect(parseBoiCsv(csv(row('USD', '2026-12-11', '3.326'), row('USD', '2026-12-10', '3.31')), 'USD')).toEqual([
      { publishedOn: '2026-12-11', rate: '3.32600000' },
      { publishedOn: '2026-12-10', rate: '3.31000000' },
    ]);
    expect(parseBoiCsv(csv(row('JPY', '2026-12-09', '2.0381', 2)), 'JPY')).toEqual([{ publishedOn: '2026-12-09', rate: '0.02038100' }]);
  });

  it('skips another pair, a malformed value, a day that is not one, and an empty or headerless answer', () => {
    expect(parseBoiCsv(csv(row('EUR', '2026-12-11', '3.9'), row('USD', '2026-02-30', '3.3'), row('USD', '2026-12-11', 'n/a')), 'USD')).toEqual([]);
    expect(parseBoiCsv('', 'USD')).toEqual([]);
    expect(parseBoiCsv('garbage\n1,2,3', 'USD')).toEqual([]);
  });
});

describe('representativeRateOn', () => {
  it('fetches a window ending on the date, stores every row and takes the latest on or before it', async () => {
    const { d, calls, store } = deps({ answers: [csv(row('USD', '2026-12-10', '3.31'), row('USD', '2026-12-11', '3.326'))] });
    expect(await representativeRateOn(d, '2026-12-13', 'USD')).toEqual({ currency: 'USD', publishedOn: '2026-12-11', rate: '3.32600000', source: 'BOI' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('startPeriod=2026-12-03');
    expect(calls[0]).toContain('endPeriod=2026-12-13');
    expect(calls[0]).toContain('BASE_CURRENCY%5D=USD');
    expect((await store.representativeRates.latestOnOrBefore('USD', '2026-12-10'))?.rate).toBe('3.31000000');
  });

  it('a Saturday takes Friday\'s rate from the store without asking the Bank again (asked lately)', async () => {
    const { d, calls } = deps({ answers: [csv(row('USD', '2026-12-11', '3.326'))] });
    await representativeRateOn(d, '2026-12-12', 'USD');
    expect(await representativeRateOn(d, '2026-12-12', 'USD')).toMatchObject({ publishedOn: '2026-12-11' });
    expect(calls).toHaveLength(1);
  });

  it('a back-dated document reads around its own date, and an old date in the store is not refetched', async () => {
    const { d, calls } = deps({ answers: [csv(row('EUR', '2026-03-05', '3.9'))] });
    expect(await representativeRateOn(d, '2026-03-08', 'EUR')).toMatchObject({ publishedOn: '2026-03-05', rate: '3.90000000' });
    expect(calls[0]).toContain('startPeriod=2026-02-26');
    expect(await representativeRateOn(d, '2026-03-08', 'EUR')).toMatchObject({ publishedOn: '2026-03-05' });
    expect(calls).toHaveLength(1);
  });

  it('a recent day asks again for a newer rate after the interval (morning: yesterday; afternoon: today)', async () => {
    let now = new Date('2026-12-14T08:00:00Z');
    const { d, calls } = deps({ answers: [csv(row('USD', '2026-12-11', '3.3')), csv(row('USD', '2026-12-11', '3.3'), row('USD', '2026-12-14', '3.4'))], now: () => now });
    expect(await representativeRateOn(d, '2026-12-14', 'USD')).toMatchObject({ publishedOn: '2026-12-11' });
    now = new Date('2026-12-14T13:30:00Z');
    expect(await representativeRateOn(d, '2026-12-14', 'USD')).toMatchObject({ publishedOn: '2026-12-14', rate: '3.40000000' });
    expect(calls).toHaveLength(2);
  });

  it('the Bank down: a stored rate within a week still answers; nothing within a week is null', async () => {
    const { d, store } = deps({ answers: [] });
    expect(await representativeRateOn(d, '2026-12-13', 'USD')).toBeNull();
    await store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-12-02', rate: '3.30000000', source: 'BOI', fetchedAt: new Date() }]);
    expect(await representativeRateOn(d, '2026-12-13', 'USD')).toBeNull();
    await store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-12-10', rate: '3.31000000', source: 'BOI', fetchedAt: new Date() }]);
    expect(await representativeRateOn({ ...d, attempts: new Map() }, '2026-12-13', 'USD')).toMatchObject({ publishedOn: '2026-12-10' });
  });

  it('retries once, then gives up; a 4xx is not retried; an oversize reply is refused', async () => {
    const twice = deps({ answers: [] });
    expect(await representativeRateOn(twice.d, '2026-12-13', 'USD')).toBeNull();
    expect(twice.calls).toHaveLength(2);
    const notFound = deps({ answers: ['nope', 'nope'], status: 404 });
    expect(await representativeRateOn(notFound.d, '2026-12-13', 'USD')).toBeNull();
    expect(notFound.calls).toHaveLength(1);
    const big = deps({ answers: [HEADER + '\n' + 'x'.repeat(RATE_REPLY_CAP_BYTES + 1)] });
    expect(await representativeRateOn(big.d, '2026-12-13', 'USD')).toBeNull();
  });

  it('no url reads the store only', async () => {
    const { d, calls } = deps({ url: null, answers: [csv(row('USD', '2026-12-11', '3.3'))] });
    expect(await representativeRateOn(d, '2026-12-13', 'USD')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('a published rate is never overwritten', async () => {
    const { store } = deps();
    await store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-12-11', rate: '3.30000000', source: 'BOI', fetchedAt: new Date() }]);
    await store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-12-11', rate: '9.99000000', source: 'BOI', fetchedAt: new Date() }]);
    expect((await store.representativeRates.latestOnOrBefore('USD', '2026-12-11'))?.rate).toBe('3.30000000');
  });

  it('daysBefore', () => {
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28');
  });
});
