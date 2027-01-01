import type { Currency } from '../api/client';
import { HOSTED_CURRENCIES } from '../format/currencies';
import { PERIODS, type Period } from './reports';
import { BILL_FILTERS, type BillFilter } from './billRules';
import { backOf } from '../shell/youRoutes';
import { GUIDE_ID_SHAPE } from '../../content/guides/guideSchema';
import { isHelpFeature, type HelpFeature } from '../../content/guides/features';
import { orderedRange, RECEIPT_DATE_PRESETS, type ReceiptDatePreset } from '../lib/receiptDatePresets';

/**
 * One filters object per list view, kept in the URL's search params and updated
 * with `replace` (house rule: no history entry per keystroke, no rerender
 * storms). Each `parse*` turns whatever is in the URL into a valid model,
 * dropping values the server would refuse.
 */

type Raw = Record<string, unknown>;

/** The wire currencies a list can filter by -- derives from HOSTED_CURRENCIES (MUT-281) instead of its own copy. */
const CURRENCIES = HOSTED_CURRENCIES;
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value;
  if (typeof value === 'number') return String(value);
  return undefined;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

/** MUT-901: how a page writes its filters; `push` adds a history entry (Back restores the filters before it). */
export interface SearchWriteOptions {
  push?: boolean;
}

function id(value: unknown): string | undefined {
  const v = text(value);
  return v && UUID.test(v) ? v : undefined;
}

function day(value: unknown): string | undefined {
  const v = text(value);
  return v && CALENDAR_DATE.test(v) ? v : undefined;
}

function compact<T extends object>(model: T): T {
  return Object.fromEntries(Object.entries(model).filter(([, v]) => v !== undefined)) as T;
}

export interface OverviewFilters {
  currency?: Currency;
}
export const parseOverview = (raw: Raw): OverviewFilters => compact({ currency: oneOf(raw.currency, CURRENCIES) });

/**
 * Reports (MUT-175): the period, any day inside it, and the All-profiles switch
 * (DS4: off by default, so only `all` is ever written). A Year asked for before
 * stage 3 falls back to Month on the page, which knows the stage (DR27).
 */
export interface ReportsSearch {
  period?: Period;
  at?: string;
  scope?: 'all';
}
export const parseReports = (raw: Raw): ReportsSearch => compact({ period: oneOf(raw.period, PERIODS), at: day(raw.at), scope: raw.scope === 'all' ? ('all' as const) : undefined });

/**
 * The Glance (MUT-448, `/reports`): the period, any day inside it, and `back`, the profile page its corner icon was
 * pressed on (eng P2): the icon's second press returns there, and the shell keeps that profile (D8). `back` passes the
 * same check as the You island's (MUT-426 D7), so it never leaves the portal.
 */
export interface GlanceSearch {
  period?: Period;
  at?: string;
  back?: string;
}
export const parseGlance = (raw: Raw): GlanceSearch => compact({ period: oneOf(raw.period, PERIODS), at: day(raw.at), back: backOf(raw.back) });

export const CLIENT_STATES = ['owe', 'late'] as const;
export interface ClientsFilters {
  q?: string;
  /** MUT-2546: with the new navigation: who owes money, or who is late. Absent: everyone. */
  state?: (typeof CLIENT_STATES)[number];
  /** MUT-788: the add-client drawer, opened from Get started (`?newClient=1`). */
  newClient?: true;
}
export const parseClients = (raw: Raw): ClientsFilters => compact({ q: text(raw.q), state: oneOf(raw.state, CLIENT_STATES), newClient: flag(raw.newClient) });

export const RECEIVABLE_STATUSES = ['OPEN', 'SETTLED', 'ALL'] as const;
export type ReceivableStatusFilter = (typeof RECEIVABLE_STATUSES)[number];
export const DEFAULT_RECEIVABLE_STATUS: ReceivableStatusFilter = 'OPEN';

export interface ReceivableFilters {
  customerId?: string;
  projectId?: string;
  currency?: Currency;
  status?: ReceivableStatusFilter;
  dueFrom?: string;
  dueTo?: string;
}
export const parseReceivables = (raw: Raw): ReceivableFilters =>
  compact({
    customerId: id(raw.customerId),
    projectId: id(raw.projectId),
    currency: oneOf(raw.currency, CURRENCIES),
    status: oneOf(raw.status, RECEIVABLE_STATUSES),
    dueFrom: day(raw.dueFrom),
    dueTo: day(raw.dueTo),
  });

export const PAYMENT_STATUSES = ['ALL', 'POSTED', 'REVERSED'] as const;
export type PaymentStatusFilter = (typeof PAYMENT_STATUSES)[number];

export interface PaymentFilters {
  customerId?: string;
  /** MUT-1457 (projects_v2): the Project ▾ filter. */
  projectId?: string;
  status?: PaymentStatusFilter;
  receivedFrom?: string;
  receivedTo?: string;
  /** MUT-1415: `?toClear=1` shows the cheques still to clear in place of the table (Received › To clear). */
  toClear?: true;
}
export const parsePayments = (raw: Raw): PaymentFilters =>
  compact({
    customerId: id(raw.customerId),
    projectId: id(raw.projectId),
    status: oneOf(raw.status, PAYMENT_STATUSES),
    receivedFrom: day(raw.receivedFrom),
    receivedTo: day(raw.receivedTo),
    toClear: raw.toClear === '1' || raw.toClear === 1 || raw.toClear === true ? (true as const) : undefined,
  });

export interface ExpenseFilters {
  customerId?: string;
  /** MUT-1457 (projects_v2): the Project ▾ filter. */
  projectId?: string;
  categoryId?: string;
  currency?: Currency;
  from?: string;
  to?: string;
  /** Start the list at this expense (MUT-91): set by Show after a save the list didn't show. */
  anchor?: string;
  /** MUT-2539: the words typed and one supplier (Expenses with `portal_nav`). */
  q?: string;
  vendorId?: string;
}
export const parseExpenses = (raw: Raw): ExpenseFilters =>
  compact({
    customerId: id(raw.customerId),
    projectId: id(raw.projectId),
    categoryId: id(raw.categoryId),
    currency: oneOf(raw.currency, CURRENCIES),
    from: day(raw.from),
    to: day(raw.to),
    // Lowercased: the saved-flash store compares ids exactly, and the server's are lowercase (MUT-901).
    anchor: id(raw.anchor)?.toLowerCase(),
    q: text(raw.q),
    vendorId: id(raw.vendorId),
  });

/** MUT-1942: the one value of `by` (income drawer) and `paidBy` (expense drawer): the drawer opens on the Cheque method. */
export const ADD_BY_CHEQUE = 'cheque' as const;

/** The expense drawer's own URL state: `?expense=<id>` to edit, `?newExpense=1` to create, `?moveExpense=<id>` to move (MUT-589). */
export interface ExpenseDrawerSearch {
  expense?: string;
  newExpense?: true;
  moveExpense?: string;
  /** MUT-1652 (MUT-1650 D8): `?withoutReceipt=1` opens the Without receipt drawer over the list. */
  withoutReceipt?: true;
  /** MUT-574: `?allocationCheck=1` opens the Check an allocation number drawer over the list (the ✦ row). */
  allocationCheck?: true;
  /** MUT-1942: `?newExpense=1&paidBy=cheque` opens the new-expense drawer on Cheque (the ✦ corner's Cheque out). */
  paidBy?: typeof ADD_BY_CHEQUE;
  /** MUT-1457: `?newExpense=1&forProject=<id>` (a project page's Log expense) opens with that project set. */
  forProject?: string;
}
export const parseExpenseDrawer = (raw: Raw): ExpenseDrawerSearch =>
  compact({
    expense: id(raw.expense),
    newExpense: raw.newExpense === '1' || raw.newExpense === true ? true : undefined,
    moveExpense: id(raw.moveExpense),
    withoutReceipt: raw.withoutReceipt === '1' || raw.withoutReceipt === true ? true : undefined,
    allocationCheck: raw.allocationCheck === '1' || raw.allocationCheck === true ? true : undefined,
    paidBy: raw.newExpense !== undefined && raw.paidBy === ADD_BY_CHEQUE ? ADD_BY_CHEQUE : undefined,
    forProject: raw.newExpense !== undefined ? id(raw.forProject) : undefined,
  });

