import { createHash } from 'node:crypto';
import type { IsoDate } from '../../dates.js';
import { monthsBack, R4_FULL_MONTHS } from '../rules/r4-no-receipt.js';
import type { SnapWrittenOff, SnapBill, SnapConversion, SnapExpense, SnapReceipt, Snapshot, SnapSibling, SnapVendor } from '../types.js';

/** MUT-1060: builders for synthetic snapshots. Ids are readable (`r-aws-03`); the engine never reads their shape. */
let seq = 0;
const uuidish = (prefix: string) => `${prefix}-${String(++seq).padStart(4, '0')}`;

export function receipt(over: Partial<SnapReceipt> & { id?: string }): SnapReceipt {
  return {
    id: over.id ?? uuidish('r'),
    version: 1,
    filingStatus: 'TO_REVIEW',
    expenseId: null,
    billId: null,
    receivedOn: '2026-12-02',
    createdAt: '2026-12-02T10:00:00.000Z',
    contentSha256: null,
    documentKind: null,
    date: null,
    time: null,
    totalMinor: null,
    currency: null,
    vendorName: null,
    registrationNo: null,
    documentNumber: null,
    vatMinor: null,
    vatRateBasisPoints: null,
    ...over,
  };
}

export function expense(over: Partial<SnapExpense> & { id?: string; occurredOn: string; amountMinor: bigint }): SnapExpense {
  return {
    id: over.id ?? uuidish('e'),
    version: 1,
    occurredTime: null,
    currency: 'ILS',
    vendor: null,
    vendorId: null,
    categoryId: 'cat-1',
    notes: null,
    vatTreatment: null,
    billPosted: false,
    receiptWaived: false,
    receiptIds: [],
    createdAt: '2026-11-01T10:00:00.000Z',
    paidWith: 'CARD',
    ...over,
  };
}

export function conversion(over: Partial<SnapConversion> & { occurredOn: string; amountMinor: bigint; currency: string; toAmountMinor: bigint; toCurrency: string }): SnapConversion {
  return { id: over.id ?? uuidish('c'), version: 1, ...over };
}

export function bill(over: Partial<SnapBill> & { id?: string }): SnapBill {
  return { id: over.id ?? uuidish('b'), vendor: 'Ramallah Print House', currency: 'ILS', grossMinor: 58500n, dueOn: '2026-11-20', status: 'OPEN', paidOn: null, hasProof: false, ...over };
}

export function snapshot(parts: { writtenOff?: SnapWrittenOff[]; bills?: SnapBill[]; paidWithSince?: string | null; receipts?: SnapReceipt[]; expenses?: SnapExpense[]; conversions?: SnapConversion[]; vendors?: SnapVendor[]; fxRates?: Map<string, number>; dismissals?: Map<string, string>; business?: boolean; taxIdentityOpen?: boolean; today?: string; needsReceiptIds?: Set<string>; siblings?: SnapSibling[]; salaryExpenseIds?: Set<string> }): Snapshot {
  const today = parts.today ?? '2026-12-03';
  const expenses = parts.expenses ?? [];
  // What the store's Needs receipt query answers for the R4 window: no receipt on it, not marked, dated in the window.
  const from = monthsBack(today as IsoDate, R4_FULL_MONTHS);
  const needsReceiptIds = parts.needsReceiptIds ?? new Set(expenses.filter((e) => e.receiptIds.length === 0 && !e.receiptWaived && e.occurredOn >= from && e.occurredOn <= today).map((e) => e.id));
  return {
    organizationId: 'org-1',
    business: parts.business ?? true,
    writtenOff: parts.writtenOff ?? [],
    taxIdentityOpen: parts.taxIdentityOpen ?? false,
    today: parts.today ?? '2026-12-03',
    receipts: parts.receipts ?? [],
    expenses: parts.expenses ?? [],
    conversions: parts.conversions ?? [],
    vendors: parts.vendors ?? [],
    bills: parts.bills ?? [],
    paidWithSince: parts.paidWithSince ?? null,
    needsReceiptIds,
    fxRates: parts.fxRates ?? new Map(),
    dismissals: parts.dismissals ?? new Map(),
    siblings: parts.siblings ?? [],
    ...(parts.salaryExpenseIds ? { salaryExpenseIds: parts.salaryExpenseIds } : {}),
  };
}

/** A stable 64-hex hash for a named file. */
export const sha = (name: string) => createHash('sha256').update(name).digest('hex');
