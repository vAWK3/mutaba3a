import { useId, type ReactNode, type RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { Skeleton, Unreachable } from '../../components/QueryView';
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
import { NeedsReceiptGroup, StatementToReviewGroup } from './StatementGroups';
import { useStatementsAvailability } from '../../data/bankStatementQueries';
import { VatPeriodGroup } from './VatPeriodGroup';
import { PeriodCard } from './PeriodCard';
import { RhythmCard } from './RhythmCard';
import { BillsDueGroup } from './BillsDueGroup';
import { ReviewGroup } from './ReviewGroup';
import { ToApproveGroup } from './ToApproveGroup';
import { BooksCheckGroup } from './BooksCheckGroup';
import { NotClosedGroup } from './NotClosedGroup';
import { useWaiting } from './useWaiting';

/**
 * Home's Receipts & to-dos (MUT-657, "Two lanes"): an Add lane beside a Waiting lane, Add first in reading order and
 * mirrored in Arabic. Nothing here is a total: receipts show status and day, clients show how late, never how much.
 */
export function HomeTodo({ profile, onAddIncome, heading }: { profile: HostedProfile; onAddIncome: (() => void) | undefined; heading?: RefObject<HTMLHeadingElement | null> }) {
  const { availability, toReview } = useReceiptsAvailability(profile.id);
  const statements = useStatementsAvailability(profile.id).availability === 'on';
  return (
    <>
      <HomeNotices heading={heading} />
      <div className="hp-home-lanes">
        <AddLane profile={profile} availability={availability} onAddIncome={onAddIncome} statements={statements} />
        <WaitingLane profile={profile} availability={availability} toReview={toReview ?? 0} />
      </div>
    </>
  );
}

/** What stays above the page whatever it is (MUT-2145): a connection request, Get started and the check-in's offer. */
export function HomeNotices({ heading }: { heading?: RefObject<HTMLHeadingElement | null> | undefined }) {
  return (
    <>
      {/* MUT-2002 (MUT-1425 R2): an accountant's connection request waiting for this person, first */}
      <AccountantRequestCards />
      {/* MUT-676: the setup steps that wait, above the lanes; gone once finished or hidden */}
      <GetStartedCard onHidden={() => heading?.current?.focus()} />
      {/* MUT-1004: the daily check-in's one calm offer, when the server says it is due */}
      <CheckinOfferCard />
    </>
  );
}

/**
 * The Add lane. `lead` (MUT-2145) is the business Home's Issue document card: it comes first and, where it is drawn,
 * Record without document stands in for Add income (so Add income is not drawn). Elsewhere the lane is as it was.
 */
export function AddLane({
  profile,
  availability,
  onAddIncome,
  statements,
  lead,
}: {
  profile: HostedProfile;
  availability: ReceiptsAvailability;
  onAddIncome: (() => void) | undefined;
  statements: boolean;
  lead?: ReactNode;
}) {
  const { t } = useLanguage();
  const id = useId();
  const { writable } = useWriteGate();
  const local = useIsLocalMode();
  const receipts = writable && availability === 'on';
  // The lead stands as its own card above the lane's card; the card itself is left out when it would be empty.
  if (!receipts && availability !== 'off' && (lead || !onAddIncome)) return <>{lead}</>;
  return (
    <>
      {lead}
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
        {onAddIncome && !lead && (
          <div className="hp-home-add-row">
            <Button variant="secondary" size="sm" onClick={onAddIncome}>
              {t('hosted.home.add.income')}
            </Button>
          </div>
        )}
      </section>
    </>
  );
}

function WaitingLane({ profile, availability, toReview }: { profile: HostedProfile; availability: ReceiptsAvailability; toReview: number }) {
  const { t } = useLanguage();
  const id = useId();
  const w = useWaiting(profile, availability, toReview);

  let body;
  if (w.state === 'error') body = <Unreachable onRetry={() => void w.summary.refetch()} />;
  else if (w.state === 'pending') body = <Skeleton rows={2} />;
  else if (w.state === 'calm') body = <CalmLine />;
  else
    body = (
      <>
        {w.toApprove > 0 && <ToApproveGroup profileId={profile.id} count={w.toApprove} />}
        {w.notClosed && <NotClosedGroup profileId={profile.id} month={w.notClosed} />}
        {w.reviewCounts && w.reviewCount > 0 && <ReviewGroup profileId={profile.id} counts={w.reviewCounts} />}
        {w.reviewing > 0 && <ToReviewGroup profileId={profile.id} count={w.reviewing} />}
        {!w.reviewOn && w.statements.toReview.length > 0 && <StatementToReviewGroup profileId={profile.id} reads={w.statements.toReview} />}
        {w.booksCheckCount > 0 && <BooksCheckGroup profileId={profile.id} count={w.booksCheckCount} />}
        {w.needsCount > 0 && <NeedsReceiptGroup profileId={profile.id} page={w.needs.data} items={w.needsItems} />}
        {w.overdue > 0 && w.summary.data && <OverdueGroup profileId={profile.id} count={w.overdue} clients={w.overdueList} names={w.names.data} />}
        {w.billsShown && <BillsDueGroup profileId={profile.id} bills={w.billsDue} today={w.today} />}
        {w.toIssue > 0 && <ToIssueGroup profileId={profile.id} count={w.toIssue} names={w.names.data} />}
        {w.invoicesToReview > 0 && <InvoicesToReviewGroup profileId={profile.id} count={w.invoicesToReview} />}
        {w.vatShown && w.vat && <VatPeriodGroup profileId={profile.id} period={w.vat} />}
        {w.periodCard && w.status && <PeriodCard profileId={profile.id} view={w.periodCard} accountant={w.status.accountant.state} firm={profile.managedInMalafat === true} />}
        {w.rhythmAsk && <RhythmCard profileId={profile.id} />}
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

export function CalmLine() {
  const { t } = useLanguage();
  return (
    <div className="hp-home-calm">
      <p className="hp-home-calm-title">{t('hosted.home.clear.title')}</p>
    </div>
  );
}
