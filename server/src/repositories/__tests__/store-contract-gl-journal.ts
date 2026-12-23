import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { GlEntryView, Posting, SourceRef } from '../../general-ledger/journal.js';
import { openBooks } from '../../general-ledger/service.js';
import { TestSources } from '../../general-ledger/__tests__/test-posting.js';
import type { LedgerStore } from '../ports.js';

/** MUT-1281 contract, in memory and on Postgres: the engine posts, reverses and re-posts the same way on both. */
export function describeJournalStoreContract(name: string, makeStore: (posting: Posting) => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = new Date('2026-12-22T08:00:00Z');
  const sources = new TestSources();
  const { income, payment } = sources;

  async function setup(options: { books?: boolean; currency?: string } = {}) {
    const store = await makeStore(sources.posting);
    const { user } = await store.users.create({ email: `t-${unique()}@books.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
    const made = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `b-${unique()}`, defaultCurrency: options.currency ?? 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', address: null, at }, 5, { actorId: user.id, requestId: null });
    if (made.kind === 'limit') throw new Error('no profile');
    const { organization } = made;
    if (options.books !== false) await openBooks(store, organization, { at, status: 'ACTIVE' });
    const chart = await store.generalLedger.read(organization.id);
    const codeOf = new Map(chart.accounts.map((a) => [a.id, a.code]));
    const sync = (...refs: SourceRef[]) => store.generalLedger.sync(organization.id, refs, { at });
    const entries = async () => (await store.generalLedger.listEntries(organization.id, {}, { limit: 100, cursor: null })).items.sort((a, b) => a.number - b.number);
    const shown = (e: GlEntryView) => e.lines.map((l) => `${l.debitMinor > 0n ? 'Dr' : 'Cr'} ${codeOf.get(l.accountId)} ${l.debitMinor + l.creditMinor}`);
    return { store, organization, sync, entries, shown };
  }
  const kinds = (entries: GlEntryView[]) => entries.map((e) => [e.number, e.kind, e.entryDate]);

  describe(`${name} journal (MUT-1281)`, () => {
    it('posts nothing on a profile with no books', async () => {
      const { sync, entries } = await setup({ books: false });
      expect(await sync(sources.set(income(randomUUID()), { date: '2026-12-01', minor: 11800n }))).toEqual({ posted: [], withoutRate: [] });
      expect(await entries()).toEqual([]);
    });

    it('posts once, reverses and re-posts on a change, reverses on a delete', async () => {
      const { store, organization, sync, entries, shown } = await setup();
      const customerId = randomUUID();
      const ref = sources.set(income(randomUUID()), { date: '2026-12-01', minor: 300n, customerId });
      expect((await sync(ref)).posted).toMatchObject([{ kind: 'SOURCE', sourceType: 'receivable' }]);
      expect((await sync(ref)).posted).toEqual([]);
      let [first] = await entries();
      expect(first).toMatchObject({ fiscalYear: 2026, number: 1, kind: 'SOURCE', sourceKey: `receivable:${ref.id}:1`, reversedById: null, actorType: 'SYSTEM' });
      expect(shown(first!)).toEqual(['Dr 1300 300', 'Cr 4000 200', 'Cr 2200 100']);
      expect(first!.lines[0]).toMatchObject({ customerId, rate: '1.00000000', rateSource: null, originalMinor: 300n, originalCurrency: 'ILS' });

      sources.set(ref, { date: '2026-12-02', minor: 600n, customerId });
      expect((await sync(ref)).posted.map((p) => p.kind)).toEqual(['REVERSAL', 'SOURCE']);
      sources.set(ref, null);
      expect((await sync(ref)).posted.map((p) => p.kind)).toEqual(['REVERSAL']);
      expect((await sync(ref)).posted).toEqual([]);
      const all = await entries();
      expect(kinds(all)).toEqual([[1, 'SOURCE', '2026-12-01'], [2, 'REVERSAL', '2026-12-01'], [3, 'SOURCE', '2026-12-02'], [4, 'REVERSAL', '2026-12-02']]);
      [first] = all;
      expect(first!.reversedById).toBe(all[1]!.id);
      expect(shown(all[1]!)).toEqual(['Cr 1300 300', 'Dr 4000 200', 'Dr 2200 100']);
      expect((await store.generalLedger.read(organization.id)).usedAccountIds.size).toBe(3);

      // The same record back as it was posts again, under the next key.
      sources.set(ref, { date: '2026-12-01', minor: 300n, customerId });
      await sync(ref);
      expect((await entries()).at(-1)).toMatchObject({ number: 5, sourceKey: `receivable:${ref.id}:3` });
    });

    it('a mapping changed since does not re-post, and issuing a document does not either', async () => {
      const { store, organization, sync, entries } = await setup();
      const ref = sources.set(income(randomUUID()), { date: '2026-12-01', minor: 300n });
      await sync(ref);
      const sales = (await store.generalLedger.read(organization.id)).accounts.find((a) => a.code === '4050')!;
      await store.generalLedger.change(organization.id, () => ({ change: { putMappings: [{ organizationId: organization.id, kind: 'INCOME_RATE', key: '1800', accountId: sales.id, version: 1 }] }, result: null }));
      sources.set(ref, { date: '2026-12-01', minor: 300n, documentRef: randomUUID() });
      expect((await sync(ref)).posted).toEqual([]);
      const next = sources.set(income(randomUUID()), { date: '2026-12-01', minor: 300n });
      await sync(next);
      expect((await entries()).at(-1)!.lines[1]!.accountId).toBe(sales.id);
    });

    it('refuses an entry dated in a closed month; a delete then reverses today', async () => {
      const { store, organization, sync, entries } = await setup();
      const ref = sources.set(income(randomUUID()), { date: '2026-11-10', minor: 300n });
      await sync(ref);
      await store.organizations.closeMonth(organization.id, '2026-11', null, at, { actorId: randomUUID(), requestId: null });
      const [late, open] = [sources.set(income(randomUUID()), { date: '2026-11-30', minor: 300n }), sources.set(income(randomUUID()), { date: '2026-12-05', minor: 300n })];
      await expect(sync(open, late)).rejects.toMatchObject({ name: 'PeriodClosed', month: '2026-11' });
      expect(await entries()).toHaveLength(1);
      sources.set(ref, { date: '2026-11-10', minor: 900n });
      await expect(sync(ref)).rejects.toMatchObject({ name: 'PeriodClosed' });
      // Who it is about may still change: an adjustment in the open month.
      sources.set(ref, { date: '2026-11-10', minor: 300n, customerId: randomUUID() });
      await sync(ref);
      sources.set(ref, null);
      await sync(ref);
      expect(kinds(await entries())).toEqual([[1, 'SOURCE', '2026-11-10'], [2, 'REVERSAL', '2026-12-22'], [3, 'SOURCE', '2026-12-22'], [4, 'REVERSAL', '2026-12-22']]);
    });

    it('carries the original currency, the document’s rate first, and re-posts what depends on it', async () => {
      const { store, sync, entries, shown } = await setup({ currency: 'JOD' });
      const usd = { currency: 'USD', minor: 30_000n };
      const fixedRate = { rate: '0.70000000', date: '2026-12-01', source: 'document' as const };
      const ref = sources.set(income(randomUUID()), { ...usd, date: '2026-12-01', fixedRate });
      for (const [quote, rate] of [['USD', '1.10000000'], ['ILS', '4.00000000']] as const) await store.fxDaily.put({ date: '2026-12-14', base: 'EUR', quote, rate, publishedOn: '2026-12-14', source: 'ECB', fetchedAt: at });
      const paid = sources.set(payment(randomUUID()), { ...usd, date: '2026-12-15', settles: ref.id });
      await sync(paid, ref);
      const [posted, settled] = await entries();
      expect(posted!.lines[0]).toMatchObject({ debitMinor: 210_000n, originalMinor: 30_000n, originalCurrency: 'USD', rate: '0.70000000', rateSource: 'document', rateDate: '2026-12-01' });
      // 300 USD at the peg is 212.700 JOD; the income stood at 210.000, so 2.700 is an exchange gain.
      expect(shown(settled!)).toEqual(['Dr 1200 212700', 'Cr 1300 210000', 'Cr 5800 2700']);
      expect(settled!.lines.map((l) => l.rateSource)).toEqual(['ECB', 'record', null]);
      sources.set(ref, { ...usd, date: '2026-12-01', fixedRate: { ...fixedRate, rate: '0.70900000' } });
      const { posted: again } = await sync(ref);
      expect(again.map((p) => `${p.sourceType} ${p.kind}`)).toEqual(['receivable REVERSAL', 'receivable SOURCE', 'payment REVERSAL', 'payment SOURCE']);
      expect(shown((await entries()).at(-1)!)).toEqual(['Dr 1200 212700', 'Cr 1300 212700']);
    });

    it('lists by period, account, source and kind, in pages', async () => {
      const { store, organization, sync } = await setup();
      const refs = ['2026-10-01', '2026-11-01', '2026-12-01'].map((date) => sources.set(income(randomUUID()), { date, minor: 300n }));
      await sync(...refs, sources.set(payment(randomUUID()), { date: '2026-12-01', minor: 300n }));
      const list = async (filter: Parameters<typeof store.generalLedger.listEntries>[1], page: Partial<Parameters<typeof store.generalLedger.listEntries>[2]> = {}) => store.generalLedger.listEntries(organization.id, filter, { limit: 10, cursor: null, ...page });
      expect((await list({ from: '2026-11-01', to: '2026-11-30' })).items).toHaveLength(1);
      const bank = (await store.generalLedger.read(organization.id)).accounts.find((a) => a.code === '1200')!;
      expect((await list({ accountId: bank.id })).items).toHaveLength(1);
      expect((await list({ sourceType: 'receivable' })).items).toHaveLength(3);
      expect((await list({ kind: 'REVERSAL' })).items).toHaveLength(0);
      const first = await list({}, { limit: 3 });
      const rest = await list({}, { limit: 3, cursor: first.nextCursor });
      expect([...first.items, ...rest.items].map((e) => e.number)).toEqual([4, 3, 2, 1]);
      expect(rest.nextCursor).toBeNull();
      expect(await store.generalLedger.getEntry(organization.id, first.items[0]!.id)).toEqual(first.items[0]);
      expect(await store.generalLedger.getEntry(randomUUID(), first.items[0]!.id)).toBeNull();
    });
  });
}
