import { Link } from '@tanstack/react-router';
import { AddIcon, StatementIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { StatementListItem } from '../../api/client';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useStatementList } from '../../data/bankStatementQueries';
import type { BooksMonth } from '../../data/booksMonths';
import { useProfile } from '../../session/me';
import { formatMonthName } from '../../format/dates';
import { useAccountTitle } from '../statements/StatementsArchive';

const WAITING: ReadonlySet<StatementListItem['status']> = new Set(['PENDING', 'DONE', 'REVIEW']);

/** The reads of this month nobody confirmed yet, by the same day the server counts them on. */
const waitingIn = (items: readonly StatementListItem[], month: string) =>
  items.filter((i) => WAITING.has(i.status) && (i.expiresAt === null || Date.parse(i.expiresAt) > Date.now()) && (i.periodTo ?? i.statementDate)?.slice(0, 7) === month);

/** MUT-2817, step 2: the month's statements to confirm, then each card or account that has none. A missing one is shown, not counted. */
export function MonthStatements({ month }: { month: BooksMonth }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const profile = useProfile();
  const title = useAccountTitle();
  const list = useStatementList(profile.id);
  const statements = `/p/${profile.id}/expenses/statements`;
  return (
    <QueryView queries={[list]} data={list.data} loading={<Skeleton rows={2} />}>
      {(data) => (
        <ul className="hp-books-list">
          {waitingIn(data, month.month).map((item) => (
            <li key={item.id}>
              <Link to={`${statements}/${item.id}`} className="hp-books-row press">
                <StatementIcon size={22} aria-hidden="true" />
                <span className="hp-books-row-name">
                  <bdi>{title(item)}</bdi>
                  {item.rows !== null && <span className="hp-books-row-sub">{tp('hosted.review.rowsToReview', item.rows)}</span>}
                </span>
              </Link>
            </li>
          ))}
          {month.missingStatements.map((account) => (
            <li key={account.accountId}>
              <Link to={statements} className="hp-books-row hp-books-missing press">
                <AddIcon size={22} aria-hidden="true" />
                <span className="hp-books-row-name">
                  {t('hosted.books.noStatement', { month: formatMonthName(month.month, language) })}
                  <span className="hp-books-row-sub">
                    {account.label?.trim() || t(account.kind === 'CARD' ? 'hosted.paymentAccounts.card' : 'hosted.paymentAccounts.account')}
                    {account.tail && (
                      <>
                        {' '}
                        <bdi dir="ltr">•••• {account.tail}</bdi>
                      </>
                    )}
                  </span>
                </span>
                <span className="hp-books-add">{t('hosted.statementsPlace.add')}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </QueryView>
  );
}
