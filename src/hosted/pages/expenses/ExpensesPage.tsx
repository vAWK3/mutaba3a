import type { SearchWriteOptions, BillsPageSearch, NeedsPageSearch, ExpensesPageSearch, ExpensesViewSearch, ReceiptsPageSearch } from '../../data/filters';
import { NeedsReceiptPage } from '../statements/NeedsReceiptPage';
import { BillsPage } from '../views/BillsList';
import { ExpensesList } from '../views/ExpensesList';
import { ReceiptsGallery } from '../views/ReceiptsGallery';
import { ToClearPage } from './ToClearPage';
import { useExpenseViewFacts } from './useExpenseViewFacts';
import { expenseViewShown, legacyDocumentState } from './expensesViews';
import { ExpenseDocumentsList } from '../views/ExpenseDocumentsList';
import { useExpenseViewOpened } from '../../analytics/expenseViewOpened';
import { useIsLocalMode } from '../../session/mode';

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
  const local = useIsLocalMode();
  // Until the receipts library has answered, a bare /expenses shows the expenses list (the library may be off).
  // The expense drawer lives on the expenses list: a link to one record (`?expense=`, `?newExpense=`, `?moveExpense=`, `?allocationCheck=`) opens there, not on To review.
  const drawerLink = Boolean(search.expense || search.newExpense || search.moveExpense || search.allocationCheck);
  const view = expenseViewShown(search.view ?? (drawerLink ? 'receipts' : undefined), facts);
  // MUT-2070: Documents has its own event (`money_list_viewed`); `expense_view_opened` keeps its four views.
  useExpenseViewOpened(facts.ready && view !== 'documents' ? view : null, local);
  const { view: _view, layout, ...rest } = search; // eslint-disable-line @typescript-eslint/no-unused-vars
  // Every write to the URL keeps the view the person chose (none while it is the default one) and the layout.
  const keep = (next: object, options?: SearchWriteOptions) => setSearch({ ...(search.view ? { view: search.view } : {}), ...(layout ? { layout } : {}), ...next } as ExpensesViewSearch, options);
  if (view === 'documents') {
    // An old Bills or Receipts link lands on its segment. The gallery (?layout=grid) is still the gallery.
    if (!(search.view === 'receipts' && layout === 'grid')) {
      const state = legacyDocumentState(search.view, search.state);
      return <ExpenseDocumentsList search={rest as ExpensesViewSearch} state={state} setSearch={keep} />;
    }
  }
  if (view === 'review' || (view === 'receipts' && layout === 'grid')) {
    return <ReceiptsGallery active={view} search={rest as ReceiptsPageSearch} setSearch={keep} />;
  }
  if (view === 'bills') return <BillsPage search={rest as BillsPageSearch} setSearch={keep} />;
  if (view === 'clear') return <ToClearPage />;
  if (view === 'needs') return <NeedsReceiptPage search={rest as NeedsPageSearch} setSearch={keep} />;
  return <ExpensesList filters={rest as ExpensesPageSearch} setFilters={keep} />;
}
