import { useBooks } from '../../data/booksMonths';
import { oldestOpen } from '../books/booksRules';
import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { OVERDUE_SHOWN, overdueClientCount, overdueClients } from '../../data/homeTodo';
import { useCustomerDirectory, useOrganizationSummary } from '../../data/queries';
import { homeClientsWithoutTaxId } from '../../data/noTaxId';
import type { ReceiptsAvailability } from '../../data/receiptQueries';
import { useInboxWhileElsewhere } from '../../data/incomeInvoiceQueries';
import { useNeedsReceipt, useStatementsAvailability } from '../../data/bankStatementQueries';
import { needsCountOf } from '../../data/needsReceiptCounts';
import { useDocumentsDueCount } from '../../data/documentsDueQueries';
import { issuesElsewhere, useInvoicingWorthAsking } from '../../data/issuingQueries';
import { useCurrentVatPeriod } from '../../data/vatPeriodQueries';
import { clientVatVisible } from '../client-books/vatPeriodRules';
import { periodCardOf, rhythmAskDue } from './periodCardRules';
import { usePeriodStatus } from '../../data/periodStatusQueries';
import { useReviewCounts, useReviewInbox } from '../../data/reviewQueries';
import { useBillsDue } from '../../data/billQueries';
import { billsVisible, homeBillsDue } from '../../data/billRules';
import { todayInZone } from '../../format/dates';
import { useBooksCheckCount, useBooksCheckEnabled } from '../../data/booksCheckQueries';
import { monthNotClosed } from '../../../lib/homeRules';
import { usePendingExpenses } from '../../data/approvalQueries';
import { mayApproveExpenses } from '../../data/roleAccess';
import { offers } from '../../data/jurisdiction';

/**
 * Everything that waits on Home, read once for both pages (MUT-2145): today's Waiting lane (personal profiles,
 * a profile without the business Home) and the business Home's Needs you. Moved out of `WaitingLane` with its conditions
 * unchanged, so no condition is copied; the pages only decide how it is drawn.
 */
