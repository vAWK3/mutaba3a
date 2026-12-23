import { Button } from '../../../components/ui/Button';
import { formatDay } from '../../../lib/dates';
import { useLanguage } from '../../../lib/i18n/core';
import type { LedgerEntrySummary } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { HostedTable, type Column } from '../../components/HostedTable';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useJournal } from '../../data/ledgerQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { useLedger } from './ledgerContext';
import { kindKey } from './ledgerRules';

/** The journal, newest first. A new entry's row keeps the after-save tint. */
export function Journal({ flashed }: { flashed: string | null }) {
  const { t, language } = useLanguage();
  const { door, period, currency, search, setSearch } = useLedger();
  const journal = useJournal(door, { from: period.from, to: period.to });
  const columns: Column<LedgerEntrySummary>[] = [
    { key: 'number', header: t('hosted.ledgerBooks.number'), cell: (e) => <bdi className="hp-gl-code">{e.number}</bdi> },
    { key: 'date', header: t('hosted.ledgerBooks.date'), cell: (e) => <bdi>{formatDay(e.entryDate, language)}</bdi> },
    { key: 'kind', header: t('hosted.ledgerBooks.kind'), cell: (e) => (e.source ? t(`hosted.ledgerBooks.sources.${e.source.type}`) : t(kindKey(e.kind))) },
    { key: 'memo', header: t('hosted.ledgerBooks.memo'), cell: (e) => <bdi dir="auto">{e.memo}</bdi> },
    { key: 'total', header: t('hosted.ledgerBooks.total'), numeric: true, cell: (e) => <DecimalAmount value={e.total} currency={currency} /> },
  ];
  return (
    <QueryView queries={[journal]} data={journal.data} loading={<Skeleton rows={8} />} isEmpty={(rows) => rows.length === 0} empty={<p className="hp-muted">{t('hosted.ledgerBooks.empty', { period: period.label })}</p>}>
      {(rows) => (
        <>
          <HostedTable
            label={`${t('hosted.ledgerBooks.reports.journal')} · ${period.label}`}
            columns={columns}
            rows={rows}
            rowKey={(e) => e.id}
            onRowClick={(e) => {
              trackLedger('ledger_drilled', { from: 'journal', to: 'entry' });
              setSearch({ gl: e.id, account: undefined }, 'push');
            }}
            rowClassName={(e) => (e.id === flashed ? 'hp-row-flash' : e.id === search.gl ? 'hp-row-open' : undefined)}
          />
          {journal.hasNextPage && (
            <Button variant="secondary" onClick={() => void journal.fetchNextPage()} disabled={journal.isFetchingNextPage}>
              {t(journal.isFetchingNextPage ? 'hosted.clientBooks.table.loading' : 'hosted.clientBooks.table.loadMore')}
            </Button>
          )}
        </>
      )}
    </QueryView>
  );
}
