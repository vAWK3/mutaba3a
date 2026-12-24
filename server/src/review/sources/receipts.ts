import { receiptGaps } from '../gaps.js';
import { sourceCursorOf } from '../cursor.js';
import type { ExpenseReceiptRecord } from '../../repositories/ports.js';
import { ownedSiblings } from '../../books-check/siblings.js';
import { creditLeft } from '../../supplier-credits/state.js';
import { collect } from './collect.js';
import { NO_COUNTS, type ReviewItem, type ReviewKind, type ReviewReadState, type ReviewScope, type ReviewSource, type ReviewSourceKind } from '../types.js';

export const RECEIPT_PREFIX = 'receipt';

function readStateOf(r: ExpenseReceiptRecord): ReviewReadState {
  if (r.readStatus === 'PENDING' || r.aiReadStatus === 'PENDING') return 'READING';
  return r.readStatus === 'FAILED' ? 'FAILED' : 'READ';
}

function sourceOf(r: ExpenseReceiptRecord): ReviewSourceKind {
  if (r.source === 'EMAIL') return 'EMAIL';
  return r.captureHint === 'SCANNED' ? 'SCAN' : 'UPLOAD';
}

/** MUT-1421: what the reader or the person said the scan is: a bill (חשבונית עסקה) and a tax invoice keep their own kind, every proof of payment is a RECEIPT. */
function kindOf(r: ExpenseReceiptRecord): ReviewKind {
  return r.documentKind === 'BILL' ? 'BILL' : r.documentKind === 'TAX_INVOICE' ? 'TAX_INVOICE' : r.documentKind === 'CREDIT_NOTE' ? 'CREDIT_NOTE' : 'RECEIPT';
}

/** A To-review receipt as a row. Money out: a receipt is paid; MUT-1421's reader will say BILL or TAX_INVOICE. */
export function receiptItem(r: ExpenseReceiptRecord): ReviewItem {
  const read = r.suggested;
  return {
    id: `${RECEIPT_PREFIX}:${r.id}`,
    source: sourceOf(r),
    kind: kindOf(r),
    direction: 'OUT',
    profileId: r.organizationId,
    read: { party: read?.vendorName?.value ?? null, amountMinor: read?.totalMinor?.value ?? null, currency: read?.currency?.value ?? null, date: read?.date?.value ?? null },
    readState: readStateOf(r),
    // A receipt still being read has no gaps yet: it shows as reading, and a bulk confirm needs it READ.
    missing: readStateOf(r) === 'READING' ? [] : receiptGaps(r),
    alsoIn: null,
    rows: null,
    expiresOn: null,
    arrivedAt: r.createdAt.toISOString(),
    opens: { kind: 'RECEIPT', id: r.id },
    documentKind: r.documentKind ?? null,
    version: r.version,
  };
}

/**
 * MUT-1363: the "Also in" chip. One read of the person's other profiles and one batched receipt query for the whole page,
 * never per row. Only profiles the caller owns are looked at (`ownedSiblings`), so a name never reaches someone who doesn't
 * own that profile. A row whose hash is not stored yet stays null and picks it up on the next fetch.
 */
async function withAlsoIn(scope: ReviewScope, items: ReviewItem[], hashes: ReadonlyMap<string, string>): Promise<ReviewItem[]> {
  const wanted = [...new Set(items.flatMap((i) => hashes.get(i.id) ?? []))];
  if (wanted.length === 0) return items;
  const siblings = await ownedSiblings(scope.store, scope.organization, scope.userId);
  if (siblings.length === 0) return items;
  const names = new Map(siblings.map((s) => [s.id, s.name]));
  const held = await scope.store.expenseReceipts.profilesHoldingHashes([...names.keys()], wanted);
  // Oldest first, so the first row per hash is the oldest holder.
  const firstHolder = new Map<string, string>();
  for (const h of held) if (!firstHolder.has(h.contentSha256)) firstHolder.set(h.contentSha256, h.organizationId);
  return items.map((item) => {
    const hash = hashes.get(item.id);
    const profileId = hash ? firstHolder.get(hash) : undefined;
    const profileName = profileId ? names.get(profileId) : undefined;
    return profileId && profileName !== undefined ? { ...item, alsoIn: { profileId, profileName } } : item;
  });
}

/**
 * Receipts waiting To review (scan, upload, share, email): READY, live, `filingStatus` TO_REVIEW, on the library's own
 * keyset (createdAt, id). The store narrows a firm submitter to their own uploads (`ownRowsView`).
 */
/** MUT-1826: a credit note applied in part shows what is left on its credit. Only rows that carry a credit are read (rare). */
async function withCreditLeft(scope: ReviewScope, items: ReviewItem[], credits: ReadonlyMap<string, string>): Promise<ReviewItem[]> {
  if (credits.size === 0) return items;
  return Promise.all(
    items.map(async (item) => {
      const creditId = credits.get(item.id);
      const view = creditId ? await scope.store.supplierCredits.getById(scope.organization.id, creditId) : null;
      return view ? { ...item, creditLeft: { amountMinor: String(creditLeft(view.credit)), currency: view.credit.currency } } : item;
    }),
  );
}

export const receiptSource: ReviewSource = {
  prefix: RECEIPT_PREFIX,
  available: (scope) => scope.receiptsOpen && scope.scopes.includes('expenses:read'),
  async list(scope, cursor, limit, filter) {
    // Every receipt is a RECEIPT, money out, with its direction known: nothing for another kind or IN/UNKNOWN.
    if (filter.direction && filter.direction !== 'OUT') return [];
    // The file hash of each row read, by receipt id: `ReviewItem` never carries it (never on the wire), but the chip needs it.
    const hashes = new Map<string, string>();
    const credits = new Map<string, string>();
    // The kind (a bill, a tax invoice) is the row's, not a column the store can filter by: page until the page is full.
    const items = await collect(
      async (next: { createdAt: Date; id: string } | null) => {
        const page = await scope.store.expenseReceipts.list(scope.organization.id, { filingStatus: 'TO_REVIEW', unknown: false }, { limit: limit + 1, cursor: next });
        for (const r of page.items) {
          if (r.contentSha256) hashes.set(`${RECEIPT_PREFIX}:${r.id}`, r.contentSha256);
          if (r.supplierCreditId) credits.set(`${RECEIPT_PREFIX}:${r.id}`, r.supplierCreditId);
        }
        return { rows: page.items, next: page.nextCursor };
      },
      receiptItem,
      sourceCursorOf(cursor, RECEIPT_PREFIX),
      limit,
      filter,
    );
    return withCreditLeft(scope, await withAlsoIn(scope, items, hashes), credits);
  },
  async count(scope) {
    // MUT-2547: a file a person doesn't know is in Unassigned, not here.
    const [filing, unknown] = await Promise.all([scope.store.expenseReceipts.countByFilingStatus(scope.organization.id), scope.store.expenseReceipts.countUnknown(scope.organization.id)]);
    const toReview = Math.max(0, filing.toReview - unknown);
    return toReview === 0 ? NO_COUNTS : { total: toReview, unknownDirection: 0, byDirection: { IN: 0, OUT: toReview } };
  },
};
