import { useId, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../../lib/i18n/core';
import { useTp } from '../../../../lib/i18n/plural';
import type { HomeCard, HostedProfile } from '../../../api/client';
import { CollectionsNeeds } from '../../../components/collections/CollectionsNeeds';
import { collectionsFor, dueCardOf, readyFilesOf } from '../../../data/collectionRules';
import { usePortalNav } from '../../../session/features';
import { useMe } from '../../../session/me';
import { Skeleton, Unreachable } from '../../../components/QueryView';
import { useNeedsCountLabels } from '../../../data/needsReceiptCounts';
import { formatMonthName } from '../../../format/dates';
import { formatMonth } from '../../../format/ledger';
import { CalmLine } from '../HomeTodo';
import { PeriodCard } from '../PeriodCard';
import { ReviewGroup } from '../ReviewGroup';
import { RhythmCard } from '../RhythmCard';
import { VatPeriodGroup } from '../VatPeriodGroup';
import { useWaitingDoor, type LinkTarget } from '../../waiting/useWaitingDoor';
import { otherLines, useFilingLate, type Waiting } from '../useWaiting';

/**
 * MUT-2145 (epic MUT-2131, `ux.md` 4.4): Home's Needs you, in two boxes. The first holds the review groups by what each
 * is (MUT-2135, `bare`, h3 each); the second one line for every other kind that waits, each opening where its group's
 * Show all did. Nothing here changes which groups show or when (`useWaiting`, shared with today's Waiting lane), and no
 * amount is drawn. Empty groups are not drawn; with nothing at all, one calm line.
 */
export function NeedsYou({ profile, w, home }: { profile: HostedProfile; w: Waiting; home?: { cards: readonly HomeCard[]; overflow: Readonly<Record<string, number>> } | undefined }) {
  const { t } = useLanguage();
  const id = useId();
  const reviewShown = !!w.reviewCounts && w.reviewCount > 0;
  const lines = otherLines(w);
  const { user } = useMe();
  const collections = collectionsFor(profile, user.features);
  const chasing = collections && (!!dueCardOf(home?.cards) || !!readyFilesOf(home?.cards, undefined));
  const filingLate = useFilingLate(profile.id, w);
  return (
    <section className="hp-home-needs" aria-labelledby={id}>
      <h2 id={id} className="hp-home-section-title">
        {t('hosted.home.needs.title')}
      </h2>
      {w.state === 'error' && <Unreachable onRetry={() => void w.summary.refetch()} />}
      {w.state === 'pending' && <Skeleton rows={2} />}
      {/* MUT-2405: an overdue tax filing ranks above the client reminders */}
      {w.state === 'groups' && filingLate && (
        <div className="hp-home-box">
          <Filing profile={profile} w={w} />
        </div>
      )}
      {collections && <CollectionsNeeds profile={profile} cards={home?.cards} overflow={home?.overflow} />}
      {w.state === 'calm' && !chasing && <CalmLine />}
      {w.state === 'groups' && (
        <>
          {reviewShown && w.reviewCounts && (
            <div className="hp-home-box" data-testid="needs-review-box">
              <ReviewGroup profileId={profile.id} counts={w.reviewCounts} headingLevel={3} bare />
            </div>
          )}
          {lines > (filingLate ? 1 : 0) && <OtherLines profile={profile} w={w} filing={!filingLate} />}
        </>
      )}
    </section>
  );
}

function Filing({ profile, w }: { profile: HostedProfile; w: Waiting }) {
  return (
    <>
      {w.vatShown && w.vat && <VatPeriodGroup profileId={profile.id} period={w.vat} />}
      {w.periodCard && w.status && <PeriodCard profileId={profile.id} view={w.periodCard} accountant={w.status.accountant.state} firm={profile.managedInMalafat === true} />}
    </>
  );
}

function OtherLines({ profile, w, filing }: { profile: HostedProfile; w: Waiting; filing: boolean }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const id = profile.id;
  // MUT-2539: with the new Income, Customers overdue opens on what is late
  const nav = usePortalNav();
  const needsLabels = useNeedsCountLabels(w.needs.data);
  const rows = w.statements.toReview.reduce((n, r) => n + (r.rows ?? 0), 0);
  const onlyStatement = w.statements.toReview.length === 1 ? w.statements.toReview[0] : null;
  return (
    <div className="hp-home-box">
      {w.toApprove > 0 && <NeedsLine to={`/p/${id}/expenses/approve`} title={t('hosted.approval.home.title')} count={w.toApprove} label={tp('hosted.approval.home.count', w.toApprove)} />}
      {w.booksMonth && (
        <NeedsLine to={`/p/${id}/books/${w.booksMonth.month}`} title={t('hosted.books.toFinish', { month: formatMonthName(w.booksMonth.month, language), count: w.booksMonth.left })} />
      )}
      {w.notClosed && (
        <NeedsLine
          to={`/p/${id}/firm/close`}
          title={t('hosted.close.home', {
            month: formatMonth(w.notClosed, language),
          })}
        />
      )}
      {w.reviewing > 0 && <NeedsLine to={`/p/${id}/expenses/receipts`} title={t('hosted.home.toReview.title')} count={w.reviewing} label={tp('hosted.home.toReview.count', w.reviewing)} />}
      {!w.reviewOn && w.statements.toReview.length > 0 && (
        <NeedsLine
          to={onlyStatement ? `/p/${id}/expenses/statements/${onlyStatement.id}` : `/p/${id}/expenses/statements`}
          title={tp('hosted.statements.homeToReview', rows)}
          count={w.statements.toReview.length}
        />
      )}
      {w.booksCheckCount > 0 && <NeedsLine to={`/p/${id}/check`} title={t('hosted.booksCheck.title')} count={w.booksCheckCount} label={t('hosted.booksCheck.toFix', { n: w.booksCheckCount })} />}
      {w.needsCount > 0 && <NeedsLine to={`/p/${id}/expenses/needs-receipt`} title={t('hosted.statements.needs.title')} count={needsLabels.text} label={needsLabels.label} />}
      {w.overdue > 0 && <NeedsLine to={`/p/${id}/owed`} {...(nav ? { search: { view: 'owed', late: true as const } } : {})} title={t('hosted.home.overdue.title')} count={w.overdue} label={tp('hosted.home.overdue.count', w.overdue)} />}
      {w.billsShown && <NeedsLine to={`/p/${id}/expenses/bills`} title={t('hosted.bills.home.title')} count={w.billsDueCount} label={tp('hosted.bills.home.count', w.billsDueCount)} />}
      {w.toIssue > 0 && <NeedsLine to={`/p/${id}/documents/to-issue`} title={t('hosted.documentsDue.title')} count={w.toIssue} label={tp('hosted.documentsDue.count', w.toIssue)} />}
      {w.invoicesToReview > 0 && (
        <NeedsLine to={`/p/${id}/owed/invoices`} title={t('hosted.invoices.home.title')} count={w.invoicesToReview} label={tp('hosted.invoices.home.count', w.invoicesToReview)} />
      )}
      {w.noTaxIdCount > 0 && w.noTaxIdFirst && (
        <NeedsLine to={`/p/${id}/clients/${w.noTaxIdFirst}`} search={{ tab: 'details' }} title={t('hosted.home.noTaxId.title')} count={w.noTaxIdCount} label={tp('hosted.home.noTaxId.count', w.noTaxIdCount)} />
      )}
      {filing && <Filing profile={profile} w={w} />}
      {w.rhythmAsk && <RhythmCard profileId={id} />}
    </div>
  );
}

/** One kind that waits: its name, how many and where it opens. The count is a number to the eye and a sentence to a screen reader. */
function NeedsLine({ to, search, title, count, label }: { to: string; search?: LinkTarget['search']; title: string; count?: number | string; label?: string }): ReactNode {
  const door = useWaitingDoor()({ to, search });
  return (
    <Link to={door.to} {...(door.search ? { search: door.search } : {})} className="hp-home-line">
      <span className="hp-home-line-title">
        <bdi>{title}</bdi>
      </span>
      {count !== undefined && (
        <>
          <span className="hp-home-count" aria-hidden="true">
            {count}
          </span>
          <span className="sr-only">{label ?? String(count)}</span>
        </>
      )}
    </Link>
  );
}
