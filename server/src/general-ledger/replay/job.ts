import { randomUUID } from 'node:crypto';
import type { BackgroundJob } from '../../background/records.js';
import type { JobHandler } from '../../background/runner.js';
import { storeMissingDays, type FxHistoryDeps } from '../../fx-history.js';
import type { Logger } from '../../logger.js';
import { todayIn } from '../../dates.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { after, foreignDays, inReplayOrder, openingEntryOf, replayKey, type ReplayKey } from './plan.js';
import type { ReplayPreview, ReplayProgress } from './records.js';
import { walk } from './walk.js';

/**
 * MUT-1283 (ADR-564 d9, ADR-742): opens books on a profile that has a history. Its steps: the exchange rates the records
 * need; every record from before the opening day, into the opening records; the opening entry; the opening year's records,
 * one by one in date order; then the books are ACTIVE. Each step is one transaction under the books' lock, so a person's
 * write lands before or after it and posts by itself. Running any of it again changes nothing.
 */
export const REPLAY_BATCH = 100;
const RATE_DAYS = 40;

type Cursor = { phase: 'rates'; day: string | null } | { phase: 'before' | 'year'; key: ReplayKey | null } | { phase: 'opening' | 'finish' };
const NOTHING: ReplayProgress = { done: 0, total: 0, entries: 0, withoutRate: 0, refused: 0 };

export interface ReplayDeps {
  store: LedgerStore;
  logger: Pick<Logger, 'warn' | 'info'>;
  fx: Pick<FxHistoryDeps, 'url' | 'timeoutMs' | 'fetch'> | null;
  /** Records per step. */
  batchSize?: number;
}

/** The profile's replay: the one running, or a new one. The books must be there. */
export const startReplay = (store: LedgerStore, organizationId: string, at: Date) => store.backgroundJobs.enqueue({ id: randomUUID(), kind: 'gl_replay', organizationId, key: 'books', input: {}, at });

export function previewReplay(store: LedgerStore, organization: Pick<Organization, 'id' | 'timezone'>, at: Date): Promise<ReplayPreview> {
  return store.generalLedger.replay(organization.id, async (tx) => {
    const refs = (await tx.posting.reader.refs?.(organization.id)) ?? [];
    // A write-off is part of its Owed: the person has one record.
    const records = refs.filter((r) => r.type !== 'receivable_write_off' && r.type !== 'receipt_invoice');
    return { records: records.length, since: records.reduce<string | null>((first, r) => (first === null || r.date < first ? r.date : first), null), openingDate: `${todayIn(organization.timezone, at).slice(0, 4)}-01-01` };
  });
}

export function replayHandler(deps: ReplayDeps): JobHandler {
  const { store, logger } = deps;
  return {
    concurrency: 2,
    async step(job: BackgroundJob, at: Date) {
      const { organizationId } = job;
      const cursor = (job.cursor as Cursor | null) ?? { phase: 'rates', day: null };
      const progress = (job.progress as ReplayProgress | null) ?? NOTHING;
      const to = (next: Cursor, change: Partial<ReplayProgress> = {}) => ({ done: false, cursor: next, progress: { ...progress, ...change } });

      if (cursor.phase === 'rates') {
        const { books, refs } = await store.generalLedger.replay(organizationId, async (tx) => ({ books: await tx.books(organizationId), refs: (await tx.posting.reader.refs?.(organizationId)) ?? [] }));
        if (!books?.openingDate) throw new Error('general ledger: these books take no replay');
        const days = foreignDays(refs, books.homeCurrency).filter((d) => cursor.day === null || d > cursor.day);
        // Outside the transaction: nobody waits on the network. A day the provider does not answer posts at the nearest rate, and books check says so.
        if (deps.fx && days.length > 0) await storeMissingDays({ ...deps.fx, store, logger: logger as Logger, now: () => at }, days.slice(0, RATE_DAYS));
        return deps.fx && days.length > RATE_DAYS ? to({ phase: 'rates', day: days[RATE_DAYS - 1]! }) : to({ phase: 'before', key: null });
      }

      if (cursor.phase === 'before' || cursor.phase === 'year') {
        const opening = cursor.phase === 'before';
        const { batch, more, total, result } = await store.generalLedger.replay(organizationId, async (tx) => {
          const { openingDate } = (await tx.books(organizationId))!;
          const all = inReplayOrder(await tx.posting.reader.refs!(organizationId));
          const left = after(all, cursor.key).filter((r) => !opening || r.date < openingDate!);
          const batch = left.slice(0, deps.batchSize ?? REPLAY_BATCH);
          return { batch, more: left.length > batch.length, total: all.length, result: await walk(tx, tx.posting, organizationId, batch, { at, opening }) };
        });
        for (const [reason, refs] of [['no_rate', result.withoutRate], ['refused', result.refused]] as const) if (refs.length > 0) logger.warn({ organizationId, reason, records: refs.map(({ type, id }) => ({ type, id })) }, 'ledger replay: records left out');
        // The second pass goes over every record, so it is the one that counts; the first is only how the opening is added up.
        const counted = opening ? { total } : { total, done: progress.done + batch.length, withoutRate: progress.withoutRate + result.withoutRate.length, refused: progress.refused + result.refused.length };
        const next: Cursor = more ? { phase: cursor.phase, key: replayKey(batch.at(-1)!) } : { phase: opening ? 'opening' : 'finish' };
        return to(next, { ...counted, entries: progress.entries + (opening ? 0 : result.entries) });
      }

      if (cursor.phase === 'opening') {
        const posted = await store.generalLedger.replay(organizationId, async (tx) => {
          await tx.lock(organizationId);
          if (await tx.hasOpeningEntry(organizationId)) return false;
          const entry = openingEntryOf((await tx.books(organizationId))!, (await tx.chart(organizationId)).accounts, await tx.everyOpeningRecord(organizationId), at);
          if (entry) await tx.insert(entry);
          return entry !== null;
        });
        return to({ phase: 'year', key: null }, posted ? { entries: progress.entries + 1 } : {});
      }

      const activated = await store.generalLedger.replay(organizationId, async (tx) => {
        await tx.lock(organizationId);
        return tx.activate(organizationId, at);
      });
      if (activated) {
        await store.audit.append({ organizationId, actorType: 'SYSTEM', actorId: job.id, action: 'general_ledger.replayed', entityType: 'gl_books', entityId: organizationId, metadata: { records: progress.done, entries: progress.entries, withoutRate: progress.withoutRate, refused: progress.refused }, requestId: null });
      }
      return { done: true, cursor: null, progress };
    },
  };
}
