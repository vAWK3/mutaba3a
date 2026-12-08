import type { LedgerStore } from '../repositories/ports.js';
import { learnProfile, LEARN_LOOKBACK_DAYS, type LearnLedgerRow } from './learn.js';

/**
 * MUT-1230 (epic MUT-1222, ADR-445): the nightly learning run. Takes the people whose profile is missing or older than
 * 20 hours, 500 at a time, stalest first (so a run that stops early resumes where it left off), reads their entries and
 * ledger rows, and stores each person's profile (`learn.ts`). Idempotent: a stored profile is fresh for 20 hours, so a
 * second run, or a retry, finds nothing due and writes nothing. Signals are the product's own data; no analytics.
 */
export const LEARN_BATCH_SIZE = 500;
/** One run's ceiling (20,000 people), so it ends inside the scheduler's attempt deadline; the next night carries on. */
export const LEARN_MAX_BATCHES = 40;
const FRESH_HOURS = 20;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface LearnRunResult {
  /** Profiles written. */
  users: number;
  batches: number;
  /** People were still due when the run stopped at its ceiling. */
  more: boolean;
}

export async function runLearning(input: { store: Pick<LedgerStore, 'momentProfiles' | 'moments' | 'goalFacts'>; now: Date; batchSize?: number; maxBatches?: number }): Promise<LearnRunResult> {
  const { store, now } = input;
  const batchSize = input.batchSize ?? LEARN_BATCH_SIZE;
  const maxBatches = input.maxBatches ?? LEARN_MAX_BATCHES;
  const since = new Date(now.getTime() - LEARN_LOOKBACK_DAYS * DAY_MS);
  const staleBefore = new Date(now.getTime() - FRESH_HOURS * HOUR_MS);
  const result: LearnRunResult = { users: 0, batches: 0, more: false };

  while (result.batches < maxBatches) {
    const ids = await store.momentProfiles.dueForLearning({ staleBefore, activeSince: since, limit: batchSize });
    if (ids.length === 0) return result;
    const [entryTimes, rows] = await Promise.all([store.goalFacts.times({ kind: 'entry' }, ids, since, now), store.moments.rowsOfUsers(ids, since)]);
    const entriesOf = new Map<string, Date[]>();
    for (const t of entryTimes) entriesOf.set(t.userId, [...(entriesOf.get(t.userId) ?? []), t.at]);
    const ledgerOf = new Map<string, LearnLedgerRow[]>();
    for (const r of rows) ledgerOf.set(r.userId, [...(ledgerOf.get(r.userId) ?? []), r]);
    const written = await store.momentProfiles.save(
      ids.map((userId) => ({ userId, profile: { ...learnProfile({ entryTimes: entriesOf.get(userId) ?? [], ledger: ledgerOf.get(userId) ?? [] }, now) }, computedAt: now })),
    );
    result.users += written;
    result.batches += 1;
    // A batch that wrote nothing would be picked again forever: stop.
    if (written === 0) return result;
    if (ids.length < batchSize) return result;
  }
  result.more = (await store.momentProfiles.dueForLearning({ staleBefore, activeSince: since, limit: 1 })).length > 0;
  return result;
}