/** The /expenses route's full search: the list's own filters plus the drawer's open/edit state. */
export type ExpensesPageSearch = ExpenseFilters & ExpenseDrawerSearch;
export const parseExpensesPage = (raw: Raw): ExpensesPageSearch => ({ ...parseExpenses(raw), ...parseExpenseDrawer(raw) });

/**
 * MUT-1418: Expenses, one page at `/expenses` with `?view=review|bills|receipts|needs`. No key opens To review while
 * receipts wait, else Receipts. Receipts is the expenses list, `?layout=grid` its receipts gallery (MUT-1331). Each view
 * keeps the search of the list it was: the gallery's, the bills', the expenses' with their drawers.
 */
export const EXPENSE_VIEWS = ['review', 'documents', 'bills', 'receipts', 'needs', 'clear', 'categories'] as const;
export type ExpenseView = (typeof EXPENSE_VIEWS)[number];
export const EXPENSE_LAYOUTS = ['grid'] as const;

/** MUT-2070 (layout C): Documents' segment, `?state=`; no key is All. */
export const EXPENSE_DOC_STATES = ['all', 'to-pay', 'paid'] as const;
export type ExpenseDocState = (typeof EXPENSE_DOC_STATES)[number];

export type ExpensesViewSearch = { view?: ExpenseView; layout?: 'grid'; state?: ExpenseDocState; /** MUT-2595: the Expenses list's Late filter. */ late?: true; /** MUT-1519: By category's month. */ month?: string } & ExpensesPageSearch & ReceiptsPageSearch & BillsPageSearch;
export function parseExpensesViewPage(raw: Raw): ExpensesViewSearch {
  const view = oneOf(raw.view, EXPENSE_VIEWS);
  const layout = oneOf(raw.layout, EXPENSE_LAYOUTS);
  if (view === 'categories') return compact({ view, month: typeof raw.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.month) ? raw.month : undefined }) as ExpensesViewSearch;
  const own =
    view === 'bills'
      ? parseBillsPage(raw)
      : view === 'review' || layout === 'grid'
        ? parseReceiptsPage(raw)
        : view === 'needs'
          ? parseSupplierDate(raw)
          : view === 'documents'
            ? { ...parseExpensesPage(raw), ...pickBillDrawer(parseBillsPage(raw)) }
            : { ...parseExpensesPage(raw), ...parseReceiptsPage(raw), ...(view === undefined ? pickBillDrawer(parseBillsPage(raw)) : {}) };
  const state = view === 'documents' || view === undefined || view === 'bills' || view === 'receipts' ? oneOf(raw.state, EXPENSE_DOC_STATES) : undefined;
  const late = view === 'documents' || view === undefined ? flag(raw.late) : undefined;
  return compact({ view, layout: view === 'receipts' || view === 'documents' || view === undefined ? layout : undefined, state, late, ...own }) as ExpensesViewSearch;
}

export interface ConversionFilters {
  currency?: Currency;
  from?: string;
  to?: string;
  /** Start the list at this conversion (MUT-91): set by Show after a save the list didn't show. */
  anchor?: string;
}
export const parseConversions = (raw: Raw): ConversionFilters =>
  compact({
    currency: oneOf(raw.currency, CURRENCIES),
    from: day(raw.from),
    to: day(raw.to),
    // Lowercased: the saved-flash store compares ids exactly, and the server's are lowercase (MUT-901).
    anchor: id(raw.anchor)?.toLowerCase(),
  });

/** The conversions drawer's own URL state: `?conversion=<id>` to edit (MUT-194), `?newConversion=1` to create. */
export interface ConversionDrawerSearch {
  conversion?: string;
  newConversion?: true;
}
export const parseConversionDrawer = (raw: Raw): ConversionDrawerSearch =>
  compact({ conversion: id(raw.conversion), newConversion: raw.newConversion === '1' || raw.newConversion === true ? true : undefined });

/** A To review item's id: `<source>:<uuid>` (receipt, invoice, statement or inbox). */
const REVIEW_ITEM_ID = /^(receipt|invoice|statement|inbox):[0-9a-f-]{36}$/i;
function reviewItemId(value: unknown): string | undefined {
  const v = text(value);
  return v && REVIEW_ITEM_ID.test(v) ? v : undefined;
}

/** MUT-1491: To review's own search: the view (all, income, expenses). */
export interface ReviewPageSearch {
  view?: 'income' | 'expenses' | 'unknown' | 'statements';
  /** MUT-1630: the open item's id (`<source>:<uuid>`), the review drawer's URL key (`review` is the shell's own key). */
  item?: string;
}
export const parseReviewPage = (raw: Raw): ReviewPageSearch => compact({ view: oneOf(raw.view, ['income', 'expenses', 'unknown', 'statements'] as const), item: reviewItemId(raw.item) });

/**
 * MUT-2542: Waiting for you: the filter, and the row open over the list (`<source>:<id>`; a To review item keeps its own
 * id, `receipt:<uuid>`, so an old link needs only its filter). `view` narrows Check to one kind, as To review's did.
 */
export const WAITING_FILTER_KEYS = ['check', 'approve', 'documents', 'pay', 'messages', 'news'] as const;
export type WaitingFilterKey = (typeof WAITING_FILTER_KEYS)[number];
export interface WaitingPageSearch {
  filter?: WaitingFilterKey;
  /** MUT-2767: the section open beside the list (`to_issue`); one that isn't there opens the first. */
  section?: string;
  view?: ReviewPageSearch['view'];
  item?: string;
}
const WAITING_SECTION = /^[a-z][a-z0-9_]{2,30}$/;
const waitingSection = (value: unknown): string | undefined => {
  const v = text(value);
  return v && WAITING_SECTION.test(v) ? v : undefined;
};
const WAITING_ITEM_ID = /^[a-z][a-z0-9_]{2,30}:[\w:.-]{1,120}$/;
const waitingItemId = (value: unknown): string | undefined => {
  const v = text(value);
  return v && WAITING_ITEM_ID.test(v) ? v : undefined;
};
export const parseWaitingPage = (raw: Raw): WaitingPageSearch => {
  const filter = oneOf(raw.filter, WAITING_FILTER_KEYS);
  const section = waitingSection(raw.section);
  return compact({ filter, section, view: filter === 'check' || section === 'review' ? parseReviewPage(raw).view : undefined, item: waitingItemId(raw.item) });
};

/** The accountant's desk has its own filters over the same page (MUT-2542). */
export const DESK_WAITING_FILTER_KEYS = ['check', 'messages', 'vat', 'documents', 'clients'] as const;
export type DeskWaitingFilterKey = (typeof DESK_WAITING_FILTER_KEYS)[number];
export interface DeskWaitingSearch {
  filter?: DeskWaitingFilterKey;
  section?: string;
  item?: string;
}
export const parseDeskWaiting = (raw: Raw): DeskWaitingSearch => compact({ filter: oneOf(raw.filter, DESK_WAITING_FILTER_KEYS), section: waitingSection(raw.section), item: waitingItemId(raw.item) });

