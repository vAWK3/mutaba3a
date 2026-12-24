import { effectiveFieldsOf, invoiceDirectionOf, issuerOf } from '../../income-invoices/fields.js';
import { invoiceInboxKindAllowed } from '../../income-invoices/gate.js';
import { ownsProfile } from '../../personal-profile.js';
import type { IncomeInvoiceRecord } from '../../repositories/ports.js';
import { sourceCursorOf } from '../cursor.js';
import { invoiceGaps } from '../gaps.js';
import { collect } from './collect.js';
import type { ReviewItem, ReviewReadState, ReviewSource } from '../types.js';

export const INVOICE_PREFIX = 'invoice';

function readStateOf(r: IncomeInvoiceRecord): ReviewReadState {
  if (r.readStatus === 'PENDING' || r.aiReadStatus === 'PENDING') return 'READING';
  return r.readStatus === 'FAILED' ? 'FAILED' : 'READ';
}

/** An invoice copy (POS, ERP; by upload or by email) waiting To review (MUT-507). */
export function invoiceItem(r: IncomeInvoiceRecord): ReviewItem {
  const f = effectiveFieldsOf(r);
  const reading = readStateOf(r) === 'READING';
  const direction = invoiceDirectionOf(r);
  return {
    id: `${INVOICE_PREFIX}:${r.id}`,
    source: 'POS',
    kind: 'INVOICE_COPY',
    direction,
    profileId: r.organizationId,
    read: { party: r.billToYou ? issuerOf(r).name : f.billedToName, amountMinor: f.grossMinor, currency: f.currency, date: f.documentDate },
    readState: readStateOf(r),
    // Still being read: nothing is missing yet. A supplier's bill moves to receipts, so it lacks nothing as a copy.
    missing: reading || r.billToYou ? [] : invoiceGaps(r, f),
    alsoIn: null,
    rows: null,
    expiresOn: null,
    arrivedAt: r.createdAt.toISOString(),
    opens: { kind: 'INVOICE_COPY', id: r.id },
    documentKind: null,
    version: r.version,
  };
}

/**
 * Invoice copies To review, behind the invoice inbox's own door and gate (MUT-507, ADR-448): a Business profile its owner
 * or co-owner holds. Not open means no rows and no count, never an error. The direction is the document type's, so the
 * direction and kind filters read each row.
 */
export const invoiceSource: ReviewSource = {
  prefix: INVOICE_PREFIX,
  available: (scope) => scope.invoiceInboxOpen && invoiceInboxKindAllowed(scope.organization) && ownsProfile(scope.organization, scope.userId, scope.membershipRole),
  async list(scope, cursor, limit, filter) {
    if (filter.kind && filter.kind !== 'INVOICE_COPY') return [];
    return collect(
      async (next: { createdAt: Date; id: string } | null) => {
        const page = await scope.store.incomeInvoices.list(scope.organization.id, { status: 'TO_REVIEW', unknown: false }, { cursor: next, limit: limit + 1 });
        return { rows: page.items, next: page.nextCursor };
      },
      invoiceItem,
      sourceCursorOf(cursor, INVOICE_PREFIX),
      limit,
      filter,
    );
  },
  async count(scope) {
    const c = await scope.store.incomeInvoices.directionCounts(scope.organization.id);
    return { total: c.in + c.out + c.unknown, unknownDirection: c.unknown, byDirection: { IN: c.in, OUT: c.out } };
  },
};
