import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency, HostedProfile, Schemas } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { HostedTable, type Column } from '../../components/HostedTable';
import { MoneyStatCell } from '../../components/MoneyStrip';
import { Empty, QueryView } from '../../components/QueryView';
import { SectionTabs } from '../../components/SectionTabs';
import { maySeeTeamPage } from '../../data/roleAccess';
import { useCustomerDirectory, useProjectDirectory } from '../../data/queries';
import { useVatRows, useVatSummary, type VatSide } from '../../data/vatSummaryQueries';
import { useCurrentVatPeriod } from '../../data/vatPeriodQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayLocalISO } from '../../format/dates';
import { formatMonth } from '../../format/ledger';
import { useIsLocalMode } from '../../session/mode';
import { destinationPath } from '../../shell/destinations';
import { PageHeader } from '../views/shared';
import { useFirmTabs } from './firmTabs';
import { hasNextWindow, lastCompleteWindow, stepWindow, windowOfPeriod, type VatWindow } from './vatSummaryRules';

type VatRow = Schemas['VatSummaryRow'];

/**
 * MUT-313 (firm-books §7, D9, D11, ux §3.5; Basel's pick B): Firm › VAT, the VAT summary for the accountant. One period at a
 * time (the profile's VAT period, last complete one first, with previous and next); per currency, never summed: On sales ·
 * On purchases · Difference, with the count with no VAT recorded and the count waiting for approval. A currency's rows sit
 * below, by side; an expense or a bill opens its own drawer. Titled for the accountant: never a return, a filing or "final".
 */
export function VatSummaryPage({ profile }: { profile: HostedProfile }) {
  const local = useIsLocalMode();
  if (local || !maySeeTeamPage(profile)) return <Navigate to={destinationPath(profile.id, 'home')} replace />;
  return <VatSummaryBody profile={profile} />;
}

