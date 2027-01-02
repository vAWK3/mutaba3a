import type { LedgerStore, PageCursor } from '../repositories/ports.js';

/**
 * MUT-2890: does the PCN874 built now drop lines a file downloaded before for the same period may have held, because
 * their supplier has since been marked abroad? MTB3A keeps no record of what was filed, only of downloads. Each download
 * writes the expenses it put on `T` lines; one made before that was kept counts the expenses that already existed then.
 */
export const VAT_DOWNLOADED = 'period.vat_detailed_downloaded';
/** The expense ids behind a download's input lines; never listed to an API key (routes/audit.ts). */
export const VAT_DOWNLOAD_LINES = 'period.vat_detailed_lines';

export interface AbroadExpense {
  id: string;
  numbered: boolean;
  createdAt: Date;
}

/** The days a file covers. Recorded lines are matched on them, so a later change of the VAT period kind still finds them. */
export interface DownloadedPeriod {
  key: string;
  startDate: string;
  endDate: string;
}

async function rowsOf(store: Pick<LedgerStore, 'audit'>, organizationId: string, action: string) {
  const out = [];
  let cursor: PageCursor | null = null;
  do {
    const page: Awaited<ReturnType<LedgerStore['audit']['list']>> = await store.audit.list(organizationId, { entityType: 'organization', entityId: organizationId, action }, { limit: 100, cursor });
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export async function droppedSinceDownload(store: Pick<LedgerStore, 'audit'>, organizationId: string, period: DownloadedPeriod, abroad: readonly AbroadExpense[]): Promise<number> {
  if (abroad.length === 0) return 0;
  const written = new Set<string>();
  for (const row of await rowsOf(store, organizationId, VAT_DOWNLOAD_LINES)) {
    // A deleted account's rows have no metadata.
    const lines = (row.metadata ?? {}) as { startDate?: string; endDate?: string; inputExpenseIds?: string[] };
    if (!lines.startDate || !lines.endDate || lines.startDate > period.endDate || lines.endDate < period.startDate) continue;
    for (const id of lines.inputExpenseIds ?? []) written.add(id);
  }
  let unlistedUntil = 0;
  for (const row of await rowsOf(store, organizationId, VAT_DOWNLOADED)) {
    const download = (row.metadata ?? {}) as { period?: string; lines?: boolean };
    if (download.period === period.key && !download.lines) unlistedUntil = Math.max(unlistedUntil, row.createdAt.getTime());
  }
  return abroad.filter((e) => written.has(e.id) || (e.numbered && e.createdAt.getTime() <= unlistedUntil)).length;
}
