import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { useWaitingOn } from '../../data/waitingQueries';
import { useReviewCounts, useReviewInbox } from '../../data/reviewQueries';
import './review.css';

/**
 * MUT-1491: Income's one quiet line «To review · n ›» above its views, only while there is something to review.
 * MUT-2150: Expenses has the same line (`direction="OUT"`), counting and opening what its own list holds.
 */
export function ReviewLine({ profileId, direction = 'IN' }: { profileId: string; direction?: 'IN' | 'OUT' }) {
  const { t } = useLanguage();
  const on = useReviewInbox();
  const count = useReviewCounts(profileId, on).data?.byDirection[direction] ?? 0;
  const waiting = useWaitingOn();
  if (!on || count === 0) return null;
  const place = direction === 'OUT' ? 'expenses' : 'income';
  return (
    <Link to={`/p/${profileId}/review`} search={{ view: place }} state={{ reviewPlace: place } as never} className="hp-review-line">
      {waiting ? `${t('hosted.waiting.filter.check')} · ${count}` : t('hosted.review.tabCount', { count })} ›
    </Link>
  );
}
