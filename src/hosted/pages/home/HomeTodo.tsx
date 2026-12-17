import { useId, type RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { OVERDUE_SHOWN, overdueClientCount, overdueClients } from '../../data/homeTodo';
import { useCustomerDirectory, useOrganizationSummary } from '../../data/queries';
import { useReceiptsAvailability, type ReceiptsAvailability } from '../../data/receiptQueries';
import { useWriteGate } from '../../session/me';
import { canWriteStatements } from '../statements/rules';
import { useIsLocalMode } from '../../session/mode';
import { ReceiptsUnavailable } from '../views/ReceiptsGallery';
import { AccountantRequestCards } from './AccountantRequestCards';
import { CheckinOfferCard } from './CheckinOfferCard';
import { GetStartedCard } from './GetStartedCard';
import { OverdueGroup } from './OverdueGroup';
import { ReceiptDropZone } from './ReceiptDropZone';
import { ToReviewGroup } from './ToReviewGroup';
import { ToIssueGroup } from './ToIssueGroup';
import { InvoicesToReviewGroup } from './InvoicesToReviewGroup';
import { useInboxWhileElsewhere } from '../../data/incomeInvoiceQueries';
import { NeedsReceiptGroup, StatementToReviewGroup } from './StatementGroups';
import { useNeedsReceipt, useStatementsAvailability } from '../../data/bankStatementQueries';
import { needsCountOf } from '../../data/needsReceiptCounts';
import { useDocumentsDueCount } from '../../data/documentsDueQueries';
import { issuesElsewhere, useInvoicingWorthAsking } from '../../data/issuingQueries';
import { useCurrentVatPeriod } from '../../data/vatPeriodQueries';
import { clientVatVisible } from '../client-books/vatPeriodRules';
import { VatPeriodGroup } from './VatPeriodGroup';
import { PeriodCard } from './PeriodCard';
import { RhythmCard } from './RhythmCard';
import { periodCardOf, rhythmAskDue } from './periodCardRules';
import { usePeriodStatus } from '../../data/periodStatusQueries';
import { BillsDueGroup } from './BillsDueGroup';
import { ReviewGroup } from './ReviewGroup';
import { useReviewCounts, useReviewInbox } from '../../data/reviewQueries';
import { useBillsDue } from '../../data/billQueries';
import { billsVisible, homeBillsDue } from '../../data/billRules';
import { todayInZone } from '../../format/dates';
import { ToApproveGroup } from './ToApproveGroup';
import { BooksCheckGroup } from './BooksCheckGroup';
import { useBooksCheckCount, useBooksCheckEnabled } from '../../data/booksCheckQueries';
import { NotClosedGroup } from './NotClosedGroup';
import { monthNotClosed } from '../../data/closeRules';
import { usePendingExpenses } from '../../data/approvalQueries';
import { mayApproveExpenses } from '../../data/roleAccess';

/**
 * Home's Receipts & to-dos (MUT-657, "Two lanes"): an Add lane beside a Waiting lane, Add first in reading order and
 * mirrored in Arabic. Nothing here is a total: receipts show status and day, clients show how late, never how much.
 */
export function HomeTodo({ profile, onAddIncome, heading }: { profile: HostedProfile; onAddIncome: (() => void) | undefined; heading?: RefObject<HTMLHeadingElement | null> }) {
  const { availability, toReview } = useReceiptsAvailability(profile.id);
  const statements = useStatementsAvailability(profile.id).availability === 'on';
  return (
    <>
      {/* MUT-2002 (MUT-1425 R2): an accountant's connection request waiting for this person, first */}
      <AccountantRequestCards />
      {/* MUT-676: the setup steps that wait, above the lanes; gone once finished or hidden */}
      <GetStartedCard onHidden={() => heading?.current?.focus()} />
      {/* MUT-1004: the daily check-in's one calm offer, when the server says it is due */}
      <CheckinOfferCard />
      <div className="hp-home-lanes">
        <AddLane profile={profile} availability={availability} onAddIncome={onAddIncome} statements={statements} />
        <WaitingLane profile={profile} availability={availability} toReview={toReview ?? 0} />
      </div>
    </>
  );
}

function AddLane({ profile, availability, onAddIncome, statements }: { profile: HostedProfile; availability: ReceiptsAvailability; onAddIncome: (() => void) | undefined; statements: boolean }) {
  const { t } = useLanguage();
  const id = useId();
  const { writable } = useWriteGate();
  const local = useIsLocalMode();
  const receipts = writable && availability === 'on';
  if (!receipts && availability !== 'off' && !onAddIncome) return null;
  return (
    <section className="hp-home-add" aria-labelledby={id}>
      <h2 id={id} className="sr-only">
        {t('hosted.home.add.title')}
      </h2>
      {receipts && <ReceiptDropZone profileId={profile.id} />}
      {/* MUT-793: Add statement under Add receipt, where the server has statements on */}
      {receipts && statements && canWriteStatements(profile, writable) && (
        <div className="hp-home-add-row">
          <Link to={`/p/${profile.id}/expenses/statements`} className="hp-link-button" data-testid="home-add-statement">
            {t('hosted.statements.add')}
          </Link>
        </div>
      )}
      {availability === 'off' && (
        <>
          <ReceiptsUnavailable />
          {local && (
            <Link to="/sign-in" className="hp-link-button">
              {t('hosted.local.signIn')}
            </Link>
          )}
        </>
      )}
      {onAddIncome && (
        <div className="hp-home-add-row">
          <Button variant="secondary" size="sm" onClick={onAddIncome}>
            {t('hosted.home.add.income')}
          </Button>
        </div>
      )}
    </section>
  );
}

function WaitingLane({ profile, availability, toReview }: { profile: HostedProfile; availability: ReceiptsAvailability; toReview: number }) {
  const { t, language } = useLanguage();
  const id = useId();
  const summary = useOrganizationSummary(profile.id);
  const names = useCustomerDirectory(profile.id);
  const local = useIsLocalMode();
  // MUT-1491: with To review on, one group stands for the receipts, invoice copies and statements that wait.
  const reviewOn = useReviewInbox();
  const reviewCounts = useReviewCounts(profile.id, reviewOn).data;
  const reviewCount = reviewCounts?.total ?? 0;
  const reviewing = !reviewOn && availability === 'on' ? toReview : 0;
  const overdue = summary.data ? overdueClientCount(summary.data) : 0;
  // MUT-660: null where invoicing is off (and on this device), so the group never shows there.
  // MUT-1296: and never asked while the profile issues its invoices in another system.
  const toIssueCount = useDocumentsDueCount(profile.id, useInvoicingWorthAsking(profile) && !issuesElsewhere(profile));
  const toIssue = toIssueCount.data ?? 0;
  // MUT-1296 (Q7): in To issue's place while on, the inbox's invoices to review, where the inbox serves the profile.
  const elsewhereInbox = useInboxWhileElsewhere(profile);
  const invoicesToReview = !reviewOn && elsewhereInbox.availability === 'on' ? (elsewhereInbox.toReview ?? 0) : 0;
  // MUT-783: the client's VAT period; never read on this device (no accountant there), and nothing while the switch is off.
  const vat = useCurrentVatPeriod(profile.id, !local).data ?? null;
  // MUT-604 (MUT-601): the owner's period card and rhythm question, where the server has reminders on for a Business profile.
  const status = usePeriodStatus(profile.id, !local && profile.type === 'BUSINESS' && profile.owned === true).data ?? null;
  const periodCard = periodCardOf(status, todayInZone(profile.timezone), new Date(), language);
  const rhythmAsk = rhythmAskDue(status);
  // The period card is the VAT group grown: one or the other, never both.
  const vatShown = periodCard === null && vat !== null && clientVatVisible(vat, new Date());
  // MUT-309 (S9): bills overdue or due this week, on a firm profile that reads bills; never asked elsewhere.
  const today = todayInZone(profile.timezone);
  const billsDue = useBillsDue(profile.id, today, billsVisible(profile, local)).data ?? [];
  const billsShown = homeBillsDue(billsDue, today, billsDue.length).length > 0;
  // MUT-794: a statement waiting for Confirm, and entries from statements with no receipt; hidden at 0 and where statements are off.
  const statements = useStatementsAvailability(profile.id);
  const needs = useNeedsReceipt(profile.id, statements.availability === 'on');
  const needsCount = needsCountOf(needs.data);
  const needsItems = needs.data?.groups.flatMap((g) => g.items) ?? [];
  const statementsShown = (!reviewOn && statements.toReview.length > 0) || needsCount > 0;
  // MUT-307 (DR3): submitters' expenses waiting for an owner or a bookkeeper; never asked on this device or of others.
  const toApprove = usePendingExpenses(profile.id, mayApproveExpenses(profile) && !local).data?.length ?? 0;
  // MUT-1062: the books check's findings that need the person; a count, hidden at 0 and where the check is off.
  const booksCheckCount = useBooksCheckCount(profile.id, useBooksCheckEnabled(profile)) ?? 0;
  // MUT-312 (U6): the month waiting to be closed, for the people who close it.
  const notClosed = mayApproveExpenses(profile) && !local ? monthNotClosed(profile.closedThroughMonth, today) : null;

  let body;
  if (summary.isError) body = <Unreachable onRetry={() => void summary.refetch()} />;
  else if (summary.isPending || availability === 'checking') body = <Skeleton rows={2} />;
  else if (reviewing === 0 && overdue === 0 && toIssue === 0 && !vatShown && !billsShown && periodCard === null && !rhythmAsk && toApprove === 0 && !notClosed && !statementsShown && booksCheckCount === 0 && invoicesToReview === 0 && reviewCount === 0) body = <CalmLine />;
  else
    body = (
      <>
        {toApprove > 0 && <ToApproveGroup profileId={profile.id} count={toApprove} />}
        {notClosed && <NotClosedGroup profileId={profile.id} month={notClosed} />}
        {reviewCounts && reviewCount > 0 && <ReviewGroup profileId={profile.id} counts={reviewCounts} />}
        {reviewing > 0 && <ToReviewGroup profileId={profile.id} count={reviewing} />}
        {!reviewOn && statements.toReview.length > 0 && <StatementToReviewGroup profileId={profile.id} reads={statements.toReview} />}
        {booksCheckCount > 0 && <BooksCheckGroup profileId={profile.id} count={booksCheckCount} />}
        {needsCount > 0 && <NeedsReceiptGroup profileId={profile.id} page={needs.data} items={needsItems} />}
        {overdue > 0 && summary.data && <OverdueGroup profileId={profile.id} count={overdue} clients={overdueClients(summary.data, OVERDUE_SHOWN)} names={names.data} />}
        {billsShown && <BillsDueGroup profileId={profile.id} bills={billsDue} today={today} />}
        {toIssue > 0 && <ToIssueGroup profileId={profile.id} count={toIssue} names={names.data} />}
        {invoicesToReview > 0 && <InvoicesToReviewGroup profileId={profile.id} count={invoicesToReview} />}
        {vatShown && vat && <VatPeriodGroup profileId={profile.id} period={vat} />}
        {periodCard && status && <PeriodCard profileId={profile.id} view={periodCard} accountant={status.accountant.state} firm={profile.managedInMalafat === true} />}
        {rhythmAsk && <RhythmCard profileId={profile.id} />}
      </>
    );

  return (
    <section className="hp-home-waiting" aria-labelledby={id}>
      <h2 id={id} className="sr-only">
        {t('hosted.home.waiting.title')}
      </h2>
      {body}
    </section>
  );
}

function CalmLine() {
  const { t } = useLanguage();
  return (
    <div className="hp-home-calm">
      <p className="hp-home-calm-title">{t('hosted.home.clear.title')}</p>
    </div>
  );
}
