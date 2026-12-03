import type { FxHistoryDeps } from '../fx-history.js';
import type { Logger } from '../logger.js';
import type { BooksCheckRunRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { countsOf, runBooksCheck } from './engine.js';
import { loadSnapshot } from './snapshot.js';
import { ENGINE_VERSION, type RunTrigger } from './types.js';

/** A RUNNING run older than this died with its process: the next start marks it FAILED and runs again. */
export const RUN_STALE_AFTER_MS = 5 * 60_000;

export interface BooksCheckRunDeps {
  store: Pick<LedgerStore, 'booksCheck'>;
  /** Historical FX (MUT-1093) on the store beneath the guard (`fxDaily` is the server's, never a person's); null = no FX candidates. */
  fx: FxHistoryDeps | null;
  logger: Logger;
  now: () => Date;
}

export interface StartRunInput {
  trigger: RunTrigger;
  /** MUT-1061: the upload batch that finished reading; one run per batch. */
  batchId?: string | null;
  userId?: string | null;
}

/**
 * MUT-1060 (plan D5): run the books check on one profile, now, and store its report. One run at a time per profile: a
 * run already going is returned as it is (`created: false`, the route's 202). The engine is pure; this is the I/O around
 * it. Logs carry ids, rule codes and counts only, never amounts, vendors, document numbers or hashes (plan D15).
 */
export async function startRun(deps: BooksCheckRunDeps, organization: Organization, input: StartRunInput): Promise<{ run: BooksCheckRunRecord; created: boolean }> {
  const startedAt = deps.now();
  const begun = await deps.store.booksCheck.startRun(
    { organizationId: organization.id, trigger: input.trigger, uploadBatchId: input.batchId ?? null, engineVersion: ENGINE_VERSION, requestedByUserId: input.userId ?? null, startedAt },
    new Date(startedAt.getTime() - RUN_STALE_AFTER_MS),
  );
  if (!begun.created) return begun;
  const { run } = begun;
  try {
    const { snapshot, fxSkipped } = await loadSnapshot(deps.store, organization, startedAt, deps.fx);
    const { findings, suppressed } = runBooksCheck(snapshot);
    const counts = countsOf(findings, fxSkipped);
    const finished = await deps.store.booksCheck.finishRun(run.id, findings, counts, deps.now());
    deps.logger.info(
      { code: 'books_check_run', runId: run.id, organizationId: organization.id, trigger: input.trigger, byRule: counts.byRule, exact: counts.exact, suggested: counts.suggested, fxSkipped, suppressed, durationMs: deps.now().getTime() - startedAt.getTime() },
      'books check ran',
    );
    return { run: finished ?? run, created: true };
  } catch (err) {
    await deps.store.booksCheck.failRun(run.id, deps.now()).catch(() => undefined);
    deps.logger.error({ code: 'books_check_failed', runId: run.id, organizationId: organization.id, err: err instanceof Error ? err.name : 'error' }, 'books check failed');
    throw err;
  }
}
