import { billsVisible } from '../../data/billRules';
import { useLanguage } from '../../../lib/i18n/core';
import { needsCountOf, useNeedsReceipt } from '../../data/bankStatementQueries';
import { needsCountText, needsCountsByCurrency } from '../../data/needsReceiptCounts';
import { useReceiptsAvailability } from '../../data/receiptQueries';
import { useProfile } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import type { ExpenseViewFacts } from './expensesViews';

/** MUT-1418: what decides which Expenses views a profile has, read once for the page and for the pages beside it. */
export function useExpenseViewFacts(): ExpenseViewFacts & { ready: boolean } {
  const profile = useProfile();
  const { language } = useLanguage();
  const local = useIsLocalMode();
  const receipts = useReceiptsAvailability(profile.id);
  // MUT-1423: paid expenses without a receipt (a bill payment's, a direct one) are listed whether or not statements are on.
  const needs = useNeedsReceipt(profile.id, !local);
  return {
    library: receipts.availability === 'on',
    toReview: receipts.toReview ?? 0,
    bills: billsVisible(profile, local),
    needs: local ? null : needsCountOf(needs.data),
    needsText: local ? undefined : needsCountText(needsCountsByCurrency(needs.data), language),
    ready: receipts.availability !== 'checking',
  };
}
