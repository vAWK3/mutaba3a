import { useEffect, useRef } from 'react';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-2070 (epic MUT-2025, MUT-2069's contract): layout C's events. `trackPortal` sends only where the person said yes and never
 * signed out (ADR-24). Closed lists only; never an amount, a supplier, a count or a document.
 */
export type MoneyListState = 'all' | 'to_pay' | 'paid' | 'to_collect' | 'collected' | 'to_review' | 'to_issue' | 'written_off';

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

type IncomeListState = 'all' | 'to-collect' | 'collected' | 'to-review' | 'to-issue' | 'written-off';
/** MUT-2030: Income's Documents on a business profile. `money_list_viewed` once per page open and per segment change. */
const INCOME_STATE_VALUE: Record<IncomeListState, MoneyListState> = { all: 'all', 'to-collect': 'to_collect', collected: 'collected', 'to-review': 'to_review', 'to-issue': 'to_issue', 'written-off': 'written_off' };
export function useIncomeListViewed(state: IncomeListState, enabled: boolean): void {
  useEffect(() => {
    if (enabled) void trackPortal('money_list_viewed', { page: 'income', state: INCOME_STATE_VALUE[state] });
  }, [state, enabled]);
}

export function trackIncomeBucketOpened(bucket: 'to_issue' | 'without_document' | 'to_review'): void {
  void trackPortal('money_bucket_opened', { page: 'income', bucket });
}

/**
 * MUT-2539 (contract 2.271.0): `list_filtered` from the portal's Income and Expenses: once per settled change of the search or
 * filters, after its rows land, never on the first load. Which kinds are on, never a word typed, a name or an amount.
 */
export function usePortalListFiltered(page: 'income' | 'expenses', on: { period: boolean; payer: boolean; search: boolean; category: boolean; supplier: boolean }, rows: number | null): void {
  const key = JSON.stringify(on);
  const sent = useRef(key);
  useEffect(() => {
    if (rows === null || sent.current === key) return;
    const timer = window.setTimeout(() => {
      sent.current = key;
      const now = JSON.parse(key) as typeof on;
      void trackPortal('list_filtered', {
        page, segment: page === 'income' ? 'documents' : 'none', has_period: now.period, has_paid_with: false, has_category: now.category, has_supplier: now.supplier, has_range: false, has_payer: now.payer, search: now.search,
        from: now.search ? 'search' : 'sheet', results: rows === 0 ? 'zero' : rows < 10 ? 'one_to_nine' : 'ten_plus',
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [page, key, rows]);
}
