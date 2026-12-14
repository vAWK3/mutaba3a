import type { Logger } from '../../logger.js';
import type { AuditActorType, LedgerStore, ScanKind, ScanTarget } from '../../repositories/ports.js';
import type { AttachmentStorage } from '../storage.js';
import type { MalwareScanner } from './scanner-client.js';

/** The sweep's time budget (the RECONCILE_TIME_BUDGET_MS pattern; Cloud Scheduler's deadline is 280 s). */
export const SCAN_SWEEP_BUDGET_MS = 200_000;
/** A claim holds the row this long; a failed scan is retried after it, which spaces the 5 tries over about 25 minutes. */
export const SCAN_LEASE_MS = 5 * 60_000;
export const SCAN_MAX_ATTEMPTS = 5;
export const SCAN_GIVE_UP_MS = 30 * 60_000;
export const SCAN_DEFAULT_TIMEOUT_MS = 120_000;

export interface ScanSweepDeps {
  /** The unguarded store: a job acts for no principal. */
  store: LedgerStore;
  storage: AttachmentStorage;
  scanner: MalwareScanner;
  logger: Logger;
  timeoutMs?: number;
  /** MUT-1332: a receipt just scanned CLEAN (its thumbnail is asked for). Best effort: a throw is logged, never fails the scan. */
  onClean?: ((t: ScanTarget) => Promise<void>) | null;
}

export interface ScanSweepSummary {
  clean: number;
  infected: number;
  /** Scans that errored and will be retried. */
  retried: number;
  /** Rows that became FAILED this run. */
  failed: number;
  budgetSpent: boolean;
}

// MUT-507: invoice-inbox items are audited as theirs (`income_invoice.scanned`, `.quarantined`, `.scan_failed`).
const AUDIT_PREFIX = { attachment: 'attachment', expense_receipt: 'expense_receipt', income_invoice: 'income_invoice', thread_file: 'thread_file' } as const satisfies Record<ScanKind, string>;
const ENTITY = { attachment: 'attachment', expense_receipt: 'expense_receipt', income_invoice: 'income_invoice', thread_file: 'support_message_file' } as const satisfies Record<ScanKind, string>;

/**
 * MUT-56 (D2, D7): the only trigger. Fails what has run out of tries or time, then claims ONE row at a time (a lease, so an
 * overlapping sweep never takes it), streams it from storage at its pinned generation to the scanner and writes the
 * verdict. An error or a timeout leaves the row PENDING (the lease spaces the retries); nothing here ever sets CLEAN
 * except a real CLEAN verdict from the scanner for the object version that was read.
 */
export async function runSweep(deps: ScanSweepDeps, now: () => Date, budgetMs: number = SCAN_SWEEP_BUDGET_MS): Promise<ScanSweepSummary> {
  const { store, storage, scanner, logger } = deps;
  const summary: ScanSweepSummary = { clean: 0, infected: 0, retried: 0, failed: 0, budgetSpent: false };
  const started = Date.now();
  const audit = (t: ScanTarget, action: string, metadata: Record<string, unknown>) =>
    store.audit.append({ organizationId: t.organizationId, actorType: 'SYSTEM' as AuditActorType, actorId: null, action: `${AUDIT_PREFIX[t.kind]}.${action}`, entityType: ENTITY[t.kind], entityId: t.id, metadata: { ...(t.kind === 'thread_file' ? {} : { filename: t.filename }), ...metadata }, requestId: null });

  for (const t of await store.scans.failExhausted(now(), SCAN_MAX_ATTEMPTS, SCAN_GIVE_UP_MS)) {
    summary.failed += 1;
    await audit(t, 'scan_failed', { reason: 'exhausted', attempts: t.scanAttempts });
    logger.error({ job: 'attachment-scan', kind: t.kind, id: t.id, reason: 'exhausted' }, 'attachment.scan_failed');
  }

  while (Date.now() - started < budgetMs) {
    const t = await store.scans.claimNext(now(), SCAN_LEASE_MS);
    if (!t) return summary;
    try {
      await scanOne(t);
    } catch (err) {
      summary.retried += 1;
      logger.warn({ job: 'attachment-scan', kind: t.kind, id: t.id, attempt: t.scanAttempts, err: err instanceof Error ? err.name : 'error' }, 'attachment scan errored; it stays PENDING');
    }
  }
  summary.budgetSpent = true;
  return summary;

  async function scanOne(t: ScanTarget): Promise<void> {
    const head = await storage.head(t.storageKey);
    if (!head) return fail(t, 'missing');
    const generation = head.generation ?? null;
    if (!generation) throw new Error('the object has no generation');
    // The object was replaced after `complete` (or since the pin): not the bytes anyone verified. Fail closed.
    if (t.objectGeneration && t.objectGeneration !== generation) return fail(t, 'replaced');
    if (!t.objectGeneration) await store.scans.pinGeneration(t, generation);
    const bytes = await storage.read(t.storageKey, generation);
    if (!bytes) return fail(t, 'replaced');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? SCAN_DEFAULT_TIMEOUT_MS);
    let verdict;
    try {
      verdict = await scanner.scan(bytes, controller.signal);
    } finally {
      clearTimeout(timer);
    }
    if (verdict.verdict === 'INFECTED') {
      // Quarantine first: the bytes leave the serving bucket before the row says INFECTED, so no window serves them.
      await storage.quarantine(t.storageKey, generation);
    }
    const applied = await store.scans.applyVerdict(t, generation, verdict, now());
    if (!applied) return; // deleted, or already settled, while it was scanned
    if (verdict.verdict === 'INFECTED') {
      summary.infected += 1;
      await audit(t, 'quarantined', { engine: verdict.engine, signatures: verdict.signatures });
      logger.warn({ job: 'attachment-scan', kind: t.kind, id: t.id, signatures: verdict.signatures }, 'attachment.quarantined');
    } else {
      summary.clean += 1;
      await audit(t, 'scanned', { engine: verdict.engine });
      if (t.kind === 'expense_receipt' && deps.onClean) {
        await deps.onClean(t).catch(() => logger.warn({ job: 'attachment-scan', kind: t.kind, id: t.id, code: 'on_clean_failed' }, 'after-clean step failed'));
      }
    }
  }

  async function fail(t: ScanTarget, reason: 'missing' | 'replaced'): Promise<void> {
    if (!(await store.scans.markFailed(t, now()))) return;
    summary.failed += 1;
    await audit(t, 'scan_failed', { reason });
    logger.error({ job: 'attachment-scan', kind: t.kind, id: t.id, reason }, 'attachment.scan_failed');
  }
}