/** The /conversions route's full search: the list's own filters plus the drawer's open state. */
export type ConversionsPageSearch = ConversionFilters & ConversionDrawerSearch;
export const parseConversionsPage = (raw: Raw): ConversionsPageSearch => ({ ...parseConversions(raw), ...parseConversionDrawer(raw) });

/** Expenses › Groups (MUT-268, 1A): `?newGroup=1` opens New group. */
export interface GroupsPageSearch {
  newGroup?: true;
}
// TanStack parses `?newGroup=1` to the number 1
const one = (value: unknown): true | undefined => (value === '1' || value === 1 || value === true ? true : undefined);
export const parseGroupsPage = (raw: Raw): GroupsPageSearch => compact({ newGroup: one(raw.newGroup) });

/** MUT-1457 (ADR-475): Projects. `?newProject=1` opens New project; on a project's page `?edit=1` and `?add=1` open its drawers, `from=customer` says the crumb. */
export const parseProjectsPage = (raw: Raw): { newProject?: true } => compact({ newProject: one(raw.newProject) });
// MUT-2553: an entry opens, and a new one is recorded, over the project's page.
export const parseProjectPage = (raw: Raw): { from?: 'customer'; edit?: true; add?: true; show?: 'income' | 'expenses' } & ExpenseDrawerSearch & IncomeDrawerSearch => {
  const expense = parseExpenseDrawer(raw);
  const income = parseIncomeDrawer(raw);
  return {
    ...expense,
    ...income,
    // Either drawer may carry the project; each parser drops it without its own "new" key.
    ...compact({ forProject: expense.forProject ?? income.forProject }),
    ...compact({ from: oneOf(raw.from, ['customer'] as const), edit: one(raw.edit), add: one(raw.add), show: oneOf(raw.show, ['income', 'expenses'] as const) }),
  };
};

/** MUT-2612: the Matters page: the open matter, its chips and the drawers over it. */
export const parseMattersPage = (raw: Raw): { matter?: string; filter?: 'to-collect' | 'waiting'; show?: 'income' | 'expenses'; newMatter?: true } & ExpenseDrawerSearch & IncomeDrawerSearch => {
  const expense = parseExpenseDrawer(raw);
  const income = parseIncomeDrawer(raw);
  return {
    ...expense,
    ...income,
    ...compact({ forProject: expense.forProject ?? income.forProject }),
    ...compact({ matter: typeof raw.matter === 'string' && raw.matter ? raw.matter : undefined, filter: oneOf(raw.filter, ['to-collect', 'waiting'] as const), show: oneOf(raw.show, ['income', 'expenses'] as const), newMatter: one(raw.newMatter) }),
  };
};

/**
 * One group's page: the currency tab (5A), the category filter (13A; `none` is
 * Uncategorized, 23A) and its drawers, `?editGroup=1` and `?addToGroup=1`.
 */
export interface GroupDetailSearch {
  currency?: Currency;
  category?: string;
  editGroup?: true;
  addToGroup?: true;
  /** MUT-2553: a member open over the event. */
  expense?: string;
}
export const parseGroupDetail = (raw: Raw): GroupDetailSearch =>
  compact({
    currency: oneOf(raw.currency, CURRENCIES),
    category: raw.category === 'none' ? 'none' : id(raw.category),
    editGroup: one(raw.editGroup),
    addToGroup: one(raw.addToGroup),
    expense: id(raw.expense),
  });

/**
 * Expenses › Receipts (MUT-260 D1, A13): which receipts the gallery shows. To review is the default and is never
 * written to the URL; `all` sends no filter to the server.
 */
export const RECEIPT_STATUSES = ['to_review', 'filed', 'all'] as const;
export type ReceiptStatusFilter = (typeof RECEIPT_STATUSES)[number];
export const DEFAULT_RECEIPT_STATUS: ReceiptStatusFilter = 'to_review';
export const RECEIPT_SORTS = ['invoice_desc', 'invoice_asc'] as const;
export type ReceiptSort = (typeof RECEIPT_SORTS)[number];
export interface ReceiptsPageSearch {
  status?: Exclude<ReceiptStatusFilter, 'to_review'>;
  /** MUT-503: the receipt whose Move drawer is open. */
  move?: string;
  /** MUT-589: the expense (a filed receipt's) whose Move drawer is open. */
  moveExpense?: string;
  /** MUT-1334: Invoice date: a preset, `none` (No date yet), or a custom `invFrom`/`invTo`. */
  inv?: ReceiptDatePreset | 'none';
  invFrom?: string;
  invTo?: string;
  /** MUT-1334: Added (the upload date): a preset or a custom `addedFrom`/`addedTo`. */
  added?: ReceiptDatePreset;
  addedFrom?: string;
  addedTo?: string;
  /** MUT-1334: by invoice date only; absent = newest added first. */
  sort?: ReceiptSort;
}
/** A custom range with its ends the right way round; a preset (or `none`) wins over any dates beside it. */
function customRange(raw: Raw, fromKey: string, toKey: string): { from?: string; to?: string } {
  const { from, to } = orderedRange(day(raw[fromKey]), day(raw[toKey]));
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}
export const parseReceiptsPage = (raw: Raw): ReceiptsPageSearch => {
  const inv = raw.inv === 'none' ? 'none' : oneOf(raw.inv, RECEIPT_DATE_PRESETS);
  const added = oneOf(raw.added, RECEIPT_DATE_PRESETS);
  const invoiceDates = inv ? {} : customRange(raw, 'invFrom', 'invTo');
  const addedDates = added ? {} : customRange(raw, 'addedFrom', 'addedTo');
  return compact({
    status: raw.status === 'filed' || raw.status === 'all' ? raw.status : undefined,
    move: id(raw.move),
    moveExpense: id(raw.moveExpense),
    inv,
    invFrom: invoiceDates.from,
    invTo: invoiceDates.to,
    added,
    addedFrom: addedDates.from,
    addedTo: addedDates.to,
    sort: oneOf(raw.sort, RECEIPT_SORTS),
  });
};

/** MUT-509: Income › Invoices: the view (To review by default), the sheet's filter, and the invoice whose drawer is open. */
export interface InvoicesPageSearch {
  view?: 'registered' | 'all';
  filter?: 'attention' | 'matched' | 'new' | 'duplicates';
  invoice?: string;
  /** MUT-1297: the copies address's drawer is open (`?copies=1`). */
  copies?: 1;
}
export const parseInvoicesPage = (raw: Raw): InvoicesPageSearch =>
  compact({
    view: oneOf(raw.view, ['registered', 'all'] as const),
    filter: oneOf(raw.filter, ['attention', 'matched', 'new', 'duplicates'] as const),
    invoice: id(raw.invoice),
    copies: raw.copies === true || raw.copies === 1 || raw.copies === '1' || raw.copies === 'true' ? (1 as const) : undefined,
  });

/** MUT-503: a receipt's review page; `move` opens its Move drawer. MUT-309 (D1): `as=bill` files it as a bill (firm only). */
export interface ReceiptReviewSearch {
  move?: true;
  /** MUT-2070: `expense` is the person's choice to keep an expense where the review offered To pay (MUT-2029). */
  as?: 'bill' | 'expense';
}
export const parseReceiptReview = (raw: Raw): ReceiptReviewSearch =>
  compact({ move: raw.move === true || raw.move === 'true' ? true : undefined, as: raw.as === 'bill' || raw.as === 'expense' ? raw.as : undefined });

