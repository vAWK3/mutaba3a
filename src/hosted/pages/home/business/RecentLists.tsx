import { useId, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import { trackPortal } from '../../../analytics/portalAnalytics';
import { mergeRecentDocuments, RECENT_SHOWN, type RecentDocument } from '../../../data/homeRecent';
import { formatDay } from '../../../format/dates';
import type { HomeRead } from './useHomeViewed';

/**
 * MUT-2145 (epic MUT-2131, `ux.md` 4.5): the newest documents and customers, from the Home read (MUT-2163). Each section
 * reads its own `status`: nothing in it is not drawn, a failed one is one row with Try again, and the others stay. No amount.
 */
export function RecentLists({ profileId, home }: { profileId: string; home: HomeRead }) {
  return (
    <div className="hp-home-recents">
      <RecentDocuments profileId={profileId} home={home} />
      <RecentCustomers profileId={profileId} home={home} />
    </div>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="hp-home-failed" role="status">
      <span>{t('hosted.home.failed')}</span>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t('hosted.home.retry')}
      </Button>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="hp-home-recent" aria-labelledby={id}>
      <h2 id={id} className="hp-home-section-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function RecentDocuments({ profileId, home }: { profileId: string; home: HomeRead }) {
  const { t } = useLanguage();
  if (home.isPending) return null;
  const failed = home.isError || !home.data || home.data.documents.status === 'error' || home.data.received.status === 'error';
  // A section that failed still shows what the other half read: the rows below are only those that came.
  const rows = home.data
    ? mergeRecentDocuments(home.data.documents.status === 'ok' ? home.data.documents.items : [], home.data.received.status === 'ok' ? home.data.received.items : [], RECENT_SHOWN)
    : [];
  if (!failed && rows.length === 0) return null;
  return (
    <Section title={t('hosted.home.recent.documents')}>
      {rows.length > 0 && (
        <ul className="hp-home-recent-list">
          {rows.map((row) => (
            <DocumentRow key={`${row.direction}:${row.id}`} profileId={profileId} row={row} />
          ))}
        </ul>
      )}
      {failed && <Failed onRetry={() => void home.refetch()} />}
    </Section>
  );
}

const PROBLEM_KEY = {
  not_sent: 'hosted.issue.list.chip.notSent',
  failed: 'hosted.issue.list.chip.notSent',
  cancelled: 'hosted.issue.list.chip.cancelled',
} as const;

function DocumentRow({ profileId, row }: { profileId: string; row: RecentDocument }) {
  const { t, language } = useLanguage();
  const day = formatDay(row.on, language);
  const opened = (problem: boolean) => () =>
    void trackPortal('home_document_opened', {
      direction: row.direction,
      problem,
    });
  if (row.direction === 'issued') {
    const { item } = row;
    const problemKey = item.problem && item.problem !== 'awaiting_allocation' ? PROBLEM_KEY[item.problem] : null;
    return (
      <li>
        <Link to={`/p/${profileId}/documents/issued/${item.id}`} className="hp-home-recent-row" onClick={opened(problemKey !== null)}>
          <span className="hp-home-recent-name">
            <bdi>{item.customerName ?? t('hosted.review.unnamed')}</bdi>
          </span>
          <span className="hp-home-recent-sub">
            {t(`hosted.issue.types.${item.kind}`)} <bdi dir="ltr">{item.number}</bdi>
            {' · '}
            {problemKey ? `${t(problemKey)} · ${day}` : day}
          </span>
        </Link>
      </li>
    );
  }
  const { item } = row;
  return (
    <li>
      <Link to={`/p/${profileId}/expenses/receipts/${item.id}`} className="hp-home-recent-row" onClick={opened(false)}>
        <span className="hp-home-recent-name">
          <bdi>{item.party ?? t('hosted.review.unnamed')}</bdi>
        </span>
        <span className="hp-home-recent-sub">{[t('hosted.home.recent.fromSupplier'), item.kind ? t(`hosted.review.kind.${item.kind}`) : null, day].filter(Boolean).join(' · ')}</span>
      </Link>
    </li>
  );
}

function RecentCustomers({ profileId, home }: { profileId: string; home: HomeRead }) {
  const { t, language } = useLanguage();
  if (home.isPending) return null;
  const failed = home.isError || !home.data || home.data.customers.status === 'error';
  const items = home.data && home.data.customers.status === 'ok' ? home.data.customers.items : [];
  if (!failed && items.length === 0) return null;
  return (
    <Section title={t('hosted.home.recent.customers')}>
      {failed ? (
        <Failed onRetry={() => void home.refetch()} />
      ) : (
        <ul className="hp-home-recent-list">
          {items.map((customer) => (
            <li key={customer.id}>
              <Link to={`/p/${profileId}/clients/${customer.id}`} className="hp-home-recent-row" onClick={() => void trackPortal('home_customer_opened', {})}>
                <span className="hp-home-recent-name">
                  <bdi>{customer.name}</bdi>
                </span>
                <span className="hp-home-recent-sub">{formatDay(customer.lastActivityOn, language)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
