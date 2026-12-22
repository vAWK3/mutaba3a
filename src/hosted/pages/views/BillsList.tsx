import { useMemo } from 'react';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Bill, Currency, HostedProfile, PayablesSummary } from '../../api/client';
import { BillStatusBadge } from '../../components/BillStatusBadge';
import { EmptyGuide } from '../../components/emptyGuide/EmptyGuide';
import type { EmptyGuideState } from '../../components/emptyGuide/useEmptyGuide';
import { BillDrawer } from '../../components/bills/BillDrawer';
import { NewBillDrawer } from '../../components/bills/NewBillDrawer';
import { Scene } from '../../components/Scene';
import { HostedTable, type Column } from '../../components/HostedTable';
import { MoneyStatCell, MoneyStrip } from '../../components/MoneyStrip';
import { Empty, QueryView } from '../../components/QueryView';
import { SupplierDateBar } from '../../components/SupplierDateFilters';
import { clearedSupplierDate, hasSupplierDate, matchesSupplierDate, suppliersOf } from '../../data/supplierDateFilter';
import { useBills, usePayablesSummary } from '../../data/billQueries';
import { useExpenseVatPeriod } from '../../data/expenseQueries';
import { billTone, billsVisible, billsWritable, payablesBlock, BILL_FILTERS, type BillFilter } from '../../data/billRules';
import type { BillPane, BillsPageSearch } from '../../data/filters';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { useProfile, useWriteGate } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { PageHeader, ShowMore } from './shared';

/**
 * Spent › Bills (MUT-309, S1; ADR-360). What the firm owes, one currency at a time: We owe · Overdue, the four aging
 * buckets, then the bills (Open by default, Overdue, Paid), soonest due first. A row opens the bill drawer
 * (`?bill=<id>`); Add bill opens `?newBill=1`. No bills yet shows Claude Design's `bills-empty` scene, its nuqta dropping in. A profile without bills (not a firm, a role without bills, this device)
 * gets a plain "not available" and asks the server nothing.
 */

export interface BillsPageProps {
  search: BillsPageSearch;
  setSearch: (next: BillsPageSearch) => void;
}

export function BillsPage({ search, setSearch }: BillsPageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const local = useIsLocalMode();
  if (!billsVisible(profile, local)) {
    return (
      <>
        <PageHeader help="bills" title={t('hosted.destinations.expenses')} />
        <ExpensesNav active={'bills'} />
        <Empty title={t('hosted.bills.notHere')} />
      </>
    );
  }
  return <BillsList profile={profile} search={search} setSearch={setSearch} />;
}

interface BillRow {
  id: string;
  bill: Bill;
}

