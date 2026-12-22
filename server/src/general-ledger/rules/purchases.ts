import type { BillPaymentRecord, BillRecord, ExpenseRecord, SupplierCreditRecord } from '../../repositories/ports.js';
import type { SourceRef, SourceRule } from '../journal.js';
import { expenseAccount, homeShare, line, moneyOut, purchaseSplit, SUPPLIERS, VAT_INPUT, type Money } from './shared.js';

/** MUT-1282: what the business buys, and the money that pays for it. */
export interface ExpenseSnapshot {
  expense: ExpenseRecord;
  money: Money;
}

export const expenseRule: SourceRule<ExpenseSnapshot> = {
  propose({ expense: e, money }, context) {
    // To approve, to review (an agent's, MUT-2236) and rejected ones count nowhere; a bill's own expense was posted by the bill (ADR-099 D7).
    if ((e.approval ?? 'APPROVED') !== 'APPROVED' || e.billPaymentId) return null;
    const { cost, vat } = purchaseSplit(context, e.amountMinor, e.vatMinor);
    const dimensions = { vendorId: e.vendorId, customerId: e.customerId, projectId: e.projectId };
    return {
      entryDate: e.occurredOn, gap: 'ROUNDING', sourceVersion: e.version,
      lines: [
        line(moneyOut(money), 'CREDIT', e.amountMinor, e.currency, { dimensions: { ...dimensions, paymentAccountId: e.paymentAccountId ?? null } }),
        line(expenseAccount(e.categoryId), 'DEBIT', cost, e.currency, { dimensions }),
        line(VAT_INPUT, 'DEBIT', vat, e.currency, { dimensions }),
      ],
    };
  },
};

export const billRule: SourceRule<BillRecord> = {
  propose(b, context) {
    const { cost, vat } = purchaseSplit(context, b.grossMinor, b.vatMinor);
    const dimensions = { vendorId: b.vendorId };
    return {
      entryDate: b.issueDate, gap: 'ROUNDING', sourceVersion: b.version,
      lines: [
        line(SUPPLIERS, 'CREDIT', b.grossMinor, b.currency, { dimensions }),
        line(expenseAccount(b.categoryId), 'DEBIT', cost, b.currency, { dimensions }),
        line(VAT_INPUT, 'DEBIT', vat, b.currency, { dimensions }),
      ],
    };
  },
};

export interface BillPaymentSnapshot {
  payment: BillPaymentRecord;
  money: Money;
  allocations: ReadonlyArray<{ billId: string; amountMinor: bigint }>;
}
const billRef = (id: string): SourceRef => ({ type: 'bill', id });

export const billPaymentRule: SourceRule<BillPaymentSnapshot> = {
  needs: ({ allocations }) => allocations.map((a) => billRef(a.billId)),
  propose({ payment: p, money, allocations }, context) {
    if (p.status !== 'POSTED') return null;
    const dimensions = { vendorId: p.vendorId };
    return {
      entryDate: p.paidOn, gap: 'FX_DIFFERENCE', sourceVersion: p.version,
      lines: [
        line(moneyOut(money), 'CREDIT', p.amountMinor, p.currency, { dimensions: { ...dimensions, paymentAccountId: p.paymentAccountId ?? null } }),
        ...allocations.map((a) => line(SUPPLIERS, 'DEBIT', a.amountMinor, p.currency, { settles: true, dimensions, homeMinor: homeShare(context.entryOf(billRef(a.billId)), a.amountMinor) })),
      ],
    };
  },
};

export interface SupplierCreditSnapshot {
  credit: SupplierCreditRecord;
  /** The category of the first bill or expense it was applied to. */
  categoryId: string | null;
  /** What was applied to expenses paid on the spot: no supplier balance stands behind it, so it comes back where the expense was paid from. */
  onExpenses: ReadonlyArray<{ amountMinor: bigint; money: Money }>;
}

/** Its VAT waits for the accountant (MUT-1811), as in the VAT report: until then the whole credit lowers the cost. */
export const supplierCreditRule: SourceRule<SupplierCreditSnapshot> = {
  propose({ credit: c, categoryId, onExpenses }) {
    const dimensions = { vendorId: c.vendorId };
    const back = onExpenses.reduce((sum, a) => sum + a.amountMinor, 0n);
    return {
      entryDate: c.issueDate, gap: 'ROUNDING', sourceVersion: c.version,
      lines: [
        line(SUPPLIERS, 'DEBIT', c.amountMinor - back, c.currency, { settles: true, dimensions }),
        ...onExpenses.map((a) => line(moneyOut({ ...a.money, byCheque: false }), 'DEBIT', a.amountMinor, c.currency, { settles: true, dimensions: { ...dimensions, paymentAccountId: a.money.paymentAccountId } })),
        line(expenseAccount(categoryId), 'CREDIT', c.amountMinor, c.currency, { settles: true, dimensions }),
      ],
    };
  },
};
