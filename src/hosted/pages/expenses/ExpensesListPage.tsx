import { useMemo, useState } from 'react';
import { useMattersOn } from '../../session/mattersOn';
import { useQuery } from '@tanstack/react-query';
import { saveFeedbackPreset } from '../../../lib/motion/saveFeedbackPreset';
import { useSavedFlashRows } from '../../../lib/useSavedFlash';
import { SearchInput } from '../../../components/filters/SearchInput';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackExpenseBucketOpened, useExpenseListViewed, usePortalListFiltered } from '../../analytics/moneyLists';
import { api, type HostedProfile } from '../../api/client';
import { AllocationCheckDrawer } from '../../components/AllocationCheckDrawer';
import { BillDrawer } from '../../components/bills/BillDrawer';
import { NewBillDrawer } from '../../components/bills/NewBillDrawer';
import { EmptyGuide } from '../../components/emptyGuide/EmptyGuide';
import type { EmptyGuideState } from '../../components/emptyGuide/useEmptyGuide';
import { WithoutReceipt } from '../../components/documentFirst/WithoutReceipt';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { ClientFilter, CurrencyFilter, DateFilter, FilterBar, PickFilter } from '../../components/FilterControls';
import { MoneyTotals } from '../../components/MoneyTotals';
import { FilterToggle } from '../../components/FilterToggle';
import { MoveExpenseDrawer } from '../../components/MoveExpenseDrawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { ExportListButton } from '../../components/transfer/ExportListButton';
import { Scene } from '../../components/Scene';
import { AnchoredNote, SavedNotice } from '../../components/SavedNotice';
import { hasOtherProfiles, useExpenseMovedToast } from '../../components/useMovedToast';
import { WaysToLog } from '../../components/WaysToLog';
import { useWaysToLog } from '../../components/waysRules';
import { useAnchoredList } from '../../data/anchoredList';
import { billsWritable } from '../../data/billRules';
import { useBills, usePayablesSummary } from '../../data/billQueries';
import { useExpenseCategories, useExpenses } from '../../data/expenseQueries';
import { EXPENSE_DOC_STATES, type ExpenseDocState, type ExpensesViewSearch, type SearchWriteOptions } from '../../data/filters';
import { canAddClient } from '../../data/incomeAffordances';
import { issuingEligible, useIssuer } from '../../data/issuingQueries';
import { mayMoveExpensesFrom } from '../../data/profileRules';
import { useCustomerDirectory, useProjectDirectory } from '../../data/queries';
import { useSupplierDirectory } from '../../data/supplierQueries';
import { formatMonthName, todayInZone } from '../../format/dates';
import { profileKey, useMe, useProfile, useWriteGate } from '../../session/me';
import { writerOf } from '../client-books/clientBookWriteRules';
import { ExpenseDocumentRow, ExpenseDocumentsHead, type ExpenseRowDetails } from '../views/ExpenseDocumentRow';
import { NoMatch, PageHeader, ShowMore } from '../views/shared';
import '../views/expenseDocuments.css';
import '../income/incomeList.css';
import { bucketsShown, composeDocumentRows, type DocumentRow } from './expenseDocumentRows';
import { ExpensesNav } from './ExpensesNav';
import { useExpenseViewFacts } from './useExpenseViewFacts';
import { expensesFiltersOf, expensesNarrowed, expensesReads, expensesSearchOf, expensesTotals, lateTotals, type ExpensesFilters } from './expensesPlace';
import { offers } from '../../data/jurisdiction';

const STATE_WORD: Record<ExpenseDocState, string> = { all: 'all', 'to-pay': 'toPayState', paid: 'paid' };

/**
 * MUT-2539 (epic MUT-2445, ADR-763): Expenses of the new navigation on a business: open bills and every expense in one list,
 * All · To pay · Paid, with search and filters in the address. The filters run on the server and the totals are its
 * summaries, over the whole book. The drawers are the ones Expenses always had; the allocation number check, a project's
 * Record expense and Move to another business open here too, and Without receipt closes the list: its drawer is the one place
 * that takes a No receipt mark back off.
 */
