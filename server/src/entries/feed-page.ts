import type { FeedPageRequest, LedgerStore, Organization, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { todayFor } from '../agreements/compose.js';
import { incomeBackingFor, type IncomeBackingOf } from '../income/amount-backing-load.js';
import { expenseContextOf, serializeEntry } from '../serializers.js';
import { encodeFeedCursor } from './merge.js';
import { expenseBackingFor } from '../expenses/backing-load.js';
import type { OfficeEntryType } from '../office-writes/entries.js';
import { officeWritersOfRows } from '../office-writes/writers.js';

const OFFICE_TYPE_OF: Record<'expense' | 'payment' | 'receivable', OfficeEntryType> = { expense: 'expense', payment: 'payment', receivable: 'receivable' };

/**
 * MUT-575 (ADR-249, E7): the one way an entries page is built, for `/v1/entries` (a person's memberships) and
 * `/v1/profile-entries` (the one selected profile): read the page, then the READY receipt counts of its expenses and
 * the Owed each settle paid toward, and serialize. Trusts `organizationIds`: each route resolved them its own way.
 * Never lazy-posts (MUT-270 D2).
 */
export async function feedPage(store: LedgerStore, organizationIds: readonly string[], request: FeedPageRequest, now: Date) {
  const page = await store.entries.list(organizationIds, request);
  const expenseIds = page.items.flatMap((row) => (row.kind === 'expense' ? [row.record.id] : []));
  // Only a capture with money applied can be a settle; most pages ask nothing.
  const settleCandidates = page.items.flatMap((row) => (row.kind === 'payment' && row.record.origin === 'CAPTURE' && row.record.allocatedMinor > 0n ? [row.record.id] : []));
  // MUT-557 (A1): the profiles of this page's expenses, for their flags (most pages hold one or two).
  const expenseProfileIds = [...new Set(page.items.flatMap((row) => (row.kind === 'expense' ? [row.record.organizationId] : [])))];
  // MUT-1725 (ADR-512 d5): which of the page's entries an office wrote, for "Added by ‹office›" (one read per profile and kind).
  const officeRows = page.items.flatMap((row) => (row.kind === 'conversion' ? [] : [{ organizationId: row.record.organizationId, type: OFFICE_TYPE_OF[row.kind], id: row.record.id }]));
  const [receiptCounts, settledOwed, expenseProfiles, writers, backings] = await Promise.all([
    store.expenseReceipts.countReadyByExpenseIds(organizationIds, expenseIds),
    store.entries.settledOwedIds(organizationIds, settleCandidates),
    Promise.all(expenseProfileIds.map((id) => store.organizations.getById(id))),
    officeWritersOfRows(store, officeRows),
    backingsOf(store, page.items, now),
  ]);
  const expenseContexts = new Map(expenseProfiles.flatMap((org) => (org ? [[org.id, expenseContextOf(org)] as const] : [])));
  // MUT-2029: the page's expenses' supplier documents, proof and deductible VAT, per business profile (one read each).
  const expenseBackings = new Map(
    await Promise.all(expenseProfiles.flatMap((org) => (org ? [org] : [])).map(async (org) => [org.id, await expenseBackingFor(store, org, { expenses: page.items.flatMap((row) => (row.kind === 'expense' && row.record.organizationId === org.id ? [row.record] : [])) })] as const)),
  );
  const items = page.items.map((row) => {
    const serialized = serializeEntry(row, { receiptCounts, settledOwed, expenseContexts });
    const backing = backings.get(row.record.organizationId);
    const entry =
      row.kind === 'expense' && serialized.kind === 'expense'
        ? { ...serialized, expense: { ...serialized.expense, ...expenseBackings.get(row.record.organizationId)?.expense(row.record) } }
        : !backing
          ? serialized
          : row.kind === 'payment'
            ? { ...serialized, ...backing.payment(row.record) }
            : row.kind === 'receivable'
              ? { ...serialized, ...backing.receivable(row.record) }
              : serialized;
    const createdBy = writers.get(row.record.id);
    return createdBy ? { ...entry, createdBy } : entry;
  });
  return { items, nextCursor: page.nextCursor ? encodeFeedCursor(page.nextCursor) : null };
}

/** MUT-2027: the backing of the page's Owed and Received, per profile (business profiles only; most pages hold one or two). */
async function backingsOf(store: LedgerStore, rows: ReadonlyArray<{ kind: string; record: { organizationId: string } }>, now: Date): Promise<Map<string, IncomeBackingOf>> {
  const byProfile = new Map<string, { receivables: ReceivableRecord[]; payments: PaymentRecord[] }>();
  for (const row of rows) {
    if (row.kind !== 'payment' && row.kind !== 'receivable') continue;
    const bucket = byProfile.get(row.record.organizationId) ?? { receivables: [], payments: [] };
    if (row.kind === 'payment') bucket.payments.push(row.record as PaymentRecord);
    else bucket.receivables.push(row.record as ReceivableRecord);
    byProfile.set(row.record.organizationId, bucket);
  }
  const loaded = await Promise.all(
    [...byProfile].map(async ([id, entries]) => {
      const organization: Organization | null = await store.organizations.getById(id);
      return organization ? ([id, await incomeBackingFor(store, organization, todayFor(organization, now), entries)] as const) : null;
    }),
  );
  return new Map(loaded.filter((x) => x !== null));
}
