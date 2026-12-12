import type { IsoDate } from '../dates.js';
import type { BillAllocationRefusal } from '../repositories/ports.js';
import { eligibleFor, outstandingOf, suggestAllocations, validateAllocations, type AllocatableReceivable, type AllocationErrorReason } from '../payments/allocate.js';

/**
 * MUT-308 (B308-4..6): where a bill payment's money goes. Reuses the receivable allocation math (payments/allocate.ts,
 * ADR-004: one currency, minor units) through an adapter: a bill is a receivable whose "customer" is its vendor and
 * whose "project" is itself. On top of it a bill payment is always fully allocated, to one vendor's bills.
 *
 * Pure. Both stores call it inside the write's transaction, under the profile's lock, on the bills as they are then,
 * so a concurrent payment can never push a bill past what it owes.
 */
export interface PayableBill {
  id: string;
  vendorId: string;
  currency: string;
  issueDate: IsoDate;
  dueDate: IsoDate;
  grossMinor: bigint;
  paidMinor: bigint;
  /** MUT-1800: Σ live supplier credits on the bill; absent reads 0. */
  creditedMinor?: bigint;
  status: 'OPEN' | 'SETTLED';
}

export interface BillAllocationRequest {
  billId: string;
  amountMinor: bigint;
}

/** The refusal a store returns as is (ports.ts `BillAllocationRefusal`). */
export type BillAllocationError = BillAllocationRefusal;
export type BillAllocationErrorReason = BillAllocationRefusal['reason'];

export interface BillPaymentRequest {
  currency: string;
  amountMinor: bigint;
  /** Explicit; wins when given. */
  allocations?: readonly BillAllocationRequest[] | null;
  /** Oldest due first across this vendor's open bills in `currency` (allocate.ts OLDEST_FIRST). */
  vendorId?: string | null;
}

export type BillPaymentPlan = { ok: true; vendorId: string; allocations: BillAllocationRequest[] } | { ok: false; error: BillAllocationError };

const REASON: Record<AllocationErrorReason, BillAllocationErrorReason> = {
  AMOUNT_INVALID: 'AMOUNT_INVALID',
  ALLOCATION_DUPLICATE: 'ALLOCATION_DUPLICATE',
  RECEIVABLE_NOT_FOUND: 'BILL_NOT_FOUND',
  RECEIVABLE_NOT_OPEN: 'BILL_NOT_OPEN',
  RECEIVABLE_CUSTOMER_MISMATCH: 'BILL_VENDOR_MISMATCH',
  CURRENCY_MISMATCH: 'CURRENCY_MISMATCH',
  ALLOCATION_EXCEEDS_OUTSTANDING: 'ALLOCATION_EXCEEDS_OUTSTANDING',
  ALLOCATION_EXCEEDS_PAYMENT: 'ALLOCATION_EXCEEDS_PAYMENT',
};

function asReceivable(bill: PayableBill): AllocatableReceivable {
  return { id: bill.id, customerId: bill.vendorId, projectId: bill.id, currency: bill.currency, dueDate: bill.dueDate, postingDate: bill.issueDate, grossMinor: bill.grossMinor, paidMinor: bill.paidMinor, creditedMinor: bill.creditedMinor ?? 0n, status: bill.status };
}

/** The bills a payment may need: its explicit set, or every open bill of the vendor in the currency. */
export function planBillPayment(request: BillPaymentRequest, bills: readonly PayableBill[]): BillPaymentPlan {
  if (request.amountMinor <= 0n) return { ok: false, error: { reason: 'AMOUNT_INVALID' } };
  const receivables = bills.map(asReceivable);
  if (request.allocations) return planExplicit(request, request.allocations, receivables);
  if (!request.vendorId) return { ok: false, error: { reason: 'BILL_NOT_FOUND' } };
  return planOldestFirst(request, request.vendorId, receivables);
}

function planExplicit(request: BillPaymentRequest, allocations: readonly BillAllocationRequest[], receivables: AllocatableReceivable[]): BillPaymentPlan {
  const payee = receivables.find((r) => r.id === allocations[0]?.billId)?.customerId ?? '';
  const checked = validateAllocations({
    customerId: payee,
    currency: request.currency,
    amountMinor: request.amountMinor,
    allocations: allocations.map((a) => ({ receivableId: a.billId, amountMinor: a.amountMinor })),
    receivables,
  });
  if (!checked.ok) {
    const { reason, receivableId, outstandingMinor, excessMinor } = checked.error;
    return { ok: false, error: { reason: REASON[reason], ...(receivableId !== undefined ? { billId: receivableId } : {}), ...(outstandingMinor !== undefined ? { outstandingMinor } : {}), ...(excessMinor !== undefined ? { excessMinor } : {}) } };
  }
  if (checked.value.unallocatedMinor > 0n) return { ok: false, error: { reason: 'PAYMENT_NOT_FULLY_ALLOCATED', excessMinor: checked.value.unallocatedMinor } };
  return { ok: true, vendorId: payee, allocations: checked.value.allocations.map((a) => ({ billId: a.receivableId, amountMinor: a.amountMinor })) };
}

function planOldestFirst(request: BillPaymentRequest, vendorId: string, receivables: AllocatableReceivable[]): BillPaymentPlan {
  const eligible = eligibleFor(receivables, vendorId, request.currency);
  const owed = eligible.reduce((sum, r) => sum + outstandingOf(r), 0n);
  if (request.amountMinor > owed) return { ok: false, error: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstandingMinor: owed, excessMinor: request.amountMinor - owed } };
  const suggested = suggestAllocations('OLDEST_FIRST', request.amountMinor, eligible);
  return { ok: true, vendorId, allocations: suggested.map((a) => ({ billId: a.receivableId, amountMinor: a.amountMinor })) };
}

/**
 * MUT-1623 G2: a planned payment cut into consecutive parts (several cheques for the same bills), in the order sent.
 * A bill may span two parts. The parts must add up to the plan (the route checks; a mismatch here throws). Pure.
 */
export function splitPlan(allocations: readonly BillAllocationRequest[], parts: readonly bigint[]): BillAllocationRequest[][] {
  const total = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
  if (parts.reduce((sum, p) => sum + p, 0n) !== total || parts.some((p) => p <= 0n)) throw new Error('splitPlan: the parts must be positive and add up to the plan');
  const queue = allocations.map((a) => ({ ...a }));
  return parts.map((part) => {
    const slice: BillAllocationRequest[] = [];
    let rest = part;
    while (rest > 0n) {
      const head = queue[0]!;
      const take = head.amountMinor < rest ? head.amountMinor : rest;
      slice.push({ billId: head.billId, amountMinor: take });
      head.amountMinor -= take;
      rest -= take;
      if (head.amountMinor === 0n) queue.shift();
    }
    return slice;
  });
}