export function ExpensesListPage({ search, setSearch }: { search: ExpensesViewSearch; setSearch: (next: ExpensesViewSearch, options?: SearchWriteOptions) => void }) {
  const profile = useProfile();
  const me = useMe();
  const { t } = useLanguage();
  const mattersOn = useMattersOn();
  const { writable: ungated } = useWriteGate();
  const writable = ungated && profile.access.expenses === 'read-write';
  const canWriteBills = billsWritable(profile, ungated);
  const canMove = writable && mayMoveExpensesFrom(profile) && hasOtherProfiles(me, profile.id);
  const movedToast = useExpenseMovedToast();
  const filters = expensesFiltersOf(search);
  const { state } = filters;
  // MUT-91: Show after a save starts the expenses at the saved one; a change of filters drops it.
  const { anchor } = search;
  const reads = expensesReads(filters);

  const customers = useCustomerDirectory(profile.id);
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  const suppliers = useSupplierDirectory(profile.id);
  const categories = useExpenseCategories(profile.id);
  const categoriesById = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c])), [categories.data]);
  const bills = useBills(profile.id, { ...(filters.late ? { status: 'overdue' as const } : {}), q: filters.q, vendorId: filters.vendorId, categoryId: filters.categoryId, currency: filters.currency, from: filters.from, to: filters.to }, reads.bills);
  const expenses = useExpenses(profile.id, { ...filters, anchor }, false, reads.expenses);
  const { error: expensesError, refetch: refetchExpenses } = expenses;
  const showVat = useIssuer(profile.id, issuingEligible(profile, me)).data?.dealerType !== 'EXEMPT';
  useExpenseListViewed(state, true);

  const waiting = (reads.bills && !bills.data) || (reads.expenses && !expenses.data);
  const rows: DocumentRow[] | undefined = waiting ? undefined : composeDocumentRows(state, reads.bills ? (bills.data ?? []) : [], reads.expenses ? (expenses.data ?? []) : [], true);
  const narrowed = expensesNarrowed(filters);
  usePortalListFiltered('expenses', { period: !!(filters.from || filters.to), payer: false, search: !!filters.q, category: !!filters.categoryId, supplier: !!filters.vendorId }, rows?.length ?? null);

  const lines = useExpensesTotals(profile, filters);

  const manyCurrencies = new Set([...lines, ...(rows ?? [])].map((x) => x.currency)).size > 1;

  const { state: _state, ...listFilters } = filters; // eslint-disable-line @typescript-eslint/no-unused-vars
  // The saved record is an expense, so Show opens Paid, where no open bill stands above it.
  const anchored = useAnchoredList<{ anchor?: string | undefined }>(
    { ...listFilters, anchor },
    (next, options) => setSearch(next.anchor ? { view: 'documents', state: 'paid', anchor: next.anchor } : expensesSearchOf({ ...filters, state: 'all' }), options),
    expensesError,
    () => void refetchExpenses(),
  );
  const listInError = (reads.bills && bills.isError) || (reads.expenses && expenses.isError);
  const savedIds = listInError ? [] : (rows ?? []).filter((r) => r.source === 'expense').map((r) => r.id);
  const fetching = (reads.bills && bills.isFetching) || (reads.expenses && expenses.isFetching);
  const flashed = useSavedFlashRows('hosted-expenses', savedIds, { isLoading: !rows && !listInError, isFetching: fetching });

  const detailsOf = (row: DocumentRow): ExpenseRowDetails => {
    const bill = row.source === 'bill' ? bills.data?.find((b) => b.id === row.id) : undefined;
    const expense = row.source === 'expense' ? expenses.data?.find((e) => e.id === row.id) : undefined;
    const categoryId = (expense ?? bill)?.categoryId;
    return {
      profileId: profile.id,
      category: (categoryId && categoriesById.get(categoryId)?.name) || '—',
      client: (expense?.customerId && customers.data?.get(expense.customerId)?.name) || '—',
      ...(expense
        ? {
            firstReceipt: expense.firstReceipt ?? null,
            writer: writerOf(expense, me.user.id),
            madeIn: expense.madeIn,
            fromBill: Boolean(expense.postedBy),
            closed: Boolean(profile.closedThroughMonth) && expense.occurredOn.slice(0, 7) <= profile.closedThroughMonth!,
            flashed: flashed(expense.id),
          }
        : {}),
    };
  };

  // MUT-1419: an empty page shows every way to log, once nothing waits in To review.
  const ways = useWaysToLog();
  const nothingWaiting = useExpenseViewFacts().toReview === 0;
  const [typedFromWays, setTypedFromWays] = useState(false);

  const change = (patch: Partial<ExpensesFilters>) => setSearch(expensesSearchOf({ ...filters, ...patch }));
  const base = () => ({ ...expensesSearchOf(filters), ...(anchor ? { anchor } : {}) });
  const openOver = (patch: Partial<ExpensesViewSearch>) => setSearch({ ...base(), ...patch });
  const closeOver = () => setSearch(base());
  const openNew = (typed: boolean) => {
    setTypedFromWays(typed);
    openOver({ newExpense: true });
  };
  // Gone from this list: a list anchored on it would ask for a record that isn't there.
  const dropRecord = (id: string | undefined) => setSearch(id && id === anchor ? expensesSearchOf(filters) : base());
  const openRow = (row: DocumentRow) => openOver(row.source === 'bill' ? { bill: row.id } : { expense: row.id });
  const creating = Boolean(search.newExpense) && writable;
  const queries = [...(reads.bills ? [bills] : []), ...(reads.expenses ? [expenses] : [])];
  const moreBills = reads.bills && bills.hasNextPage;
  const moreExpenses = reads.expenses && expenses.hasNextPage;
  // MUT-1432: the guide sits under the ways to act while they are what the page shows.
  const guideState: EmptyGuideState =
    !rows || narrowed || anchor || queries.some((q) => q.isPending || q.isError) ? 'unknown' : rows.length > 0 ? 'data' : state === 'all' && writable && nothingWaiting ? 'empty' : 'unknown';

  return (
    <>
      <PageHeader help="expenses" title={t('hosted.destinations.expenses')}>
        {canWriteBills && (
          <Button variant="secondary" size="sm" onClick={() => openOver({ newBill: true })}>
            {t('hosted.bills.add')}
          </Button>
        )}
        {writable && (
          <Button variant="primary" size="sm" onClick={() => openNew(false)} data-testid="expense-add">
            {t('hosted.moneyPages.addExpense')}
          </Button>
        )}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <ExpensesNav active="documents" layout="list" />
      <SegmentedTabs<ExpenseDocState>
        className="hp-tabs"
        label={t('hosted.destinations.expenses')}
        options={EXPENSE_DOC_STATES.map((value) => ({ value, label: t(`hosted.moneyPages.${STATE_WORD[value]}`) }))}
        value={state}
        onChange={(next) => change({ state: next, ...(next === 'to-pay' ? { projectId: undefined, customerId: undefined } : {}), ...(next === 'paid' ? { late: undefined } : {}) })}
      />
      <FilterBar className="hp-money-filters">
        <div className="hp-search">
          <SearchInput value={filters.q ?? ''} onChange={(q) => change({ q: q.trim() || undefined })} placeholder={t('hosted.moneyPages.searchExpenses')} debounceMs={300} />
        </div>
        <PickFilter label={t('hosted.moneyPages.supplier')} value={filters.vendorId} options={suppliers.data} onChange={(vendorId) => change({ vendorId })} />
        <PickFilter label={t('hosted.moneyPages.category')} value={filters.categoryId} options={categoriesById} onChange={(categoryId) => change({ categoryId })} />
        <DateFilter label={t('hosted.filters.from')} value={filters.from} onChange={(from) => change({ from })} />
        <DateFilter label={t('hosted.filters.to')} value={filters.to} onChange={(to) => change({ to })} />
        {(filters.projectId || (state !== 'to-pay' && (projects.data?.size ?? 0) > 0)) && <PickFilter label={t(mattersOn ? 'hosted.mattersPage.either' : 'hosted.moneyPages.project')} value={filters.projectId} options={projects.data} onChange={(projectId) => change({ projectId })} />}
        {/* Only a link sets the customer: shown so the person sees why the list is short, and can clear it. */}
        {filters.customerId && <ClientFilter value={filters.customerId} options={customers.data} onChange={(customerId) => change({ customerId })} />}
        {(filters.currency || manyCurrencies) && <CurrencyFilter value={filters.currency} onChange={(currency) => change({ currency })} />}
        {state !== 'paid' && !filters.projectId && !filters.customerId && <FilterToggle label={t('hosted.moneyPages.lateFilter')} on={filters.late === true} onChange={(on) => change({ late: on ? true : undefined })} testId="expenses-filter-late" />}
        {state !== 'to-pay' && !filters.late && (
          <ExportListButton
            profile={profile}
            list="expenses"
            filters={{ q: filters.q, vendorId: filters.vendorId, categoryId: filters.categoryId, projectId: filters.projectId, customerId: filters.customerId, currency: filters.currency, from: filters.from, to: filters.to }}
          />
        )}
      </FilterBar>
      <MoneyTotals lines={lines} testId="expenses-totals" />
      {anchor && !anchored.staleAnchor && <AnchoredNote onShowLatest={anchored.showLatest} focusRequest={anchored.focusRequest} />}
      <QueryView
        queries={anchored.staleAnchor ? [] : queries}
        data={anchored.staleAnchor ? undefined : rows}
        loading={<Skeleton rows={4} />}
        isEmpty={(r) => r.length === 0}
        empty={
          filters.late && !expensesNarrowed({ ...filters, late: undefined }) ? (
            <Empty title={t('hosted.remind.noLate')} />
          ) : narrowed ? (
            <NoMatch onClear={() => setSearch(expensesSearchOf({ state }))} />
          ) : (
            <Empty
              {...(state === 'to-pay' ? { className: 'hp-bills-empty', art: <Scene name="bills-empty" size={160} motion="drop-in" /> } : {})}
              title={t(state === 'all' ? 'hosted.moneyPages.noExpenses' : 'hosted.moneyPages.nothing')}
              action={
                state !== 'all' || !writable ? undefined : nothingWaiting ? (
                  <WaysToLog onType={() => openNew(true)} facts={ways} />
                ) : (
                  <Button variant="primary" size="sm" onClick={() => openNew(false)}>
                    {t('hosted.moneyPages.uploadReceipt')}
                  </Button>
                )
              }
            />
          )
        }
      >
        {(r) => (
          <>
            <section className="hp-xdoc-section" aria-label={t('hosted.destinations.expenses')}>
              <ul className={`hp-xdoc-list hp-xdoc-list--columns${showVat ? '' : ' hp-xdoc-list--no-vat'}`}>
                <li aria-hidden="true">
                  <ExpenseDocumentsHead showVat={showVat} columns />
                </li>
                {r.map((row) => (
                  <ExpenseDocumentRow key={row.key} row={row} showVat={showVat} showAllocation={offers(profile, 'CLEARANCE')} onOpen={openRow} details={detailsOf(row)} />
                ))}
              </ul>
            </section>
            <ShowMore hasMore={moreBills || moreExpenses} loading={bills.isFetchingNextPage || expenses.isFetchingNextPage} onMore={() => void (moreBills ? bills.fetchNextPage() : expenses.fetchNextPage())} />
          </>
        )}
      </QueryView>
      <EmptyGuide page="expenses" state={guideState} />
      <SavedNotice kind="expense" message={t('hosted.savedFlash.expenseSaved')} profileId={profile.id} onShow={anchored.show} anchor={anchor} filtersKey={JSON.stringify({ ...filters, anchor })} listInError={listInError && !anchored.staleAnchor} preset={saveFeedbackPreset(profile)} />
      {/* The bucket knows a period and nothing else, so a list narrowed by more doesn't show its totals. */}
      {bucketsShown(state) && !expensesNarrowed({ ...filters, from: undefined, to: undefined }) && (
        <WithoutReceipt
          period={{ from: filters.from, to: filters.to }}
          enabled
          open={search.withoutReceipt === true}
          onOpen={() => {
            trackExpenseBucketOpened('without_receipt');
            openOver({ withoutReceipt: true });
          }}
          onClose={closeOver}
        />
      )}
      {search.newBill && canWriteBills && <NewBillDrawer profile={profile} onClose={closeOver} onCreated={(id) => openOver({ bill: id })} />}
      {search.bill && (
        <BillDrawer key={search.bill} profile={profile} billId={search.bill} pane={search.billPane} canWrite={canWriteBills} readOnly={!ungated} onPane={(billPane) => openOver({ bill: search.bill, billPane })} onClose={closeOver} onDeleted={closeOver} />
      )}
      {(creating || search.expense) && (
        <ExpenseDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          mode={search.expense ? 'edit' : 'create'}
          expenseId={search.expense}
          initialProjectId={search.forProject}
          onCreated={(id) => openOver({ expense: id })}
          onClose={closeOver}
          onDeleted={dropRecord}
          startTyping={typedFromWays}
          canAddClient={canAddClient(profile, writable)}
          readOnly={!writable}
          firm={profile.business}
          submitter={profile.role === 'SUBMITTER'}
          approvalOn={profile.requireApproval}
          defaultCurrency={profile.defaultCurrency}
          startPaidBy={search.paidBy}
          onMove={canMove ? (moveExpense) => openOver({ moveExpense }) : undefined}
        />
      )}
      {search.allocationCheck && writable && offers(profile, 'CLEARANCE') && <AllocationCheckDrawer profile={profile} onClose={closeOver} onAddAsExpense={() => openOver({ newExpense: true })} />}
      {search.moveExpense && canMove && (
        <MoveExpenseDrawer
          profile={profile}
          expenseId={search.moveExpense}
          onClose={closeOver}
          onMoved={(target) => {
            dropRecord(search.moveExpense);
            movedToast(target, search.moveExpense!);
          }}
        />
      )}
    </>
  );
}

