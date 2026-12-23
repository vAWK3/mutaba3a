import { useMemo, useState } from 'react';
import { ExportListButton } from '../../components/transfer/ExportListButton';
import { MadeInCaption } from '../../components/MadeInCaption';
import { useProfileDrawers } from '../../shell/ProfileDrawers';
import { useLanguage } from '../../../lib/i18n/core';
import { problemLine } from '../../lib/allocationProblem';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { EmptyGuide } from '../../components/emptyGuide/EmptyGuide';
import type { EmptyGuideState } from '../../components/emptyGuide/useEmptyGuide';
import { WaysToLog } from '../../components/WaysToLog';
import { useWaysToLog } from '../../components/waysRules';
import { useExpenseViewFacts } from '../expenses/useExpenseViewFacts';
import type { Currency, Customer, Expense, ExpenseFirstReceipt, ExpenseListItem } from '../../api/client';
import { BillChip, ExpenseThumb } from '../../components/documentFirst/ExpenseDocumentMark';
import { CategoryFilter, ClientFilter, DateFilter, FilterBar, MatterFilter } from '../../components/FilterControls';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView } from '../../components/QueryView';
import { AllocationCheckDrawer } from '../../components/AllocationCheckDrawer';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { MoveExpenseDrawer } from '../../components/MoveExpenseDrawer';
import { hasOtherProfiles, useExpenseMovedToast } from '../../components/useMovedToast';
import type { HostedProfile } from '../../api/client';
import { AnchoredNote, SavedNotice } from '../../components/SavedNotice';
import { useSavedFlashRows } from '../../../lib/useSavedFlash';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import { writerOf, type OfficeWriterOf } from '../client-books/clientBookWriteRules';
import { isNarrowed, type ExpensesPageSearch, type SearchWriteOptions } from '../../data/filters';
import { useCustomerDirectory, useProjectDirectory } from '../../data/queries';
import { useProjectsV2 } from '../../session/features';
import { useAnchoredList } from '../../data/anchoredList';
import { useExpenseCategories, useExpenses } from '../../data/expenseQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { saveFeedbackPreset } from '../../../lib/motion/saveFeedbackPreset';
import { canAddClient } from '../../data/incomeAffordances';
import { mayMoveExpensesFrom } from '../../data/profileRules';
import { mayOpenPath } from '../../data/roleAccess';
import { SecondWayIn } from '../../components/SecondWayIn';
import { NoMatch, PageHeader, ShowMore } from './shared';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { WithoutReceipt } from '../../components/documentFirst/WithoutReceipt';
import { isDocumentFirst } from '../../data/documentFirst';
import type { Language } from '../../../lib/i18n/types';

/**
 * Expenses (MUT-44): the portal's only write. List is read-only presentation
 * over the same shape as the other hosted lists; the drawer (create/edit) is
 * the actual write surface, opened via `?newExpense=1` / `?expense=<id>`.
 */

interface ExpenseRow {
  id: string;
  date: string;
  title: string;
  category: string;
  client: string;
  currency: Currency;
  amount: string;
  /** MUT-557: the server's flag (a Business ILS invoice with VAT above the threshold and no allocation number). */
  allocationNumberMissing: boolean;
  /** MUT-574: the last Tax Authority check the expense keeps; a problem shows as a badge. */
  allocationCheck: Expense['allocationCheck'];
  /** MUT-309 (S10): a bill payment posted it (read-only, "From bill"). */
  postedByBill: boolean;
  /** MUT-307 (DR7): waiting or rejected gets a pill; approved has none. */
  approval: Expense['approval'];
  /** MUT-312: dated in a closed month (a lavender Closed pill). */
  closed: boolean;
  madeIn: Expense['madeIn'];
  /** MUT-1664: the receipt the row shows (its thumbnail, a Bill chip when it is a bill). */
  firstReceipt: ExpenseFirstReceipt | null;
  /** MUT-1728: the accountant's office wrote or amended it. */
  writer: OfficeWriterOf | null;
}

function shape(
  items: ExpenseListItem[],
  categories: Map<string, { name: string }>,
  customers: Map<string, Customer>,
  language: Language,
  closedThrough: string | null,
  meUserId: string,
): ExpenseRow[] {
  return items.map((e) => ({
    id: e.id,
    date: formatDay(e.occurredOn, language),
    title: e.title ?? '—',
    category: (e.categoryId && categories.get(e.categoryId)?.name) ?? '—',
    client: (e.customerId && customers.get(e.customerId)?.name) ?? '—',
    currency: e.currency,
    amount: e.amount,
    allocationNumberMissing: e.allocationNumberMissing === true,
    allocationCheck: e.allocationCheck ?? null,
    postedByBill: Boolean(e.postedBy),
    approval: e.approval ?? 'APPROVED',
    closed: closedThrough !== null && e.occurredOn.slice(0, 7) <= closedThrough,
    madeIn: e.madeIn,
    firstReceipt: e.firstReceipt ?? null,
    writer: writerOf(e, meUserId),
  }));
}

