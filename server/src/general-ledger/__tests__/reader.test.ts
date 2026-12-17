import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, expenseOn, person } from '../../__tests__/helpers/accountants.js';
import { derivedJournalReader, readerFor } from '../reader.js';

/** MUT-1164 (P8): the derived reader only adapts `buildJournal`: the journal of a period and the profile's accounts. */
describe('derivedJournalReader', () => {
  it('reads a period’s entries as buildJournal makes them, and nothing outside it', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    await expenseOn(h, owner, profileId, 'Printer paper');
    const reader = readerFor(h.store);
    const { entries, nextCursor } = await reader.entries(profileId, '2026-11-01', '2026-11-30');
    expect(nextCursor).toBeNull();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ date: '2026-11-01', ref: { type: 0 }, lines: [{ account: 'EXPNOCAT', side: 'D', minor: 1200n }, { account: 'EXPPAY', side: 'C', minor: 1200n }] });
    expect((await reader.entries(profileId, '2026-12-01', '2026-12-31')).entries).toEqual([]);
  });

  it('lists the fixed accounts once, with names in every language', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accounts = await derivedJournalReader(h.store).accounts(profileId);
    expect(new Set(accounts.map((a) => a.key)).size).toBe(accounts.length);
    for (const a of accounts) expect(Object.values(a.names).every((n) => n.length > 0)).toBe(true);
  });
});