/** To pay is the open bills; spent is this month's, both narrowed by what narrows them on the server (supplier, category, project). */
function useExpensesTotals(profile: HostedProfile, filters: ExpensesFilters) {
  const { t, language } = useLanguage();
  const today = useMemo(() => todayInZone(profile.timezone), [profile.timezone]);
  const only = { ...(filters.vendorId ? { vendorId: filters.vendorId } : {}), ...(filters.categoryId ? { categoryId: filters.categoryId } : {}) };
  const ofProject = { ...(filters.projectId ? { projectId: filters.projectId } : {}), ...(filters.customerId ? { customerId: filters.customerId } : {}) };
  const withBills = Object.keys(ofProject).length === 0;
  const payables = usePayablesSummary(profile.id, withBills, only);
  // Under `expenses`, so every expense write reads it again.
  const spent = useQuery({ queryKey: profileKey(profile.id, 'expenses', 'spent', { ...only, ...ofProject }), queryFn: () => api.expenseSummary(profile.id, { ...only, ...ofProject }) });
  // Half a line would read as a whole one: the totals wait for both.
  if (filters.late) return payables.data ? lateTotals(payables.data.currencies, filters.currency, t('hosted.moneyPages.toPay')) : [];
  if (!spent.data || (withBills && !payables.data)) return [];
  return expensesTotals(withBills ? payables.data!.currencies : null, spent.data.currencies, filters.currency, { toPay: t('hosted.moneyPages.toPay'), spent: t('hosted.moneyPages.spentIn', { month: formatMonthName(today, language) }) });
}