/**
 * MUT-309: Spent › Bills. The list's filter and currency, plus the bill drawer's state: `bill` opens one, `billPane`
 * swaps its pane (pay, edit, credit: MUT-1809's Apply credit), `newBill` adds one.
 */
export const BILL_PANES = ['pay', 'edit', 'credit'] as const;
export type BillPane = (typeof BILL_PANES)[number];
export interface BillsPageSearch extends SupplierDateFilters {
  status?: BillFilter;
  currency?: Currency;
  bill?: string;
  billPane?: BillPane;
  newBill?: true;
}
/** MUT-2070: the bill drawer's own keys, for a list that opens bills without being the Bills list. */
export const pickBillDrawer = ({ bill, billPane, newBill }: BillsPageSearch): Pick<BillsPageSearch, 'bill' | 'billPane' | 'newBill'> => compact({ bill, billPane, newBill });
export const parseBillsPage = (raw: Raw): BillsPageSearch =>
  compact({
    status: oneOf(raw.status, BILL_FILTERS),
    currency: oneOf(raw.currency, CURRENCIES),
    bill: id(raw.bill),
    billPane: oneOf(raw.billPane, BILL_PANES),
    newBill: one(raw.newBill),
    ...parseSupplierDate(raw),
  });

/**
 * MUT-1423: the Supplier and Date (from–to) filters Bills and Needs receipt share, kept in the URL. `supplier` is the
 * supplier's name as the row shows it; Date is the bill's due date on Bills and the expense's date on Needs receipt.
 */
export interface SupplierDateFilters {
  supplier?: string;
  from?: string;
  to?: string;
}
export const parseSupplierDate = (raw: Raw): SupplierDateFilters =>
  compact({ supplier: typeof raw.supplier === 'string' && raw.supplier.trim() ? raw.supplier.trim().slice(0, 120) : undefined, from: day(raw.from), to: day(raw.to) });
export type NeedsPageSearch = SupplierDateFilters;

export const INCOME_KINDS = ['received', 'owed'] as const;

/**
 * The income drawers' own URL state (MUT-133): `?newIncome=received|owed` opens
 * Add income, `?settle=<receivableId>` opens Record payment. MUT-224 adds the
 * re-date drawers: `?income=<receivableId>` (an Owed entry) and
 * `?payment=<paymentId>` (a payment the person recorded). Pages own it,
 * beside (never inside) a list's filters, so it can never enter a list's query
 * key (eng review R1). Ignored where the gate offers no income writes.
 * MUT-1025: `?settleClient=<currency>` opens Record payment for several of the
 * client's entries in that currency (client detail only). MUT-412: `&applyPayment=<paymentId>` beside it makes that
 * drawer apply money received earlier (the source is that payment).
 */
export interface IncomeDrawerSearch {
  newIncome?: (typeof INCOME_KINDS)[number];
  settle?: string;
  settleClient?: (typeof CURRENCIES)[number];
  applyPayment?: string;
  income?: string;
  payment?: string;
  /** MUT-1662: `?writeOff=<receivableId>` opens Won't be paid for that owed entry. */
  writeOff?: string;
  /** MUT-1942: `?newIncome=received&by=cheque` opens Add income on the Cheque method (the ✦ corner's Cheque in). */
  by?: typeof ADD_BY_CHEQUE;
  /** MUT-1457: `?newIncome=received&forProject=<id>` (a project page's Record income) opens with that project set. */
  forProject?: string;
}
export const parseIncomeDrawer = (raw: Raw): IncomeDrawerSearch =>
  compact({
    newIncome: oneOf(raw.newIncome, INCOME_KINDS),
    settle: id(raw.settle),
    settleClient: oneOf(raw.settleClient, CURRENCIES),
    applyPayment: id(raw.applyPayment),
    income: id(raw.income),
    payment: id(raw.payment),
    writeOff: id(raw.writeOff),
    by: raw.by === ADD_BY_CHEQUE ? ADD_BY_CHEQUE : undefined,
    forProject: raw.newIncome !== undefined ? id(raw.forProject) : undefined,
  });

export type ReceivablesPageSearch = ReceivableFilters & IncomeDrawerSearch;
export const parseReceivablesPage = (raw: Raw): ReceivablesPageSearch => ({ ...parseReceivables(raw), ...parseIncomeDrawer(raw) });

export type PaymentsPageSearch = PaymentFilters & IncomeDrawerSearch;
export const parsePaymentsPage = (raw: Raw): PaymentsPageSearch => ({ ...parsePayments(raw), ...parseIncomeDrawer(raw) });

/**
 * MUT-1594 / MUT-1596 / MUT-1593 (epic MUT-1585): the issued documents list's state in the URL, on Income's Documents view
 * and on a client's Documents tab: one state chip, the Not sent toggle, the search, the sort, a month and the open document.
 * Defaults (All, newest first, all months) carry no key, so Back, reload and a pasted link reproduce the list.
 */
export const DOC_STATES = ['unpaid', 'overdue', 'paid', 'cancelled'] as const;
export type DocState = (typeof DOC_STATES)[number];
export const DOC_SORTS = ['date_desc', 'date_asc', 'amount_desc', 'amount_asc'] as const;
export type DocSort = (typeof DOC_SORTS)[number];
export const DEFAULT_DOC_SORT: DocSort = 'date_desc';
/** MUT-2030 (layout C): Income's Documents segment on a business profile, `?state=`; no key is All. */
export const INCOME_DOC_STATES = ['all', 'to-collect', 'collected'] as const;
export type IncomeDocState = (typeof INCOME_DOC_STATES)[number];
/** MUT-1975: a quote's states, as the list's `quoteState` names them. */
export const QUOTE_STATES = ['open', 'partly', 'converted', 'expired', 'cancelled'] as const;
export type QuoteState = (typeof QUOTE_STATES)[number];

export interface DocumentsListSearch {
  /** The older table's chip (unpaid, overdue, paid, cancelled), or layout C's segment (to-collect, collected). */
  state?: DocState | Exclude<IncomeDocState, 'all'> | 'to-review' | 'to-issue' | 'written-off' | 'reversed';
  /** MUT-1975: the Quotes chip (quotes only; the payment chips don't apply), and a quote state within it. */
  quotes?: true;
  quoteState?: QuoteState;
  /** MUT-2214: with the Quotes chip, only the accepted ones (QUOTE_ACCEPT). */
  accepted?: true;
  /** MUT-2171: the Delivery notes chip (only the type DELIVERY_NOTE; the payment chips don't apply to a note). */
  notes?: true;
  notSent?: true;
  q?: string;
  sort?: Exclude<DocSort, 'date_desc'>;
  /** YYYY-MM */
  month?: string;
  /** The document open in the panel. */
  doc?: string;
}
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const parseDocumentsList = (raw: Raw): DocumentsListSearch =>
  compact({
    state: oneOf(raw.state, DOC_STATES) ?? oneOf(raw.state, ['to-collect', 'collected', 'to-issue', 'written-off', 'reversed'] as const),
    quotes: flag(raw.quotes),
    quoteState: flag(raw.quotes) ? oneOf(raw.quoteState, QUOTE_STATES) : undefined,
    accepted: flag(raw.quotes) ? flag(raw.accepted) : undefined,
    notes: flag(raw.quotes) ? undefined : flag(raw.notes),
    notSent: flag(raw.notSent),
    q: typeof raw.q === 'string' && raw.q.trim() ? raw.q.trim().slice(0, 100) : undefined,
    sort: oneOf(raw.sort, DOC_SORTS.slice(1) as readonly Exclude<DocSort, 'date_desc'>[]),
    month: typeof raw.month === 'string' && MONTH.test(raw.month) ? raw.month : undefined,
    doc: id(raw.doc),
  });
