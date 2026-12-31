import { Link, Navigate } from '@tanstack/react-router';
import { BooksCheckIcon, ChevronIcon, LockIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { Skeleton } from '../../components/QueryView';
import { useBooksState } from '../../data/booksMonths';
import { formatMonth } from '../../format/ledger';
import { useProfile } from '../../session/me';
import { PageHeader } from '../views/shared';
import { BooksStateChip } from './BooksStateChip';
import './books.css';

/** `/p/:id/books` (MUT-2817): the months, the oldest open one first. */
export function BooksPage() {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const state = useBooksState(profile);
  if (state.status === 'off') return <Navigate to={`/p/${profile.id}`} replace />;
  return (
    <>
      <PageHeader title={t('hosted.booksCheck.g.books')} />
      {state.status === 'pending' ? (
        <Skeleton rows={4} />
      ) : (
        <ul className="hp-books-list" aria-label={t('hosted.booksCheck.g.books')}>
          {state.books.months.map((month) => {
            const Icon = month.closed ? LockIcon : BooksCheckIcon;
            return (
              <li key={month.month}>
                <Link to={`/p/${profile.id}/books/${month.month}`} className="hp-books-row press">
                  <Icon size={22} aria-hidden="true" />
                  <span className="hp-books-row-name">{formatMonth(month.month, language)}</span>
                  <BooksStateChip month={month} />
                  <ChevronIcon size={16} className="hp-books-chevron" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
