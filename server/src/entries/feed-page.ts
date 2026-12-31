import { addDays } from '../dates.js';
import { formatMoney, type Currency } from '../money.js';
import { STATEMENT_CAPTURE_SOURCE } from '../repositories/ports.js';
import type { EntryRow, FeedPageRequest, LedgerStore, MoneyDateCursor, Organization, OwnWithdrawalRecord, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { todayFor } from '../agreements/compose.js';
import { incomeBackingFor, type IncomeBackingOf } from '../income/amount-backing-load.js';
import { expenseContextOf, serializeEntry } from '../serializers.js';
import { moneyFields } from '../regular-items/money-in.js';
import { createdAtCursorOf, encodeFeedCursor, isBeforeCursor, isBeforeMoneyDateCursor, mergeByMoneyDate, mergeNewestFirst, moneyDateCursorOf, moneyDateKeyOf } from './merge.js';
import { expenseBackingFor } from '../expenses/backing-load.js';
import type { OfficeEntryType } from '../office-writes/entries.js';
import { officeWritersOfRows } from '../office-writes/writers.js';
import { rulesOfMany } from '../jurisdictions/index.js';

const OFFICE_TYPE_OF: Record<'expense' | 'payment' | 'receivable', OfficeEntryType> = { expense: 'expense', payment: 'payment', receivable: 'receivable' };

/**
 * MUT-575 (ADR-249, E7): the one way an entries page is built, for `/v1/entries` (a person's memberships) and
 * `/v1/profile-entries` (the one selected profile): read the page, then the READY receipt counts of its expenses and
 * the Owed each settle paid toward, and serialize. Trusts `organizationIds`: each route resolved them its own way.
 * Never lazy-posts (MUT-270 D2).
 */
export async function feedPage(store: LedgerStore, organizationIds: readonly string[], request: FeedPageRequest, now: Date, viewerUserId?: string) {
  const page = await store.entries.list(organizationIds, request);
  return { items: await serializeRows(store, organizationIds, page.items, now, viewerUserId), nextCursor: page.nextCursor ? encodeFeedCursor(page.nextCursor) : null };
}

/**
 * MUT-2452 (ADR-750 d5): the page with what the person paid themselves in it, as entries of their You. Each is there once,
 * never on the business as well. Exact for the reason `mergeNewestFirst` is: the store gives one row past the page, and
 * the person's withdrawals past the cursor are all here.
 */
export async function feedPageWithOwnPay(store: LedgerStore, organizationIds: readonly string[], request: FeedPageRequest, now: Date, you: { profileId: string; userId: string }) {
  const page = await store.entries.list(organizationIds, { ...request, limit: request.limit + 1 });
  const bounds = { ...(request.occurredFrom !== undefined ? { from: request.occurredFrom } : {}), ...(request.occurredBefore !== undefined ? { to: addDays(request.occurredBefore, -1) } : {}) };
  const own = (await store.ownWithdrawals.listByPerson(you.userId, bounds)).filter((w) => request.loggedSince === undefined || w.createdAt.getTime() >= request.loggedSince.getTime());
  type Row = { key: MoneyDateCursor; entry: EntryRow } | { key: MoneyDateCursor; own: OwnWithdrawalRecord };
  const entries = page.items.map((entry): Row => ({ key: moneyDateKeyOf(entry), entry }));
  const paid = own.map((w): Row => ({ key: { occurredOn: w.occurredOn, createdAt: w.createdAt, id: w.id }, own: w }));
  const merged = request.order === 'occurredOn' ? byMoneyDate(entries, paid, request) : byLogged(entries, paid, request);

  const serialized = await serializeRows(store, organizationIds, merged.items.flatMap((row) => ('entry' in row ? [row.entry] : [])), now, you.userId);
  const names = new Map((await store.organizations.getByIds([...new Set(own.map((w) => w.organizationId))])).map((o) => [o.id, o.name]));
  let next = 0;
  const items = merged.items.map((row) => ('entry' in row ? serialized[next++]! : ownPayEntry(row.own, you.profileId, names.get(row.own.organizationId) ?? null)));
  return { items, nextCursor: merged.nextCursor ? encodeFeedCursor(merged.nextCursor) : null };

  function byMoneyDate(a: Row[], b: Row[], { cursor, limit }: FeedPageRequest) {
    const after = moneyDateCursorOf(cursor);
    return mergeByMoneyDate([a, b.filter((row) => !after || isBeforeMoneyDateCursor(row.key, after))], limit, (row) => row.key);
  }
  function byLogged(a: Row[], b: Row[], { cursor, limit }: FeedPageRequest) {
    const after = createdAtCursorOf(cursor);
    return mergeNewestFirst([a, b.filter((row) => !after || isBeforeCursor(row.key, after))], limit, (row) => ({ createdAt: row.key.createdAt, id: row.key.id }));
  }
}

function ownPayEntry(w: OwnWithdrawalRecord, profileId: string, businessName: string | null) {
  return {
    kind: 'own_withdrawal' as const,
    profileId,
    createdAt: w.createdAt.toISOString(),
    withdrawal: { id: w.id, businessId: w.organizationId, businessName, amount: formatMoney({ minor: w.amountMinor, currency: w.currency as Currency }), currency: w.currency as Currency, occurredOn: w.occurredOn, note: w.note, version: w.version },
  };
}

/** MUT-2622: of the profiles whose rows say what money in is, those that are the viewer's own You. */
async function ownYouAmong(store: LedgerStore, rows: readonly EntryRow[], viewerUserId: string | undefined): Promise<ReadonlySet<string>> {
  const ids = [...new Set(rows.flatMap((row) => (row.kind === 'payment' && (row.record.moneyKind || row.record.payer || row.record.captureSource === STATEMENT_CAPTURE_SOURCE) ? [row.record.organizationId] : [])))];
  if (!viewerUserId || ids.length === 0) return new Set();
  return new Set((await store.organizations.getByIds(ids)).filter((o) => o.personalOwnerUserId === viewerUserId).map((o) => o.id));
}

async function serializeRows(store: LedgerStore, organizationIds: readonly string[], rows: readonly EntryRow[], now: Date, viewerUserId?: string) {
  const mine = await ownYouAmong(store, rows, viewerUserId);
  const page = { items: rows };
  const expenseIds = page.items.flatMap((row) => (row.kind === 'expense' ? [row.record.id] : []));
  // Only a capture with money applied can be a settle; most pages ask nothing.
  const settleCandidates = page.items.flatMap((row) => (row.kind === 'payment' && row.record.origin === 'CAPTURE' && row.record.allocatedMinor > 0n ? [row.record.id] : []));
  // MUT-557 (A1): the profiles of this page's expenses, for their flags (most pages hold one or two).
  const expenseProfileIds = [...new Set(page.items.flatMap((row) => (row.kind === 'expense' ? [row.record.organizationId] : [])))];
  // MUT-1725 (ADR-512 d5): which of the page's entries an office wrote, for "Added by ‹office›" (one read per profile and kind).
  const officeRows = page.items.flatMap((row) => (row.kind === 'conversion' ? [] : [{ organizationId: row.record.organizationId, type: OFFICE_TYPE_OF[row.kind], id: row.record.id }]));
  const [receiptCounts, settledOwed, expenseProfiles, writers, backings, expenseRules] = await Promise.all([
    store.expenseReceipts.countReadyByExpenseIds(organizationIds, expenseIds),
    store.entries.settledOwedIds(organizationIds, settleCandidates),
    Promise.all(expenseProfileIds.map((id) => store.organizations.getById(id))),
    officeWritersOfRows(store, officeRows),
    backingsOf(store, page.items, now),
    rulesOfMany(store, expenseProfileIds),
  ]);
  const expenseContexts = new Map(expenseProfiles.flatMap((org) => (org ? [[org.id, expenseContextOf(org, expenseRules.get(org.id)!)] as const] : [])));
  // MUT-2029: the page's expenses' supplier documents, proof and deductible VAT, per business profile (one read each).
  const expenseBackings = new Map(
    await Promise.all(expenseProfiles.flatMap((org) => (org ? [org] : [])).map(async (org) => [org.id, await expenseBackingFor(store, org, { expenses: page.items.flatMap((row) => (row.kind === 'expense' && row.record.organizationId === org.id ? [row.record] : [])) })] as const)),
  );
  return page.items.map((row) => {
    const plain = serializeEntry(row, { receiptCounts, settledOwed, expenseContexts });
    const serialized = row.kind === 'payment' && plain.kind === 'received' && mine.has(row.record.organizationId) ? { ...plain, income: { ...plain.income, ...moneyFields(row.record), ...(row.record.captureSource === STATEMENT_CAPTURE_SOURCE ? { onStatement: true } : {}) } } : plain;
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
