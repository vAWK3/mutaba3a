import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, CurrencySummary, OrganizationSummary, PayablesSummary } from '../../api/client';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useCustomerDirectory, useOrganizationSummary } from '../../data/queries';
import type { OverviewFilters } from '../../data/filters';
import { DecimalAmount, isZeroDecimal } from '../../format/DecimalAmount';
import { MoneyStrip } from '../../components/MoneyStrip';
import { usePayablesSummary } from '../../data/billQueries';
import { billsVisible, owedCurrencies, payablesBlock } from '../../data/billRules';
import { useIsLocalMode } from '../../session/mode';
import { formatDay } from '../../format/dates';
import { useProfile } from '../../session/me';
import { DeeperLinks } from '../../components/DeeperLinks';
import { PageHeader, StatusBadge } from './shared';
import { SectionTabs } from '../../components/SectionTabs';
import { useIncomeTabs } from './incomeTabs';

/**
 * Overview (hosted-portal.md §7.3, M8 IA adapted): per currency, the strip
 * Owed · Overdue · Proposed and the clients behind it, overdue first. The
 * currency switch appears only when more than one currency has a figure (M8 D13).
 */

interface OverviewRow {
  id: string;
  name: string;
  outstanding: string;
  overdue: string;
  lastPaymentOn: string | null;
  status: string;
  rank: number;
}

const RANK = { overdue: 0, outstanding: 1, quiet: 2 } as const;

function hasFigures(block: CurrencySummary): boolean {
  const amounts = [block.outstanding, block.overdue, block.dueToday, block.notYetDue, block.unallocated, block.proposed];
  return amounts.some((amount) => !isZeroDecimal(amount)) || block.customers.length > 0;
}

function pickCurrency(blocks: CurrencySummary[], wanted: Currency | undefined, fallback: Currency): CurrencySummary | undefined {
  return blocks.find((b) => b.currency === wanted) ?? blocks.find((b) => b.currency === fallback) ?? blocks[0];
}

interface OverviewPageProps {
  filters: OverviewFilters;
  setFilters: (next: OverviewFilters) => void;
}

export function OverviewPage({ filters, setFilters }: OverviewPageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const summary = useOrganizationSummary(profile.id);
  const directory = useCustomerDirectory(profile.id);
  // MUT-309 (S8, AC3): a firm profile that reads bills shows We owe beside Owed to us; nobody else asks for payables.
  const showBills = billsVisible(profile, useIsLocalMode());
  const payables = usePayablesSummary(profile.id, showBills);
  // We owe waits for its read but never blanks the page: a failed payables read leaves Owed to us as it was.
  const ready = summary.data && directory.data && (!showBills || payables.data || payables.isError);
  const data = ready ? { summary: summary.data!, names: directory.data!, payables: showBills ? payables.data : undefined } : undefined;
  // MUT-509, MUT-1430: Owed · Invoices (inbox) · Received · To issue · Documents.
  const tabs = useIncomeTabs();

  return (
    <>
      {/* MUT-424: today's Overview is the Owed destination; MUT-657 moved it to /owed and its notices to home */}
      <PageHeader title={t('hosted.destinations.income')} />
      <SectionTabs {...tabs} />
      <QueryView
        queries={[summary, directory]}
        data={data}
        loading={<Skeleton strip />}
        isEmpty={({ summary: s, payables: p }) => !s.currencies.some(hasFigures) && !(p && p.currencies.length > 0)}
        empty={<Empty title={t('hosted.overview.empty.title')} />}
      >
        {({ summary: s, names, payables: p }) => (
          <OverviewBody summary={s} names={names} payables={p} currency={filters.currency} onCurrency={(currency) => setFilters({ ...filters, currency })} />
        )}
      </QueryView>
      <DeeperLinks destination="income" links={[{ key: 'receivables', to: `/p/${profile.id}/receivables` }]} />
    </>
  );
}

interface OverviewBodyProps {
  summary: OrganizationSummary;
  /** MUT-309: present only where bills are shown; its currencies join the switch. */
  payables?: PayablesSummary;
  names: Map<string, { name: string }>;
  currency: Currency | undefined;
  onCurrency: (currency: Currency) => void;
}

