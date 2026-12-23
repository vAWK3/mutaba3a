import { Link, Navigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useLanguage, useT } from '../../../../lib/i18n/core';
import { useMediaQuery } from '../../../../lib/motion/mediaQuery';
import { Empty, QueryView, Skeleton } from '../../../components/QueryView';
import { SectionTabs } from '../../../components/SectionTabs';
import type { ReviewsSearch } from '../../../data/filters';
import { formatInstant } from '../../../format/dates';
import { KIND_KEY, groupOpen, nextOpenId, openOrder, textIn } from '../../../reviews/reviewRules';
import type { ReviewLocale, ReviewSummary } from '../../../reviews/reviewsApi';
import { trackReviewDesk, useIsReviewer, useReviewList } from '../../../reviews/useReviews';
import { NameStep, ReviewItemPane } from './ReviewItemPane';
import './reviews.css';

const NARROW_QUERY = '(max-width: 759px)';

/**
 * MUT-2270 (epic MUT-2250, layout B, Basel 2026-12-18): Reviews, a place of its own on the desk. The list on the start
 * side (Open, grouped To confirm · To answer · To approve; History), the item in the pane; on a phone the list, then the
 * item. Only a reviewer with the desk on reaches it; anyone else lands where an unknown address does.
 */
export function ReviewsPage({ search, setSearch }: { search: ReviewsSearch; setSearch: (next: ReviewsSearch, push?: boolean) => void }) {
  const isReviewer = useIsReviewer();
  if (!isReviewer) return <Navigate to="/" replace />;
  return <Reviews search={search} setSearch={setSearch} />;
}

function Reviews({ search, setSearch }: { search: ReviewsSearch; setSearch: (next: ReviewsSearch, push?: boolean) => void }) {
  const t = useT();
  const narrow = useMediaQuery(NARROW_QUERY);
  const history = search.tab === 'history';
  const list = useReviewList(history ? 'done' : 'open');
  const counted = useRef(false);

  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    trackReviewDesk('review_list_opened', { via: search.via ?? 'pill' });
    if (search.via) setSearch({ ...search, via: undefined });
  }, [search, setSearch]);

  const items = list.data?.items ?? [];
  const firstOpen = history ? items[0]?.id : openOrder(items)[0]?.id;
  const selected = search.item ?? (narrow ? undefined : firstOpen);
  const showList = !narrow || !search.item;
  const showPane = !narrow || !!search.item;

  return (
    <div className="hp-settings hp-reviews" data-view={narrow && search.item ? 'group' : 'list'} data-testid="reviews">
      {showList && (
        <aside className="hp-settings-list" aria-labelledby="hp-reviews-title">
          <h1 id="hp-reviews-title" className="hp-reviews-title">
            {t('hosted.reviews.title')}
          </h1>
          <SectionTabs
            label={t('hosted.reviews.title')}
            variant="segmented"
            tabs={[
              { to: '/client-books/reviews', label: t('hosted.reviews.tabOpen'), search: {}, exact: true, current: !history, replace: true },
              { to: '/client-books/reviews', label: t('hosted.reviews.tabHistory'), search: { tab: 'history' }, exact: true, current: history, replace: true },
            ]}
          />
          <QueryView
            queries={[list]}
            data={list.data}
            loading={<Skeleton rows={4} />}
            isEmpty={(d) => d.items.length === 0}
            empty={<Empty title={t(history ? 'hosted.reviews.historyEmpty' : 'hosted.reviews.empty')} />}
          >
            {(d) => (history ? <ItemList items={d.items} selected={selected} search={search} /> : <OpenList items={d.items} selected={selected} search={search} />)}
          </QueryView>
        </aside>
      )}
      {showPane && (
        <section className="hp-settings-pane hp-reviews-pane" aria-label={t('hosted.reviews.title')}>
          {narrow && (
            <Link className="hp-link-button hp-settings-back" to="/client-books/reviews" search={history ? { tab: 'history' } : {}}>
              {t('hosted.reviews.back')}
            </Link>
          )}
          {search.name ? (
            <NameStep busy={false} submitLabel={t('common.save')} onSaved={() => setSearch({ ...search, name: undefined }, false)} />
          ) : selected ? (
            <ReviewItemPane
              key={selected}
              id={selected}
              onDecided={(id) => {
                const next = nextOpenId(items, id);
                setSearch({ ...search, item: next ?? undefined }, false);
              }}
              onUndone={(id) => setSearch({ ...search, item: id }, false)}
            />
          ) : (
            list.isSuccess && !history && <Empty title={t('hosted.reviews.allDone')} />
          )}
        </section>
      )}
    </div>
  );
}

const GROUP_LABEL = { confirm: 'hosted.reviews.groupConfirm', answer: 'hosted.reviews.groupAnswer', approve: 'hosted.reviews.groupApprove' } as const;

function OpenList({ items, selected, search }: { items: ReviewSummary[]; selected: string | undefined; search: ReviewsSearch }) {
  const t = useT();
  return (
    <>
      {groupOpen(items).map((g) => (
        <section key={g.group} className="hp-reviews-group" aria-labelledby={`hp-reviews-${g.group}`}>
          <h2 id={`hp-reviews-${g.group}`} className="hp-you-group-label">
            {t(GROUP_LABEL[g.group])} <span className="hp-reviews-count">{g.items.length}</span>
          </h2>
          <ItemList items={g.items} selected={selected} search={search} />
        </section>
      ))}
    </>
  );
}

function ItemList({ items, selected, search }: { items: ReviewSummary[]; selected: string | undefined; search: ReviewsSearch }) {
  const t = useT();
  const { language } = useLanguage();
  const l: ReviewLocale = language === 'ar' || language === 'en' ? language : 'he';
  return (
    <ul className="hp-you-box hp-reviews-list">
      {items.map((i) => (
        <li key={i.id}>
          <Link
            className="hp-you-row press hp-reviews-row"
            to="/client-books/reviews"
            search={{ ...(search.tab ? { tab: search.tab } : {}), item: i.id }}
            aria-current={i.id === selected ? 'page' : undefined}
          >
            <span className="hp-reviews-row-title">{textIn(i.title, l)}</span>
            <span className="hp-review-meta">
              {[t(KIND_KEY[i.contentKind ?? 'question']), i.kind === 'content' && i.versionN ? t('hosted.reviews.version', { n: i.versionN }) : null, formatInstant(i.waitingSince, language)].filter(Boolean).join(' · ')}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