/** A month's first and last day (YYYY-MM-DD): the API's `from` and `to`. */
export function monthBounds(month: string): { from: string; to: string } {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/**
 * MUT-1413: Income is one page at `/owed` and its views are `?view=`. Owed (the default, so it has no key) · Received ·
 * To issue · Documents. Owed and Received keep their own list filters (their `status` words differ), the other two have
 * none, and every view carries the income drawers.
 */
export const INCOME_VIEWS = ['owed', 'received', 'to-issue', 'documents'] as const;
export type IncomeView = (typeof INCOME_VIEWS)[number];
export const DEFAULT_INCOME_VIEW: IncomeView = 'owed';

/** MUT-2539: the types Income's Type filter offers. A quote is never income (its page is MUT-2545). */
export const INCOME_DOC_TYPES = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'PAYMENT_REQUEST', 'RECEIPT', 'CREDIT_NOTE', 'DELIVERY_NOTE'] as const;
export type IncomeDocType = (typeof INCOME_DOC_TYPES)[number];
/** MUT-2539: the filters of Income's list with `portal_nav`, beside the documents list's own (state, q, notSent, doc). */
export interface IncomeListFilters {
  customerId?: string;
  projectId?: string;
  currency?: Currency;
  from?: string;
  to?: string;
  docType?: IncomeDocType;
  /** Issued in another program. */
  external?: true;
  /** Past its due date. */
  late?: true;
  /** MUT-2799: only the documents still without an allocation number. */
  noNumber?: true;
}
export const parseIncomeList = (raw: Raw): IncomeListFilters =>
  compact({
    customerId: id(raw.customerId),
    projectId: id(raw.projectId),
    currency: oneOf(raw.currency, CURRENCIES),
    from: day(raw.from),
    to: day(raw.to),
    docType: oneOf(raw.docType, INCOME_DOC_TYPES),
    external: flag(raw.external),
    late: flag(raw.late),
    noNumber: flag(raw.noNumber),
  });

/** MUT-2227: `?state=to-review` is the State filter's To review, in place: the inbox's keys (invoice, filter, copies) or the review list's `item`. */
export type IncomeToReviewSearch = Omit<InvoicesPageSearch, 'view'> & { item?: string };
export type IncomePageSearch = IncomeDrawerSearch & IncomeToReviewSearch & { view?: IncomeView } & Omit<ReceivableFilters, 'status'> &
  Omit<PaymentFilters, 'status'> & { status?: ReceivableStatusFilter | PaymentStatusFilter } & {
    /** MUT-1652 (MUT-1650 D9): `?withoutDocument=1` opens the Without document drawer over Documents. */
    withoutDocument?: true;
    /** MUT-1662: `?writtenOff=1` opens the Written off drawer over Owed. */
    writtenOff?: true;
  } & DocumentsListSearch & IncomeListFilters;
export const parseIncomeView = (raw: Raw): IncomeView => oneOf(raw.view, INCOME_VIEWS) ?? DEFAULT_INCOME_VIEW;
export function parseIncomePage(raw: Raw): IncomePageSearch {
  const view = parseIncomeView(raw);
  if (view === 'documents' && raw.state === 'to-review') {
    const { view: _inboxView, ...inbox } = parseInvoicesPage(raw); // eslint-disable-line @typescript-eslint/no-unused-vars
    return compact({ view, state: 'to-review', ...inbox, item: id(raw.item), ...parseIncomeDrawer(raw) }) as IncomePageSearch;
  }
  const own = view === 'owed' ? { ...parseReceivables(raw), late: flag(raw.late), writtenOff: raw.writtenOff === '1' || raw.writtenOff === true ? (true as const) : undefined } : view === 'received' ? parsePayments(raw) : view === 'documents' ? { ...parseIncomeList(raw), ...parseDocumentsList(raw), withoutDocument: raw.withoutDocument === '1' || raw.withoutDocument === true ? (true as const) : undefined } : {};
  // MUT-2073: a bare address is Income's own opening view (Documents on a business profile); `?view=owed` is kept, it is what an old Receivables link names.
  return compact({ view: view === DEFAULT_INCOME_VIEW && raw.view !== DEFAULT_INCOME_VIEW ? undefined : view, ...own, ...parseIncomeDrawer(raw) }) as IncomePageSearch;
}

/** Splits a page's search into the list's filters and the drawer state, so the list never sees the latter. */
export function splitIncomeDrawer<T extends IncomeDrawerSearch>(search: T): { filters: Omit<T, keyof IncomeDrawerSearch>; drawer: IncomeDrawerSearch } {
  const { newIncome, settle, settleClient, applyPayment, income, payment, writeOff, by, forProject, ...filters } = search;
  return { filters, drawer: compact({ newIncome, settle, settleClient, applyPayment, income, payment, writeOff, by, forProject }) };
}

export const DOCUMENT_KINDS = ['INVOICE', 'RECEIPT', 'OTHER'] as const;

export interface DocumentFilters {
  customerId?: string;
  kind?: (typeof DOCUMENT_KINDS)[number];
}
export const parseDocuments = (raw: Raw): DocumentFilters => compact({ customerId: id(raw.customerId), kind: oneOf(raw.kind, DOCUMENT_KINDS) });

/** MUT-664: Ledger card (the default) | Documents | Details, as on the approved board. MUT-2253 (pick A): Matters, read-only. */
export const CLIENT_TABS = ['ledger', 'documents', 'matters', 'malafat', 'details'] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];
/** Links from before MUT-664 keep working: the receivables and payments tabs folded into the ledger card, summary is Details. */
const LEGACY_CLIENT_TABS: Record<string, ClientTab> = { summary: 'details', receivables: 'ledger', payments: 'ledger' };
const clientTab = (raw: unknown): ClientTab | undefined => oneOf(raw, CLIENT_TABS) ?? (typeof raw === 'string' ? LEGACY_CLIENT_TABS[raw] : undefined);
/** The ledger card's period: everything, this month, the last three months, this year. */
export const LEDGER_PERIODS = ['all', 'month', 'quarter', 'year'] as const;
export type LedgerPeriod = (typeof LEDGER_PERIODS)[number];

/** Client detail: the tab, plus the filters of whichever list it shows (the client itself is fixed). */
/** MUT-9: `statement` is the statement drawer's key (`?statement=true`), beside the filters, never in them. */
export type ClientDetailSearch = { tab?: ClientTab; period?: LedgerPeriod; statement?: true; matter?: string; newProject?: true } & Omit<ReceivableFilters, 'customerId'> & Omit<PaymentFilters, 'customerId' | 'status'> & {
    paymentStatus?: PaymentStatusFilter;
    kind?: DocumentFilters['kind'];
  } & DocumentsListSearch & IncomeDrawerSearch;
export const parseClientDetail = (raw: Raw): ClientDetailSearch =>
  compact({
    tab: clientTab(raw.tab),
    period: oneOf(raw.period, LEDGER_PERIODS),
    statement: flag(raw.statement),
    matter: id(raw.matter),
    newProject: one(raw.newProject),
    projectId: id(raw.projectId),
    currency: oneOf(raw.currency, CURRENCIES),
    status: oneOf(raw.status, RECEIVABLE_STATUSES),
    dueFrom: day(raw.dueFrom),
    dueTo: day(raw.dueTo),
    receivedFrom: day(raw.receivedFrom),
    receivedTo: day(raw.receivedTo),
    paymentStatus: oneOf(raw.paymentStatus, PAYMENT_STATUSES),
    kind: oneOf(raw.kind, DOCUMENT_KINDS),
    ...(clientTab(raw.tab) === 'documents' ? parseDocumentsList(raw) : {}),
    ...parseIncomeDrawer(raw),
  });

