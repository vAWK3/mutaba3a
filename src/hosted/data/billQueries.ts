import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { trackPortal } from '../analytics/portalAnalytics';
import { api, type Bill, type BillPayment, type CreateBillPaymentRequest, type RecordedBillPayment, type CreateBillRequest, type Currency, type UpdateBillRequest } from '../api/client';
import { profileKey } from '../session/me';
import { addDays, billListQuery, DUE_SOON_DAYS, type BillFilter } from './billRules';
import { useCursorList } from './queries';
import { invalidateExpenses } from './expenseQueries';
import { invalidateReceipts } from './receiptQueries';

/**
 * MUT-309 (ADR-360): the portal's bill reads and writes. Every hook takes `enabled`, so a profile without bills
 * (not a firm, a role without bills, this device) never asks: the server would answer 409 NOT_A_FIRM.
 * A payment or a reversal also moves Spent (each allocation posts or removes an expense, B308-7, B308-10); filing a
 * receipt or deleting a bill moves the receipts library (B308-12, B308-13).
 */

const PAGE_LIMIT = 50;
const STALE_MS = 30_000;
/** Home's due list reads one page; it shows a handful (HOME_BILLS_SHOWN) and links to the rest. */
const HOME_LIMIT = 50;

export const billsKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'bills', ...rest);
export const billKey = (profileId: string, billId: string) => profileKey(profileId, 'bill', billId);
export const payablesKey = (profileId: string) => profileKey(profileId, 'summary', 'payables');

export interface BillListFilters {
  status?: BillFilter;
  currency?: Currency;
  /** MUT-1486: the server narrows by supplier and by due date (inclusive). */
  vendorId?: string;
  from?: string;
  to?: string;
  /** MUT-2539. */
  q?: string;
  categoryId?: string;
}

/** The Bills list. useCursorList always asks, so only a page that shows bills mounts it (BillsPage gates). */
export function useBills(profileId: string, filters: BillListFilters, enabled = true) {
  const key = { status: filters.status, currency: filters.currency, vendorId: filters.vendorId, from: filters.from, to: filters.to, ...(filters.q ? { q: filters.q } : {}), ...(filters.categoryId ? { categoryId: filters.categoryId } : {}) };
  return useCursorList<Bill>(billsKey(profileId, 'list', key), (cursor) =>
    api.bills(profileId, { limit: PAGE_LIMIT, ...billListQuery(filters.status), ...(filters.currency ? { currency: filters.currency } : {}), ...(filters.vendorId ? { vendorId: filters.vendorId } : {}), ...(filters.from ? { from: filters.from } : {}), ...(filters.to ? { to: filters.to } : {}), ...(filters.q ? { q: filters.q } : {}), ...(filters.categoryId ? { categoryId: filters.categoryId } : {}), ...(cursor ? { cursor } : {}) }),
    undefined,
    enabled,
  );
}

/** Home's Bills due: open bills due on or before a week from today (overdue included). */
export function useBillsDue(profileId: string, today: string, enabled: boolean) {
  return useQuery({
    queryKey: billsKey(profileId, 'due', today),
    queryFn: () => api.bills(profileId, { status: 'OPEN', dueOnOrBefore: addDays(today, DUE_SOON_DAYS), limit: HOME_LIMIT }),
    select: (data) => data.items,
    enabled,
    staleTime: STALE_MS,
  });
}

export function useBill(profileId: string, billId: string | undefined) {
  return useQuery({
    queryKey: billKey(profileId, billId ?? ''),
    queryFn: () => api.bill(profileId, billId ?? ''),
    enabled: Boolean(billId),
    staleTime: STALE_MS,
  });
}

export function usePayablesSummary(profileId: string, enabled: boolean, only: { vendorId?: string; categoryId?: string } = {}) {
  const narrowed = only.vendorId !== undefined || only.categoryId !== undefined;
  return useQuery({ queryKey: narrowed ? [...payablesKey(profileId), only] : payablesKey(profileId), queryFn: () => api.payablesSummary(profileId, only), enabled, staleTime: STALE_MS });
}

/** After any bill write: the lists, Home's due list, the bill itself and what we owe. */
export function invalidateBills(queryClient: QueryClient, profileId: string, billId?: string) {
  void queryClient.invalidateQueries({ queryKey: billsKey(profileId) });
  void queryClient.invalidateQueries({ queryKey: payablesKey(profileId) });
  if (billId) void queryClient.invalidateQueries({ queryKey: billKey(profileId, billId) });
}

export function useCreateBill(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: CreateBillRequest; idempotencyKey: string }) => api.createBill(profileId, body, idempotencyKey),
    onSuccess: (_bill: Bill, { body }) => {
      invalidateBills(queryClient, profileId);
      // B308-13: the receipt left To review.
      if (body.receiptId) invalidateReceipts(queryClient, profileId);
      void trackPortal('bill_created', { currency: body.currency });
    },
  });
}

export function useUpdateBill(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ billId, body, version }: { billId: string; body: UpdateBillRequest; version: string }) => api.updateBill(profileId, billId, body, version),
    onSuccess: (bill: Bill, { billId }) => {
      invalidateBills(queryClient, profileId, billId);
      // MUT-2415: whether something was already paid; never the amount.
      void trackPortal('bill_edited', { partly_paid: /[1-9]/.test(bill.paid) });
    },
  });
}

export function useDeleteBill(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (billId: string) => api.deleteBill(profileId, billId),
    onSuccess: (_none: void, billId) => {
      invalidateBills(queryClient, profileId);
      queryClient.removeQueries({ queryKey: billKey(profileId, billId) });
      // B308-12: its receipt went back to To review.
      invalidateReceipts(queryClient, profileId);
      void trackPortal('bill_deleted', {});
    },
  });
}

export function useRecordBillPayment(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: CreateBillPaymentRequest; idempotencyKey: string }) => api.recordBillPayment(profileId, body, idempotencyKey),
    onSuccess: (payment: RecordedBillPayment) => {
      for (const allocation of payment.allocations) invalidateBills(queryClient, profileId, allocation.billId);
      invalidateBills(queryClient, profileId);
      // B308-7: each allocation posted an expense.
      invalidateExpenses(queryClient, profileId);
      // MUT-1423: each posted expense that has no receipt yet is on Needs receipt.
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'needs-receipt') });
    },
  });
}

/** MUT-1420: Not paid yet on a saved expense: it leaves the spent figures and appears in Bills (make-bill, MUT-1468). */
export function useMakeBill(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ expenseId, dueDate, version, idempotencyKey }: { expenseId: string; dueDate: string; version: string; idempotencyKey: string }) =>
      api.makeBill(profileId, expenseId, { dueDate }, version, idempotencyKey),
    onSuccess: () => {
      invalidateExpenses(queryClient, profileId);
      invalidateBills(queryClient, profileId);
      // The expense's receipts moved onto the bill.
      invalidateReceipts(queryClient, profileId);
      // MUT-2070: a bill is no longer on Needs receipt.
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'needs-receipt') });
    },
  });
}

export function useReverseBillPayment(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ billPaymentId, reason, idempotencyKey }: { billPaymentId: string; reason: string; idempotencyKey: string }) =>
      api.reverseBillPayment(profileId, billPaymentId, reason, idempotencyKey),
    onSuccess: (payment: BillPayment) => {
      for (const allocation of payment.allocations) invalidateBills(queryClient, profileId, allocation.billId);
      invalidateBills(queryClient, profileId);
      // B308-10: its posted expenses were removed.
      invalidateExpenses(queryClient, profileId);
    },
  });
}
