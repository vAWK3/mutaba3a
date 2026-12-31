import type { IsoDate } from '../dates.js';
import type { Form101Source, LedgerSource, ReconcileSource, VatAtRiskSource } from './snapshot.js';
import type { PaymentPairStore } from './payment-pairs.js';
import type { FxHistoryDeps } from '../fx-history.js';
import type { Logger } from '../logger.js';
import type { BooksCheckRunRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { countsOf, runBooksCheck } from './engine.js';
import { loadSnapshot } from './snapshot.js';
import { ENGINE_VERSION, type RunTrigger } from './types.js';
import { DEFAULT_BOOKS_CHECK_WINDOW, filterByWindow } from './window.js';

/** A RUNNING run older than this died with its process: the next start marks it FAILED and runs again. */
export const RUN_STALE_AFTER_MS = 5 * 60_000;

/**
 * MUT-1788: the profile's newest run as a client may read it, whatever its status. A RUNNING row past
 * `RUN_STALE_AFTER_MS` died with its process (the next start would mark it FAILED): it reads as FAILED here too, with
 * reason STALE, so no client waits on it. Any other FAILED run says ERROR. The stored row is not changed.
 */
export type NewestRunFailure = { reason: 'STALE' | 'ERROR' };
export interface NewestRunView {
  run: BooksCheckRunRecord;
  status: BooksCheckRunRecord['status'];
  failure: NewestRunFailure | null;
}
export function newestRunView(run: BooksCheckRunRecord, now: Date): NewestRunView {
  if (run.status === 'RUNNING' && now.getTime() - run.startedAt.getTime() > RUN_STALE_AFTER_MS) return { run, status: 'FAILED', failure: { reason: 'STALE' } };
  return { run, status: run.status, failure: run.status === 'FAILED' ? { reason: 'ERROR' } : null };
}

export interface BooksCheckRunDeps {
  /** MUT-1364: `organizations` finds the person's other profiles for R8 (siblings.ts). */
  store: Pick<LedgerStore, 'booksCheck' | 'expenseReceipts' | 'expenses' | 'organizations' | 'expenseCategories'>;
  /** MUT-1409: the tax identity states, when CLIENT_IDENTITY is on (R9 reads them); null = the rule is skipped. */
  taxIdentities?: Pick<LedgerStore['taxIdentities'], 'statesOf'> | null;
  /** MUT-1422 (BOOKS_CHECK_PAID_WITH_SINCE): R10 looks at expenses entered on or after this day; absent or null = R10 is off. */
  paidWithSince?: string | null;
  /** MUT-1662 (WRITE_OFF on): R14 reads the written-off owed items that carry a tax invoice. Absent = off. */
  writeOff?: boolean;
  /** MUT-1903 (FORM_101 on): R15 reads the employees and their accepted Form 101 years. Absent = off. */
  form101?: Form101Source | null;
  /** MUT-1795 (VAT_AT_RISK_ENABLED on): R17 reads the VAT at risk through it. Absent = off. */
  vatAtRisk?: VatAtRiskSource | null;
  /** MUT-1804: R13's cheques, and (`on`, BOOKS_RECONCILE_ENABLED) R18–R21's statements. Absent = none read. */
  reconcile?: ReconcileSource | null;
  /** MUT-1284 (GENERAL_LEDGER on): R22–R26's reading of the books, beneath the guard. Absent = off. */
  ledger?: LedgerSource | null;
  /** MUT-2560: R27 reads the payments of a Malafat firm whose money MTB3A owns. Absent = none read. */
  paymentPairs?: PaymentPairStore | null;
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
 * MUT-1060 (plan D5): insert the run row. One at a time per profile: a run already going is returned as it is
 * (`created: false`); a batch's run (MUT-1061) is one per batch and never waits for another.
 */
export function beginRun(deps: BooksCheckRunDeps, organization: Organization, input: StartRunInput): Promise<{ run: BooksCheckRunRecord; created: boolean }> {
  const startedAt = deps.now();
  return deps.store.booksCheck.startRun(
    { organizationId: organization.id, trigger: input.trigger, uploadBatchId: input.batchId ?? null, engineVersion: ENGINE_VERSION, requestedByUserId: input.userId ?? null, startedAt },
    new Date(startedAt.getTime() - RUN_STALE_AFTER_MS),
  );
}

/**
 * Check the profile now for a RUNNING run and store its report (DONE); a failure leaves it FAILED and rethrows. The
 * engine is pure; this is the I/O around it. Logs carry ids, rule codes and counts only, never amounts, vendors,
 * document numbers or hashes (plan D15). Returns the run as stored, or as given when it was no longer RUNNING.
 */
export async function executeRun(deps: BooksCheckRunDeps, organization: Organization, run: BooksCheckRunRecord): Promise<BooksCheckRunRecord> {
  const started = deps.now();
  try {
    const { snapshot, fxSkipped } = await loadSnapshot(deps.store, organization, started, deps.fx, deps.taxIdentities ?? null, (deps.paidWithSince as IsoDate | null | undefined) ?? null, deps.writeOff ?? false, deps.form101 ?? null, deps.vatAtRisk ?? null, deps.reconcile ?? null, deps.ledger ?? null, deps.paymentPairs ?? null);
    const { findings, suppressed } = runBooksCheck(snapshot);
    // MUT-1654 (D11): the run keeps every finding of the widest window; its counts (Home, the reminder) are the default window's.
    const counts = countsOf(filterByWindow(findings, snapshot.today, DEFAULT_BOOKS_CHECK_WINDOW), fxSkipped);
    const finished = await deps.store.booksCheck.finishRun(run.id, findings, counts, deps.now());
    deps.logger.info(
      { code: 'books_check_run', runId: run.id, organizationId: organization.id, trigger: run.trigger, byRule: counts.byRule, exact: counts.exact, suggested: counts.suggested, fxSkipped, suppressed, durationMs: deps.now().getTime() - started.getTime() },
      'books check ran',
    );
    return finished ?? run;
  } catch (err) {
    await deps.store.booksCheck.failRun(run.id, deps.now()).catch(() => undefined);
    deps.logger.error({ code: 'books_check_failed', runId: run.id, organizationId: organization.id, err: err instanceof Error ? err.name : 'error' }, 'books check failed');
    throw err;
  }
}

/** An on-demand run: begin it and check now (the route's 201), or hand back the one already going (202). */
export async function startRun(deps: BooksCheckRunDeps, organization: Organization, input: StartRunInput): Promise<{ run: BooksCheckRunRecord; created: boolean }> {
  const begun = await beginRun(deps, organization, input);
  if (!begun.created) return begun;
  return { run: await executeRun(deps, organization, begun.run), created: true };
}