/** Whether any filter narrows the list (so an empty result means "nothing matches", not "nothing yet"). */
export function isNarrowed(filters: object, defaults: object = {}): boolean {
  return Object.entries(filters).some(([key, value]) => value !== undefined && (defaults as Raw)[key] !== value);
}

/**
 * The server's answer when a list's `anchor` names a record that is gone
 * (deleted, another profile's, a stale bookmark): a 404 with this reason, so it
 * is never mistaken for a removed profile. The list drops the anchor (MUT-91).
 */
export function isStaleAnchor(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('status' in error) || (error as { status: unknown }).status !== 404) return false;
  const details = (error as { details?: unknown }).details;
  return Boolean(details && typeof details === 'object' && (details as { reason?: unknown }).reason === 'ANCHOR_NOT_FOUND');
}

/**
 * The profile drawers' URL state (MUT-183, ADR-008): `?newProfile=true` opens
 * New profile, `?manageProfiles=true` the Manage list, `?editProfile=<id>` one
 * profile's edit pane. The shell owns them, on every page. TanStack carries
 * every raw key into each route's search, and pages feed theirs whole into
 * list query keys and `isNarrowed`, so the router strips these at the page
 * boundary with `omitShellOverlay` (the MUT-44 e0ed4fd lesson, shell-wide).
 */
export interface ProfileDrawerSearch {
  /** MUT-1389: the profile chip's sheet (`?profiles=1`); what the old You › Profiles address redirects to. */
  profiles?: true | 1;
  /** MUT-1430: the ✦ Special corner's menu (`?special=1`), so Back closes it. The menu is not a page. */
  special?: true | 1;
  /** MUT-2541: a form of the + menu over any page (`?create=expense`). It stays while a drawer opened from inside the form is over it (`clearOverlay`). */
  create?: string;
  /** MUT-2546: the search over any page (`?find=1`), so Back closes it. What is typed is never in the address. */
  find?: true | 1;
  /** MUT-2546: the record a search result opened over the page (`?found=expense:<id>`). Kept under a drawer opened from inside it, as `create` is. */
  found?: string;
  /** MUT-1935: the issue drawer over any page of a profile (`?issueDocument=1`), the ✦ corner's Issue document tile. */
  issueDocument?: true;
  /** MUT-1941: the Add invoices drawer over any page of a profile (`?addInvoices=1`), the ✦ corner's Invoice tile. */
  addInvoices?: true;
  newProfile?: true;
  manageProfiles?: true;
  editProfile?: string;
  /** MUT-604: the accountant's schedule drawer of one profile (`?schedule=<profileId>`). */
  schedule?: string;
  /** MUT-1409: the business profile's Business details drawer (`?businessDetails=<profileId>`). */
  businessDetails?: string;
  /** MUT-2420: a business's billing address drawer (`?billingAddress=<profileId>`). */
  billingAddress?: string;
  /** MUT-964: the expense category editor: `1` the list, `new` the New category pane, a category id its Edit pane. */
  categories?: string;
  /** MUT-237: the account menu's Change password drawer. Named here, not a separate registry, because this is the
   * shell's one shared overlay-key set — every page's `useReplaceSearch` (via `pickShellOverlay`) must carry it
   * forward across a filter change the same way it already does for the profile drawers. */
  changePassword?: true;
  /** MUT-286: the account menu's Your data drawer, carried the same way as Change password. */
  yourData?: true;
  /** MUT-362: the account menu's Billing drawer (signed in only); Stripe's return URLs open it too. */
  billing?: true;
  /** MUT-333: the account menu's Close my account drawer (signed in only). */
  closeAccount?: true;
  /** MUT-115: You › Account › Passkeys (signed in only, where passkeys work on this host). */
  passkeys?: true;
  /** MUT-415: Passkeys opened as the review after a password change or a recovery (`?passkeys=true&review=…`). */
  review?: 'password' | 'recovery';
  /** MUT-434: You › Account › Connect Claude (signed in, with agent_access). */
  connectClaude?: true;
  /** MUT-596: You › Account › Connected apps (signed in, where Malafat access is on). */
  connectedApps?: true;
  /** MUT-710: You › Account › Two-step sign-in (signed in); the issuing prompt opens it over the issue drawer. */
  twoFactor?: true;
  /** MUT-762: You › Account › Phone (signed in). */
  phone?: true;
  /** MUT-1075: Receipts by email (signed in; where the server has it on for the person). */
  emailReceipts?: true;
  /** MUT-755: the pilot Welcome, opened once per account by the shell (signed in, on a pilot). */
  pilotWelcome?: true;
  /** MUT-674: a guide in its drawer (`?guide=tax-authority`), on any page, signed in or out. The id is a guide file's name. */
  guide?: string;
  /** MUT-1243: Help for a feature in its drawer (`?help=expenses`), opened by the "?" in a page head or a record drawer head. */
  help?: HelpFeature;
  /**
   * MUT-1384 (alternative 2, "Ask on the page"): Ask for help in its drawer over any page (`?ask=help|guide|error`),
   * signed in where the server has support on, and signed out on the sign-in page. `askGuide` is the guide it came from,
   * `askError` the failed request's id, `askCategory` a topic chosen before it opened (a guide's How do I…, Ask again).
   */
  ask?: 'help' | 'guide' | 'error' | 'page';
  askGuide?: string;
  /** MUT-1243: the page or drawer whose "?" Help it was opened from (`?ask=page&askFeature=expenses`). */
  askFeature?: HelpFeature;
  askError?: string;
  askCategory?: SupportCategoryKey;
  /** MUT-1657: a question that starts with its subject written (`?askSubject=owners`: Owners' «To add a partner, message us»). */
  askSubject?: 'owners';
  /** MUT-1384: one of the person's support threads in its drawer (`?thread=<id>`), over any page; the mail's link lands here. */
  thread?: string;
  /** MUT-1712: the accountant's conversation with one client (`?talk=<profileId>`), over any page. */
  talk?: string;
  /** MUT-1712: the client's conversations on one profile (`?talks=<profileId>`), the list when there are 2+ accountants. */
  talks?: string;
  /** MUT-2439: a question about a record (`?inquiry=<threadId>`), the mail's and the lists' address; it goes on to the record. */
  inquiry?: string;
  /** MUT-2002 (MUT-1425 R2): an accountant's connection request in its accept drawer (`?request=<id>`), over any page; the push and the mail land here. */
  request?: string;
  /** MUT-2690: an accountant's document request in its drawer (`?asked=<id>`), over any page of the profile. */
  asked?: string;
  /**
   * MUT-362 DR2: the Subscribe step inside the Billing drawer, deep-linkable (MUT-361's locked screen opens it).
   * MUT-418: `welcome`, the first-run "Your 14-day free trial has started" step.
   */
  step?: 'subscribe' | 'switch' | 'cancel' | 'change';
  /** MUT-705 / MUT-734: the plan an Upgrade asked for: the Subscribe step or the Change plan pane opens on it. */
  billingPlan?: 'starter' | 'solo' | 'business' | 'firm';
  /** MUT-365: the billing period chosen on the website or the /signup picker: the Subscribe step opens on it. */
  billingInterval?: 'month' | 'year';
  /** MUT-362: how the person came back from Stripe Checkout (its success_url / cancel_url). */
  checkout?: 'success' | 'cancelled';
  /**
   * MUT-362: back from Stripe's Customer Portal (its return_url), where a change may not be mirrored yet. MUT-533: `card`
   * is back from its card form, so the past-due invoice is paid on the new card.
   */
  portal?: 'returned' | 'card';
  /** MUT-1106: the pilot-end mail (or WhatsApp link) that opened the portal, `?pilot_mail=<stage>`; counted once, never acted on. */
  pilot_mail?: 'd30' | 'd14' | 'd7' | 'd1' | 'end' | 'grace_over';
  /** MUT-2324: `?chase=<customerId>:<currency>`, the collections chase drawer. */
  chase?: string;
}
export const SHELL_OVERLAY_KEYS = ['profiles', 'special', 'create', 'find', 'found', 'issueDocument', 'addInvoices', 'newProfile', 'manageProfiles', 'editProfile', 'schedule', 'businessDetails', 'billingAddress', 'categories', 'changePassword', 'yourData', 'billing', 'closeAccount', 'passkeys', 'review', 'connectClaude', 'connectedApps', 'twoFactor', 'phone', 'emailReceipts', 'pilotWelcome', 'guide', 'help', 'askFeature', 'step', 'billingPlan', 'billingInterval', 'checkout', 'portal', 'pilot_mail', 'ask', 'askGuide', 'askError', 'askCategory', 'askSubject', 'thread', 'talk', 'talks', 'inquiry', 'request', 'asked', 'chase'] as const;

