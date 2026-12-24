import { Navigate } from '@tanstack/react-router';
import type { SearchWriteOptions, BillsPageSearch, NeedsPageSearch, ExpensesPageSearch, ExpensesViewSearch, ReceiptsPageSearch } from '../../data/filters';
import { NeedsReceiptPage } from '../statements/NeedsReceiptPage';
import { BillsPage } from '../views/BillsList';
import { ExpensesList } from '../views/ExpensesList';
import { ReceiptsGallery } from '../views/ReceiptsGallery';
import { ExpenseCategoriesPage } from './ExpenseCategoriesPage';
import { ToClearPage } from './ToClearPage';
import { useChequesPlace } from '../cheques/chequesPlace';
import { useExpenseViewFacts } from './useExpenseViewFacts';
import { expenseViewShown, legacyDocumentState } from './expensesViews';
import { ExpenseDocumentsList } from '../views/ExpenseDocumentsList';
import { useExpenseViewOpened } from '../../analytics/expenseViewOpened';
import { useReviewInbox } from '../../data/reviewQueries';
import { usePortalNav } from '../../session/features';
import { useProfile } from '../../session/me';
import { ExpensesListPage } from './ExpensesListPage';

/**
 * MUT-1418 (ADR-486): Expenses, one page at `/p/:id/expenses`. To review · Bills · Receipts · Needs receipt are its views
 * (`?view=`), each the list it was, drawn under the one heading and the one row of chips (`ExpensesNav`, which each list
 * draws itself). Receipts is the expenses list, and `?layout=grid` is the receipts gallery (MUT-1331) over the same
 * receipts: its preview, selection, filters and zip are the gallery's, unchanged. The old Receipts, Bills and Needs receipt
 * addresses redirect to their views (router).
 */
interface ExpensesPageProps {
  search: ExpensesViewSearch;
  setSearch: (next: ExpensesViewSearch, options?: SearchWriteOptions) => void;
}

export function ExpensesPage({ search, setSearch }: ExpensesPageProps) {
  const facts = useExpenseViewFacts();
  const profile = useProfile();
  const reviewOn = useReviewInbox();
  const chequesPlace = useChequesPlace(profile);
  const place = usePortalNav();
  // Until the receipts library has answered, a bare /expenses shows the expenses list (the library may be off).
  // The expense drawer lives on the expenses list: a link to one record (`?expense=`, `?newExpense=`, `?moveExpense=`, `?allocationCheck=`) opens there, not on To review.
  const drawerLink = Boolean(search.expense || search.newExpense || search.moveExpense || search.allocationCheck);
  const view = expenseViewShown(search.view ?? (drawerLink ? 'receipts' : undefined), facts);
  const { view: _view, layout, ...rest } = search; // eslint-disable-line @typescript-eslint/no-unused-vars
  useExpenseViewOpened(facts.ready ? view : null, layout === 'grid' && (view === 'documents' || view === 'receipts') ? 'grid' : 'list');
  // Every write to the URL keeps the view the person chose (none while it is the default one) and the layout.
  const keep = (next: object, options?: SearchWriteOptions) => setSearch({ ...(search.view ? { view: search.view } : {}), ...(layout ? { layout } : {}), ...next } as ExpensesViewSearch, options);
  // MUT-2549: with the Cheques page, the old To clear address opens its list to suppliers.
  if (search.view === 'clear' && chequesPlace) return <Navigate to={`/p/${profile.id}/cheques` as never} search={{ list: 'to' } as never} replace />;
  // MUT-2150: where To review is the inbox, the old receipts To review address (`?view=review`) opens it, filtered to expenses.
  if (search.view === 'review' && reviewOn) return <Navigate to={`/p/${profile.id}/review`} search={{ view: 'expenses' } as never} replace />;
  const grid = layout === 'grid' && (view === 'documents' || view === 'receipts');
  if (view === 'documents' && !grid) {
    // An old Bills or Receipts link lands on its segment.
    const state = legacyDocumentState(search.view, search.state);
    if (place) return <ExpensesListPage search={search} setSearch={setSearch} />;
    return <ExpenseDocumentsList search={rest as ExpensesViewSearch} state={state} setSearch={keep} />;
  }
  if (view === 'review' || grid) {
    return <ReceiptsGallery active={view === 'review' ? 'review' : view} search={rest as ReceiptsPageSearch} setSearch={keep} />;
  }
  if (view === 'bills') return <BillsPage search={rest as BillsPageSearch} setSearch={keep} />;
  if (view === 'clear') return <ToClearPage />;
  if (view === 'categories') return <ExpenseCategoriesPage month={search.month} setMonth={(month) => setSearch({ view: 'categories', month })} />;
  if (view === 'needs') return <NeedsReceiptPage search={rest as NeedsPageSearch} setSearch={keep} />;
  return <ExpensesList filters={rest as ExpensesPageSearch} setFilters={keep} />;
}
