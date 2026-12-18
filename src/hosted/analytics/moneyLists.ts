import { useEffect } from 'react';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-2070 (epic MUT-2025, MUT-2069's contract): layout C's events. `trackPortal` sends only where the person said yes and never
 * signed out (ADR-24). Closed lists only; never an amount, a supplier, a count or a document.
 */
export type MoneyListState = 'all' | 'to_pay' | 'paid' | 'to_collect' | 'collected' | 'to_review';

const STATE_VALUE: Record<'all' | 'to-pay' | 'paid', MoneyListState> = { all: 'all', 'to-pay': 'to_pay', paid: 'paid' };

/** `money_list_viewed` once per page open and per segment change. */
export function useExpenseListViewed(state: 'all' | 'to-pay' | 'paid', enabled: boolean): void {
  useEffect(() => {
    if (enabled) void trackPortal('money_list_viewed', { page: 'expenses', state: STATE_VALUE[state] });
  }, [state, enabled]);
}

export function trackExpenseBucketOpened(bucket: 'needs_receipt' | 'without_receipt'): void {
  void trackPortal('money_bucket_opened', { page: 'expenses', bucket });
}

/** `to_pay`: the person made a bill of it; `keep_expense`: they kept it as an expense. `from`: where the offer was shown. */
export function trackBillSuggestionActed(action: 'to_pay' | 'keep_expense', from: 'review' | 'needs_receipt'): void {
  void trackPortal('bill_suggestion_acted', { action, from });
}

/** MUT-2030: Income's Documents on a business profile. `money_list_viewed` once per page open and per segment change. */
const INCOME_STATE_VALUE: Record<'all' | 'to-collect' | 'collected' | 'to-review', MoneyListState> = { all: 'all', 'to-collect': 'to_collect', collected: 'collected', 'to-review': 'to_review' };
export function useIncomeListViewed(state: 'all' | 'to-collect' | 'collected' | 'to-review', enabled: boolean): void {
  useEffect(() => {
    if (enabled) void trackPortal('money_list_viewed', { page: 'income', state: INCOME_STATE_VALUE[state] });
  }, [state, enabled]);
}

export function trackIncomeBucketOpened(bucket: 'to_issue' | 'without_document' | 'to_review'): void {
  void trackPortal('money_bucket_opened', { page: 'income', bucket });
}
