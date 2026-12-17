import { useMemo } from 'react';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { BillDrawer } from '../../components/bills/BillDrawer';
import { NewBillDrawer } from '../../components/bills/NewBillDrawer';
import { BucketRow } from '../../components/documentFirst/BucketRow';
import { WithoutReceipt } from '../../components/documentFirst/WithoutReceipt';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { Scene } from '../../components/Scene';
import { trackExpenseBucketOpened, useExpenseListViewed } from '../../analytics/moneyLists';
import { billsWritable } from '../../data/billRules';
import { useBills } from '../../data/billQueries';
import { useNeedsReceipt } from '../../data/bankStatementQueries';
import { useExpenses } from '../../data/expenseQueries';
import { EXPENSE_DOC_STATES, type ExpenseDocState, type ExpensesViewSearch } from '../../data/filters';
import { issuingEligible, useIssuer } from '../../data/issuingQueries';
import { canAddClient } from '../../data/incomeAffordances';
import { useMeOrNull, useProfile, useWriteGate } from '../../session/me';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { useExpenseViewFacts } from '../expenses/useExpenseViewFacts';
import { bucketsShown, composeDocumentRows, needsBucketCurrencies, type DocumentRow } from '../expenses/expenseDocumentRows';
import { ExpenseDocumentRow, ExpenseDocumentsHead } from './ExpenseDocumentRow';
import { PageHeader, ShowMore } from './shared';
import './expenseDocuments.css';

/**
 * MUT-2070 (layout C): Expenses on a business profile with `business_terms`. One list of supplier documents, a segment
 * All · To pay · Paid: To pay is the bills not settled, Paid the expenses with their document, All the To pay rows then the Paid
 * rows (Basel's refinement A). After the list: the Needs receipt and Without receipt bucket rows (not on To pay). A To pay row
 * opens its bill (`?bill=`), a Paid row its expense (`?expense=`): the drawers the Bills and Expenses lists already have.
 */
export interface ExpenseDocumentsListProps {
  search: ExpensesViewSearch;
  state: ExpenseDocState;
  setSearch: (next: ExpensesViewSearch) => void;
}

