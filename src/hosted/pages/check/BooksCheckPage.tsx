import { Link, Navigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useBooksCheckAccess, useBooksCheckEnabled } from '../../data/booksCheckQueries';
import { isClientGone, useClientBooks } from '../../data/clientBooksQueries';
import { useProfile, useWriteGate } from '../../session/me';
import { isEnded } from '../client-books/clientBooksRules';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { PageHeader } from '../views/shared';
import { BooksCheck } from './BooksCheck';
import { useShownName } from '../../data/businessName';

/**
 * `/p/:id/check` (MUT-1062): Spent › Books check, a tab after Receipts. The switch off or a firm's submitter send the
 * person to Receipts: nothing here is theirs.
 */
export function BooksCheckPage() {
  const profile = useProfile();
  const { t } = useLanguage();
  const enabled = useBooksCheckEnabled(profile);
  const { writable } = useWriteGate();
  const receipts = `/p/${profile.id}/expenses/receipts`;
  if (!enabled) return <Navigate to={receipts} replace />;
  return (
    <>
      <PageHeader help="expenses" title={t('hosted.destinations.expenses')} />
      <ExpensesNav active={null} />
      <BooksCheck profileId={profile.id} readOnly={!writable} leaveTo={receipts} />
    </>
  );
}

/**
 * `/client-books/:profileId/check` (MUT-1062): the same page for an accountant, under the Client books breadcrumb. It is
 * the client's own report and the book is read-only here: no fix, no Fix all, no See plans (the client pays).
 */
export function ClientBooksCheckPage({ profileId }: { profileId: string }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const books = useClientBooks();
  const access = useBooksCheckAccess();
  const client = books.data?.items.find((item) => item.profileId === profileId) ?? null;
  if (access === null) return <Navigate to={`/client-books/${profileId}`} replace />;
  if (books.isPending) return <Skeleton rows={4} />;
  if (books.isError && !isClientGone(books.error)) return <Unreachable onRetry={() => void books.refetch()} />;
  if (!client || isEnded(client)) return <Navigate to="/client-books" replace />;
  return (
    <div className="hp-desk hp-client-book">
      <header className="hp-page-header hp-client-book-head">
        <nav className="hp-bc-crumbs" aria-label={t('hosted.clientBooks.title')}>
          <Link to="/client-books" className="hp-back">
            {t('hosted.clientBooks.title')}
          </Link>
          <span aria-hidden="true"> › </span>
          <Link to={`/client-books/${profileId}`} className="hp-back">
            <bdi dir="auto">{bizName(client)}</bdi>
          </Link>
        </nav>
      </header>
      <BooksCheck profileId={profileId} readOnly accountant leaveTo={`/client-books/${profileId}`} />
    </div>
  );
}