/** MUT-1384: the server's support categories (server/src/support/priority.ts), for `?askCategory=`. */
const SUPPORT_CATEGORY_KEYS = ['signin', 'money', 'tax_authority', 'security', 'how_to', 'billing', 'idea', 'other'] as const;
type SupportCategoryKey = (typeof SUPPORT_CATEGORY_KEYS)[number];
/** A server request id (`req_…` or a uuid): letters, digits, `_` and `-`, at most 100. Never shown, only sent back in a question. */
const requestId = (value: unknown): string | undefined => (typeof value === 'string' && /^[\w-]{1,100}$/.test(value) ? value : undefined);

/** MUT-674: a guide id is a lower-case slug (a guide file's name). Whether a guide with that id exists is the drawer's to say. */
const guideId = (value: unknown): string | undefined => (typeof value === 'string' && GUIDE_ID_SHAPE.test(value) ? value : undefined);

const flag = (value: unknown): true | undefined => (value === true || value === 'true' || value === 1 || value === '1' ? true : undefined);

/** MUT-768 (accountant channel): the drawers on the desk (`/client-books`): Add customer, and one customer's. */
export interface DeskSearch {
  newCustomer?: true;
  /** A customer's user id. */
  customer?: string;
  /** The Take card pane of that customer's drawer. */
  pane?: 'card';
  /** MUT-783: a client's VAT period drawer (the client's profile id). */
  vat?: string;
  /** MUT-1412: a client's drawer, key facts and Full details (the client's profile id). */
  client?: string;
  /** MUT-1412: the accountant's client-number ranges drawer. */
  ranges?: true;
  /** MUT-762: a client's contact drawer (the client's profile id): email, phone, the accountant's phone note. */
  contact?: string;
  /** MUT-583: the Partner tab (partners only; anyone else sees Clients). */
  view?: 'partner' | 'messages' | 'fees' | 'invites';
  /** MUT-2002 (MUT-1425 R2): the Invites tab's row a mail link opens (`?view=invites&invite=<id>`). */
  invite?: string;
  /** MUT-2002: the send drawer, Invite a client (`?inviteClient=true`), over the Clients or Invites tab. */
  inviteClient?: true;
  /** MUT-2002: an accountant's connection request in its accept drawer (`?request=<id>`); a person's, over any page. */
  request?: string;
  /** MUT-1730: a client's fee drawer on the Fees tab (the client's profile id). */
  fee?: string;
  /** MUT-982 (epic MUT-977): the Messages tab's part. */
  tab?: 'conversations' | 'scheduled' | 'sent' | 'templates';
  /** MUT-982: a template's editor: a template id, or `new`. */
  template?: string;
  /** MUT-983: the send drawer, and the template it starts from (a template id or `starter:<key>`). */
  send?: true;
  tpl?: string;
  /** MUT-983: one send's detail (a send id). */
  msg?: string;
  /** MUT-1818: the accountant's conversation with one client (the client's profile id), the shell's `?talk=` kept through a desk navigation. */
  talk?: string;
  /** MUT-2543: the desk's place, in the address so reload and Back find it: the state, VAT and filing filters, whose clients, the order, and the Invites and Conversations filters. Absent: the default. */
  show?: 'awaiting' | 'needcard' | 'active';
  vatStatus?: 'waiting' | 'sent' | 'filed';
  files?: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY';
  scope?: 'mine' | 'all';
  sort?: 'name' | 'number';
  invites?: 'in' | 'out';
  inbox?: 'unread' | 'waiting';
}
/** MUT-2543: only the keys that say where the desk stands, never a drawer or a tab. */
export const parseDeskPlace = (raw: Raw) =>
  compact({
    show: oneOf(raw.show, ['awaiting', 'needcard', 'active'] as const),
    vatStatus: oneOf(raw.vatStatus, ['waiting', 'sent', 'filed'] as const),
    files: oneOf(raw.files, ['MONTHLY', 'BIMONTHLY', 'YEARLY'] as const),
    scope: oneOf(raw.scope, ['mine', 'all'] as const),
    sort: oneOf(raw.sort, ['name', 'number'] as const),
    invites: oneOf(raw.invites, ['in', 'out'] as const),
    inbox: oneOf(raw.inbox, ['unread', 'waiting'] as const),
  });
export type DeskPlace = Pick<DeskSearch, 'show' | 'vatStatus' | 'files' | 'scope' | 'sort' | 'invites' | 'inbox'>;
const MESSAGE_TABS = ['conversations', 'scheduled', 'sent', 'templates'] as const;
export const parseDeskSearch = (raw: Raw): DeskSearch => {
  const view = raw.view === 'partner' ? ('partner' as const) : raw.view === 'messages' ? ('messages' as const) : raw.view === 'fees' ? ('fees' as const) : raw.view === 'invites' ? ('invites' as const) : undefined;
  const tab = MESSAGE_TABS.find((key) => key === raw.tab);
  return compact({
    newCustomer: flag(raw.newCustomer),
    invite: view === 'invites' ? id(raw.invite) : undefined,
    inviteClient: flag(raw.inviteClient),
    request: id(raw.request),
    customer: id(raw.customer),
    pane: raw.pane === 'card' ? ('card' as const) : undefined,
    vat: id(raw.vat),
    contact: id(raw.contact),
    client: id(raw.client),
    fee: view === 'fees' ? id(raw.fee) : undefined,
    ranges: flag(raw.ranges),
    view,
    tab: view === 'messages' ? tab ?? 'templates' : undefined,
    template: view === 'messages' ? (text(raw.template) === 'new' ? 'new' : id(raw.template)) : undefined,
    send: flag(raw.send),
    msg: view === 'messages' ? id(raw.msg) : undefined,
    talk: id(raw.talk),
    tpl: /^starter:[a-zA-Z]{1,40}$/.test(text(raw.tpl) ?? '') ? text(raw.tpl) : id(raw.tpl),
    ...parseDeskPlace(raw),
  });
};