function VatSummaryBody({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const tabs = useFirmTabs(profile);
  const today = useMemo(() => todayLocalISO(), []);
  const announced = useCurrentVatPeriod(profile.id, true);
  const [chosen, setChosen] = useState<VatWindow | null>(null);
  const window = chosen ?? windowOfPeriod(announced.data) ?? lastCompleteWindow('MONTHLY', today);
  const summary = useVatSummary(profile.id, window, !announced.isPending);
  const [pickedCurrency, setCurrency] = useState<Currency | null>(null);
  const [side, setSide] = useState<VatSide>('output');

  useEffect(() => {
    void trackPortal('vat_summary_opened', {});
  }, []);

  const month = (date: string) => formatMonth(date, language);
  const periodLabel = month(window.from) === month(window.to) ? month(window.from) : `${month(window.from)} – ${month(window.to)}`;
  const go = (by: 1 | -1) => setChosen(stepWindow(window, by));

  return (
    <>
      <PageHeader title={t('hosted.vatSummary.title')} />
      <SectionTabs {...tabs} />
      <div className="hp-vat-nav">
        <Button size="sm" variant="secondary" onClick={() => go(-1)} aria-label={t('hosted.vatSummary.previous')}>
          {language === 'ar' ? '›' : '‹'}
        </Button>
        <strong data-testid="vat-period">{periodLabel}</strong>
        <Button size="sm" variant="secondary" onClick={() => go(1)} disabled={!hasNextWindow(window, today)} aria-label={t('hosted.vatSummary.next')}>
          {language === 'ar' ? '‹' : '›'}
        </Button>
        {summary.data && (
          <Badge variant="neutral" size="sm" className={summary.data.closed ? 'hp-pill-closed' : undefined}>
            {t(summary.data.closed ? 'hosted.vatSummary.closed' : 'hosted.vatSummary.mayChange')}
          </Badge>
        )}
      </div>
      <QueryView queries={[summary]} data={summary.data}>
        {(data) => {
          const currency = pickedCurrency && data.currencies.some((b) => b.currency === pickedCurrency) ? pickedCurrency : (data.currencies[0]?.currency ?? null);
          return (
            <>
              {data.waitingApprovalCount > 0 && (
                <p className="hp-option-sub">
                  <Link to={`/p/${profile.id}/expenses/approve`} className="hp-link-button">
                    {tp('hosted.vatSummary.waiting', data.waitingApprovalCount)}
                  </Link>
                </p>
              )}
              {data.currencies.length === 0 ? (
                <Empty title={t('hosted.vatSummary.empty')} />
              ) : (
                <>
                  <div className="hp-vat-cols">
                    {data.currencies.map((block) => (
                      <section key={block.currency} className="hp-strip hp-vat-col" aria-label={block.currency}>
                        <h2 className="hp-strip-title">{block.currency}</h2>
                        <MoneyStatCell label={t('hosted.vatSummary.onSales')} value={block.outputVat} currency={block.currency} />
                        <MoneyStatCell label={t('hosted.vatSummary.onPurchases')} value={block.inputVat} currency={block.currency} />
                        <MoneyStatCell label={t('hosted.vatSummary.difference')} value={block.difference} currency={block.currency} />
                        {block.unrecordedCount > 0 && (
                          <button
                            type="button"
                            className="hp-link-button"
                            onClick={() => {
                              setCurrency(block.currency);
                              setSide('unrecorded');
                            }}
                          >
                            {tp('hosted.vatSummary.noVat', block.unrecordedCount)}
                          </button>
                        )}
                      </section>
                    ))}
                  </div>
                  {currency && (
                    <VatRows
                      profile={profile}
                      window={window}
                      currency={currency}
                      currencies={data.currencies.map((b) => b.currency)}
                      onCurrency={setCurrency}
                      side={side}
                      onSide={setSide}
                      formatDate={(day) => formatDay(day, language)}
                    />
                  )}
                </>
              )}
            </>
          );
        }}
      </QueryView>
    </>
  );
}

interface VatRowsProps {
  profile: HostedProfile;
  window: VatWindow;
  currency: Currency;
  currencies: Currency[];
  onCurrency: (currency: Currency) => void;
  side: VatSide;
  onSide: (side: VatSide) => void;
  formatDate: (day: string) => string;
}

/** The rows behind one currency's side, 50 at a time; an expense or a bill opens its drawer on its own page. */
function VatRows({ profile, window, currency, currencies, onCurrency, side, onSide, formatDate }: VatRowsProps) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const rows = useVatRows(profile.id, window, currency, side);
  const customers = useCustomerDirectory(profile.id);
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  const items = useMemo(() => rows.data?.pages.flatMap((page) => page.items) ?? [], [rows.data]);
  const partyOf = (row: VatRow) => (row.customerId ? customers.data?.get(row.customerId)?.name : null) ?? row.vendor ?? row.title ?? '';

  const columns = useMemo<Column<VatRow>[]>(
    () => [
      { key: 'date', phone: 'detail', header: t('hosted.vatSummary.date'), cell: (row) => formatDate(row.date) },
      { key: 'party', phone: 'title', header: t('hosted.vatSummary.party'), cell: (row) => <bdi dir="auto">{partyOf(row)}</bdi> },
      { key: 'matter', header: t('hosted.vatSummary.matter'), cell: (row) => (row.projectId ? <bdi dir="auto">{projects.data?.get(row.projectId)?.name ?? '—'}</bdi> : '—') },
      ...(side === 'unrecorded'
        ? [{ key: 'amount', phone: 'amount' as const, header: t('hosted.vatSummary.amount'), numeric: true, cell: (row: VatRow) => <DecimalAmount value={row.gross} currency={row.currency} /> }]
        : [
            { key: 'net', header: t('hosted.vatSummary.net'), numeric: true, cell: (row: VatRow) => (row.net === null ? '—' : <DecimalAmount value={row.net} currency={row.currency} />) },
            { key: 'vat', phone: 'amount' as const, header: t('hosted.vatSummary.vat'), numeric: true, cell: (row: VatRow) => (row.vat === null ? '—' : <DecimalAmount value={row.vat} currency={row.currency} />) },
          ]),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, side, formatDate, customers.data, projects.data],
  );

  const open = (row: VatRow) => {
    if (row.kind === 'expense') void navigate({ to: `/p/${profile.id}/expenses`, search: { expense: row.id } });
    if (row.kind === 'bill') void navigate({ to: `/p/${profile.id}/expenses`, search: { view: 'bills', bill: row.id } });
  };

  return (
    <section className="hp-vat-rows" aria-label={t('hosted.vatSummary.rows')}>
      <div className="hp-vat-controls">
        {currencies.length > 1 && (
          <SegmentedControl<Currency> ariaLabel={t('hosted.vatSummary.rows')} value={currency} onChange={onCurrency} options={currencies.map((c) => ({ value: c, label: c }))} />
        )}
        <SegmentedControl<VatSide>
          ariaLabel={t('hosted.vatSummary.sideLabel')}
          value={side}
          onChange={onSide}
          options={[
            { value: 'output', label: t('hosted.vatSummary.sales') },
            { value: 'input', label: t('hosted.vatSummary.purchases') },
            { value: 'unrecorded', label: t('hosted.vatSummary.noVatTab') },
          ]}
        />
      </div>
      <QueryView queries={[rows]} data={rows.data}>
        {() =>
          items.length === 0 ? (
            <Empty title={t('hosted.vatSummary.empty')} />
          ) : (
            <>
              <HostedTable columns={columns} rows={items} rowKey={(row) => row.id} label={t('hosted.vatSummary.rows')} onRowClick={open} linkColumn="party" canOpen={(row) => row.kind === 'expense' || row.kind === 'bill'} />
              {rows.hasNextPage && (
                <Button variant="secondary" onClick={() => void rows.fetchNextPage()} disabled={rows.isFetchingNextPage}>
                  {t('hosted.vatSummary.loadMore')}
                </Button>
              )}
            </>
          )
        }
      </QueryView>
    </section>
  );
}
