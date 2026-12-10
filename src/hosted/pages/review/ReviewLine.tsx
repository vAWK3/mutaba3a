import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { useReviewCounts, useReviewInbox } from '../../data/reviewQueries';
import './review.css';

/** MUT-1491: Income's one quiet line «To review · n ›» above its views, only while there is something to review. */
export function ReviewLine({ profileId }: { profileId: string }) {
  const { t } = useLanguage();
  const on = useReviewInbox();
  const count = useReviewCounts(profileId, on).data?.byDirection.IN ?? 0;
  if (!on || count === 0) return null;
  return (
    <Link to={`/p/${profileId}/review`} search={{ view: 'income' }} className="hp-review-line">
      {t('hosted.review.tabCount', { count })} ›
    </Link>
  );
}