export interface ExpensesListProps {
  filters: ExpensesPageSearch;
  setFilters: (next: ExpensesPageSearch, options?: SearchWriteOptions) => void;
}

export function ExpensesList({ filters, setFilters }: ExpensesListProps) {
  const profile = useProfile();
  // MUT-361: a read-only profile lists and opens expenses, but offers nothing to record, change or delete.
  const { writable } = useWriteGate();
  const { t, language } = useLanguage();
  // MUT-1652 (MUT-1650 D1, D5): a business profile lists only expenses with their document; a personal one lists them all.
  const documentFirst = isDocumentFirst(profile);
  const list = useExpenses(profile.id, filters, documentFirst);
  const categoriesQuery = useExpenseCategories(profile.id);
  const customers = useCustomerDirectory(profile.id);
  const projectsOn = useProjectsV2();
  const projectDirectory = useProjectDirectory(profile.id, undefined, 'all');
  const me = useMe();
  const local = useIsLocalMode();
  const movedToast = useExpenseMovedToast();
  const drawers = useProfileDrawers();
  // MUT-589: Move only for an owner of a profile Malafat doesn't feed, where there is somewhere to move to and this
  // profile may be written; never signed out (no library). Anyone else sees no Move at all.
  const canMove = writable && !local && mayMoveExpensesFrom(profile) && hasOtherProfiles(me, profile.id);

  const categoriesById = useMemo(
    () => new Map((categoriesQuery.data ?? []).map((c) => [c.id, c])),
    [categoriesQuery.data],
  );

  const rows = useMemo(
    () => (list.data && categoriesQuery.data && customers.data ? shape(list.data, categoriesById, customers.data, language, profile.closedThroughMonth ?? null, me.user.id) : undefined),
    [list.data, categoriesQuery.data, customers.data, categoriesById, language, profile.closedThroughMonth, me.user.id],
  );

  // After-save (MUT-91): the list claims a save once every query it renders
  // from has settled. A query in error counts as settled, so the notice still
  // confirms the write behind the Unreachable card (eng review D4).
  const queries = [list, categoriesQuery, customers];
  // A list in error shows no rows (QueryView), so its stale rows can't claim a save either.
  const listInError = queries.some((q) => q.isError);
  const ids = useMemo(() => (listInError ? [] : rows?.map((r) => r.id) ?? []), [rows, listInError]);
  const anchored = useAnchoredList(filters, setFilters, list.error, () => void list.refetch());
  // The list's own filters only: opening the drawer is not a filter change.
  const filtersKey = JSON.stringify({ ...filters, expense: undefined, newExpense: undefined, paidBy: undefined, withoutReceipt: undefined, allocationCheck: undefined, forProject: undefined });
  const flashed = useSavedFlashRows('hosted-expenses', ids, {
    isLoading: !rows && !queries.some((q) => q.isError),
    isFetching: queries.some((q) => q.isFetching),
  });

  const columns = useMemo<Column<ExpenseRow>[]>(
    () => [
      { key: 'date', phone: 'detail', header: t('hosted.expenses.columns.date'), cell: (r) => r.date },
      {
        key: 'title', phone: 'title',
        header: t('hosted.expenses.columns.title'),
        cell: (r) => (
          <>
            {r.firstReceipt && <ExpenseThumb profileId={profile.id} receipt={r.firstReceipt} />}
            {r.title}
            {r.writer && (
              <>
                {' '}
                <OfficeWroteMark writer={r.writer} />
              </>
            )}
            {r.firstReceipt?.kind === 'BILL' && (
              <>
                {' '}
                <BillChip receipt={r.firstReceipt} />
              </>
            )}
            {r.allocationNumberMissing && (
              <>
                {' '}
                <Badge variant="warning" size="sm" title={t('hosted.expenses.allocation.missing')} data-testid="expense-allocation-missing">
                  {t('hosted.expenses.allocation.badge')}
                </Badge>
              </>
            )}
            {problemLine(t, r.allocationCheck, language) && (
              <>
                {' '}
                <Badge variant="warning" size="sm" data-testid="expense-allocation-check">
                  {problemLine(t, r.allocationCheck, language)}
                </Badge>
              </>
            )}
            {r.postedByBill && (
              <>
                {' '}
                <Badge variant="neutral" size="sm" data-testid="expense-from-bill">
                  {t('hosted.bills.posted.badge')}
                </Badge>
              </>
            )}
            {r.approval !== 'APPROVED' && (
              <>
                {' '}
                <Badge variant={r.approval === 'REJECTED' ? 'overdue' : 'unpaid'} size="sm" data-testid={`expense-approval-${r.approval.toLowerCase()}`}>
                  {t(r.approval === 'REJECTED' ? 'hosted.approval.rejected' : 'hosted.approval.waiting')}
                </Badge>
              </>
            )}
            {r.closed && (
              <>
                {' '}
                <Badge variant="neutral" size="sm" className="hp-pill-closed" data-testid="expense-month-closed">
                  {t('hosted.close.closed')}
                </Badge>
              </>
            )}
            <MadeInCaption madeIn={r.madeIn} />
          </>
        ),
      },
      { key: 'category', header: t('hosted.expenses.columns.category'), cell: (r) => r.category },
      { key: 'client', header: t('hosted.expenses.columns.client'), cell: (r) => r.client },
      { key: 'amount', phone: 'amount', header: t('hosted.expenses.columns.amount'), numeric: true, cell: (r) => <DecimalAmount value={r.amount} currency={r.currency} /> },
    ],
    [t, language, profile.id],
  );

  const patch = (change: Partial<ExpensesPageSearch>) => setFilters({ ...filters, ...change });
  // MUT-1419: Type it on the empty page's ways opens the form itself; Record expense opens the ways first.
  const [typedFromWays, setTypedFromWays] = useState(false);
  const openNew = () => {
    setTypedFromWays(false);
    setFilters({ ...filters, newExpense: true, expense: undefined });
  };
  const openTyped = () => {
    setTypedFromWays(true);
    setFilters({ ...filters, newExpense: true, expense: undefined });
  };
  const openEdit = (row: ExpenseRow) => setFilters({ ...filters, expense: row.id, newExpense: undefined, paidBy: undefined });
  const closeDrawer = () => setFilters({ ...filters, expense: undefined, newExpense: undefined, paidBy: undefined, forProject: undefined });
  // An anchored list can't start at a record that no longer exists (the server would 404): drop the anchor with it.
  const openMove = (id: string) => setFilters({ ...filters, expense: undefined, newExpense: undefined, paidBy: undefined, moveExpense: id });
  const closeMove = () => setFilters({ ...filters, moveExpense: undefined });
  const afterMove = (target: HostedProfile) => {
    const id = filters.moveExpense;
    setFilters({ ...filters, moveExpense: undefined, anchor: filters.anchor === id ? undefined : filters.anchor });
    if (id) movedToast(target, id);
  };
  const afterDelete = (id: string) =>
    setFilters({ ...filters, expense: undefined, newExpense: undefined, paidBy: undefined, anchor: filters.anchor === id ? undefined : filters.anchor });

  const recordButton = writable ? (
    <Button variant="primary" size="sm" onClick={openNew}>
      {t('hosted.expenses.record')}
    </Button>
  ) : null;
  // MUT-1419: an empty page shows every way to log, once nothing waits in To review; a read-only profile has none to offer.
  const ways = useWaysToLog();
  const nothingWaiting = useExpenseViewFacts().toReview === 0;
  const emptyAction = writable && nothingWaiting ? <WaysToLog onType={openTyped} facts={ways} /> : recordButton;
  // MUT-1432: the guide row sits under the ways to act while they are what the page shows (loaded, nothing in it, no filter, nothing waiting).
  const narrowed = isNarrowed({ ...filters, withoutReceipt: undefined, allocationCheck: undefined }, { newExpense: undefined, paidBy: undefined, expense: undefined, moveExpense: undefined });
  const guideState: EmptyGuideState = !rows || narrowed || queries.some((q) => q.isPending || q.isError) ? 'unknown' : rows.length > 0 ? 'data' : writable && nothingWaiting ? 'empty' : 'unknown';
  // A `?newExpense` link on a read-only profile opens nothing (review R4).
  const creating = Boolean(filters.newExpense) && writable;

  return (
    <>
      <PageHeader help="expenses" title={t('hosted.destinations.expenses')}>
        {writable && (
          <button type="button" className="hp-link-button" onClick={drawers.openCategories}>
            {t('hosted.categories.title')}
          </button>
        )}
        {recordButton}
      </PageHeader>
      {/* MUT-596 + MUT-305: a person who cannot open Home (a submitter) never reaches the card there, so it sits here */}
      {!mayOpenPath(profile, `/p/${profile.id}`) && <SecondWayIn />}
      {/* MUT-268 (1A): Expenses · Groups under the one heading, Spent since MUT-424 (the tabs name the lists) */}
      <ExpensesNav active="receipts" layout="list" />
      <FilterBar>
        <ClientFilter value={filters.customerId} options={customers.data} onChange={(customerId) => patch({ customerId })} />
        {projectsOn && <MatterFilter value={filters.projectId} options={projectDirectory.data} onChange={(projectId) => patch({ projectId })} />}
        <CategoryFilter value={filters.categoryId} options={categoriesById} onChange={(categoryId) => patch({ categoryId })} />
        <DateFilter label={t('hosted.filters.from')} value={filters.from} onChange={(from) => patch({ from })} />
        <DateFilter label={t('hosted.filters.to')} value={filters.to} onChange={(to) => patch({ to })} />
        <ExportListButton profile={profile} list="expenses" filters={{ currency: filters.currency, categoryId: filters.categoryId, customerId: filters.customerId, ...(filters.projectId ? { projectId: filters.projectId } : {}), from: filters.from, to: filters.to, ...(documentFirst ? { receipt: 'with' } : {}) }} />
      </FilterBar>
      {filters.anchor && !anchored.staleAnchor && <AnchoredNote onShowLatest={anchored.showLatest} focusRequest={anchored.focusRequest} />}
      <QueryView
        queries={anchored.staleAnchor ? [] : queries}
        data={anchored.staleAnchor ? undefined : rows}
        isEmpty={(r) => r.length === 0}
        empty={
          isNarrowed({ ...filters, withoutReceipt: undefined, allocationCheck: undefined }, { newExpense: undefined, paidBy: undefined, expense: undefined, moveExpense: undefined }) ? (
            <NoMatch onClear={() => setFilters({})} />
          ) : (
            <Empty title={t('hosted.expenses.empty.title')} action={emptyAction} />
          )
        }
      >
        {(r) => (
          <>
            <HostedTable
              label={t('hosted.expenses.title')}
              columns={columns}
              rows={r}
              rowKey={(row) => row.id}
              onRowClick={openEdit}
              rowClassName={(row) => (flashed(row.id) ? 'row-flash' : undefined)}
            />
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      {/* MUT-1652 (D7): the list's last row, for the same period; it hides itself when empty. */}
      <WithoutReceipt
        period={{ from: filters.from, to: filters.to }}
        enabled={documentFirst}
        open={filters.withoutReceipt === true}
        onOpen={() => setFilters({ ...filters, withoutReceipt: true, expense: undefined, newExpense: undefined, paidBy: undefined })}
        onClose={() => setFilters({ ...filters, withoutReceipt: undefined })}
      />
      <EmptyGuide page="expenses" state={guideState} />
      <SavedNotice kind="expense" message={t('hosted.savedFlash.expenseSaved')} profileId={profile.id} onShow={anchored.show} anchor={filters.anchor} filtersKey={filtersKey} listInError={listInError && !anchored.staleAnchor} preset={saveFeedbackPreset(profile)} />
      {(creating || filters.expense) && (
        <ExpenseDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          mode={filters.expense ? 'edit' : 'create'}
          expenseId={filters.expense}
          initialProjectId={filters.forProject}
          onClose={closeDrawer}
          onDeleted={afterDelete}
          canAddClient={canAddClient(profile, writable)}
          readOnly={!writable}
          onCreated={(id) => setFilters({ ...filters, expense: id, newExpense: undefined, paidBy: undefined })}
          firm={profile.business}
          startTyping={typedFromWays}
          startPaidBy={filters.paidBy}
          submitter={profile.role === 'SUBMITTER'}
          approvalOn={profile.requireApproval}
          defaultCurrency={profile.defaultCurrency}
          onMove={canMove ? openMove : undefined}
        />
      )}
      {/* MUT-574: the ✦ row's Check an allocation number drawer; Add as expense swaps it for the new-expense drawer */}
      {filters.allocationCheck && writable && (
        <AllocationCheckDrawer
          profile={profile}
          onClose={() => setFilters({ ...filters, allocationCheck: undefined })}
          onAddAsExpense={() => {
            setTypedFromWays(true);
            setFilters({ ...filters, allocationCheck: undefined, newExpense: true, expense: undefined });
          }}
        />
      )}
      {filters.moveExpense && canMove && <MoveExpenseDrawer profile={profile} expenseId={filters.moveExpense} onClose={closeMove} onMoved={afterMove} />}
    </>
  );
}

export function ExpensesPage(props: ExpensesListProps) {
  return <ExpensesList {...props} />;
}
