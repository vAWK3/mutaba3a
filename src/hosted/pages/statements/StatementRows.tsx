import { useEffect, useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { StatementRow } from '../../api/client';
import { HostedTable, type Column } from '../../components/HostedTable';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useStatementRows } from '../../data/bankStatementQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { useProfile } from '../../session/me';

/** Where a row's record is read: the expense in Expenses, the income in Income. */
export function recordTarget(record: NonNullable<StatementRow['record']>) {
  return record.kind === 'expense'
    ? { to: `/p/${record.profileId}/expenses`, search: { view: 'receipts', expense: record.id } }
    : { to: `/p/${record.profileId}/owed`, search: { view: 'received', payment: record.id } };
}

const amountOf = (minor: string, currency: StatementRow['currency']) => minorStringToDecimal(minor.replace(/^-/, ''), currency, minor.startsWith('-'));

/** MUT-2550: every row of a confirmed statement and the record it became. */
export function StatementRows({ readId }: { readId: string }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const rows = useStatementRows(profile.id, readId);
  useEffect(() => {
    void trackPortal('statement_rows_opened', {});
  }, []);

  const columns = useMemo<Column<StatementRow>[]>(
    () => [
      { key: 'date', phone: 'detail', header: t('hosted.statements.dateLabel'), cell: (row) => formatDay(row.date, language) },
      { key: 'description', phone: 'title', header: t('hosted.statements.descriptionLabel'), cell: (row) => <bdi dir="auto">{row.description}</bdi> },
      { key: 'amount', phone: 'amount', header: t('hosted.statements.total'), numeric: true, cell: (row) => <DecimalAmount value={amountOf(row.amountMinor, row.currency)} currency={row.currency} /> },
      {
        key: 'record', phone: 'detail',
        header: t('hosted.statements.entryLabel'),
        cell: (row) => {
          if (row.outcome === 'skip') return <span className="hp-stmt-sub">{t('hosted.statements.choice.skip')}</span>;
          if (!row.record) return '—';
          const target = recordTarget(row.record);
          const word = t(row.record.kind === 'expense' ? 'hosted.statements.choice.expense' : 'hosted.statements.choice.income');
          return (
            <Link to={target.to} search={target.search as never} className="hp-stmt-needs-link">
              {word}
              {row.record.name ? (
                <>
                  {' · '}
                  <bdi dir="auto">{row.record.name}</bdi>
                </>
              ) : null}
              {' · '}
              {formatDay(row.record.date, language)}
            </Link>
          );
        },
      },
    ],
    [t, language],
  );

  return (
    <QueryView queries={[rows]} data={rows.data} loading={<Skeleton rows={3} />} isEmpty={() => false} empty={<></>}>
      {(data) => <HostedTable label={t('hosted.statements.reviewLabel')} columns={columns} rows={data} rowKey={(row) => row.rowKey} />}
    </QueryView>
  );
}
