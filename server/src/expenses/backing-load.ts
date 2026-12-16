import { isBusinessProfile } from '../personal-profile.js';
import type { BillRecord, ExpenseRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { billBackingOf, expenseBackingOf, type BackingReceipt, type BillBacking, type ExpenseBacking } from './backing.js';

type Profile = Pick<Organization, 'personalOwnerUserId' | 'profileType'>;

/** The `backing` field of one row: present on a business profile only, so a personal profile's answers never change. */
export interface ExpenseBackingOf {
  expense(e: Pick<ExpenseRecord, 'id' | 'receiptWaived' | 'approval'>): { backing: ExpenseBacking } | Record<string, never>;
  bill(b: Pick<BillRecord, 'id' | 'grossMinor' | 'paidMinor' | 'creditedMinor'>): { backing: BillBacking } | Record<string, never>;
}

const NONE: ExpenseBackingOf = { expense: () => ({}), bill: () => ({}) };

/** MUT-2029: the receipts (with their kinds) of a page of expenses and bills, in one read, for `expenseBackingOf` / `billBackingOf`. */
export async function expenseBackingFor(store: Pick<LedgerStore, 'expenseReceipts'>, organization: Profile & Pick<Organization, 'id'>, rows: { expenses?: ReadonlyArray<Pick<ExpenseRecord, 'id'>>; bills?: ReadonlyArray<Pick<BillRecord, 'id'>> }): Promise<ExpenseBackingOf> {
  const expenseIds = (rows.expenses ?? []).map((e) => e.id);
  const billIds = (rows.bills ?? []).map((b) => b.id);
  if (!isBusinessProfile(organization) || expenseIds.length + billIds.length === 0) return NONE;
  const [kinds, billKinds] = await Promise.all([store.expenseReceipts.kindsOf(organization.id, { expenseIds, billIds }), store.expenseReceipts.billKindsOfExpenses(organization.id, expenseIds)]);
  // MUT-2069: a bill payment's expense also reads the documents on the bill it paid.
  const ofBillPaid = new Map<string, BackingReceipt[]>();
  for (const r of billKinds) ofBillPaid.set(r.expenseId, [...(ofBillPaid.get(r.expenseId) ?? []), { id: r.id, kind: r.kind }]);
  const byExpense = new Map<string, BackingReceipt[]>();
  const byBill = new Map<string, BackingReceipt[]>();
  for (const r of kinds) {
    if (r.expenseId) byExpense.set(r.expenseId, [...(byExpense.get(r.expenseId) ?? []), { id: r.id, kind: r.kind }]);
    if (r.billId) byBill.set(r.billId, [...(byBill.get(r.billId) ?? []), { id: r.id, kind: r.kind }]);
  }
  return {
    expense: (e) => ({ backing: expenseBackingOf(e, byExpense.get(e.id) ?? [], ofBillPaid.get(e.id) ?? []) }),
    bill: (b) => ({ backing: billBackingOf(b, byBill.get(b.id) ?? []) }),
  };
}
