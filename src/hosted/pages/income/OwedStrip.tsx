import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { Skeleton } from '../../components/QueryView';
import { useOrganizationSummary } from '../../data/queries';
import { isZeroDecimal } from '../../format/DecimalAmount';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, CurrencySummary, OrganizationSummary, PayablesSummary } from '../../api/client';
import type { OverviewFilters } from '../../data/filters';
import { MoneyStrip } from '../../components/MoneyStrip';
import { usePayablesSummary } from '../../data/billQueries';
import { billsVisible, owedCurrencies, payablesBlock } from '../../data/billRules';
import { useIsLocalMode } from '../../session/mode';
import { formatDay } from '../../format/dates';
import { useProfile } from '../../session/me';

/**
 * The Owed view's strip (hosted-portal.md §7.3, M8 IA adapted): per currency, Owed · Overdue · Proposed. The currency
 * switch appears only when more than one currency has a figure (M8 D13). The clients behind it are the list below.
 */

function hasFigures(block: CurrencySummary): boolean {
  const amounts = [block.outstanding, block.overdue, block.dueToday, block.notYetDue, block.unallocated, block.proposed];
  return amounts.some((amount) => !isZeroDecimal(amount)) || block.customers.length > 0;
}

function pickCurrency(blocks: CurrencySummary[], wanted: Currency | undefined, fallback: Currency): CurrencySummary | undefined {
  return blocks.find((b) => b.currency === wanted) ?? blocks.find((b) => b.currency === fallback) ?? blocks[0];
}

interface OwedStripProps {
  filters: OverviewFilters;
  setFilters: (next: OverviewFilters) => void;
}

/** MUT-1413: the Owed view's strip, above its list; nothing is drawn while no currency has a figure (the list says so). */
export function OwedStrip({ filters, setFilters }: OwedStripProps) {
  const profile = useProfile();
  const summary = useOrganizationSummary(profile.id);
  // MUT-309 (S8, AC3): a firm profile that reads bills shows We owe beside Owed to us; nobody else asks for payables.
  const showBills = billsVisible(profile, useIsLocalMode());
  const payables = usePayablesSummary(profile.id, showBills);
  // We owe waits for its read but never blanks the page: a failed payables read leaves Owed to us as it was.
  const ready = summary.data && (!showBills || payables.data || payables.isError);
  // A failed read draws no figure, stale or not; the list below says so.
  if (summary.isError) return null;
  if (!ready) return <Skeleton strip />;
  return <OwedStripBody summary={summary.data!} payables={showBills ? payables.data : undefined} currency={filters.currency} onCurrency={(currency) => setFilters({ ...filters, currency })} />;
}

interface OwedStripBodyProps {
  summary: OrganizationSummary;
  /** MUT-309: present only where bills are shown; its currencies join the switch. */
  payables?: PayablesSummary;
  currency: Currency | undefined;
  onCurrency: (currency: Currency) => void;
}

function OwedStripBody({ summary, payables, currency, onCurrency }: OwedStripBodyProps) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const withFigures = useMemo(() => summary.currencies.filter(hasFigures), [summary]);
  const options = useMemo(() => (payables ? owedCurrencies(withFigures.map((b) => b.currency), payables) : withFigures.map((b) => b.currency)), [withFigures, payables]);
  const shown = useMemo(() => pickShown(options, currency, profile.defaultCurrency), [options, currency, profile.defaultCurrency]);
  const block = useMemo(() => (payables ? withFigures.find((b) => b.currency === shown) : pickCurrency(withFigures, currency, profile.defaultCurrency)), [withFigures, payables, shown, currency, profile.defaultCurrency]);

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
                <Link to={`/p/${profile.id}/expenses`} search={{ view: 'bills' }} className="hp-link-button press">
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
    </>
  );
}

/** MUT-309: the currency shown when bills join the switch: the one asked for, the default, else the first offered. */
function pickShown(options: Currency[], wanted: Currency | undefined, fallback: Currency): Currency | undefined {
  if (wanted && options.includes(wanted)) return wanted;
  return options.includes(fallback) ? fallback : options[0];
}
