import { billsVisible } from '../../data/billRules';
import { useNeedsReceipt } from '../../data/bankStatementQueries';
import { needsCountOf } from '../../data/needsReceiptCounts';
import { useReviewInbox } from '../../data/reviewQueries';
import { useReceiptsAvailability } from '../../data/receiptQueries';
import { useChequesOn, useToClear } from '../../data/chequeQueries';
import { useChequesPlace } from '../cheques/chequesPlace';
import { useBudgetGlimpse, useBudgetOn } from '../../data/budgetQueries';
import { todayInZone } from '../../format/dates';
import { useBusinessTerms } from '../../i18n/BusinessTerms';
import { useProfile } from '../../session/me';
import type { ExpenseViewFacts } from './expensesViews';

/** MUT-1418: what decides which Expenses views a profile has, read once for the page and for the pages beside it. */
export function useExpenseViewFacts(): ExpenseViewFacts & { ready: boolean } {
  const profile = useProfile();
  const reviewOn = useReviewInbox();
  const receipts = useReceiptsAvailability(profile.id);
  // MUT-1862: a firm's submitter cannot read it (403), so it is not asked for.
  // MUT-1423: paid expenses without a receipt (a bill payment's, a direct one) are listed whether or not statements are on.
  const needs = useNeedsReceipt(profile.id, profile.role !== 'SUBMITTER');
  // MUT-1424: the cheques paid with that are still to clear (CHEQUES on, signed in); null otherwise.
  const chequesOn = useChequesOn();
  const chequesPlace = useChequesPlace(profile);
  // MUT-2549: with the Cheques page the tab is gone from Expenses.
  const tab = chequesOn && !chequesPlace;
  const toClear = useToClear(profile.id, 'ISSUED', tab);
  // MUT-2070: layout C needs the bills (To pay), so only where this profile reads them.
  const businessTerms = useBusinessTerms(profile);
  // MUT-1519 (G1): By category is offered while a budget is approved for this month.
  const budgetOn = useBudgetOn() && profile.role !== 'SUBMITTER';
  const glimpse = useBudgetGlimpse(profile.id, todayInZone(profile.timezone).slice(0, 7), budgetOn);
  return {
    documents: businessTerms && billsVisible(profile),
    budget: budgetOn && Boolean(glimpse.data?.budgetId),
    toClear: tab ? (toClear.data?.length ?? 0) : null,
    // MUT-2150: where To review is the inbox, Expenses has its line, not the receipts library's chip.
    library: receipts.availability === 'on' && !reviewOn,
    toReview: receipts.toReview ?? 0,
    bills: billsVisible(profile),
    needs: profile.role === 'SUBMITTER' ? null : needsCountOf(needs.data),
    ready: receipts.availability !== 'checking',
  };
}
