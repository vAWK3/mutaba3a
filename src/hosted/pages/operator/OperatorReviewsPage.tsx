import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { RowGroup } from '../../components/YouRows';
import { formatInstant } from '../../format/dates';
import { REVIEW_FILTERS, STATUS_LABEL, textIn, type ReviewFilter } from '../../reviews/reviewRules';
import type { ReviewLocale, ReviewStatus } from '../../reviews/reviewsApi';
import { useOperatorReviewList, useReviewerRoster, useSetReviewer } from '../../reviews/useOperatorReviews';
import { StepUpFailureBanner } from '../../operator/OperatorStepUp';
import { useReviewWrite } from '../../reviews/useReviewWrite';
import { OperatorNewReviewDrawer, OperatorReviewDrawer } from './OperatorReviewDrawers';
import '../client-books/reviews/reviews.css';

export interface OperatorReviewsSearch {
  status?: ReviewStatus;
  item?: string;
  newReview?: true;
}

/**
 * MUT-2271 (epic MUT-2250, ux.md O1–O4): Operator › Reviews. The items by status with reviewer and age; an item opens in
 * a drawer (`?item=`) with its versions, decisions (reviewer or meeting) and notes, and New version, Record meeting answer
 * and Close; New review (`?newReview=1`) files one. The reviewers below: grant or remove the role, the name and title
 * each consented to show, and since when. No step-up, as the support desk's writes.
 */
export function OperatorReviewsPage({ search, setSearch }: { search: OperatorReviewsSearch; setSearch: (next: OperatorReviewsSearch) => void }) {
  const t = useT();
  const { language } = useLanguage();
  const l: ReviewLocale = language === 'ar' || language === 'en' ? language : 'he';
  const filter: ReviewFilter = search.status ?? 'all';
  const list = useOperatorReviewList(search.status);
  const roster = useReviewerRoster();
  const nameOf = (userId: string | null) => roster.data?.reviewers.find((r) => r.userId === userId)?.name ?? '';
  return (
    <div className="hp-operator-reviews">
      <div className="hp-operator-filters hp-operator-support-bar">
        <SegmentedControl
          className="hp-operator-filter"
          layout="chips"
          ariaLabel={t('hosted.operator.reviews.tab')}
          value={filter}
          onChange={(value) => setSearch({ ...search, status: value === 'all' ? undefined : value })}
          options={REVIEW_FILTERS.map((value) => ({ value, label: t(STATUS_LABEL[value]) }))}
        />
        <Button type="button" variant="primary" size="sm" onClick={() => setSearch({ ...search, newReview: true })}>
          {t('hosted.operator.reviews.new')}
        </Button>
      </div>
      <QueryView queries={[list]} data={list.data?.items} isEmpty={(items) => items.length === 0} loading={<Skeleton rows={4} />} empty={<Empty title={t('hosted.operator.reviews.empty')} />}>
        {(items) => (
          <ul className="hp-passkey-list hp-operator-list" aria-label={t('hosted.operator.reviews.tab')}>
            {items.map((row) => (
              <li key={row.id} className="hp-passkey-row" aria-current={row.id === search.item || undefined} data-status={row.status}>
                <span className="hp-passkey-text">
                  <Link className="hp-operator-account-link press" to="/operator/reviews" search={{ ...search, item: row.id }}>
                    <span className="hp-passkey-name">{textIn(row.title, l)}</span>
                  </Link>
                  <span className="hp-option-sub">
                    {[t(STATUS_LABEL[row.status]), row.ticketKey, nameOf(row.reviewerUserId), formatInstant(row.waitingSince, language)].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
      <Reviewers />
      {search.item && <OperatorReviewDrawer key={search.item} id={search.item} onClose={() => setSearch({ ...search, item: undefined })} />}
      {search.newReview && <OperatorNewReviewDrawer onClose={(id) => setSearch({ ...search, newReview: undefined, item: id ?? undefined })} />}
    </div>
  );
}

function Reviewers() {
  const t = useT();
  const { language } = useLanguage();
  const l: ReviewLocale = language === 'ar' || language === 'en' ? language : 'he';
  const roster = useReviewerRoster();
  const set = useSetReviewer();
  const { run, write } = useReviewWrite();
  const [userId, setUserId] = useState('');
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId.trim());
  return (
    <RowGroup label={t('hosted.operator.reviews.reviewers')}>
      <QueryView queries={[roster]} data={roster.data?.reviewers} loading={<Skeleton rows={1} />}>
        {(reviewers) => (
          <ul className="hp-passkey-list hp-operator-list">
            {reviewers.map((r) => {
              const shown = r.profile ? [textIn(r.profile.names, l), textIn(r.profile.titles, l)].filter(Boolean).join(t('hosted.reviews.nameTitleSep')) : '';
              return (
                <li key={r.userId} className="hp-passkey-row">
                  <span className="hp-passkey-text">
                    <span className="hp-passkey-name">{r.name ?? r.email ?? r.userId}</span>
                    <span className="hp-option-sub">
                      {[
                        shown || t('hosted.operator.reviews.noName'),
                        r.profile?.consentedAt ? t('hosted.operator.reviews.consentedOn', { date: formatInstant(r.profile.consentedAt, language) }) : null,
                        t('hosted.operator.reviews.openCount', { count: r.open }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <Button variant="ghost" size="sm" isLoading={(set.isPending || run.busy) && set.variables?.userId === r.userId} onClick={() => void write(() => set.mutateAsync({ userId: r.userId, on: false }))}>
                    {run.label === 'confirm' ? t('hosted.operator.stepUp.confirmWithPasskey') : t('hosted.operator.reviews.remove')}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </QueryView>
      <form
        className="hp-operator-reviewer-add"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          if ((await write(() => set.mutateAsync({ userId: userId.trim(), on: true }))) !== null) setUserId('');
        }}
      >
        <Input id="hp-operator-reviewer-id" label={t('hosted.operator.reviews.userId')} value={userId} onChange={(e) => setUserId(e.target.value)} dir="ltr" autoComplete="off" />
        <Button type="submit" variant="secondary" size="sm" disabled={!valid} isLoading={(set.isPending || run.busy) && set.variables?.on !== false}>
          {run.label === 'confirm' ? t('hosted.operator.stepUp.confirmWithPasskey') : t('hosted.operator.reviews.grant')}
        </Button>
      </form>
      {run.failure && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
    </RowGroup>
  );
}
