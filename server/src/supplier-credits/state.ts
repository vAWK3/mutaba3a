import { billOutstanding } from '../bills/state.js';
import type { BillRecord, ExpenseRecord, SupplierCreditRecord, SupplierCreditRefusal } from '../repositories/ports.js';

/**
 * MUT-1800 (ADR-529, plan T5/T6): what a supplier credit may be set against, and how much. Pure: both stores call it
 * inside the write's transaction, under the profile's lock, on the credit and the target as they are then.
 */

/** What is left to apply on a credit. */
export function creditLeft(credit: Pick<SupplierCreditRecord, 'amountMinor' | 'appliedMinor'>): bigint {
  return credit.amountMinor - credit.appliedMinor;
}

/** The status a credit's applications give it: APPLIED exactly when all of it is applied (the DB CHECK). */
export function creditStatusFor(credit: Pick<SupplierCreditRecord, 'amountMinor' | 'appliedMinor'>): 'OPEN' | 'APPLIED' {
  return creditLeft(credit) === 0n ? 'APPLIED' : 'OPEN';
}

/**
 * MUT-1826 (Basel's pick A, ux.md F3.5): a credit note leaves To review when it is kept (nothing applied) or fully applied;
 * one applied in part stays there, showing what is left, until the rest is applied or kept.
 */
export function leavesReview(creditMinor: bigint, firstApplicationMinor: bigint | null): boolean {
  return firstApplicationMinor === null || firstApplicationMinor >= creditMinor;
}

/** What an expense can still take: its amount less the live credits already on it. */
export function expenseLeft(expense: Pick<ExpenseRecord, 'amountMinor'>, creditedMinor: bigint): bigint {
  return expense.amountMinor - creditedMinor;
}

/** Vendor names compared as a person would: trimmed, case-folded, inner spaces collapsed. */
export function sameVendorName(a: string | null | undefined, b: string | null | undefined): boolean {
  const fold = (v: string | null | undefined) => (v ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return fold(a) !== '' && fold(a) === fold(b);
}

export type ApplicationTarget = { kind: 'bill'; bill: BillRecord | null } | { kind: 'expense'; expense: ExpenseRecord | null; creditedMinor: bigint };

export type ApplicationCheck = { ok: true; leftMinor: bigint } | { ok: false; reason: SupplierCreditRefusal; leftMinor?: bigint };

type CreditFacts = Pick<SupplierCreditRecord, 'currency' | 'vendorId' | 'vendor' | 'amountMinor' | 'appliedMinor'>;

/** The target's own left, or a refusal when it can take no credit of this supplier at all. */
function targetLeft(credit: CreditFacts, target: ApplicationTarget): ApplicationCheck {
  if (target.kind === 'bill') {
    const bill = target.bill;
    if (!bill || bill.deletedAt) return { ok: false, reason: 'TARGET_NOT_LIVE' };
    if (bill.currency !== credit.currency) return { ok: false, reason: 'CURRENCY_MISMATCH' };
    if (bill.vendorId !== credit.vendorId) return { ok: false, reason: 'VENDOR_MISMATCH' };
    return { ok: true, leftMinor: billOutstanding(bill) };
  }
  const expense = target.expense;
  if (!expense || expense.deletedAt || (expense.approval ?? 'APPROVED') !== 'APPROVED') return { ok: false, reason: 'TARGET_NOT_LIVE' };
  if (expense.currency !== credit.currency) return { ok: false, reason: 'CURRENCY_MISMATCH' };
  const vendorMatches = expense.vendorId ? expense.vendorId === credit.vendorId : sameVendorName(expense.vendor, credit.vendor);
  if (!vendorMatches) return { ok: false, reason: 'VENDOR_MISMATCH' };
  return { ok: true, leftMinor: expenseLeft(expense, target.creditedMinor) };
}

/**
 * T6: an application of `amountMinor` (> 0, the route checked) is at most min(credit left, target left), in the same
 * currency, to the credit's own supplier. A fully applied credit answers ALREADY_APPLIED; over either left answers
 * AMOUNT_OVER_LEFT with the most that would fit.
 */
export function validateApplication(credit: CreditFacts, target: ApplicationTarget, amountMinor: bigint): ApplicationCheck {
  const ownLeft = creditLeft(credit);
  if (ownLeft <= 0n) return { ok: false, reason: 'ALREADY_APPLIED' };
  const targetCheck = targetLeft(credit, target);
  if (!targetCheck.ok) return targetCheck;
  const most = ownLeft < targetCheck.leftMinor ? ownLeft : targetCheck.leftMinor;
  if (amountMinor > most) return { ok: false, reason: 'AMOUNT_OVER_LEFT', leftMinor: most < 0n ? 0n : most };
  return { ok: true, leftMinor: most };
}
