import { useEffect, useRef, useState } from 'react';
import { Navigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { ReviewItem } from '../../api/client';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { REVIEW_VIEWS, groupReview, isConfirmable, type ReviewView } from '../../data/reviewRows';
import { useConfirmItems, useFileEntry, useReview, useReviewCounts, useReviewInbox, useRouteItem, useSetDocumentKind } from '../../data/reviewQueries';
import { useOnline } from '../../data/useOnline';
import { useProfile, useWriteGate } from '../../session/me';
import { PageHeader } from '../views/shared';
import { ReviewRow } from './ReviewRow';
import './review.css';

export interface ReviewPageProps {
  search?: { view?: ReviewView };
  setSearch?: (next: { view?: ReviewView }) => void;
}

const lower = (s: string) => s.toLowerCase();
const eventKind = (item: ReviewItem) => lower(item.kind);
const eventSource = (item: ReviewItem) => lower(item.source);

/**
 * MUT-1491 (epic MUT-1402, Basel's pick A of MUT-1444): To review, one list for everything that arrives untyped, money in and
 * out. Rows confirm in place when clean; the direction question comes first; a typed entry files here; the rest open the
 * review that already exists for their kind. Only while the server names `review_inbox`.
 */
export function ReviewPage({ search = {}, setSearch = () => undefined }: ReviewPageProps) {
  const profile = useProfile();
  const on = useReviewInbox();
  if (!on) return <Navigate to={`/p/${profile.id}`} replace />;
  return <ReviewBody view={search.view ?? 'all'} setView={(view) => setSearch(view === 'all' ? {} : { view })} />;
}

function ReviewBody({ view, setView }: { view: ReviewView; setView: (view: ReviewView) => void }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const online = useOnline();
  const { writable } = useWriteGate();
  const list = useReview(profile.id, view);
  const counts = useReviewCounts(profile.id, true);
  const confirm = useConfirmItems(profile.id);
  const route = useRouteItem(profile.id);
  const file = useFileEntry(profile.id);
  const setKind = useSetDocumentKind(profile.id);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const busy = !writable || !online || confirm.isPending || route.isPending || file.isPending || setKind.isPending;

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !counts.data) return;
    opened.current = true;
    void trackPortal('review_opened', { place: 'list', count: counts.data.total, unknown_count: counts.data.unknownDirection });
  }, [counts.data]);

  const items = list.data ?? [];
  const chosen = items.filter((i) => selected.has(i.id) && isConfirmable(i));

  const settle = (results: Array<{ status: string }>) => {
    const ok = results.filter((r) => r.status === 'confirmed').length;
    const refused = results.length - ok;
    // One toast: the portal shows one at a time.
    const parts = [ok > 0 ? tp('hosted.review.confirmed', ok) : null, refused > 0 ? tp('hosted.review.refused', refused) : null].filter(Boolean).join(' · ');
    if (parts) showToast(parts, refused > 0 ? undefined : { tone: 'info' });
  };
  const confirmItems = (rows: ReviewItem[]) =>
    confirm.mutate(rows, {
      onSuccess: (done) => {
        settle(done.results);
        for (const row of rows) {
          const result = done.results.find((r) => r.id === row.id);
          if (result?.status === 'confirmed') void trackPortal('review_item_confirmed', { source: eventSource(row), kind: eventKind(row), direction: lower(row.direction === 'UNKNOWN' ? 'out' : row.direction), changed_kind: false, changed_direction: false, bulk: rows.length > 1 });
        }
        setSelected(new Set());
      },
      onError: () => showToast(t('hosted.review.failed')),
    });
  const routeItem = (item: ReviewItem, direction: 'IN' | 'OUT') =>
    route.mutate(
      { item, direction },
      {
        onSuccess: (made) => void trackPortal('review_item_rerouted', { from_kind: eventKind(item), to_kind: lower(made.kind), changed_profile: false }),
        onError: () => showToast(t('hosted.review.failed')),
      },
    );
  const fileItem = (item: ReviewItem) =>
    file.mutate(item, {
      onSuccess: () => void trackPortal('review_item_confirmed', { source: eventSource(item), kind: eventKind(item), direction: lower(item.direction === 'IN' ? 'in' : 'out'), changed_kind: false, changed_direction: false, bulk: false }),
      onError: () => showToast(t('hosted.review.failed')),
    });
  const changeKind = (item: ReviewItem, documentKind: NonNullable<ReviewItem['documentKind']>) =>
    setKind.mutate(
      { item, documentKind },
      { onSuccess: () => void trackPortal('receipt_kind_corrected', { from: lower(item.documentKind ?? 'other'), to: lower(documentKind) }), onError: () => showToast(t('hosted.review.failed')) },
    );
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const chips = REVIEW_VIEWS.map((value) => ({
    value,
    label: t(`hosted.review.views.${value}`),
    count: counts.data ? (value === 'all' ? counts.data.total : value === 'income' ? counts.data.byDirection.IN : counts.data.byDirection.OUT) : undefined,
  }));

  return (
    <>
      <PageHeader title={t('hosted.review.title')} />
      <SegmentedTabs<ReviewView> label={t('hosted.review.views.label')} options={chips} value={view} onChange={setView} />
      {chosen.length > 0 && (
        <div className="hp-review-bulk">
          <Button onClick={() => confirmItems(chosen)} disabled={busy}>
            {tp('hosted.review.confirmN', chosen.length)}
          </Button>
        </div>
      )}
      <QueryView
        queries={[list]}
        data={list.data}
        isEmpty={(rows) => rows.length === 0}
        loading={<Skeleton rows={4} />}
        empty={<Empty title={t('hosted.review.empty')} />}
      >
        {(rows) => {
          const { question, rest } = groupReview(rows);
          const row = (item: ReviewItem) => (
            <ReviewRow
              key={item.id}
              profileId={profile.id}
              item={item}
              selected={selected.has(item.id)}
              busy={busy}
              onSelect={(on) => toggle(item.id, on)}
              onConfirm={() => confirmItems([item])}
              onRoute={(direction) => routeItem(item, direction)}
              onFile={() => fileItem(item)}
              onKind={(next) => changeKind(item, next)}
              onOpened={() => void trackPortal('review_item_opened', { source: eventSource(item), kind: eventKind(item) })}
            />
          );
          return (
            <>
              {question.length > 0 && (
                <section className="hp-review-group" aria-label={t('hosted.review.question')}>
                  <h2 className="hp-review-group-title">
                    {t('hosted.review.question')} · {question.length}
                  </h2>
                  <ul className="hp-review-list">{question.map(row)}</ul>
                </section>
              )}
              {rest.length > 0 && <ul className="hp-review-list">{rest.map(row)}</ul>}
              {list.hasNextPage && (
                <Button variant="secondary" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                  {t('hosted.review.loadMore')}
                </Button>
              )}
            </>
          );
        }}
      </QueryView>
    </>
  );
}
