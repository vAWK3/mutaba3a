import { IncomeQuestionPane } from './IncomeQuestionPane';
import { useInquiriesOn } from '../../inquiries/useInquiries';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type AccountantClientWithStats, type ClientRowWithPlan } from '../../api/client';
import { AccountantPlanLead, AccountantPlanOffer } from '../../components/AccountantPlanOffer';
import { Scene } from '../../components/Scene';
import { trackPortal } from '../../analytics/portalAnalytics';
import { useDocumentsZipJob } from '../../data/documentsZipJob';
import { PeriodDownloads } from '../../components/PeriodDownloads';
import { useBusinessTerms } from '../../i18n/BusinessTerms';
import { ClientBooksBalance } from './ClientBooksBalance';
import { EntriesTable, deskRow, type EntryRow } from '../../components/EntriesTable';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { DecimalAmount } from '../../format/DecimalAmount';
import { isClientGone, useRefreshClientBook, useClientBooks, useClientCategories, useClientEntries, useClientInvoices, useClientTotals, useForgetClient } from '../../data/clientBooksQueries';
import { ReceiptEmailDrawer } from '../../components/ReceiptEmailDrawer';
import { markEmailDoor } from '../../data/receiptEmailDoor';
import { useReceiptEmail } from '../../data/receiptEmailQueries';
import { ClientPayroll } from '../employees/ClientPayroll';
import { useClientVatPeriods } from '../../data/vatPeriodQueries';
import { PAYROLL_FEATURE } from '../employees/employeeRules';
import { useEmployees } from '../../data/payrollQueries';
import { usePortalNav } from '../../session/features';
import { useMe } from '../../session/me';
import { clientIdentityOn } from '../../data/taxIdentityRules';
import { useConversationDrawers } from '../../conversations/useConversationDrawers';
import { useConversationsOn } from '../../conversations/useConversations';
import { trackBookPanelOpened } from '../../analytics/clientBookAnalytics';
import { ClientBookPanel } from './ClientBookPanel';
import { ClientPeriodStrip } from './ClientPeriodStrip';
import { wholeDeskOrder } from './deskRules';
import { toTakeFirst, vatPeriodSearch } from './vatPeriodRules';
import { useBooksCheckAccess } from '../../data/booksCheckQueries';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { AddClientDrawer } from '../../components/AddClientDrawer';
import { IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import type { IncomeDrawerSearch } from '../../data/filters';
import { BudgetPage } from '../budget/BudgetPage';
import { useBudgetOn, useBudgets } from '../../data/budgetQueries';
import { clientBookProfile } from './clientBookProfile';
import { ClientBookCustomers } from './ClientBookCustomers';
import { EditCustomerDrawer } from './EditCustomerDrawer';
import { useSavedFlashStore, FLASH_MS } from '../../../lib/savedFlashStore';
import type { Customer } from '../../api/client';
import { useSavedFlashRows } from '../../../lib/useSavedFlash';
import { ClientBookBand } from './ClientBookBand';
import { ClientHolds } from './ClientHolds';
import { canWriteClient, nextToConfirm, readClientBookOrder, rememberClientBookOrder, stepOf, travelSide } from './clientBookWriteRules';
import { setBookTravel, setLastBook, takeBookTravel, type BookTravel } from './travel';
import { ClientDocumentsGallery } from './ClientDocumentsGallery';
import { ClientInvoices } from './ClientInvoices';
import { RequestsTab } from './requests/RequestsTab';
import { useRequestsTab } from './requests/useRequestsTab';
import { ClientWithoutReceipt } from './ClientWithoutReceipt';
import { ClientPayables } from './ClientPayables';
import { ClientReceiptPane } from './ClientReceiptPane';
import { LEDGER_FEATURE } from '../../data/ledgerFeature';
import { PeriodFilter } from './PeriodFilter';
import { useLedgerBooks, useRefetchLedger } from '../../data/ledgerQueries';
import { LedgerSide, LedgerView } from '../ledger/LedgerView';
import type { LedgerSource } from '../ledger/ledgerContext';
import { ledgerPeriod, sourceOpener } from '../ledger/ledgerPeriod';
import { useCanWriteEntries } from '../ledger/useCanWriteEntries';
import { useLedgerNav } from '../ledger/useLedgerNav';
import {
  DESK_PAGE,
  dayLabel,
  firstDay,
  lastDay,
  isEnded,
  monthOfDate,
  monthsBetween,
  periodLabel,
  periodOf,
  periodSearch,
  totalsOf,
  visibleRows,
  type BookPanelKey,
  type ClientBookSearch,
  type Period,
  isAccountantRole,
} from './clientBooksRules';
import { useShownName } from '../../data/businessName';

/**
 * `/client-books/$profileId` (MUT-562, layout C2/C3): one client's book, read-only. "{owner} · {profile}" with the
 * read-only line under it (AW2 = C); a steady side pane with the period (whole months), the type, the totals per
 * currency and the downloads; the entries table, a page of 100 at a time; a row's receipts in a pane. There is no
 * add, edit or delete anywhere (AC3), and the server refuses writes regardless (MUT-559). A read answering 404 means
 * the owner stopped sharing since the page opened: the "no longer shared" state.
 */

interface ClientBookPageProps {
  profileId: string;
  search: ClientBookSearch;
  setSearch: (next: ClientBookSearch) => void;
}

export function ClientBookPage({ profileId, search, setSearch }: ClientBookPageProps) {
  const books = useClientBooks();
  const client = books.data?.items.find((item) => item.profileId === profileId) ?? null;
  const nav = usePortalNav();
  // MUT-2543: the book opens on the VAT period, so that reading comes first
  const periodPending = useClientVatPeriods().isPending;
  const [gone, setGone] = useState(false);
  const forget = useForgetClient();
  const onGone = useMemo(
    () => () => {
      setGone(true);
      forget(profileId);
    },
    [forget, profileId],
  );

  if (books.isPending || (nav && periodPending)) return <Skeleton rows={6} />;
  if (books.isError) return <Unreachable onRetry={() => void books.refetch()} />;
  // Not on the list (removed, never shared) or ended: the same answer as a 404 mid-session
  if (gone || !client || isEnded(client)) return <NoLongerShared client={client} />;
  // MUT-565: past the free client books, a client opens only with the Accountant plan (gated on the field)
  if ((client as ClientRowWithPlan).needsPlan === true) return <NeedsPlan client={client} />;
  return <ClientBook client={client} search={search} setSearch={setSearch} onGone={onGone} />;
}

function NeedsPlan({ client }: { client: AccountantClientWithStats }) {
  const me = useMe();
  const bizName = useShownName();
  const { t } = useLanguage();
  return (
    <section className="hp-empty hp-client-gone" role="status">
      <h1>{t('hosted.clientBooks.needsPlanTitle', { profile: bizName(client) })}</h1>
      {isAccountantRole(me) && <AccountantPlanLead text={t('hosted.clientBooks.planPrompt', { count: 3 })} />}
      <AccountantPlanOffer returnPath={`/client-books/${client.profileId}`} place="client_books" />
      <Link to="/client-books" className="btn btn-secondary btn-md">
        {t('hosted.clientBooks.gone.back')}
      </Link>
    </section>
  );
}

function NoLongerShared({ client }: { client: AccountantClientWithStats | null }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const profile = client ? bizName(client) : '';
  return (
    <section className="hp-empty hp-client-gone" role="status">
      <Scene name="share-ended" motion="drop-in" />
      <h1>{t('hosted.clientBooks.gone.title')}</h1>
      <p>{client?.ownerName ? t('hosted.clientBooks.gone.body', { owner: client.ownerName, profile }) : t('hosted.clientBooks.gone.bodyNoOwner', { profile })}</p>
      <Link to="/client-books" className="btn btn-primary btn-md">
        {t('hosted.clientBooks.gone.back')}
      </Link>
    </section>
  );
}

function ClientBook({ client, search, setSearch, onGone }: { client: AccountantClientWithStats; search: ClientBookSearch; setSearch: (next: ClientBookSearch) => void; onGone: () => void }) {
  const bizName = useShownName();
  const { t, language, direction } = useLanguage();
  const [current] = useState(() => monthOfDate(new Date()));
  const profileId = client.profileId;
  // MUT-1288: the books, where the server names them to this accountant and answers for this client.
  const ledgerOn = useMe().user.features.includes(LEDGER_FEATURE);
  const ledgerDoor = useMemo(() => ({ kind: 'client' as const, profileId }), [profileId]);
  const hasLedger = useLedgerBooks(ledgerDoor, ledgerOn).isSuccess;
  const showLedger = hasLedger && search.view === 'ledger';
  const refetchLedger = useRefetchLedger(ledgerDoor);
  const ledgerNav = useLedgerNav();
  const vatPeriods = useClientVatPeriods();
  // MUT-1728: `canWrite` is published only while ACCOUNTANT_WRITE is on; absent keeps today's read-only book exactly.
  const office = client.canWrite !== undefined;
  const writes = canWriteClient(client);
  const books = useClientBooks();
  const nameOf = (id: string) => bizName(books.data?.items.find((item) => item.profileId === id) ?? { name: '' });
  const nav = usePortalNav();
  const me = useMe();
  const [order] = useState(() => {
    const kept = readClientBookOrder(me.user.id);
    // MUT-2543: a book opened from a link, a message or a search for one name still steps through every client
    return nav && stepOf(kept, profileId) === null ? wholeDeskOrder(books.data?.items ?? [], vatPeriods.data?.items ?? []) : kept;
  });
  useEffect(() => {
    if (nav) rememberClientBookOrder(order, me.user.id);
  }, [nav, order, me.user.id]);
  const step = stepOf(order, profileId);
  const [travel] = useState<BookTravel>(takeBookTravel);
  const refresh = useRefreshClientBook(profileId);
  // MUT-1323: the client's latest ended VAT period whose detailed VAT report the desk offers (null: not offered).
  const vatOffer = vatPeriods.data?.items.find((item) => item.profileId === profileId)?.vatDetailed ?? null;
  // MUT-1288: the books open on the last ended VAT period until a period is chosen; the rest of the book on this month.
  const periodChosen = Boolean(search.preset || search.from || search.to);
  const vatItemOf = (id: string) => {
    const item = vatPeriods.data?.items.find((one) => one.profileId === id);
    return item && toTakeFirst(item);
  };
  const vatItem = vatItemOf(profileId);
  const period = periodChosen ? periodOf(search, current) : showLedger ? ledgerPeriod(vatOffer, current) : nav && vatItem?.period ? periodOf(vatPeriodSearch(vatItem.period), current) : periodOf(search, current);
  // MUT-1173: the Documents zip of a period too large to stream is prepared in the background, per client and period.
  const documentsJob = useDocumentsZipJob(profileId, { from: period.from, to: period.to }, language, 'client_books');
  const canWriteEntries = useCanWriteEntries(ledgerDoor, writes, showLedger);
  const [drawer, setDrawer] = useState<{ mode: 'create' } | { mode: 'edit'; id: string } | null>(null);
  // MUT-1564: an address that names an expense (`?entry=`, a question's link) opens it in the office's own drawer too.
  const shownDrawer = drawer ?? (writes && search.entry ? { mode: 'edit' as const, id: search.entry } : null);
  const closeDrawer = () => {
    if (search.entry) setSearch({ ...search, entry: undefined });
    setDrawer(null);
    refresh();
    if (showLedger) void refetchLedger();
  };
  // MUT-1777: income and customers on the client's own profile, through the drawers the owner's pages use.
  const clientProfile = useMemo(() => clientBookProfile(client), [client]);
  const [incomeDrawer, setIncomeDrawer] = useState<IncomeDrawerSearch | null>(null);
  const closeIncome = () => {
    setIncomeDrawer(null);
    refresh();
    if (showLedger) void refetchLedger();
  };
  const [customerDrawer, setCustomerDrawer] = useState<{ mode: 'create' } | { mode: 'edit'; customer: Customer } | null>(null);
  const [flashedCustomer, setFlashedCustomer] = useState<string | null>(null);
  const flashCustomer = (id: string) => {
    setFlashedCustomer(id);
    window.setTimeout(() => setFlashedCustomer((current) => (current === id ? null : current)), FLASH_MS);
  };
  const entries = useClientEntries(profileId, period, search.kind);
  const totals = useClientTotals(profileId, period);
  const businessTerms = useBusinessTerms({ business: client.profileType === 'business' });
  const categories = useClientCategories(profileId);
  const receiptsOnly = search.receipts === 'only';
  // MUT-762 (Part B): the Invoices part exists only where the server lets this accountant read the client's invoices.
  const invoices = useClientInvoices(profileId, period);
  const hasInvoices = invoices.data?.available === true;
  const showInvoices = hasInvoices && search.view === 'invoices';
  // MUT-996: the Payroll part exists only where the server's PAYROLL flag names itself for this accountant and answers for this client.
  const payrollOn = useMe().user.features.includes(PAYROLL_FEATURE);
  const payrollDoor = useMemo(() => ({ kind: 'client' as const, profileId }), [profileId]);
  const hasPayroll = useEmployees(payrollDoor, payrollOn).isSuccess;
  const showPayroll = hasPayroll && search.view === 'payroll';
  const showCustomers = writes && search.view === 'customers';
  // MUT-1518 (ADR-743): the client's budget, prepared here and approved by its owner; `useBudgets` answers 404 where it is off.
  const hasBudget = useBudgets(profileId, useBudgetOn()).isSuccess;
  const showBudget = hasBudget && search.view === 'budget';
  // MUT-1850: asking this client for documents; nothing where Makhzan isn't on and nothing was ever asked.
  const hasRequests = useRequestsTab(profileId);
  const showRequests = hasRequests && search.view === 'documents';
  const booksCheckOn = useBooksCheckAccess() !== null;

  const goneError = [entries.error, totals.error].some(isClientGone);
  useEffect(() => {
    if (goneError) onGone();
  }, [goneError, onGone]);

  // "Only with a receipt" is filtered here, so a page can come back thin: keep loading until a page's worth shows
  const [target, setTarget] = useState(DESK_PAGE);
  const rows = useMemo(() => visibleRows(entries.data ?? [], receiptsOnly), [entries.data, receiptsOnly]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = entries;
  useEffect(() => {
    if (receiptsOnly && rows.length < target && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [receiptsOnly, rows.length, target, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const tableRows = useMemo(() => rows.map((entry) => deskRow(entry, categories.data)), [rows, categories.data]);
  const update = (patch: Partial<ClientBookSearch>) => setSearch({ ...search, ...patch });
  const setPeriod = (next: Period) => {
    setTarget(DESK_PAGE);
    setSearch({ ...withoutPeriod(search), ...periodSearch(next) });
  };
  // MUT-2543: beside the book, and the next client waiting
  const navigate = useNavigate();
  const { openTalk } = useConversationDrawers();
  const conversationsOn = useConversationsOn();
  const openPanel = (panel: BookPanelKey) => {
    trackBookPanelOpened(panel === 'ask' ? 'period' : panel);
    void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...prev, panel }), resetScroll: false } as never);
  };
  const closePanel = () => void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...prev, panel: undefined }), replace: true, resetScroll: false } as never);
  const nextId = nav ? nextToConfirm(order, profileId, (id) => vatItemOf(id)?.period?.state) : null;
  const goNext = (id: string) => {
    setBookTravel(travelSide('next', direction));
    setLastBook(id);
    // The section stays; the period is the next client's own
    void navigate({ to: '/client-books/$profileId', params: { profileId: id }, search: { ...(search.view ? { view: search.view } : {}), ...(search.layout ? { layout: search.layout } : {}) } as never });
  };
  const gallery = search.layout === 'gallery';
  const setLayout = (layout: 'table' | 'gallery') => {
    void trackPortal('client_documents_opened', { layout });
    update({ layout: layout === 'gallery' ? 'gallery' : undefined, entry: undefined, doc: undefined });
  };
  // MUT-1564: a read-only Received opens its own small pane, only for the question on it.
  const inquiriesOn = useInquiriesOn();
  const [incomePane, setIncomePane] = useState<EntryRow | null>(null);
  const openRow = (row: EntryRow) => (row.receiptRef ? update({ entry: row.receiptRef }) : row.incomeId && setIncomePane(row));
  // MUT-1728: with writing on, a row opens the normal expense drawer (edit, Delete at its start); income rows open nothing here.
  const openExpense = (row: EntryRow) => row.kind === 'expense' && row.receiptRef && setDrawer({ mode: 'edit', id: row.receiptRef });
  // MUT-1777: a received row opens its payment in the income drawers.
  const openWritable = (row: EntryRow) => (row.kind === 'expense' ? openExpense(row) : row.incomeId ? setIncomeDrawer({ payment: row.incomeId }) : undefined);
  // MUT-1288: the record behind a journal entry opens where it always does; a read-only grant has only the receipt pane.
  const openSource = ({ type, id }: LedgerSource) =>
    writes ? sourceOpener(type, id, (expenseId) => setDrawer({ mode: 'edit', id: expenseId }), setIncomeDrawer) : type === 'expense' ? () => update({ entry: id }) : null;
  const flashIds = useMemo(() => rows.flatMap((entry) => (entry.kind === 'expense' ? [entry.expense.id] : [entry.income.id])), [rows]);
  const flashed = useSavedFlashRows('hosted-client-book', flashIds, { isLoading: entries.isPending, isFetching: entries.isFetching });

  const ledgerDays = { from: firstDay(period.from), to: lastDay(period.to), label: periodLabel(period.from, period.to, language) };

  return (
    <div className="hp-desk hp-client-book" data-travel={String(travel)}>
      <header className="hp-page-header hp-client-book-head">
        {office || nav ? (
          <ClientBookBand profileId={profileId} name={bizName(client)} ownerName={client.ownerName} step={step} nameOf={nameOf} readOnly={writes ? null : office ? t('hosted.officeBook.readOnlyOff') : t('hosted.clientBooks.readOnly', { date: dayLabel(client.sharedSince, language) })} search={search as Record<string, unknown>} />
        ) : (
          <>
            <Link to="/client-books" className="hp-back">
              {t('hosted.clientBooks.back')}
            </Link>
            <h1>
              {client.ownerName ? (
                <>
                  <bdi dir="auto">{client.ownerName}</bdi> · <bdi dir="auto">{bizName(client)}</bdi>
                </>
              ) : (
                <bdi dir="auto">{bizName(client)}</bdi>
              )}
            </h1>
            <p className="hp-read-only-line">{t('hosted.clientBooks.readOnly', { date: dayLabel(client.sharedSince, language) })}</p>
          </>
        )}
        {/* MUT-1062: the client's books check, read-only, where the server has it on */}
        {booksCheckOn && (
          <Link to={`/client-books/${profileId}/check`} className="hp-link-button" data-testid="client-books-check-link">
            {t('hosted.booksCheck.title')}
          </Link>
        )}
        <ClientReceiptEmail profileId={profileId} profileName={bizName(client)} />
        {nav && (
          <>
            {conversationsOn && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  trackBookPanelOpened('message');
                  openTalk(profileId, 'client_books');
                }}
              >
                {t('hosted.conv.message')}
              </Button>
            )}
            {clientIdentityOn(me) && (
              <Button variant="secondary" size="sm" onClick={() => openPanel('details')}>
                {t('hosted.desk.identity.details')}
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => openPanel('contact')}>
              {t('hosted.desk.contact.title')}
            </Button>
          </>
        )}
      </header>
      {nav && vatItem && (
        <ClientPeriodStrip profileId={profileId} name={bizName(client)} item={vatItem} next={nextId ? { profileId: nextId, name: nameOf(nextId) } : null} onNext={goNext} onAsk={() => openPanel('ask')} onPeriod={() => openPanel('period')} />
      )}
      {/* MUT-1952 (ADR-560): the issues the Tax Authority holds for this client's allocation numbers; nothing while there are none. */}
      <ClientHolds profileId={profileId} />

      <div className="hp-client-book-body">
        <aside className="hp-client-book-side" aria-label={t('hosted.clientBooks.filters.label')}>
          <PeriodFilter period={period} current={current} onChange={setPeriod} />
          {showLedger ? (
            <LedgerSide door={ledgerDoor} period={ledgerDays} />
          ) : (
            <>
          {!gallery && <TypeFilter search={search} onChange={(patch) => update({ ...patch, entry: undefined })} />}
          <section className="hp-client-book-totals" aria-label={t('hosted.clientBooks.totals.label', { period: periodLabel(period.from, period.to, language) })}>
            {totals.isPending ? (
              <Skeleton rows={2} />
            ) : totals.isError ? null : totalsOf(totals.data).length === 0 ? (
              <p className="hp-muted">{t('hosted.clientBooks.totals.none')}</p>
            ) : (
              totalsOf(totals.data).map((line) => (
                <dl key={line.currency} className="hp-client-book-currency">
                  <dt>{t('hosted.clientBooks.totals.spent')}</dt>
                  <dd>
                    <DecimalAmount value={line.spent} currency={line.currency} />
                  </dd>
                  <dt>{t('hosted.clientBooks.totals.received')}</dt>
                  <dd>
                    <DecimalAmount value={line.received} currency={line.currency} />
                  </dd>
                </dl>
              ))
            )}
          </section>
          {/* MUT-2071: Receivables follow the books, with Payables and the period's VAT, under business terms. */}
          {businessTerms && <ClientBooksBalance profileId={profileId} period={period} />}
          <ClientPayables profileId={profileId} overdueOnly={businessTerms} />
          {/* MUT-1652 (D10): Without receipt totals and category %, plus the Needs receipt count; no rows. */}
          <ClientWithoutReceipt client={client} categoryNames={categories.data} />
          {/* AW3/SL3 + Basel 13244: the downloads follow the period only (both sheets whatever the type filter) */}
          <PeriodDownloads
            key={`${period.from}…${period.to}…${vatOffer?.key ?? ''}`}
            documentsJob={documentsJob}
            mint={(type, asOf) => api.periodDownloadTicket(profileId, { type, from: period.from, to: period.to, lang: language, asOf })}
            vatDetailed={vatOffer ? { label: periodLabel(vatOffer.from, vatOffer.to, language), mint: (asOf) => api.periodDownloadTicket(profileId, { type: 'vat-detailed', from: vatOffer.from, to: vatOffer.to, lang: language, asOf }) } : null}
            onDownloaded={(file) => void trackPortal('period_downloaded', { place: 'client_books', file: file === 'vat-detailed' ? 'vat_detailed' : file, months: file === 'vat-detailed' && vatOffer ? monthsBetween(vatOffer.from, vatOffer.to) : monthsBetween(period.from, period.to) })}
          />
            </>
          )}
        </aside>

        <section className="hp-client-book-main">
          {office && (
            <div className="hp-book-toolbar" data-testid="client-book-toolbar">
              {canWriteEntries && (
                <Button size="sm" onClick={() => ledgerNav.setSearch({ newEntry: true }, 'push')} data-testid="ledger-new-entry">
                  {t('hosted.ledgerBooks.newEntry')}
                </Button>
              )}
              {writes && !showCustomers && !showLedger && !showRequests && (
                <>
                  <Button size="sm" onClick={() => setDrawer({ mode: 'create' })} data-testid="client-book-record">
                    {t('hosted.expenses.record')}
                  </Button>
                  <Button size="sm" onClick={() => setIncomeDrawer({ newIncome: 'received' })} data-testid="client-book-record-income">
                    {t('hosted.officeBook.recordIncome')}
                  </Button>
                </>
              )}
              {showCustomers && (
                <Button size="sm" onClick={() => setCustomerDrawer({ mode: 'create' })} data-testid="client-book-add-customer">
                  {t('hosted.clients.add')}
                </Button>
              )}
            </div>
          )}
          {(hasInvoices || hasPayroll || writes || hasLedger || hasBudget || hasRequests) && (
            <SegmentedControl<'entries' | 'invoices' | 'payroll' | 'customers' | 'ledger' | 'budget' | 'documents'>
              ariaLabel={t('hosted.clientBooks.views.label')}
              value={showRequests ? 'documents' : showBudget ? 'budget' : showLedger ? 'ledger' : showCustomers ? 'customers' : showPayroll ? 'payroll' : showInvoices ? 'invoices' : 'entries'}
              onChange={(view) => update({ view: view === 'entries' ? undefined : view, docRequest: undefined, entry: undefined, invoice: undefined, employee: undefined, ...NO_BUDGET_KEYS })}
              options={(['entries', ...(hasInvoices ? (['invoices'] as const) : []), ...(hasPayroll ? (['payroll'] as const) : []), ...(writes ? (['customers'] as const) : []), ...(hasLedger ? (['ledger'] as const) : []), ...(hasBudget ? (['budget'] as const) : []), ...(hasRequests ? (['documents'] as const) : [])] as const).map((value) => ({ value, label: t(`hosted.clientBooks.views.${value}`) }))}
            />
          )}
          {!showPayroll && !showInvoices && !showCustomers && !showLedger && !showBudget && !showRequests && !gallery && <LayoutControl gallery={false} onChange={setLayout} />}
          {showRequests ? (
            <RequestsTab client={client} open={search.docRequest} onOpen={(docRequest) => update({ docRequest })} />
          ) : showBudget ? (
            <BudgetPage key={profileId} office profile={clientProfile} search={search} setSearch={(next) => setSearch({ view: 'budget', ...next })} />
          ) : showLedger ? (
            !periodChosen && vatPeriods.isPending ? (
              <Skeleton rows={8} />
            ) : (
              <LedgerView
                door={ledgerDoor}
                period={ledgerDays}
                writes={writes}
                openSource={openSource}
                covered={drawer !== null || incomeDrawer !== null || search.entry !== undefined}
                path={`/client-books/${profileId}`}
                keep={{ view: 'ledger', ...(periodChosen ? (periodSearch(period) as Record<string, string>) : {}) }}
              />
            )
          ) : showCustomers ? (
            <ClientBookCustomers profileId={profileId} onOpen={(customer) => setCustomerDrawer({ mode: 'edit', customer })} flashedId={flashedCustomer} />
          ) : showPayroll ? (
            <ClientPayroll
              profileId={profileId}
              ownerName={client.ownerName}
              month={search.month}
              employee={search.employee}
              setMonth={(month) => update({ month, employee: undefined })}
              setEmployee={(employee) => setSearch({ ...search, employee })}
            />
          ) : showInvoices ? (
            <ClientInvoices profileId={profileId} period={period} openId={search.invoice} onOpen={(invoice) => update({ invoice })} />
          ) : gallery ? (
            <>
              <LayoutControl gallery onChange={setLayout} />
              <ClientDocumentsGallery
                key={`${period.from}…${period.to}`}
                profileId={profileId}
                period={period}
                kind={search.kind}
                openKey={search.doc}
                onKind={(kind) => update({ kind, doc: undefined })}
                onOpen={(doc) => update({ doc })}
                onGone={onGone}
              />
            </>
          ) : entries.isError && !goneError ? (
            <Unreachable onRetry={() => void entries.refetch()} />
          ) : entries.isPending ? (
            <Skeleton rows={6} />
          ) : tableRows.length === 0 && !hasNextPage ? (
            <p className="hp-muted">{t(search.kind || receiptsOnly ? 'hosted.clientBooks.table.emptyFiltered' : 'hosted.clientBooks.table.empty')}</p>
          ) : (
            <>
              <EntriesTable
                rows={tableRows}
                label={t('hosted.clientBooks.table.label')}
                onOpenReceipt={writes ? openWritable : openRow}
                canOpenRow={writes ? (row) => row.kind === 'expense' || row.incomeId != null : inquiriesOn ? (row) => (row.receiptCount ?? 0) > 0 || row.incomeId != null : undefined}
                flashed={(row) => (row.kind === 'expense' ? row.receiptRef !== null && flashed(row.receiptRef) : row.incomeId != null && flashed(row.incomeId))}
                openKey={search.entry ? `e:${search.entry}` : null}
              />
              {hasNextPage && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setTarget((n) => n + DESK_PAGE);
                    if (!receiptsOnly) void fetchNextPage();
                  }}
                  disabled={isFetchingNextPage}
                >
                  {t(isFetchingNextPage ? 'hosted.clientBooks.table.loading' : 'hosted.clientBooks.table.loadMore')}
                </Button>
              )}
            </>
          )}
        </section>
      </div>
      {nav && search.panel && <ClientBookPanel panel={search.panel} client={client} clients={books.data?.items ?? []} vat={vatItem} onClose={closePanel} />}
      {shownDrawer && (
        <ExpenseDrawer
          profileId={profileId}
          mode={shownDrawer.mode}
          {...(shownDrawer.mode === 'edit' ? { expenseId: shownDrawer.id } : {})}
          onClose={closeDrawer}
          onDeleted={closeDrawer}
          onCreated={(id) => setDrawer({ mode: 'edit', id })}
          firm={client.profileType === 'business'}
          officeReopen
        />
      )}
      {incomeDrawer && writes && (
        <IncomeDrawerHost
          profile={clientProfile}
          drawer={incomeDrawer}
          onClose={closeIncome}
          onOpen={setIncomeDrawer}
          officeView
          onIncomeSaved={(id) => useSavedFlashStore.getState().markSaved({ kind: 'income', ids: [id], profileId, confirmed: true })}
        />
      )}
      {customerDrawer?.mode === 'create' && writes && (
        <AddClientDrawer
          profileId={profileId}
          onClose={() => setCustomerDrawer(null)}
          onCreated={flashCustomer}
        />
      )}
      {customerDrawer?.mode === 'edit' && writes && <EditCustomerDrawer profileId={profileId} customer={customerDrawer.customer} onClose={() => setCustomerDrawer(null)} onSaved={flashCustomer} />}
      {incomePane && !writes && <IncomeQuestionPane profileId={profileId} entry={incomePane} onClose={() => setIncomePane(null)} />}
      {search.entry && !writes && <ClientReceiptPane profileId={profileId} expenseId={search.entry} onClose={() => update({ entry: undefined })} onGone={onGone} />}
    </div>
  );
}