export function useWaiting(profile: HostedProfile, availability: ReceiptsAvailability, toReview: number) {
  const { language } = useLanguage();
  const summary = useOrganizationSummary(profile.id);
  const names = useCustomerDirectory(profile.id);
  // MUT-1491: with To review on, one group stands for the receipts, invoice copies and statements that wait.
  const reviewOn = useReviewInbox();
  const reviewCounts = useReviewCounts(profile.id, reviewOn).data;
  const reviewCount = reviewCounts?.total ?? 0;
  const reviewing = !reviewOn && availability === 'on' ? toReview : 0;
  const overdue = summary.data ? overdueClientCount(summary.data) : 0;
  // MUT-660: null where invoicing is off, so the group never shows there.
  // MUT-1296: and never asked while the profile issues its invoices in another system.
  const toIssueCount = useDocumentsDueCount(profile.id, useInvoicingWorthAsking(profile) && !issuesElsewhere(profile));
  const toIssue = toIssueCount.data ?? 0;
  // MUT-1296 (Q7): in To issue's place while on, the inbox's invoices to review, where the inbox serves the profile.
  const elsewhereInbox = useInboxWhileElsewhere(profile);
  const invoicesToReview = !reviewOn && elsewhereInbox.availability === 'on' ? (elsewhereInbox.toReview ?? 0) : 0;
  // MUT-783: the client's VAT period; nothing while the switch is off.
  const vat = useCurrentVatPeriod(profile.id, offers(profile, 'VAT_PERIODS')).data ?? null;
  // MUT-604 (MUT-601): the owner's period card and rhythm question, where the server has reminders on for a Business profile.
  const status = usePeriodStatus(profile.id, profile.type === 'BUSINESS' && profile.owned === true && offers(profile, 'VAT_PERIODS')).data ?? null;
  const periodCard = periodCardOf(status, todayInZone(profile.timezone), new Date(), language);
  const rhythmAsk = rhythmAskDue(status);
  // The period card is the VAT group grown: one or the other, never both.
  const vatShown = periodCard === null && vat !== null && clientVatVisible(vat, new Date());
  // MUT-309 (S9): bills overdue or due this week, on a firm profile that reads bills; never asked elsewhere.
  const today = todayInZone(profile.timezone);
  const billsDue = useBillsDue(profile.id, today, billsVisible(profile)).data ?? [];
  const billsDueCount = homeBillsDue(billsDue, today, billsDue.length).length;
  const billsShown = billsDueCount > 0;
  // MUT-794: a statement waiting for Confirm, and entries from statements with no receipt; hidden at 0 and where statements are off.
  const statements = useStatementsAvailability(profile.id);
  const needs = useNeedsReceipt(profile.id, statements.availability === 'on');
  const needsCount = needsCountOf(needs.data);
  const needsItems = needs.data?.groups.flatMap((g) => g.items) ?? [];
  const statementsShown = (!reviewOn && statements.toReview.length > 0) || needsCount > 0;
  // MUT-307 (DR3): submitters' expenses waiting for an owner or a bookkeeper; never asked of others.
  const toApprove = usePendingExpenses(profile.id, mayApproveExpenses(profile)).data?.length ?? 0;
  // MUT-1062: the books check's findings that need the person; a count, hidden at 0 and where the check is off.
  // MUT-2817: where the server answers the months, one line for the oldest open one stands for the check and the close
  const books = useBooks(profile);
  const oldest = books ? oldestOpen(books.months) : undefined;
  const booksMonth = oldest ? { month: oldest.month, left: oldest.left } : null;
  const checkCount = useBooksCheckCount(profile.id, useBooksCheckEnabled(profile)) ?? 0;
  const booksCheckCount = books ? 0 : checkCount;
  // MUT-312 (U6): the month waiting to be closed, for the people who close it.
  const notClosed = !books && mayApproveExpenses(profile) ? monthNotClosed(profile.closedThroughMonth, today) : null;

  // MUT-1899 (ADR-662 d6): clients still without a tax ID, one calm line on a Business profile; never a filter. Israel's layer only.
  const noTaxId = homeClientsWithoutTaxId(profile, names.data?.values());
  const noTaxIdCount = noTaxId.length;
  const noTaxIdFirst = noTaxId[0]?.id ?? null;

  const pending = summary.isPending || availability === 'checking';
  const calm =
    reviewing === 0 &&
    overdue === 0 &&
    toIssue === 0 &&
    !vatShown &&
    !billsShown &&
    periodCard === null &&
    !rhythmAsk &&
    toApprove === 0 &&
    !notClosed &&
    !booksMonth &&
    !statementsShown &&
    booksCheckCount === 0 &&
    noTaxIdCount === 0 &&
    invoicesToReview === 0 &&
    reviewCount === 0;
  return {
    summary,
    names,
    reviewOn,
    reviewCounts,
    reviewCount,
    reviewing,
    overdue,
    overdueList: summary.data ? overdueClients(summary.data, OVERDUE_SHOWN) : [],
    toIssue,
    invoicesToReview,
    vat,
    vatShown,
    status,
    periodCard,
    rhythmAsk,
    today,
    billsDue,
    billsShown,
    billsDueCount,
    statements,
    needs,
    needsCount,
    needsItems,
    toApprove,
    booksCheckCount,
    noTaxIdCount,
    noTaxIdFirst,
    notClosed,
    booksMonth,
    state: summary.isError ? ('error' as const) : pending ? ('pending' as const) : calm ? ('calm' as const) : ('groups' as const),
  };
}

export type Waiting = ReturnType<typeof useWaiting>;

/** MUT-2405: the VAT filing shown is past its day and still the person's to do: it goes above the client reminders. */
function isFilingLate(w: Waiting): boolean {
  if (w.vatShown && w.vat) return w.vat.state === 'OPEN' && w.vat.due !== null && w.vat.due < w.today;
  const card = w.periodCard;
  return !!card && (card.state === 'ended' || card.state === 'complete') && card.dueDate !== null && card.dueDate < w.today;
}

/** `isFilingLate`, held once seen: Done must not move the group (and drop what it says) under the person's finger. */
export function useFilingLate(profileId: string, w: Waiting): boolean {
  const [seen, setSeen] = useState<string | null>(null);
  if (seen !== profileId && isFilingLate(w)) setSeen(profileId);
  return seen === profileId;
}

/** How many entries the second box holds (the review groups are the first box). */
export function otherLines(w: Waiting): number {
  return [
    w.toApprove > 0,
    !!w.notClosed,
    !!w.booksMonth,
    w.reviewing > 0,
    !w.reviewOn && w.statements.toReview.length > 0,
    w.booksCheckCount > 0,
    w.needsCount > 0,
    w.overdue > 0,
    w.billsShown,
    w.toIssue > 0,
    w.invoicesToReview > 0,
    w.noTaxIdCount > 0,
    w.vatShown && !!w.vat,
    !!w.periodCard && !!w.status,
    w.rhythmAsk,
  ].filter(Boolean).length;
}