function BillsList({ profile, search, setSearch }: BillsPageProps & { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const { writable } = useWriteGate();
  const canWrite = billsWritable(profile, writable);
  const payables = usePayablesSummary(profile.id, true);
  const currency = pickCurrency(payables.data, search.currency, profile.defaultCurrency);
  const today = todayInZone(profile.timezone);
  // MUT-1486: the suppliers offered come from the unfiltered list; the supplier and the dates narrow on the server, so a long list is searched whole.
  const everything = useBills(profile.id, { status: search.status, currency });
  const vendorId = search.supplier ? everything.data?.find((bill) => bill.vendor === search.supplier)?.vendorId ?? undefined : undefined;
  const narrowedList = useBills(profile.id, { status: search.status, currency, ...(vendorId ? { vendorId } : {}), ...(search.from ? { from: search.from } : {}), ...(search.to ? { to: search.to } : {}) });
  const list = hasSupplierDate(search) ? narrowedList : everything;
  const vatPeriod = useExpenseVatPeriod(profile.id);
  const presets = { today, vatPeriod: vatPeriod.data ? { startDate: vatPeriod.data.startDate, endDate: vatPeriod.data.endDate } : null };

  const suppliers = useMemo(() => suppliersOf((everything.data ?? []).map((bill) => ({ supplier: bill.vendor }))), [everything.data]);
  const rows = useMemo<BillRow[] | undefined>(
    () => list.data?.filter((bill) => matchesSupplierDate({ supplier: bill.vendor, date: bill.dueDate }, search)).map((bill) => ({ id: bill.id, bill })),
    [list.data, search],
  );
  const columns = useMemo<Column<BillRow>[]>(
    () => [
      {
        key: 'vendor', phone: 'title',
        header: t('hosted.bills.columns.vendor'),
        cell: ({ bill }) => (
          <>
            <span dir="auto">{bill.vendor}</span>
            {bill.title && (
              <span className="hp-cell-sub" dir="auto">
                {bill.title}
              </span>
            )}
          </>
        ),
      },
      { key: 'due', phone: 'detail', header: t('hosted.bills.columns.due'), cell: ({ bill }) => formatDay(bill.dueDate, language) },
      { key: 'status', phone: ({ bill }) => (['overdue', 'dueToday', 'dueSoon'].includes(billTone(bill, today)) ? 'detail' : 'hide'), header: t('hosted.bills.columns.status'), cell: ({ bill }) => <BillStatusBadge bill={bill} today={today} /> },
      { key: 'amount', phone: ({ bill }) => (/[1-9]/.test(bill.outstanding) ? 'hide' : 'amount'), header: t('hosted.bills.columns.amount'), numeric: true, cell: ({ bill }) => <DecimalAmount value={bill.amount} currency={bill.currency} /> },
      { key: 'left', phone: ({ bill }) => (/[1-9]/.test(bill.outstanding) ? 'amount' : 'hide'), header: t('hosted.bills.columns.left'), numeric: true, stickyEnd: true, cell: ({ bill }) => <DecimalAmount value={bill.outstanding} currency={bill.currency} /> },
    ],
    [t, language, today],
  );

  const patch = (change: Partial<BillsPageSearch>) => setSearch({ ...search, ...change });
  const openNew = () => patch({ newBill: true, bill: undefined, billPane: undefined });
  const openBill = (row: BillRow) => patch({ bill: row.id, billPane: undefined, newBill: undefined });
  const closeDrawer = () => patch({ bill: undefined, billPane: undefined, newBill: undefined });
  const setPane = (billPane: BillPane | undefined) => patch({ billPane });

  const addButton = canWrite ? (
    <Button variant="primary" size="sm" onClick={openNew}>
      {t('hosted.bills.add')}
    </Button>
  ) : null;
  const filter: BillFilter = search.status ?? 'open';
  // MUT-1455: the empty page's guide row (MUT-1432). `empty` only for the unfiltered open list, loaded and empty, where the person can add a bill.
  const guideState: EmptyGuideState = !rows || list.isPending || list.isError ? 'unknown' : rows.length > 0 ? 'data' : filter === 'open' && !hasSupplierDate(search) && !search.currency && canWrite ? 'empty' : 'unknown';
  const currencies = payables.data?.currencies.map((b) => b.currency) ?? [];

  return (
    <>
      <PageHeader help="bills" title={t('hosted.destinations.expenses')}>{addButton}</PageHeader>
      <ExpensesNav active={'bills'} />
      <PayablesStrip summary={payables.data} currency={currency} />
      <div className="hp-strip-row hp-bills-bar">
        <SegmentedTabs<BillFilter> options={BILL_FILTERS.map((value) => ({ value, label: t(`hosted.bills.filter.${value}`) }))} value={filter} onChange={(status) => patch({ status: status === 'open' ? undefined : status })} />
        {currencies.length > 1 && (
          <SegmentedTabs<Currency> options={currencies.map((value) => ({ value, label: value }))} value={currency} onChange={(next) => patch({ currency: next })} />
        )}
      </div>
      <SupplierDateBar view="bills" filters={search} suppliers={suppliers} presets={presets} onChange={(next) => setSearch({ ...clearedSupplierDate(search), ...next })} />
      {payables.data && <p className="hp-asof">{t('hosted.overview.asOf', { date: formatDay(payables.data.asOf, language) })}</p>}
      <QueryView
        queries={[list]}
        data={rows}
        isEmpty={(r) => r.length === 0}
        empty={
          filter === 'open' && !hasSupplierDate(search) ? (
            <Empty className="hp-bills-empty" art={<Scene name="bills-empty" size={160} motion="drop-in" />} title={t('hosted.bills.empty.title')} action={addButton} />
          ) : (
            <Empty title={t('hosted.bills.empty.filtered')} />
          )
        }
      >
        {(r) => (
          <>
            <HostedTable label={t('hosted.bills.tableLabel')} columns={columns} rows={r} rowKey={(row) => row.id} onRowClick={openBill} />
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      <EmptyGuide page="bills" state={guideState} />
      {search.newBill && canWrite && <NewBillDrawer profile={profile} onClose={closeDrawer} onCreated={(id) => patch({ newBill: undefined, bill: id, billPane: undefined })} />}
      {search.bill && (
        <BillDrawer
          key={search.bill}
          profile={profile}
          billId={search.bill}
          pane={search.billPane}
          canWrite={canWrite}
          readOnly={!writable}
          onPane={setPane}
          onClose={closeDrawer}
          onDeleted={closeDrawer}
        />
      )}
    </>
  );
}

/** The currency shown: the one asked for, else the profile's default when it has open bills, else the first that has. */
function pickCurrency(summary: PayablesSummary | undefined, wanted: Currency | undefined, fallback: Currency): Currency {
  if (wanted) return wanted;
  const codes = summary?.currencies.map((b) => b.currency) ?? [];
  return codes.includes(fallback) || codes.length === 0 ? fallback : codes[0]!;
}

/** We owe · Overdue, then the aging buckets, for one currency (ADR-004: never summed across currencies). */
function PayablesStrip({ summary, currency }: { summary: PayablesSummary | undefined; currency: Currency }) {
  const { t } = useLanguage();
  if (!summary) return null;
  const block = payablesBlock(summary, currency);
  return (
    <div className="hp-bills-payables">
      <MoneyStrip
        label={`${t('hosted.bills.weOwe')} · ${currency}`}
        currency={currency}
        stats={[
          { label: t('hosted.bills.weOwe'), value: block.outstanding },
          { label: t('hosted.bills.overdue'), value: block.overdue, danger: true },
        ]}
      />
      <div className="hp-bills-aging" role="group" aria-label={`${t('hosted.bills.aging.label')} · ${currency}`}>
        <MoneyStatCell label={t('hosted.bills.aging.notDue')} value={block.aging.notDue} currency={currency} />
        <MoneyStatCell label={t('hosted.bills.aging.days1To30')} value={block.aging.days1To30} currency={currency} />
        <MoneyStatCell label={t('hosted.bills.aging.days31To60')} value={block.aging.days31To60} currency={currency} />
        <MoneyStatCell label={t('hosted.bills.aging.days60Plus')} value={block.aging.days60Plus} currency={currency} />
      </div>
    </div>
  );
}
