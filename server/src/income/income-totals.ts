import type { IsoDate } from '../dates.js';
import type { LedgerStore, PageCursor, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { bucketize, countsOn } from '../summaries/compute.js';

export interface IncomeTotals {
  currency: string;
  toCollectMinor: bigint;
  lateMinor: bigint;
  collectedMinor: bigint;
}

/**
 * MUT-2539 (ADR-763): the money above the Income list, per currency (never summed across, ADR-004). To collect and late are
 * the organization summary's own figures (`bucketize` over the open Owed), so they match Home: an Owed stands once
 * whatever documents it has, net of credit notes and of what was written off; a delivery note has no Owed and never counts.
 * Collected is what was received from `from` to `to`, reversed payments left out.
 */
export function incomeTotals(receivables: readonly ReceivableRecord[], payments: readonly PaymentRecord[], today: IsoDate): IncomeTotals[] {
  const counted = receivables.filter((r) => countsOn(r, today));
  const received = payments.filter((p) => p.status === 'POSTED');
  const currencies = [...new Set([...counted, ...received].map((e) => e.currency))].sort();
  return currencies
    .map((currency) => {
      const buckets = bucketize(counted.filter((r) => r.currency === currency), today);
      return { currency, toCollectMinor: buckets.outstanding, lateMinor: buckets.overdue, collectedMinor: received.filter((p) => p.currency === currency).reduce((sum, p) => sum + p.amountMinor, 0n) };
    })
    .filter((t) => t.toCollectMinor > 0n || t.collectedMinor > 0n);
}

export async function incomeTotalsOf(store: Pick<LedgerStore, 'receivables' | 'payments'>, organizationId: string, scope: { customerId?: string; projectId?: string; currency?: string }, month: { from: IsoDate; to: IsoDate }, today: IsoDate): Promise<IncomeTotals[]> {
  const [receivables, payments] = await Promise.all([
    all((cursor) => store.receivables.list(organizationId, { ...scope, status: 'OPEN' }, { limit: 200, cursor })),
    all((cursor) => store.payments.list(organizationId, { ...scope, status: 'POSTED', receivedAfter: month.from, receivedBefore: month.to }, { limit: 200, cursor })),
  ]);
  return incomeTotals(receivables, payments, today);
}

async function all<T>(read: (cursor: PageCursor | null) => Promise<{ items: T[]; nextCursor: PageCursor | null }>): Promise<T[]> {
  const out: T[] = [];
  let cursor: PageCursor | null = null;
  do {
    const page: { items: T[]; nextCursor: PageCursor | null } = await read(cursor);
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}
