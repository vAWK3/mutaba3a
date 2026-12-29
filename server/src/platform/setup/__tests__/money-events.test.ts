import { describe, expect, it } from 'vitest';
import { accountantHarness } from '../../../__tests__/helpers/accountants.js';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import { PrismaLedgerStore } from '../../../repositories/prisma.js';
import type { LedgerStore } from '../../../repositories/ports.js';
import { withMoneySetupEvents } from '../money-events.js';

/** The methods of the store's own class: a copy of its properties (`{ ...store }`) loses them. */
const classMethods = (store: object) => Object.getOwnPropertyNames(Object.getPrototypeOf(store)).filter((k) => k !== 'constructor');

describe('withMoneySetupEvents: the wrapped store is still the whole store', () => {
  // Nothing listens on that port: connect() opens nothing until a query.
  const stores: [string, () => LedgerStore][] = [
    ['Postgres', () => PrismaLedgerStore.connect('postgresql://x:x@127.0.0.1:1/x')],
    ['memory', () => new MemoryLedgerStore()],
  ];

  it.each(stores)('keeps every method and repository of the %s store', (_, make) => {
    const store = make() as LedgerStore & Record<string, unknown>;
    const wrapped = withMoneySetupEvents(store, () => new Date()) as typeof store;
    expect(classMethods(store)).toContain('ping');
    expect(classMethods(store).filter((name) => typeof wrapped[name] !== typeof store[name])).toEqual([]);
    expect(Object.keys(store).filter((name) => typeof wrapped[name] !== typeof store[name])).toEqual([]);
  });

  it('answers /ready with the setup on', async () => {
    const verifier = { verify: async () => Promise.reject(new Error('unused')) };
    const team = { check: async () => ({ verdict: 'UNKNOWN' as const, stale: false, source: null, role: null }) };
    const h = accountantHarness({ businessDetails: true, businessSetup: { pageToken: 'setup-page-service-token-with-32-characters', verifier, team } });
    expect((await h.app.request('/ready')).status).toBe(200);
  });
});