/** MUT-964: `?categories=` is `1` (the list), `new`, or a category id; anything else opens nothing. */
export const CATEGORIES_LIST = '1';
export const CATEGORIES_NEW = 'new';
/** MUT-2139: the categories review (Get started › Review categories). */
export const CATEGORIES_REVIEW = 'review';
const categoriesPane = (value: unknown): string | undefined => (value === true || value === 'true' || value === 1 || value === CATEGORIES_LIST ? CATEGORIES_LIST : value === CATEGORIES_NEW ? CATEGORIES_NEW : value === CATEGORIES_REVIEW ? CATEGORIES_REVIEW : id(value));

const FOUND_SHAPE = /^[a-z_]{1,16}:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const parseProfileDrawer = (raw: Raw): ProfileDrawerSearch =>
  compact({
    profiles: flag(raw.profiles),
    special: flag(raw.special),
    create: typeof raw.create === 'string' && /^[a-z_]{1,24}$/.test(raw.create) ? raw.create : undefined,
    find: flag(raw.find),
    found: typeof raw.found === 'string' && FOUND_SHAPE.test(raw.found) ? raw.found : undefined,
    issueDocument: flag(raw.issueDocument),
    addInvoices: flag(raw.addInvoices),
    newProfile: flag(raw.newProfile),
    manageProfiles: flag(raw.manageProfiles),
    editProfile: id(raw.editProfile),
    schedule: id(raw.schedule),
    businessDetails: id(raw.businessDetails),
    billingAddress: id(raw.billingAddress),
    categories: categoriesPane(raw.categories),
    changePassword: flag(raw.changePassword),
    yourData: flag(raw.yourData),
    billing: flag(raw.billing),
    closeAccount: flag(raw.closeAccount),
    passkeys: flag(raw.passkeys),
    review: raw.review === 'password' || raw.review === 'recovery' ? raw.review : undefined,
    connectClaude: flag(raw.connectClaude),
    connectedApps: flag(raw.connectedApps),
    twoFactor: flag(raw.twoFactor),
    phone: flag(raw.phone),
    emailReceipts: flag(raw.emailReceipts),
    pilotWelcome: flag(raw.pilotWelcome),
    guide: guideId(raw.guide),
    help: isHelpFeature(raw.help) ? raw.help : undefined,
    ask: raw.ask === 'help' || raw.ask === 'guide' || raw.ask === 'error' || raw.ask === 'page' ? raw.ask : undefined,
    askFeature: isHelpFeature(raw.askFeature) ? raw.askFeature : undefined,
    askGuide: guideId(raw.askGuide),
    askError: requestId(raw.askError),
    askCategory: SUPPORT_CATEGORY_KEYS.find((key) => key === raw.askCategory),
    askSubject: raw.askSubject === 'owners' ? 'owners' : undefined,
    thread: id(raw.thread),
    talk: id(raw.talk),
    talks: id(raw.talks),
    inquiry: id(raw.inquiry),
    request: id(raw.request),
    asked: id(raw.asked),
    chase: typeof raw.chase === 'string' && /^[0-9a-f-]{36}:[A-Z]{3}$/i.test(raw.chase) ? raw.chase : undefined,
    step: raw.step === 'subscribe' || raw.step === 'switch' || raw.step === 'cancel' || raw.step === 'change' ? raw.step : undefined,
    billingPlan: raw.billingPlan === 'starter' || raw.billingPlan === 'solo' || raw.billingPlan === 'business' || raw.billingPlan === 'firm' ? raw.billingPlan : undefined,
    billingInterval: raw.billingInterval === 'month' || raw.billingInterval === 'year' ? raw.billingInterval : undefined,
    checkout: raw.checkout === 'success' || raw.checkout === 'cancelled' ? raw.checkout : undefined,
    portal: raw.portal === 'returned' || raw.portal === 'card' ? raw.portal : undefined,
    pilot_mail: raw.pilot_mail === 'd30' || raw.pilot_mail === 'd14' || raw.pilot_mail === 'd7' || raw.pilot_mail === 'd1' || raw.pilot_mail === 'end' || raw.pilot_mail === 'grace_over' ? raw.pilot_mail : undefined,
  });

/** A page's search without the shell's keys, so no list ever sees them. */
export function omitShellOverlay<T extends object>(search: T): T {
  const rest = { ...search } as Raw;
  for (const key of SHELL_OVERLAY_KEYS) delete rest[key];
  return rest as T;
}

/** The shell's own keys out of a raw search, so a page rewrite can carry them forward untouched. */
/** MUT-2541: what a shell drawer clears as it opens or closes: every overlay but the + form it may be standing on, which keeps what was typed. */
export function clearOverlay(search: Raw): Raw {
  return { ...omitShellOverlay(search), ...(search.create !== undefined ? { create: search.create } : {}), ...(search.found !== undefined ? { found: search.found } : {}) };
}

export function pickShellOverlay(search: Raw): Partial<ProfileDrawerSearch> {
  const picked: Raw = {};
  for (const key of SHELL_OVERLAY_KEYS) if (search[key] !== undefined) picked[key] = search[key];
  return picked as Partial<ProfileDrawerSearch>;
}

/**
 * Home (MUT-657): its view (`?view=in-out`; Receipts & to-dos has no key, so coming back opens it) and the income
 * drawer its Add income opens. Nothing else: a bare `?currency=` belongs to Owed (`legacyOwedSearch`).
 */
export interface HomeSearch extends IncomeDrawerSearch {
  view?: 'in-out';
}
export const parseHome = (raw: Raw): HomeSearch => compact({ view: raw.view === 'in-out' ? ('in-out' as const) : undefined, ...parseIncomeDrawer(raw) });

/**
 * MUT-657 (E-1): Owed's overview moved from the bare `/p/:id` to `/owed`, and `?currency=` was its only key, so a bare
 * address that carries one is an old Owed link. Its search for `/owed`: the currency and every shell key (a Stripe
 * return's `?checkout=`, `?billing=`, …); null when the address is home's.
 */
export function legacyOwedSearch(raw: Raw): (OverviewFilters & Partial<ProfileDrawerSearch>) | null {
  const currency = oneOf(raw.currency, CURRENCIES);
  return currency ? { ...pickShellOverlay(raw), currency } : null;
}

/**
 * MUT-2270 (epic MUT-2250, layout B): the reviewer's Reviews, `/client-books/reviews`. The open item is in the URL so Back
 * and refresh keep it; `via` says where he came from (the daily mail writes `via=email`), read once for the event.
 */
export interface ReviewsSearch {
  item?: string;
  tab?: 'history';
  via?: 'email' | 'pill' | 'account';
  /** You › Account › Name on reviewed pages: the pane shows the name step. */
  name?: true;
}
export const parseReviewsSearch = (raw: Raw): ReviewsSearch =>
  compact({ item: id(raw.item), name: flag(raw.name), tab: raw.tab === 'history' ? ('history' as const) : undefined, via: oneOf(raw.via, ['email', 'pill', 'account'] as const) });

/** MUT-2817: a month's page keeps the step that is open (`part`: `step` is the Billing drawer's), and the paper open in To review. */
export interface BooksMonthSearch {
  part?: 'review' | 'statements' | 'needs' | 'check' | 'close';
  item?: string;
}

export function parseBooksMonthSearch(search: Raw): BooksMonthSearch {
  const part = oneOf(search.part, ['review', 'statements', 'needs', 'check', 'close'] as const);
  const item = text(search.item);
  return { ...(part ? { part } : {}), ...(item ? { item } : {}) };
}
