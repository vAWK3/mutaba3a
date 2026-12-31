import { useId } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { formatMonthName } from '../../format/dates';

/** MUT-2817: the oldest month of the books with something left, on Home; it opens the month. */
export function BooksMonthGroup({ profileId, month, left }: { profileId: string; month: string; left: number }) {
  const { t, language } = useLanguage();
  const id = useId();
  return (
    <section className="hp-home-group" aria-labelledby={id} data-testid="home-books-month">
      <div className="hp-home-group-head">
        <h2 id={id}>
          <Link to={`/p/${profileId}/books/${month}`}>{t('hosted.books.toFinish', { month: formatMonthName(month, language), count: left })}</Link>
        </h2>
      </div>
    </section>
  );
}
