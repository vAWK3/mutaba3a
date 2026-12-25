import { useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, Matter } from '../../api/client';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useMatters } from '../../data/projectQueries';
import { DecimalAmount } from '../../format/DecimalAmount';

/** MUT-2612 (ADR-792): the customer's own matters; a row opens it on the Matters page. */
export function ClientOfficeMatters({ profileId, customerId }: { profileId: string; customerId: string }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const list = useMatters(profileId);
  const columns = useMemo<Column<Matter>[]>(() => {
    const money = (m: Matter, of: (r: Matter['byCurrency'][number]) => string | null) =>
      m.byCurrency.length === 0 ? '—' : m.byCurrency.map((r) => <div key={r.currency}>{of(r) === null ? '—' : <DecimalAmount value={of(r)!} currency={r.currency as Currency} />}</div>);
    return [
      { key: 'matter', phone: 'title', header: t('hosted.mattersPage.columns.matter'), cell: (m) => <span dir="auto">{m.name}</span> },
      { key: 'toCollect', phone: 'amount', header: t('hosted.mattersPage.columns.toCollect'), numeric: true, cell: (m) => money(m, (r) => r.toCollect) },
      { key: 'collected', header: t('hosted.mattersPage.columns.collected'), numeric: true, cell: (m) => money(m, (r) => r.collected) },
    ];
  }, [t]);
  const rows = list.data?.items.filter((m) => m.customerId === customerId);
  return (
    <div data-testid="client-office-matters">
      <QueryView queries={[list]} data={rows} loading={<Skeleton rows={3} />} isEmpty={(r) => r.length === 0} empty={<Empty title={t('hosted.mattersPage.empty')} />}>
        {(items) => <HostedTable label={t('hosted.mattersPage.title')} columns={columns} rows={items} rowKey={(m) => m.id} linkColumn="matter" onRowClick={(m) => void navigate({ to: `/p/${profileId}/matters`, search: { matter: m.id } } as never)} />}
      </QueryView>
    </div>
  );
}
