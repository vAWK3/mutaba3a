import { useId, type RefObject } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useReceiptsAvailability, type ReceiptsAvailability } from '../../data/receiptQueries';
import { AddLane } from './add/AddLane';
import { AccountantRequestCards } from './AccountantRequestCards';
import { CheckinOfferCard } from './CheckinOfferCard';
import { GetStartedCard } from './GetStartedCard';
import { OverdueGroup } from './OverdueGroup';
import { LateToPayCard } from './LateToPayCard';
import { canRemind } from '../../data/reminderRules';
import { useMe, useWriteGate } from '../../session/me';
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
import { BooksMonthGroup } from './BooksMonthGroup';
import { NotClosedGroup } from './NotClosedGroup';
import { NoTaxIdGroup } from './NoTaxIdGroup';
import { useFilingLate, useWaiting } from './useWaiting';
import { OVERDUE_SHOWN, overdueClients } from '../../data/homeTodo';
import { YourAccountant } from './YourAccountant';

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
      <YourAccountant profile={profile} />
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

function WaitingLane({ profile, availability, toReview }: { profile: HostedProfile; availability: ReceiptsAvailability; toReview: number }) {
  const { t } = useLanguage();
  const id = useId();
  const w = useWaiting(profile, availability, toReview);
  const features = useMe().user.features;
  const { writable } = useWriteGate();

  // MUT-2405: the clients the weekly card names are not listed again under it.
  const lateRest = (listed: ReadonlySet<string>) => {
    if (!w.summary.data) return null;
    const clients = overdueClients(w.summary.data, OVERDUE_SHOWN + listed.size)
      .filter((c) => !listed.has(c.customerId))
      .slice(0, OVERDUE_SHOWN);
    return clients.length === 0 ? null : <OverdueGroup profileId={profile.id} count={w.overdue} clients={clients} names={w.names.data} />;
  };
  // MUT-2405: an overdue tax filing ranks above the client reminders.
  const filingLate = useFilingLate(profile.id, w);
  const filing = (
    <>
      {w.vatShown && w.vat && <VatPeriodGroup profileId={profile.id} period={w.vat} />}
      {w.periodCard && w.status && <PeriodCard profileId={profile.id} view={w.periodCard} accountant={w.status.accountant.state} firm={profile.managedInMalafat === true} />}
    </>
  );

  let body;
  if (w.state === 'error') body = <Unreachable onRetry={() => void w.summary.refetch()} />;
  else if (w.state === 'pending') body = <Skeleton rows={2} />;
  else if (w.state === 'calm') body = <CalmLine />;
  else
    body = (
      <>
        {filingLate && filing}
        {w.toApprove > 0 && <ToApproveGroup profileId={profile.id} count={w.toApprove} />}
        {w.booksMonth && <BooksMonthGroup profileId={profile.id} {...w.booksMonth} />}
        {w.notClosed && <NotClosedGroup profileId={profile.id} month={w.notClosed} />}
        {w.reviewCounts && w.reviewCount > 0 && <ReviewGroup profileId={profile.id} counts={w.reviewCounts} />}
        {w.reviewing > 0 && <ToReviewGroup profileId={profile.id} count={w.reviewing} />}
        {!w.reviewOn && w.statements.toReview.length > 0 && <StatementToReviewGroup profileId={profile.id} reads={w.statements.toReview} />}
        {w.booksCheckCount > 0 && <BooksCheckGroup profileId={profile.id} count={w.booksCheckCount} />}
        {w.needsCount > 0 && <NeedsReceiptGroup profileId={profile.id} page={w.needs.data} items={w.needsItems} />}
        {w.overdue > 0 &&
          w.summary.data &&
          (canRemind(profile, writable, features) ? (
            <LateToPayCard profile={profile} summary={w.summary.data} customers={w.names.data} rest={lateRest} />
          ) : (
            lateRest(new Set())
          ))}
        {w.billsShown && <BillsDueGroup profileId={profile.id} bills={w.billsDue} today={w.today} />}
        {w.toIssue > 0 && <ToIssueGroup profileId={profile.id} count={w.toIssue} names={w.names.data} />}
        {w.invoicesToReview > 0 && <InvoicesToReviewGroup profileId={profile.id} count={w.invoicesToReview} />}
        {w.noTaxIdCount > 0 && w.noTaxIdFirst && <NoTaxIdGroup profileId={profile.id} count={w.noTaxIdCount} firstClientId={w.noTaxIdFirst} />}
        {!filingLate && filing}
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
