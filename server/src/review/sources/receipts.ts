import { receiptGaps } from '../gaps.js';
import { sourceCursorOf } from '../cursor.js';
import type { ExpenseReceiptRecord } from '../../repositories/ports.js';
import { collect } from './collect.js';
import { NO_COUNTS, type ReviewItem, type ReviewKind, type ReviewReadState, type ReviewSource, type ReviewSourceKind } from '../types.js';

export const RECEIPT_PREFIX = 'receipt';

function readStateOf(r: ExpenseReceiptRecord): ReviewReadState {
  if (r.readStatus === 'PENDING' || r.aiReadStatus === 'PENDING') return 'READING';
  return r.readStatus === 'FAILED' ? 'FAILED' : 'READ';
}

function sourceOf(r: ExpenseReceiptRecord): ReviewSourceKind {
  if (r.source === 'EMAIL') return 'EMAIL';
  return r.captureHint === 'SCANNED' ? 'SCAN' : 'UPLOAD';
}

/** MUT-1421: what the reader or the person said the scan is: a bill (חשבון עסקה) and a tax invoice keep their own kind, every proof of payment is a RECEIPT. */
function kindOf(r: ExpenseReceiptRecord): ReviewKind {
  return r.documentKind === 'BILL' ? 'BILL' : r.documentKind === 'TAX_INVOICE' ? 'TAX_INVOICE' : 'RECEIPT';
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
 * Receipts waiting To review (scan, upload, share, email): READY, live, `filingStatus` TO_REVIEW, on the library's own
 * keyset (createdAt, id). The store narrows a firm submitter to their own uploads (`ownRowsView`).
 */
export const receiptSource: ReviewSource = {
  prefix: RECEIPT_PREFIX,
  available: (scope) => scope.receiptsOpen && scope.scopes.includes('expenses:read'),
  async list(scope, cursor, limit, filter) {
    // Every receipt is a RECEIPT, money out, with its direction known: nothing for another kind or IN/UNKNOWN.
    if (filter.direction && filter.direction !== 'OUT') return [];
    // The kind (a bill, a tax invoice) is the row's, not a column the store can filter by: page until the page is full.
    return collect(
      async (next: { createdAt: Date; id: string } | null) => {
        const page = await scope.store.expenseReceipts.list(scope.organization.id, { filingStatus: 'TO_REVIEW' }, { limit: limit + 1, cursor: next });
        return { rows: page.items, next: page.nextCursor };
      },
      receiptItem,
      sourceCursorOf(cursor, RECEIPT_PREFIX),
      limit,
      filter,
    );
  },
  async count(scope) {
    const { toReview } = await scope.store.expenseReceipts.countByFilingStatus(scope.organization.id);
    return toReview === 0 ? NO_COUNTS : { total: toReview, unknownDirection: 0, byDirection: { IN: 0, OUT: toReview } };
  },
};