export function ExpenseDocumentsList({ search, state, setSearch }: ExpenseDocumentsListProps) {
  const profile = useProfile();
  const me = useMeOrNull();
  const { t } = useLanguage();
  const tp = useTp();
  const { writable } = useWriteGate();
  const facts = useExpenseViewFacts();
  const canWrite = billsWritable(profile, writable);
  const wantBills = state !== 'paid';
  const wantPaid = state !== 'to-pay';
  const bills = useBills(profile.id, { status: undefined }, wantBills);
  const paid = useExpenses(profile.id, { from: search.from, to: search.to }, true, wantPaid);
  const exempt = useIssuer(profile.id, me !== null && issuingEligible(profile, me)).data?.dealerType === 'EXEMPT';
  const showVat = !exempt;
  useExpenseListViewed(state, true);

  const rows = useMemo<DocumentRow[] | undefined>(() => {
    if ((wantBills && !bills.data) || (wantPaid && !paid.data)) return undefined;
    return composeDocumentRows(state, bills.data ?? [], paid.data ?? []);
  }, [state, wantBills, wantPaid, bills.data, paid.data]);

  const patch = (change: Partial<ExpensesViewSearch>) => setSearch({ ...search, ...change });
  const closeDrawers = () => patch({ bill: undefined, billPane: undefined, newBill: undefined, expense: undefined, newExpense: undefined, paidBy: undefined, moveExpense: undefined });
  const open = (row: DocumentRow) => (row.source === 'bill' ? patch({ bill: row.id, billPane: undefined, expense: undefined }) : patch({ expense: row.id, bill: undefined, billPane: undefined }));
  const activeQueries = [...(wantBills ? [bills] : []), ...(wantPaid ? [paid] : [])];

  const segments = EXPENSE_DOC_STATES.map((value) => ({
    value,
    label: value === 'all' ? t('hosted.expenseDocuments.filter.all') : value === 'to-pay' ? t('hosted.bills.filter.open') : t('hosted.bills.filter.paid'),
  }));
  const addButton = canWrite ? (
    <Button variant="secondary" size="sm" onClick={() => patch({ newBill: true, bill: undefined, billPane: undefined })}>
      {t('hosted.bills.add')}
    </Button>
  ) : null;
  const recordButton = writable ? (
    <Button variant="primary" size="sm" onClick={() => patch({ newExpense: true, expense: undefined, bill: undefined, newBill: undefined })}>
      {t('hosted.expenses.record')}
    </Button>
  ) : null;
  const creating = Boolean(search.newExpense) && writable;
  const needsCount = facts.needs ?? 0;
  // Needs receipt's row names its count and what is waiting, per currency (the page reads every page of it).
  const needsList = useNeedsReceipt(profile.id, needsCount > 0 && bucketsShown(state));
  const needsCurrencies = useMemo(() => needsBucketCurrencies((needsList.data?.groups ?? []).flatMap((g) => g.items)), [needsList.data]);
  const moreBills = wantBills && bills.hasNextPage;
  const morePaid = wantPaid && paid.hasNextPage;

  return (
    <>
      <PageHeader help="expenses" title={t('hosted.destinations.expenses')}>
        {addButton}
        {recordButton}
      </PageHeader>
      <ExpensesNav active="documents" />
      <SegmentedTabs<ExpenseDocState>
        label={t('hosted.expenseDocuments.filter.label')}
        options={segments}
        value={state}
        onChange={(next) => patch({ state: next, bill: undefined, billPane: undefined, expense: undefined })}
      />
      <QueryView
        queries={activeQueries}
        data={rows}
        loading={<Skeleton rows={4} />}
        isEmpty={(r) => r.length === 0}
        empty={
          state === 'to-pay' ? (
            <Empty className="hp-bills-empty" art={<Scene name="bills-empty" size={160} motion="drop-in" />} title={t('hosted.expenseDocuments.empty.toPay')} />
          ) : (
            <Empty title={t('hosted.expenseDocuments.empty.all')} />
          )
        }
      >
        {(r) => (
          <>
            <section className="hp-xdoc-section" aria-label={t('hosted.expenseDocuments.table')}>
              <ul className={`hp-xdoc-list${showVat ? '' : ' hp-xdoc-list--no-vat'}`}>
                <li aria-hidden="true">
                  <ExpenseDocumentsHead showVat={showVat} dueLabel={state === 'to-pay'} />
                </li>
                {r.map((row) => (
                  <ExpenseDocumentRow key={row.key} row={row} showVat={showVat} onOpen={open} />
                ))}
              </ul>
            </section>
            <ShowMore hasMore={moreBills || morePaid} loading={bills.isFetchingNextPage || paid.isFetchingNextPage} onMore={() => void (moreBills ? bills.fetchNextPage() : paid.fetchNextPage())} />
          </>
        )}
      </QueryView>
      {bucketsShown(state) && (
        <>
          {needsCount > 0 && (
            <BucketRow
              kind="expense"
              label={t('hosted.documentFirst.needsReceipt')}
              countText={facts.needsText || tp('hosted.documentFirst.expensesCount', needsCount)}
              currencies={needsCurrencies}
              onOpen={() => {
                trackExpenseBucketOpened('needs_receipt');
                setSearch({ view: 'needs' } as ExpensesViewSearch);
              }}
            />
          )}
          <WithoutReceipt
            period={{ from: search.from, to: search.to }}
            enabled
            open={search.withoutReceipt === true}
            onOpen={() => {
              trackExpenseBucketOpened('without_receipt');
              patch({ withoutReceipt: true, expense: undefined, bill: undefined });
            }}
            onClose={() => patch({ withoutReceipt: undefined })}
          />
        </>
      )}
      {search.newBill && canWrite && <NewBillDrawer profile={profile} onClose={closeDrawers} onCreated={(id) => patch({ newBill: undefined, bill: id, billPane: undefined })} />}
      {search.bill && (
        <BillDrawer
          key={search.bill}
          profile={profile}
          billId={search.bill}
          pane={search.billPane}
          canWrite={canWrite}
          readOnly={!writable}
          onPane={(billPane) => patch({ billPane })}
          onClose={closeDrawers}
          onDeleted={closeDrawers}
        />
      )}
      {(creating || search.expense) && (
        <ExpenseDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          mode={search.expense ? 'edit' : 'create'}
          expenseId={search.expense}
          onCreated={(id) => patch({ expense: id, newExpense: undefined, paidBy: undefined })}
          onClose={closeDrawers}
          onDeleted={closeDrawers}
          canAddClient={canAddClient(profile, writable)}
          readOnly={!writable}
          firm={profile.business}
          submitter={profile.role === 'SUBMITTER'}
          approvalOn={profile.requireApproval}
          defaultCurrency={profile.defaultCurrency}
          startPaidBy={search.paidBy}
        />
      )}
    </>
  );
}
