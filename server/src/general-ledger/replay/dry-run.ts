import { randomUUID } from 'node:crypto';
import { ApiError } from '../../errors.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { assertBalanced, type JournalTx } from '../engine.js';
import { refKey, type DatedRef, type GlEntry, type GlEntryDraft } from '../journal.js';
import { dealerTypeOfProfile } from '../reader.js';
import { newBooks } from '../service.js';
import { inReplayOrder, openingEntryOf } from './plan.js';
import { walk } from './walk.js';
import { rulesOf } from '../../jurisdictions/index.js';

export interface DryRun {
  template: string;
  homeCurrency: string;
  openingDate: string;
  /** By source type. */
  records: Record<string, number>;
  openingLines: number;
  entries: number;
  /** What the trial balance would close at, in the home currency's minor units. */
  accounts: Array<{ code: string; name: string; debitMinor: bigint; creditMinor: bigint }>;
  /** Days whose rate is not stored near enough: the run fetches them first. */
  daysWithoutRate: string[];
  withoutRate: DatedRef[];
  refused: DatedRef[];
}

/**
 * MUT-1283 AC 2: the whole replay of a profile with no books, over a journal kept in memory: it reads the profile and writes
 * nothing. Figures at today's stored rates; the run itself fetches the missing days first.
 */
export async function dryRunReplay(store: LedgerStore, organization: Organization, at: Date): Promise<DryRun> {
  if ((await store.generalLedger.read(organization.id)).books) throw new ApiError('CONFLICT', 'This profile’s books are already open', { reason: 'BOOKS_OPEN' });
  const { books, accounts } = newBooks(organization, organization.defaultCurrency, await dealerTypeOfProfile(store, organization.id), { at, status: 'REPLAYING', taxFormLines: (await rulesOf(store, organization.id)).offers.taxFormLines });
  return store.generalLedger.replay(organization.id, async (real) => {
    const entries: GlEntry[] = [];
    const opening = new Map<string, GlEntry>();
    const kept = (draft: GlEntryDraft): GlEntry => ({ ...draft, fiscalYear: Number(draft.entryDate.slice(0, 4)), number: entries.length + 1 });
    const ofRef = (type: string, id: string) => entries.filter((e) => e.kind === 'SOURCE' && e.sourceType === type && e.sourceId === id);
    const undone = new Set<string>();
    const tx: JournalTx = {
      books: async () => books,
      lock: async () => ({ closedThroughMonth: null, timezone: organization.timezone }),
      chart: async () => ({ accounts, mappings: [] }),
      liveEntry: async (_o, ref) => ofRef(ref.type, ref.id).find((e) => !undone.has(e.id)) ?? null,
      liveEntries: async () => entries.filter((e) => e.kind === 'SOURCE' && !undone.has(e.id)),
      originalTotals: async () => [],
      postings: async (_o, ref) => ofRef(ref.type, ref.id).length,
      insert: async (draft) => {
        assertBalanced(draft.lines);
        if (draft.reversalOfId) undone.add(draft.reversalOfId);
        const entry = kept(draft);
        entries.push(entry);
        return entry;
      },
      rate: (from, home, date) => real.rate(from, home, date),
      openingRecord: async (_o, ref) => opening.get(refKey(ref)) ?? null,
      openingRecords: async () => [...opening.values()],
      putOpeningRecord: async (_o, ref, entry) => void (entry ? opening.set(refKey(ref), kept(entry)) : opening.delete(refKey(ref))),
      retireOpeningRecord: async (_o, ref) => void opening.delete(refKey(ref)),
      heldEvents: async () => 0,
    };
    const refs = inReplayOrder((await real.posting.reader.refs?.(organization.id)) ?? []);
    await walk(tx, real.posting, organization.id, refs.filter((r) => r.date < books.openingDate!), { at, opening: true });
    const openingEntry = openingEntryOf(books, accounts, [...opening.values()], at);
    if (openingEntry) await tx.insert({ ...openingEntry, id: randomUUID() });
    const { withoutRate, refused } = await walk(tx, real.posting, organization.id, refs, { at, opening: false });

    const daysWithoutRate = new Set<string>();
    for (const { date, currencies } of refs) {
      for (const currency of currencies) if (currency !== books.homeCurrency && !daysWithoutRate.has(date) && ((await real.rate(currency as never, books.homeCurrency as never, date))?.source ?? 'stale') === 'stale') daysWithoutRate.add(date);
    }
    const records: Record<string, number> = {};
    for (const { type } of refs) records[type] = (records[type] ?? 0) + 1;
    const totals = new Map<string, { debitMinor: bigint; creditMinor: bigint }>();
    for (const l of entries.flatMap((e) => e.lines)) {
      const sum = totals.get(l.accountId) ?? { debitMinor: 0n, creditMinor: 0n };
      totals.set(l.accountId, { debitMinor: sum.debitMinor + l.debitMinor, creditMinor: sum.creditMinor + l.creditMinor });
    }
    return {
      template: books.template, homeCurrency: books.homeCurrency, openingDate: books.openingDate!, records, openingLines: openingEntry?.lines.length ?? 0, entries: entries.length,
      accounts: accounts.flatMap((a) => (totals.has(a.id) ? [{ code: a.code, name: a.nameEn, ...totals.get(a.id)! }] : [])),
      daysWithoutRate: [...daysWithoutRate].sort(), withoutRate, refused,
    };
  });
}