function OverviewBody({ summary, names, payables, currency, onCurrency }: OverviewBodyProps) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const withFigures = useMemo(() => summary.currencies.filter(hasFigures), [summary]);
  const options = useMemo(() => (payables ? owedCurrencies(withFigures.map((b) => b.currency), payables) : withFigures.map((b) => b.currency)), [withFigures, payables]);
  const shown = useMemo(() => pickShown(options, currency, profile.defaultCurrency), [options, currency, profile.defaultCurrency]);
  const block = useMemo(() => (payables ? withFigures.find((b) => b.currency === shown) : pickCurrency(withFigures, currency, profile.defaultCurrency)), [withFigures, payables, shown, currency, profile.defaultCurrency]);

  const rows = useMemo<OverviewRow[]>(() => {
    if (!block) return [];
    return block.customers
      .map((row) => ({
        id: row.customerId,
        name: names.get(row.customerId)?.name ?? '—',
        outstanding: row.outstanding,
        overdue: row.overdue,
        lastPaymentOn: row.lastPaymentOn,
        status: row.status,
        rank: !isZeroDecimal(row.overdue) ? RANK.overdue : !isZeroDecimal(row.outstanding) ? RANK.outstanding : RANK.quiet,
      }))
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, language));
  }, [block, names, language]);

  const blockCurrency = block?.currency ?? profile.defaultCurrency;
  const columns = useMemo<Column<OverviewRow>[]>(
    () => [
      {
        key: 'client',
        header: t('hosted.overview.columns.client'),
        cell: (row) => <Link to={`/p/${profile.id}/clients/${row.id}`}>{row.name}</Link>,
      },
      { key: 'outstanding', header: t('hosted.overview.columns.outstanding'), numeric: true, cell: (row) => <DecimalAmount value={row.outstanding} currency={blockCurrency} /> },
      { key: 'overdue', header: t('hosted.overview.columns.overdue'), numeric: true, cell: (row) => <DecimalAmount value={row.overdue} currency={blockCurrency} /> },
      { key: 'lastPayment', header: t('hosted.overview.columns.lastPayment'), cell: (row) => formatDay(row.lastPaymentOn, language) },
      { key: 'status', header: t('hosted.overview.columns.status'), cell: (row) => <StatusBadge family="customer" status={row.status} /> },
    ],
    [t, language, profile.id, blockCurrency],
  );

  if (!block && !payables) return null;
  const stripCurrency = block?.currency ?? shown ?? profile.defaultCurrency;
  const zero = payablesBlock(undefined, stripCurrency).outstanding;
  const owedToUs = [
    { label: t('hosted.overview.owed'), value: block?.outstanding ?? zero },
    { label: t('hosted.overview.overdue'), value: block?.overdue ?? zero, danger: true },
    { label: t('hosted.overview.proposed'), value: block?.proposed ?? zero },
  ];
  const owe = payables ? payablesBlock(payables, stripCurrency) : null;

  return (
    <>
      <div className="hp-strip-row">
        {payables ? (
          <div className="hp-strips">
            <MoneyStrip label={`${t('hosted.bills.owed.toUs')} · ${stripCurrency}`} title={t('hosted.bills.owed.toUs')} currency={stripCurrency} stats={owedToUs} />
            <MoneyStrip
              label={`${t('hosted.bills.weOwe')} · ${stripCurrency}`}
              title={t('hosted.bills.weOwe')}
              action={
                <Link to={`/p/${profile.id}/expenses/bills`} className="hp-link-button press">
                  {t('hosted.bills.owed.link')}
                </Link>
              }
              currency={stripCurrency}
              stats={[
                { label: t('hosted.bills.weOwe'), value: owe!.outstanding },
                { label: t('hosted.bills.overdue'), value: owe!.overdue, danger: true },
              ]}
            />
          </div>
        ) : (
          <MoneyStrip label={stripCurrency} currency={stripCurrency} stats={owedToUs} />
        )}
        {options.length > 1 && <SegmentedTabs<Currency> options={options.map((value) => ({ value, label: value }))} value={stripCurrency} onChange={onCurrency} />}
      </div>
      <p className="hp-asof">{t('hosted.overview.asOf', { date: formatDay(summary.asOf, language) })}</p>
      {rows.length > 0 && <HostedTable label={t('hosted.receivables.title')} columns={columns} rows={rows} rowKey={(row) => row.id} />}
    </>
  );
}

/** MUT-309: the currency shown when bills join the switch: the one asked for, the default, else the first offered. */
function pickShown(options: Currency[], wanted: Currency | undefined, fallback: Currency): Currency | undefined {
  if (wanted && options.includes(wanted)) return wanted;
  return options.includes(fallback) ? fallback : options[0];
}
