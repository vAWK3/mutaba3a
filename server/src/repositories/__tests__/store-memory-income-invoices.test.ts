import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreIncomeInvoicesContract } from './store-contract-income-invoices.js';

describeLedgerStoreIncomeInvoicesContract('Memory', async () => new MemoryLedgerStore());

describe('MUT-507: the memory store keeps invoice-inbox items out of the local snapshot', () => {
  it('a snapshot names no income-invoice map, so its format version does not move', () => {
    const maps = Object.keys(new MemoryLedgerStore().snapshot().maps);
    expect(maps.some((name) => /income/i.test(name))).toBe(false);
  });
});
