import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openBooks } from '../../general-ledger/service.js';
import { TestSources } from '../../general-ledger/__tests__/test-posting.js';
import { MemoryJournal } from '../memory-gl-journal.js';
import { MemoryLedgerStore } from '../memory.js';
import { describeJournalStoreContract } from './store-contract-gl-journal.js';

const enabled = (posting: TestSources['posting']) => {
  const store = new MemoryLedgerStore();
  store.generalLedger.journal = new MemoryJournal(store.generalLedger, posting);
  return store;
};

describeJournalStoreContract('Memory', async (posting) => enabled(posting));

describe('the memory journal alone (MUT-1281)', () => {
  it('posts nothing until it is enabled: local mode keeps no books', async () => {
    const store = new MemoryLedgerStore();
    expect(await store.generalLedger.sync(randomUUID(), [{ type: 'receivable', id: randomUUID() }], { at: new Date() })).toEqual({ posted: [], withoutRate: [] });
  });

  it('leaves a record with no stored rate unposted and says so', async () => {
    const sources = new TestSources();
    const store = enabled(sources.posting);
    const organization = await store.organizations.create({ name: 'B', slug: 'b', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } as never);
    await openBooks(store, organization, { at: new Date(), status: 'ACTIVE' });
    const ref = sources.set(sources.income(randomUUID()), { date: '2026-12-01', minor: 300n, currency: 'USD' });
    expect(await store.generalLedger.sync(organization.id, [ref], { at: new Date() })).toEqual({ posted: [], withoutRate: [ref] });
  });

  it('refuses a rule that does not balance, and rounds what conversion leaves', async () => {
    const sources = new TestSources();
    const store = enabled(sources.posting);
    const organization = await store.organizations.create({ name: 'B', slug: 'b', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } as never);
    await openBooks(store, organization, { at: new Date(), status: 'ACTIVE' });
    const fixedRate = { rate: '3.33330000', date: null, source: 'document' as const };
    const ref = sources.set(sources.income(randomUUID()), { date: '2026-12-01', minor: 101n, currency: 'USD', fixedRate });
    await store.generalLedger.sync(organization.id, [ref], { at: new Date() });
    const [entry] = (await store.generalLedger.listEntries(organization.id, {}, { limit: 1, cursor: null })).items;
    // 1.01 USD: 337; 0.68 + 0.33: 227 + 110 = 337.
    expect(entry!.lines.reduce((sum, l) => sum + l.debitMinor - l.creditMinor, 0n)).toBe(0n);
    const rule = sources.posting.rules.receivable!;
    sources.posting.rules.receivable = { propose: () => ({ entryDate: '2026-12-01', gap: 'ROUNDING', lines: [{ to: { role: 'CASH' }, side: 'DEBIT', amountMinor: 5n, currency: 'ILS' }, { to: { role: 'INCOME_DEFAULT' }, side: 'CREDIT', amountMinor: 4n, currency: 'ILS' }] }) };
    await expect(store.generalLedger.sync(organization.id, [ref], { at: new Date() })).rejects.toThrow('do not balance');
    sources.posting.rules.receivable = rule;
  });
});
