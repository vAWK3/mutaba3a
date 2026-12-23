import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { syncSources } from '../../general-ledger/engine.js';
import type { Posting } from '../../general-ledger/journal.js';
import { openBooks } from '../../general-ledger/service.js';
import { TestSources } from '../../general-ledger/__tests__/test-posting.js';
import { prismaJournalTx } from '../prisma-gl-journal.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describeJournalStoreContract } from './store-contract-gl-journal.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma journal store contract (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const sources = new TestSources();
  let current: Posting = sources.posting;
  const store = PrismaLedgerStore.connect(url, { posting: () => current });
  const client = new PrismaClient({ datasourceUrl: url });
  afterAll(async () => {
    await store.disconnect();
    await client.$disconnect();
  });
  describeJournalStoreContract('Prisma', async (posting) => {
    current = posting;
    return store;
  });

  describe('the database itself (MUT-1281)', () => {
    const at = new Date('2026-12-22T08:00:00Z');

    async function books() {
      const unique = randomUUID().slice(0, 8);
      const { user } = await store.users.create({ email: `t-${unique}@books.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
      const made = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `b-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', address: null, at }, 5, { actorId: user.id, requestId: null });
      if (made.kind === 'limit') throw new Error('no profile');
      const organizationId = made.organization.id;
      await openBooks(store, made.organization, { at, status: 'ACTIVE' });
      const accounts = await client.glAccount.findMany({ where: { organizationId } });
      const idOf = (code: string) => accounts.find((a) => a.code === code)!.id;
      return { userId: user.id, organizationId, idOf };
    }
    const header = (organizationId: string, number = 1) => ({ id: randomUUID(), organizationId, fiscalYear: 2026, number, entryDate: '2026-12-01', kind: 'MANUAL' as const, actorType: 'SYSTEM' as const, postedAt: at });
    const line = (organizationId: string, entryId: string, lineNo: number, accountId: string, debitMinor: bigint, creditMinor: bigint) => ({ id: randomUUID(), organizationId, entryId, entryDate: '2026-12-01', lineNo, accountId, debitMinor, creditMinor, originalMinor: debitMinor + creditMinor || 1n, originalCurrency: 'ILS', rate: 1 });

    async function insert(organizationId: string, amounts: Array<[string, bigint, bigint]>) {
      const entry = header(organizationId);
      await client.$transaction(async (tx) => {
        await tx.glEntry.create({ data: entry });
        for (const [i, [accountId, debit, credit]] of amounts.entries()) await tx.glLine.create({ data: line(organizationId, entry.id, i + 1, accountId, debit, credit) });
      });
      return entry;
    }

    it('refuses at commit an entry that is unbalanced, has one line or none, and any line on both sides', async () => {
      const { organizationId, idOf } = await books();
      const [cash, sales] = [idOf('1100'), idOf('4000')];
      await expect(insert(organizationId, [[cash, 100n, 0n], [sales, 0n, 99n]])).rejects.toThrow(/debits and credits differ/);
      await expect(insert(organizationId, [[cash, 100n, 0n]])).rejects.toThrow(/at least two lines/);
      await expect(insert(organizationId, [])).rejects.toThrow(/at least two lines/);
      await expect(insert(organizationId, [[cash, 100n, 100n], [sales, 0n, 99n]])).rejects.toThrow(/gl_lines_one_side/);
      expect(await client.glEntry.count({ where: { organizationId } })).toBe(0);
      await insert(organizationId, [[cash, 100n, 0n], [sales, 0n, 100n]]);
      expect(await client.glEntry.count({ where: { organizationId } })).toBe(1);
    });

    it('refuses to change or delete a posted entry or line, or the account it names', async () => {
      const { organizationId, idOf } = await books();
      const { id } = await insert(organizationId, [[idOf('1100'), 100n, 0n], [idOf('5300'), 0n, 100n]]);
      await expect(client.glEntry.update({ where: { id }, data: { memo: 'x' } })).rejects.toThrow(/INSERT-only/);
      await expect(client.glLine.updateMany({ where: { entryId: id }, data: { memo: 'x' } })).rejects.toThrow(/INSERT-only/);
      await expect(client.glLine.deleteMany({ where: { entryId: id } })).rejects.toThrow(/INSERT-only/);
      await expect(client.glEntry.deleteMany({ where: { id } })).rejects.toThrow(/INSERT-only|Foreign key/);
      await expect(client.glAccount.delete({ where: { id: idOf('5300') } })).rejects.toThrow(/Foreign key/);
    });

    it('numbers parallel postings 1 to 20, and a rolled-back one leaves no gap', async () => {
      const { organizationId } = await books();
      current = sources.posting;
      const income = () => sources.set(sources.income(randomUUID()), { date: '2026-12-01', minor: 300n });
      const refs = Array.from({ length: 20 }, income);
      const rolledBack = client.$transaction(async (tx) => {
        await syncSources(prismaJournalTx(tx), sources.posting, organizationId, [income()], { at });
        throw new Error('rolled back');
      }, { maxWait: 20_000, timeout: 20_000 });
      const post = (ref: (typeof refs)[number]) => client.$transaction((tx) => syncSources(prismaJournalTx(tx), sources.posting, organizationId, [ref], { at }), { maxWait: 20_000, timeout: 20_000 });
      const settled = await Promise.allSettled([rolledBack, ...refs.map(post)]);
      expect(settled.map((s) => s.status)).toEqual(['rejected', ...refs.map(() => 'fulfilled')]);
      const numbers = (await client.glEntry.findMany({ where: { organizationId }, orderBy: { number: 'asc' } })).map((e) => e.number);
      expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    });

    it('one record posted by many transactions at once has one entry', async () => {
      const { organizationId } = await books();
      const ref = sources.set(sources.income(randomUUID()), { date: '2026-12-01', minor: 300n });
      await Promise.all(Array.from({ length: 5 }, () => client.$transaction((tx) => syncSources(prismaJournalTx(tx), sources.posting, organizationId, [ref], { at }), { maxWait: 20_000, timeout: 20_000 })));
      expect(await client.glEntry.count({ where: { organizationId } })).toBe(1);
    });

    it('a closed month undoes the whole write', async () => {
      const { organizationId } = await books();
      await store.organizations.closeMonth(organizationId, '2026-11', null, at, { actorId: randomUUID(), requestId: null });
      const ref = sources.set(sources.income(randomUUID()), { date: '2026-11-10', minor: 300n });
      const write = client.$transaction(async (tx) => {
        await tx.conversion.create({ data: { organizationId, occurredOn: '2026-11-10', amountMinor: 1n, currency: 'ILS', toAmountMinor: 1n, toCurrency: 'USD', createdAt: at, updatedAt: at } });
        await syncSources(prismaJournalTx(tx), sources.posting, organizationId, [ref], { at });
      });
      await expect(write).rejects.toMatchObject({ name: 'PeriodClosed' });
      expect([await client.conversion.count({ where: { organizationId } }), await client.glEntry.count({ where: { organizationId } })]).toEqual([0, 0]);
    });

    it('the purge deletes a profile with a journal, reversals included', async () => {
      const { userId, organizationId } = await books();
      const ref = sources.set(sources.income(randomUUID()), { date: '2026-12-01', minor: 300n });
      await store.generalLedger.sync(organizationId, [ref], { at });
      sources.set(ref, null);
      await store.generalLedger.sync(organizationId, [ref], { at });
      await client.user.update({ where: { id: userId }, data: { closeRequestedAt: new Date('2026-01-01T00:00:00Z'), deleteAfter: new Date('2026-02-01T00:00:00Z') } });
      expect(await store.accountPurge.claim(userId, at)).not.toBeNull();
      expect(await store.accountPurge.purge(userId, at)).not.toBeNull();
      expect([await client.organization.count({ where: { id: organizationId } }), await client.glEntry.count({ where: { organizationId } }), await client.glLine.count({ where: { organizationId } })]).toEqual([0, 0, 0]);
    });
  });
}
