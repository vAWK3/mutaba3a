import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import { HostedTable, type Column } from '../../components/HostedTable';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useClientBilling } from '../../data/clientFeesQueries';
import { formatDay } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';
import { FeeDrawer } from './FeeDrawer';
import { billingRows, type BillingRow } from './feesRules';

/**
 * MUT-1730 (design §17.6, ux F3 wireframe A): the desk's Fees tab. One row per client: No., Client, the customer in
 * the office's books, Fee (amount · cadence), Next, Owed to the office. Per-row amounts carry their currency and are
 * never summed (no totals strip). «غير مربوط» in rose is the only link status shown, a problem state.
 */
interface Props {
  officeProfileId: string;
  officeCurrency: Currency;
  today: string;
  openId: string | undefined;
  onOpen: (profileId: string | undefined) => void;
  numbers: ReadonlyMap<string, number | null>;
}

export function FeesTab({ officeProfileId, officeCurrency, today, openId, onOpen, numbers }: Props) {
  const { t, language } = useLanguage();
  const { query } = useClientBilling(true);
  const [flashed, setFlashed] = useState<string | null>(null);
  const rows = query.data ? billingRows(query.data.clients) : [];
  const open = openId ? rows.find((r) => r.profileId === openId) : undefined;

  const columns: Column<BillingRow>[] = [
    { key: 'no', header: t('hosted.desk.identity.number'), cell: (r) => (numbers.get(r.profileId) != null ? <bdi dir="ltr">{numbers.get(r.profileId)}</bdi> : <span className="hp-muted">—</span>) },
    { key: 'client', phone: 'title', header: t('hosted.desk.cols.client'), cell: (r) => <bdi dir="auto">{r.name}</bdi> },
    {
      key: 'customer', phone: (r) => (r.linked ? 'hide' : 'detail'),
      header: t('hosted.fees.cols.inOffice'),
      cell: (r) => (r.linked ? <span aria-hidden="true">✓</span> : <span className="hp-fee-unlinked-chip" data-testid="fee-unlinked">{t('hosted.fees.notLinked')}</span>),
    },
    {
      key: 'fee', phone: 'detail',
      header: t('hosted.fees.cols.fee'),
      cell: (r) =>
        r.fee ? (
          <span data-testid="fee-cell">
            <bdi dir="ltr">{formatDecimal(r.fee.amount, r.fee.currency, language)}</bdi> · {t(`hosted.fees.cadence.${r.fee.cadence}`)}
          </span>
        ) : (
          <span className="hp-muted">—</span>
        ),
    },
    { key: 'next', phone: (r) => (r.fee?.nextBillingDate ? 'detail' : 'hide'), header: t('hosted.fees.cols.next'), cell: (r) => (r.fee?.nextBillingDate ? formatDay(r.fee.nextBillingDate, language) : <span className="hp-muted">—</span>) },
    {
      key: 'owed', phone: 'amount',
      header: t('hosted.fees.cols.owed'),
      numeric: true,
      cell: (r) =>
        r.owed.length === 0 ? (
          <span className="hp-muted">—</span>
        ) : (
          <span data-testid="fee-owed">
            {r.owed.map((o) => (
              <bdi key={o.currency} dir="ltr" className="hp-fee-owed-line">
                {formatDecimal(o.balance, o.currency, language)}
              </bdi>
            ))}
          </span>
        ),
    },
  ];

  return (
    <>
      <QueryView queries={[query]} data={query.data ?? undefined} loading={<Skeleton rows={4} />}>
        {() => (
          <HostedTable
            label={t('hosted.fees.title')}
            columns={columns}
            rows={rows}
            rowKey={(r) => r.profileId}
            onRowClick={(r) => onOpen(r.profileId)}
            linkColumn="client"
            rowClassName={(r) => (r.profileId === flashed ? 'row-flash' : undefined)}
            rowAttrs={(r) => ({ 'data-fee-row': r.profileId })}
          />
        )}
      </QueryView>
      {open && (
        <FeeDrawer
          key={open.profileId}
          row={open}
          officeProfileId={officeProfileId}
          officeCurrency={officeCurrency}
          today={today}
          onClose={() => onOpen(undefined)}
          onSaved={(id) => {
            setFlashed(id);
            onOpen(undefined);
          }}
        />
      )}
    </>
  );
}
