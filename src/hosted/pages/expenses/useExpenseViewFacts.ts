import { billsVisible } from '../../data/billRules';
import { needsCountOf, useNeedsReceipt, useStatementsAvailability } from '../../data/bankStatementQueries';
import { useReceiptsAvailability } from '../../data/receiptQueries';
import { useProfile } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import type { ExpenseViewFacts } from './expensesViews';

/** MUT-1418: what decides which Expenses views a profile has, read once for the page and for the pages beside it. */
export function useExpenseViewFacts(): ExpenseViewFacts & { ready: boolean } {
  const profile = useProfile();
  const local = useIsLocalMode();
  const receipts = useReceiptsAvailability(profile.id);
  const statements = useStatementsAvailability(profile.id);
  const needs = useNeedsReceipt(profile.id, statements.availability === 'on');
  return {
    library: receipts.availability === 'on',
    toReview: receipts.toReview ?? 0,
    bills: billsVisible(profile, local),
    needs: statements.availability === 'on' ? needsCountOf(needs.data) : null,
    ready: receipts.availability !== 'checking',
  };
}
