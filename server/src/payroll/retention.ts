import type { AttachmentStorage } from '../attachments/storage.js';
import { todayIn, type IsoDate } from '../dates.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { DESK_TIMEZONE } from './month.js';

/**
 * MUT-1147 (epic MUT-989, ADR-396 d7; Basel, 2026-12-03: delete 7 years after leaving). An employee's records (details,
 * checklist, upload links, payslips, files and their storage objects) are deleted once seven years have passed since
 * their end day. Israel's calendar, the desk's own (`DESK_TIMEZONE`). Seven years is the figure Basel chose; it has not
 * been checked with an accountant or a lawyer.
 */
export const PAYROLL_RETENTION_YEARS = 7;

/** The newest end day that is purgeable on `now`: the same calendar day seven years ago (29 February → 28 February). */
export function retentionCutoff(now: Date): IsoDate {
  const today = todayIn(DESK_TIMEZONE, now);
  const year = Number(today.slice(0, 4)) - PAYROLL_RETENTION_YEARS;
  const monthDay = today.slice(5);
  return `${year}-${monthDay === '02-29' ? '02-28' : monthDay}`;
}

export interface RetentionSweepSummary {
  /** Employees whose records were deleted this run. */
  purged: number;
  /** Their file rows (and storage objects) deleted. */
  files: number;
  /** Employees left for the next run: an object that could not be removed, or no storage to remove it from. */
  failed: number;
  /** Employees that turned out not to be purgeable at claim time (re-hired meanwhile). */
  kept: number;
}

const BATCH = 100;
const MAX_ROUNDS = 100;

/**
 * Runs on the store beneath the guard, by Cloud Scheduler with the job token. Per employee, in this order, so a crash
 * or a failure loses nothing and a rerun finishes it: claim (soft-delete, under a re-check of the end day: a re-hire
 * that landed first wins), remove every storage object (a missing object is fine), then delete the rows and write the
 * one audit row (`payroll.employee.purged`: the employee's id and the retention period, nothing else). Counts only in
 * the log: never a name, an ID number, a file name or a storage key.
 */
export async function runRetentionSweep(options: { store: LedgerStore; storage: AttachmentStorage | null; logger: Logger; now: () => Date; batch?: number }): Promise<RetentionSweepSummary> {
  const { store, storage, logger } = options;
  const at = options.now();
  const endedOnOrBefore = retentionCutoff(at);
  const summary: RetentionSweepSummary = { purged: 0, files: 0, failed: 0, kept: 0 };
  const seen = new Set<string>();

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const batch = (await store.payroll.listPurgeable({ endedOnOrBefore, limit: options.batch ?? BATCH })).filter((e) => !seen.has(e.id));
    if (batch.length === 0) break;
    for (const { id, organizationId } of batch) {
      seen.add(id);
      if (!(await store.payroll.claimForPurge({ organizationId, employeeId: id, endedOnOrBefore, at }))) {
        summary.kept += 1;
        continue;
      }
      const keys = await store.payroll.listFileKeys(organizationId, id);
      try {
        if (keys.length > 0 && !storage) throw new Error('no storage');
        for (const key of keys) await storage!.remove(key);
      } catch (error) {
        summary.failed += 1;
        logger.warn({ job: 'payroll-retention-sweep', reason: error instanceof Error ? error.message : 'remove failed' }, 'payroll retention: objects not removed, employee left for the next run');
        continue;
      }
      const done = await store.payroll.purgeEmployee({
        organizationId,
        employeeId: id,
        endedOnOrBefore,
        at,
        audit: { organizationId, actorType: 'SYSTEM', actorId: null, action: 'payroll.employee.purged', entityType: 'employee', entityId: id, metadata: { retentionYears: PAYROLL_RETENTION_YEARS }, requestId: null },
      });
      if (done) {
        summary.purged += 1;
        summary.files += done.files;
      }
    }
  }
  return summary;
}