/** Leaving the budget drops its own keys. */
const NO_BUDGET_KEYS = { year: undefined, month: undefined, budgetLine: undefined, budgetBuilder: undefined };

/** MUT-1451: Entries as the table (default) or the gallery of the client's documents. */
function LayoutControl({ gallery, onChange }: { gallery: boolean; onChange: (layout: 'table' | 'gallery') => void }) {
  const { t } = useLanguage();
  return (
    <SegmentedControl<'table' | 'gallery'>
      ariaLabel={t('hosted.clientBooks.gallery.layout.label')}
      value={gallery ? 'gallery' : 'table'}
      onChange={onChange}
      options={(['table', 'gallery'] as const).map((value) => ({ value, label: t(`hosted.clientBooks.gallery.layout.${value}`) }))}
    />
  );
}

function withoutPeriod(search: ClientBookSearch): ClientBookSearch {
  const rest = { ...search };
  delete rest.preset;
  delete rest.from;
  delete rest.to;
  return rest;
}

/** Expenses ☑ Income ☑ (at least one stays on), Only with a receipt ☐. */
function TypeFilter({ search, onChange }: { search: ClientBookSearch; onChange: (patch: Partial<ClientBookSearch>) => void }) {
  const { t } = useLanguage();
  const expenses = search.kind !== 'income';
  const income = search.kind !== 'expense';
  const kindOf = (e: boolean, i: boolean) => (e && i ? undefined : e ? ('expense' as const) : ('income' as const));
  return (
    <fieldset className="hp-client-book-filter">
      <legend>{t('hosted.clientBooks.filters.type')}</legend>
      <label className="hp-check-row">
        <input type="checkbox" checked={expenses} disabled={expenses && !income} onChange={(e) => onChange({ kind: kindOf(e.target.checked, income), ...(e.target.checked ? {} : { receipts: undefined }) })} />
        <span>{t('hosted.clientBooks.filters.expenses')}</span>
      </label>
      <label className="hp-check-row">
        <input type="checkbox" checked={income} disabled={income && !expenses} onChange={(e) => onChange({ kind: kindOf(expenses, e.target.checked) })} />
        <span>{t('hosted.clientBooks.filters.income')}</span>
      </label>
      <label className="hp-check-row">
        <input type="checkbox" checked={search.receipts === 'only'} disabled={!expenses} onChange={(e) => onChange({ receipts: e.target.checked ? 'only' : undefined })} />
        <span>{t('hosted.clientBooks.filters.withReceipt')}</span>
      </label>
    </fieldset>
  );
}

/**
 * MUT-1075 (MUT-1067 plan, Q-B2): the accountant's own addresses for this client, their forwards landing in the owner's To
 * review. Shown only where the server answers (feature on, an active grant, a plan that includes it); the drawer fixes the
 * profile and lists only the accountant's addresses.
 */
function ClientReceiptEmail({ profileId, profileName }: { profileId: string; profileName: string }) {
  const { t } = useLanguage();
  const state = useReceiptEmail(profileId);
  const [open, setOpen] = useState(false);
  if (!state.data?.available) return null;
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => {
          markEmailDoor('client_books');
          setOpen(true);
        }}>
        {t('hosted.emailIn.title')}
      </Button>
      {open && <ReceiptEmailDrawer profileId={profileId} profileName={profileName} onClose={() => setOpen(false)} />}
    </>
  );
}
