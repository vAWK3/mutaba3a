import type { AttachmentStorage } from '../attachments/storage.js';
import type { LedgerStore } from '../repositories/ports.js';

/** MUT-2009 (AC 6): the files and rows of imports past their time (24 hours after a commit, 7 days after an upload). */
export interface ContactImportSweepSummary {
  removed: number;
  failed: number;
}

const BATCH = 200;

export async function sweepContactImports(deps: { store: LedgerStore; storage: AttachmentStorage | null }, now: Date): Promise<ContactImportSweepSummary> {
  const summary: ContactImportSweepSummary = { removed: 0, failed: 0 };
  const expired = await deps.store.contactImports.expired(now, BATCH);
  for (const row of expired) {
    try {
      if (row.storageKey && deps.storage) await deps.storage.remove(row.storageKey);
      await deps.store.contactImports.remove(row.organizationId, row.id);
      summary.removed += 1;
    } catch {
      summary.failed += 1;
    }
  }
  return summary;
}
