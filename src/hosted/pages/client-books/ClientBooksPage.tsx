import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { SearchInput } from '../../../components/filters/SearchInput';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import type { AccountantClientWithStats, ClientRowWithPlan } from '../../api/client';
import { trackClientSearch, trackDeskResultOpened } from '../../analytics/portalAnalytics';
import { useOnline } from '../../data/useOnline';
import { clientIdentityOn } from '../../data/taxIdentityRules';
import { AccountantPlanLead, AccountantPlanOffer, clientBooksOf, planCovers } from '../../components/AccountantPlanOffer';
import { usePortalNav } from '../../session/features';
import { useMe } from '../../session/me';
import { HostedTable, type Column } from '../../components/HostedTable';
import { QueryView, Skeleton } from '../../components/QueryView';
import { Scene } from '../../components/Scene';
import { useAccountantCustomers } from '../../data/accountantCustomersQueries';
import { activatingIds, activationMarks, clearActivating } from '../../data/activating';
import { useClientBooks, useClientIdLookup } from '../../data/clientBooksQueries';
import type { DeskSearch } from '../../data/filters';
import { PageHeader } from '../views/shared';
import { AddCustomerDrawer } from './AddCustomerDrawer';
import { CustomerDrawer } from './CustomerDrawer';
import { DeskActivating } from './DeskActivating';
import { DeskBadge, ViaLinkBadge } from './DeskBadge';
import { TrialBadge } from './DeskTrial';
import { PartnerTab } from './PartnerTab';
import { InvitesTab } from './InvitesTab';
import { SendInviteDrawer } from './SendInviteDrawer';
import { waitingCount } from './invitesRules';
import { invitesOf, useAccountantRequestsOn, useDeskInvites } from '../../data/accountantRequestQueries';
import { MessagesPage } from './messages/MessagesPage';
import { SendFlow } from './messages/SendFlow';
import { useAccountantMessagesOn } from '../../data/accountantMessageQueries';
import { openedInPortal } from '../../conversations/useConversationDrawers';
import { useClientVatPeriods } from '../../data/vatPeriodQueries';
import { Scene as VatScene } from '../../components/Scene';
import { VatPeriodDrawer } from './VatPeriodDrawer';
import { VatBadge } from './VatBadge';
import { useDeskOrder } from './useDeskOrder';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { useTp } from '../../../lib/i18n/plural';
import { allVatConfirmed, FILING_FILTERS, filingCounts, lastFiledWords, matchesFiling, matchesVatFilter, vatDueWords, vatFilterCounts, vatPeriodWords, VAT_FILTERS, type ClientVat, type FilingFilter, type VatFilter } from './vatPeriodRules';
import { buildDeskRows, edgeOf, filterCounts, matchDeskRow, matchesDeskFilter, pillOf, sortByUrgency, type DeskFilter, type DeskRow, type Pill } from './deskRules';
import { ClientContactDrawer } from './ClientContactDrawer';
import { ClientDrawer } from './ClientDrawer';
import { ClientNumbersRow, NumberRangesDrawer } from './ClientNumbers';
import { changedByClientOf, registrationOf, sortRows, type DeskSort } from './clientIdentityRules';
import { DeskList } from './DeskList';
import { FeesTab } from './FeesTab';
import { useClientBilling } from '../../data/clientFeesQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { todayLocalISO } from '../../format/dates';
import { ManagerBar } from './ManagerBar';
import { defaultScope, hasManagers, managerName, matchesScope, needsOfficeSetup, officeOf, ownedBusinesses, type ManagerScope } from './managerRules';
import { OfficeSetupDrawer } from './OfficeSetupDrawer';
import { useManagerChoices } from '../../data/clientManagerQueries';
import { CountCell, Lit, MatchHint } from './DeskCells';
import { fullIdQuery, matchedFieldEvent, matchedValue, type MatchField } from './clientSearch';
import { DeskSearchResults, type ClientResult, type DeskResult } from './DeskSearchResults';
import { useDeskSearchBox } from './useDeskSearchBox';
import { useRememberedDeskQuery } from './useRememberedDeskQuery';
import { useDeskDocumentSearch } from '../../data/deskDocumentSearchQueries';
import { documentMatchedField, DOCUMENT_RESULTS, DROPDOWN_CLIENTS } from './deskDocumentSearchRules';
import { PAYROLL_FEATURE, monthCount, monthName, paidCount } from '../employees/employeeRules';
import { useMonthStatus } from '../../data/payrollQueries';
import { isAccountantRole } from './clientBooksRules';
import { DeskRowActions, HeldInvoices } from './DeskRowActions';
import { DeskRequestCounts } from './requests/DeskRequests';
import { useDeskRequests, type DeskRequests } from './requests/useDeskRequests';
import { heldByClient } from './heldInvoices';
import { useDeskWaitingList } from '../../data/waitingQueries';
import { useDeskPlace, useKeepDeskTab, useKeptScroll } from './deskPlace';
import { useShownName } from '../../data/businessName';

/**
 * `/client-books` (MUT-562, layout C1): the accountant's desk, every client book shared with them. MUT-768 (accountant
 * channel) adds the customers the accountant created: a state badge on every row (always the word), filter chips, ONE
 * next action per row (New code, Resend link, Take card), Add customer and the Customer drawer (`?newCustomer=`,
 * `?customer=`). An accountant the operator has not approved sees the desk as before: no chips, no Add customer.
 *
 * Owner, profile, entries this month and last activity per row (AC1); a row opens the client's book. An ended client
 * stays faded with "No longer shared" and Remove until removed (AW4). With none, the empty state says how a client invites
 * you (AW5), or, for an approved accountant, offers Add customer.
 *
 * Each readable row downloads last month's Excel report (Basel 13244: the report only). With MUT-565's fields: "{readable}
 * of {freeLimit} free client books" under the title while no plan covers, and a row past the free ones (`needsPlan`)
 * is faded with Subscribe (the Accountant plan, back to the desk).
 */
/** The desk becomes one line per client at this width (the wireframe's phone layout). */
const PHONE_QUERY = '(max-width: 600px)';
/** How often the page re-checks which customers are still inside their two-minute Activating window (DR-5). */
const ACTIVATING_TICK_MS = 5_000;

export function ClientBooksPage() {
  const bizName = useShownName();
  const { t } = useLanguage();
  const books = useClientBooks();
  const search = useSearch({ strict: false }) as DeskSearch;
  const navigate = useNavigate();
  const me = useMe();
  // MUT-1838: the box's text survives a visit to a client's book (in memory, never in the address).
  const [remembered, rememberQuery] = useRememberedDeskQuery();
  const [query, setQuery] = useState(remembered);
  const [typed, setTyped] = useState(query);
  // MUT-2543: the desk's place is in the address and comes back with the person (deskPlace.ts).
  const nav = usePortalNav();
  const { place, setPlace } = useDeskPlace();
  const filter: DeskFilter = place.show ?? 'all';
  const vatFilter: VatFilter = place.vatStatus ?? 'all';
  const filing: FilingFilter = place.files ?? 'all';
  const isPhone = useMediaQuery(PHONE_QUERY);
  const [today] = useState(() => new Date());
  // MUT-1552: an office member's desk: My clients | All clients (staff open on theirs), a Manager column, and a partner's pickers.
  const office = officeOf(me);
  const ownScope = defaultScope(office?.role);
  const scope: ManagerScope = place.scope ?? ownScope;
  const [settingUpOffice, setSettingUpOffice] = useState(false);
  const identityOn = clientIdentityOn(me);
  const summary = clientBooksOf(me);
  const [subscribing, setSubscribing] = useState(false);

  // Activating (DR-5): the customers sent to Stripe in the last two minutes. MUT-770's poll (DeskActivating) re-reads
  // the list; this tick only re-evaluates who is still inside the window, so a row falls back to Needs card on time.
  const [now, setNow] = useState(() => Date.now());
  const activating = activatingIds(now);
  const marks = activationMarks();
  const waiting = activating.size > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), ACTIVATING_TICK_MS);
    return () => clearInterval(timer);
  }, [waiting]);
  const customersQuery = useAccountantCustomers();
  const customers = customersQuery.data;
  const approved = customers?.approved === true;
  // MUT-2002 (MUT-1425 R2, wireframe B): the Invites tab for an accountant (or an approved one) while the server's switch is on.
  const requestsOn = useAccountantRequestsOn();
  const invitesAllowed = requestsOn && (approved || isAccountantRole(me));
  const deskInvites = useDeskInvites(invitesAllowed);
  const invitesWaiting = deskInvites.data ? waitingCount(invitesOf(deskInvites.data.pages)) : null;
  // MUT-783: each client's VAT period; null while the switch is off, and then the desk has no VAT column.
  const vatItems = useClientVatPeriods().data?.items;
  // The chips show only while some client has a period; a filter must never outlive them (an empty table with no way back).
  const vatChips = vatItems?.some((item) => item.period) === true;
  // How a client files (Monthly, Bi-monthly, Annual): chips only while some client has a kind, so a filter never outlives them.
  const filingChips = vatItems?.some((item) => item.kind !== 'NONE') === true;
  const vatBy = useMemo(() => (vatItems ? new Map(vatItems.map((item) => [item.profileId, item])) : null), [vatItems]);

  const activatingKey = [...activating].sort().join(',');
  const rows = useMemo(
    () => buildDeskRows(books.data?.items ?? [], customers?.items ?? [], new Set(activatingKey ? activatingKey.split(',') : [])),
    [books.data, customers, activatingKey],
  );
  const managed = office !== null && hasManagers(rows);
  const isPartnerOfOffice = office?.role === 'OWNER';
  const { choices: managers } = useManagerChoices(managed ? office.profileId : null);
  // A drawer keeps the list where it was; another tab starts at its top.
  const goTo = (next: DeskSearch, replace = false) => void navigate({ to: '/client-books', search: { ...place, ...next }, replace, resetScroll: next.view !== search.view });
  const customerRow = search.customer ? rows.find((row) => row.customer?.userId === search.customer) : undefined;
  const vatRow = search.vat ? rows.find((row) => row.client?.profileId === search.vat) : undefined;
  const clientRow = identityOn && search.client ? rows.find((row) => row.client?.profileId === search.client && row.state !== 'ended' && !needsPlan(row.client)) : undefined;
  const contactRow = search.contact ? rows.find((row) => row.client?.profileId === search.contact && row.state !== 'ended') : undefined;
  // MUT-583 (design A): a partner gets Clients | Partner tabs; `?view=partner` keeps the tab through back, refresh and
  // deep links. Anyone else (or the program off) has no tab, and `?view=partner` falls back to Clients.
  const isPartner = me.user.partner === true;
  const partnerView = isPartner && search.view === 'partner';
  // MUT-982 (design A): Messages, only while the server's switch is on and this person is an accountant. MUT-1818: it is
  // its own page (the pill's middle entry, `MessagesPage`), not a tab of this one.
  const messagesOn = useAccountantMessagesOn(isAccountantRole(me)).data != null;
  const messagesView = messagesOn && search.view === 'messages';
  // MUT-1818: a mail or push link to a conversation (`?talk=`, no view) lands on the Messages page, the thread open. A
  // conversation opened from a client's drawer on this desk (`openedInPortal`) stays over Client books.
  const talk = search.talk;
  useEffect(() => {
    if (messagesOn && talk && !search.view && !openedInPortal(talk)) void navigate({ to: '/client-books', search: { view: 'messages', tab: 'conversations', talk }, replace: true });
  }, [messagesOn, talk, search.view, navigate]);
  // MUT-1730: the Fees tab (Bill clients) for an office member while the server's CLIENT_FEES is on (a 404 on billing: off).
  const billing = useClientBilling(office !== null);
  const feesOn = office !== null && billing.query.data != null;
  const feesView = feesOn && search.view === 'fees';
  const invitesView = invitesAllowed && search.view === 'invites';
  // MUT-2543: a header action opens over the tab the person is on, and closing it leaves them there.
  const tab = invitesView ? ('invites' as const) : feesView ? ('fees' as const) : partnerView ? ('partner' as const) : undefined;
  const here: DeskSearch = nav && tab ? { view: tab } : {};
  const open = (drawer: DeskSearch, replace = false) => goTo({ ...here, ...drawer }, replace);
  const closeDrawers = () => goTo(here, true);
  useKeepDeskTab(tab, nav && !messagesView);
  useKeptScroll(messagesView ? `messages:${search.tab ?? ''}` : (tab ?? 'clients'), messagesView || (tab === 'invites' ? deskInvites.data !== undefined : books.data !== undefined));
  // MUT-2543: held invoices per client, from the desk's own Waiting for you reading
  const waitingList = useDeskWaitingList(nav).data;
  const held = useMemo(() => heldByClient(waitingList), [waitingList]);
  const requests = useDeskRequests(books.data?.items ?? []);
  // MUT-1838: the search also finds documents. Its clients are the desk's own matches, in the same My clients scope.
  const onClients = !partnerView && !feesView && !invitesView;
  const mine = managed && scope === 'mine';
  const { matchOf } = useDeskMatches(rows, typed);
  const documents = useDeskDocumentSearch(typed, mine, onClients);
  const clientResults: ClientResult[] = documents.ready
    ? sortByUrgency(
        rows.filter((row) => row.client && row.state !== 'ended' && !needsPlan(row.client) && matchOf.has(row.key) && (!managed || matchesScope(row, scope, me.user.id))),
        vatBy,
        today,
      )
        .slice(0, isPhone ? undefined : DROPDOWN_CLIENTS)
        .map((row) => ({ profileId: row.client!.profileId, name: bizName(row), ownerName: row.ownerName, clientNumber: row.client!.clientNumber ?? null, matched: matchOf.get(row.key)! }))
    : [];
  const results: DeskResult[] = [
    ...clientResults.map((client) => ({ kind: 'client' as const, client })),
    ...documents.items.slice(0, DOCUMENT_RESULTS).map((document) => ({ kind: 'document' as const, document })),
  ];
  const openResult = (result: DeskResult) => {
    if (result.kind === 'client') {
      trackDeskResultOpened('client', matchedFieldEvent(result.client.matched));
      void navigate({ to: '/client-books/$profileId', params: { profileId: result.client.profileId } });
      return;
    }
    trackDeskResultOpened('document', documentMatchedField(result.document.matched));
    void navigate({ to: '/client-books/$profileId', params: { profileId: result.document.profileId }, search: { view: 'invoices', invoice: result.document.documentId } as never });
  };
  const [searchBox, searchContainer] = useDeskSearchBox({ typed, ready: documents.ready, inline: isPhone, options: results, onPick: openResult });
  const searchLabel = t('hosted.desk.documents.search');
  const searchResults = searchBox.shown ? (
    <DeskSearchResults id={searchBox.id} label={searchLabel} inline={isPhone} clients={clientResults} documents={{ ...documents, items: documents.items.slice(0, DOCUMENT_RESULTS) }} active={searchBox.active} onPick={openResult} />
  ) : null;
  const addButton = approved ? (
    <Button type="button" onClick={() => open({ newCustomer: true })}>
      {t('hosted.desk.add')}
    </Button>
  ) : null;
  // MUT-2002: with requests on, Invite a client is the primary and Add client (the sit-together setup) sits beside it.
  const headerAddButton = approved ? (
    <Button type="button" variant={requestsOn ? 'secondary' : 'primary'} onClick={() => open({ newCustomer: true })}>
      {t('hosted.desk.add')}
    </Button>
  ) : null;
  const inviteButton =
    approved && requestsOn ? (
      <Button type="button" onClick={() => (invitesView ? goTo({ view: 'invites', inviteClient: true }) : open({ inviteClient: true }))} data-testid="invite-client-button">
        {t('hosted.invites.send')}
      </Button>
    ) : null;

  const clientsView = (
    <>
      {(isAccountantRole(me) || office) && summary && summary.cap !== null && !planCovers(summary) && (
        <p className="hp-free-books">{t('hosted.clientBooks.free', { readable: Math.min(summary.readable, summary.freeLimit), freeLimit: summary.freeLimit })}</p>
      )}
      {subscribing && isAccountantRole(me) && (
        <section className="hp-card hp-plan-prompt" aria-label={t('hosted.accountantPlan.name')}>
          <AccountantPlanLead text={t('hosted.clientBooks.planPrompt', { count: summary?.freeLimit ?? 3 })} />
          <AccountantPlanOffer returnPath="/client-books" place="client_books" />
        </section>
      )}
      <DeskActivating
        rows={rows}
        marks={marks}
        poll={() => void customersQuery.refetch()}
        onClose={(userId) => {
          clearActivating(userId);
          setNow(Date.now());
        }}
      />
      {isPhone && searchResults ? (
        searchResults
      ) : (
      <>
      {identityOn && rows.length > 0 && <ClientNumbersRow onEdit={() => open({ ranges: true })} />}
      {managed && rows.length > 0 && <ManagerBar scope={scope} onScope={(next) => setPlace({ scope: next === ownScope ? undefined : next })} reassign={isPartnerOfOffice ? { choices: managers } : null} />}
      {approved && rows.length > 0 && <DeskChips rows={rows} filter={filter} onFilter={(next) => setPlace({ show: next === 'all' ? undefined : next })} />}
      {filingChips && vatItems && <FilingChips items={vatItems} filter={filing} onFilter={(next) => setPlace({ files: next === 'all' ? undefined : next })} />}
      {vatChips && vatItems && <VatChips items={vatItems} filter={vatFilter} onFilter={(next) => setPlace({ vatStatus: next === 'all' ? undefined : next })} />}
      <QueryView
        queries={[books]}
        data={books.data ? rows : undefined}
        loading={<Skeleton rows={3} />}
        isEmpty={(items) => items.length === 0}
        empty={
          <div className="hp-empty hp-client-books-empty">
            <Scene name="client-books-empty" motion="drop-in" />
            <h2>{approved ? t('hosted.desk.emptyTitle') : t('hosted.clientBooks.empty.title')}</h2>
            {approved ? (
              <>
                {addButton}
                <p>{t('hosted.desk.emptyOr')}</p>
              </>
            ) : (
              <p>{t('hosted.clientBooks.empty.body')}</p>
            )}
          </div>
        }
      >
        {(items) => (
          <ClientBooksTable
            items={items}
            query={query}
            filter={approved ? filter : 'all'}
            manager={managed ? { scope, userId: me.user.id, choices: managers } : null}
            vatBy={vatBy}
            vatFilter={vatChips ? vatFilter : 'all'}
            filing={filingChips ? filing : 'all'}
            isPhone={isPhone}
            nav={nav}
            held={held}
            requests={requests}
            sort={place.sort ?? 'urgency'}
            onSort={(next) => setPlace({ sort: next === 'urgency' ? undefined : next })}
            now={today}
            onContact={(row) => goTo({ contact: row.client!.profileId })}
            identity={identityOn}
            onClient={(row) => goTo({ client: row.client!.profileId })}
            onVat={(row) => goTo({ vat: row.client!.profileId })}
            onSubscribe={isAccountantRole(me) ? () => setSubscribing(true) : undefined}
            onOpen={(row, pane) => goTo({ customer: row.customer!.userId, ...(pane ? { pane } : {}) })}
          />
        )}
      </QueryView>
      </>
      )}
    </>
  );

  const drawers = (
    <>
      {search.newCustomer && approved && <AddCustomerDrawer onClose={closeDrawers} />}
      {vatRow?.client && vatBy?.has(vatRow.client.profileId) && <VatPeriodDrawer profileId={vatRow.client.profileId} name={bizName(vatRow)} item={vatBy?.get(vatRow.client.profileId)} onClose={closeDrawers} />}
      {clientRow?.client && <ClientDrawer key={clientRow.key} row={clientRow} onClose={closeDrawers} manager={managed ? { choices: managers, canEdit: isPartnerOfOffice } : null} />}
      {identityOn && search.ranges && <NumberRangesDrawer onClose={closeDrawers} />}
      {contactRow?.client && <ClientContactDrawer key={contactRow.key} row={contactRow} onClose={closeDrawers} />}
      {customerRow?.customer && <CustomerDrawer key={customerRow.key} row={customerRow} pane={search.pane} onClose={closeDrawers} onPane={(pane) => open({ customer: search.customer!, ...(pane ? { pane } : {}) }, true)} />}
    </>
  );

  // MUT-1818: Messages is its own page.
  if (messagesView) return <MessagesPage />;

  return (
    <div className="hp-desk">
      <PageHeader help="client-books" title={t('hosted.clientBooks.title')}>
        {!partnerView && rows.length > 0 && (
          <div className="hp-search hp-desk-search" ref={searchContainer} onBlur={searchBox.onBlur}>
            <SearchInput
              value={query}
              onChange={setQuery}
              onType={(value) => {
                setTyped(value);
                rememberQuery(value);
                searchBox.typing();
              }}
              inputProps={searchBox.inputProps}
              placeholder={searchLabel}
            />
            {!isPhone && searchResults}
          </div>
        )}
        {!partnerView && messagesOn && (
          <Button type="button" variant="secondary" onClick={() => open({ send: true })} data-testid="send-message-button">
            {t('hosted.msg.send.cta')}
          </Button>
        )}
        {!partnerView && identityOn && rows.length > 0 && (
          <Button type="button" variant="secondary" onClick={() => open({ ranges: true })} data-testid="client-numbers-open">
            {t('hosted.desk.identity.ranges.title')}
          </Button>
        )}
        {!partnerView && !feesView && office && (
          <Link to="/p/$profileId/firm" params={{ profileId: office.profileId }} className="btn btn-secondary btn-md" data-testid="office-team-open">
            {t('hosted.office.team')}
          </Link>
        )}
        {!partnerView && approved && needsOfficeSetup(me, approved) && (
          <Button type="button" variant="secondary" onClick={() => setSettingUpOffice(true)} data-testid="office-setup-open">
            {t('hosted.office.setup.cta')}
          </Button>
        )}
        {!partnerView && headerAddButton}
        {!partnerView && inviteButton}
      </PageHeader>
      {settingUpOffice && <OfficeSetupDrawer owned={ownedBusinesses(me.profiles)} onClose={() => setSettingUpOffice(false)} />}
      {(isPartner || feesOn || invitesAllowed) && (
        <ClientBooksTabs
          view={partnerView ? 'partner' : feesView ? 'fees' : invitesView ? 'invites' : 'clients'}
          partner={isPartner}
          fees={feesOn}
          invites={invitesAllowed}
          invitesWaiting={invitesWaiting}
          clients={books.data ? rows.length : null}
          onPick={(view) => goTo(view === 'clients' ? {} : view === 'partner' ? { view: 'partner' } : view === 'invites' ? { view: 'invites' } : { view: 'fees' })}
        />
      )}
      {invitesView ? (
        <InvitesTab filter={place.invites ?? 'all'} onFilter={(next) => setPlace({ invites: next === 'all' ? undefined : next })} approved={approved} openId={search.invite} onSend={() => goTo({ view: 'invites', inviteClient: true })} />
      ) : feesView && office ? (
        <FeesTab
          officeProfileId={office.profileId}
          officeCurrency={me.profiles.find((p) => p.id === office.profileId)?.defaultCurrency ?? 'ILS'}
          today={todayLocalISO()}
          openId={search.fee}
          onOpen={(fee) => goTo(fee ? { view: 'fees', fee } : { view: 'fees' }, true)}
          numbers={new Map(rows.flatMap((row) => (row.client ? [[row.client.profileId, row.client.clientNumber ?? null] as const] : [])))}
        />
      ) : partnerView ? <PartnerTab /> : clientsView}
      {(nav || onClients) && drawers}
      {search.inviteClient && approved && requestsOn && <SendInviteDrawer onClose={() => goTo(invitesView ? { view: 'invites' } : here, true)} />}
      {messagesOn && search.send && (
        <SendFlow
          tpl={search.tpl}
          onClose={closeDrawers}
          onSent={(scheduled) => goTo({ view: 'messages', tab: scheduled ? 'scheduled' : 'sent' }, true)}
        />
      )}
    </div>
  );
}

/**
 * MUT-583 (design A): Clients · {n} | Partner under the title, for partners only. Tabs that change the URL
 * (`?view=partner`), 44 px tall, with press feedback; the selected one is `aria-selected`.
 */
function ClientBooksTabs({
  view,
  partner,
  fees,
  invites,
  invitesWaiting,
  clients,
  onPick,
}: {
  view: 'clients' | 'partner' | 'fees' | 'invites';
  partner: boolean;
  fees: boolean;
  invites: boolean;
  invitesWaiting: number | null;
  clients: number | null;
  onPick: (view: 'clients' | 'partner' | 'fees' | 'invites') => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="hp-tabs hp-client-books-tabs" role="tablist" aria-label={t('hosted.clientBooks.title')}>
      <button type="button" role="tab" className="hp-tab press" aria-selected={view === 'clients'} onClick={() => onPick('clients')}>
        {t('hosted.clientBooks.tabs.clients')}
        {clients !== null && <span className="hp-tab-count"> · {clients}</span>}
      </button>
      {invites && (
        <button type="button" role="tab" className="hp-tab press" aria-selected={view === 'invites'} onClick={() => onPick('invites')} data-testid="invites-tab-button">
          {t('hosted.invites.tab')}
          {invitesWaiting !== null && <span className="hp-tab-count"> · {invitesWaiting}</span>}
        </button>
      )}
      {fees && (
        <button type="button" role="tab" className="hp-tab press" aria-selected={view === 'fees'} onClick={() => onPick('fees')} data-testid="fees-tab-button">
          {t('hosted.fees.title')}
        </button>
      )}
      {partner && (
        <button type="button" role="tab" className="hp-tab press" aria-selected={view === 'partner'} onClick={() => onPick('partner')} data-testid="partner-tab-button">
          {t('hosted.clientBooks.tabs.partner')}
        </button>
      )}
    </div>
  );
}

/** Filter chips with counts (DR-2): All, Awaiting claim, Needs card, Active. */
function DeskChips({ rows, filter, onFilter }: { rows: DeskRow[]; filter: DeskFilter; onFilter: (filter: DeskFilter) => void }) {
  const { t } = useLanguage();
  const counts = filterCounts(rows);
  return (
    <div className="hp-desk-chips" role="group" aria-label={t('hosted.desk.filters.label')}>
      {(['all', 'awaiting', 'needcard', 'active'] as const).map((key) => (
        <button key={key} type="button" className="hp-chip" aria-pressed={filter === key} onClick={() => onFilter(key)}>
          {t(`hosted.desk.filters.${key}`)} <span className="hp-chip-count">{counts[key]}</span>
        </button>
      ))}
    </div>
  );
}

/** MUT-783, desk v2: the status filter, one chip per status with its count (Waiting, Ready, Filed). All filed shows its scene. */
function VatChips({ items, filter, onFilter }: { items: readonly ClientVat[]; filter: VatFilter; onFilter: (filter: VatFilter) => void }) {
  const { t } = useLanguage();
  const counts = vatFilterCounts(items);
  return (
    <div className="hp-desk-chips hp-vat-chips" role="group" aria-label={t('hosted.vat.filters.label')}>
      {VAT_FILTERS.map((key) => (
        <button key={key} type="button" className="hp-chip" aria-pressed={filter === key} onClick={() => onFilter(key)}>
          {t(`hosted.vat.filters.${key}`)} <span className="hp-chip-count">{counts[key]}</span>
        </button>
      ))}
      {allVatConfirmed(items) && (
        <span className="hp-vat-clear">
          <VatScene name="desk-all-clear" size={48} />
          {t('hosted.vat.allConfirmed')}
        </span>
      )}
    </div>
  );
}

/** Desk v2: how a client files (All, Monthly, Bi-monthly, Annual), with counts. */
function FilingChips({ items, filter, onFilter }: { items: readonly ClientVat[]; filter: FilingFilter; onFilter: (filter: FilingFilter) => void }) {
  const { t } = useLanguage();
  const counts = filingCounts(items);
  return (
    <div className="hp-desk-chips hp-filing-chips" role="group" aria-label={t('hosted.desk.filing.label')}>
      {FILING_FILTERS.map((key) => (
        <button key={key} type="button" className="hp-chip" aria-pressed={filter === key} onClick={() => onFilter(key)}>
          {t(`hosted.desk.filing.${key}`)} <span className="hp-chip-count">{counts[key]}</span>
        </button>
      ))}
    </div>
  );
}

/** MUT-1412: a sortable column header (a tap sorts, a second tap returns to the desk's own order). */
function SortHeader({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" className="hp-sort-header press" aria-pressed={active} onClick={onClick}>
      {label}
      {active && <span aria-hidden="true"> ↑</span>}
    </button>
  );
}

/** MUT-2543: a narrow desk has no column headers to press, so the same orders are here. */
function DeskSortControl({ sort, onSort }: { sort: DeskSort; onSort: (sort: DeskSort) => void }) {
  const { t } = useLanguage();
  return (
    <SegmentedControl<DeskSort>
      ariaLabel={t('hosted.desk.sort.label')}
      value={sort}
      onChange={onSort}
      options={[
        { value: 'urgency', label: t('hosted.desk.sort.urgent') },
        { value: 'name', label: t('hosted.desk.cols.client') },
        { value: 'number', label: t('hosted.desk.identity.cols.no') },
      ]}
    />
  );
}

/** MUT-1412: a dot beside a registration value the client changed since the accountant last opened them (a label for tooltip and screen readers). */
function ChangedDot({ label }: { label: string }) {
  return <span className="hp-changed-dot" role="img" aria-label={label} title={label} />;
}

const needsPlan = (row: AccountantClientWithStats | null) => (row as ClientRowWithPlan | null)?.needsPlan === true;

interface TableProps {
  /** MUT-1850. */
  requests: DeskRequests;
  /** MUT-1412: CLIENT_IDENTITY is on: the No., Type, ID and Withholding columns and the client drawer. */
  identity: boolean;
  onClient: (row: DeskRow) => void;
  items: DeskRow[];
  query: string;
  filter: DeskFilter;
  /** MUT-1552: an office member's desk: the My clients | All clients scope and the names for the Manager column. */
  manager: { scope: ManagerScope; userId: string; choices: ReadonlyArray<{ userId: string; name: string }> } | null;
  vatBy: ReadonlyMap<string, ClientVat> | null;
  vatFilter: VatFilter;
  filing: FilingFilter;
  isPhone: boolean;
  /** MUT-2543: the sidebar is on: every row carries its setup, its held invoices and its book's period. */
  nav: boolean;
  held: ReadonlyMap<string, number>;
  sort: DeskSort;
  onSort: (sort: DeskSort) => void;
  now: Date;
  onContact: (row: DeskRow) => void;
  onVat: (row: DeskRow) => void;
  /** The Accountant plan's offer: the accountant role's only. */
  onSubscribe: (() => void) | undefined;
  onOpen: (row: DeskRow, pane?: 'card') => void;
}

/** Desk v2: the status cell's second line: how late, how soon, or the filing day. */
function dueLine(pill: Pill, due: string | null, language: Language, t: (key: string, vars?: Record<string, string | number>) => string): { text: string; late: boolean } | null {
  if (pill.kind === 'late') return { text: t('hosted.desk.pill.late', { count: pill.days ?? 0 }), late: true };
  if (pill.kind === 'due') return { text: t('hosted.desk.pill.due', { count: pill.days ?? 0 }), late: false };
  const words = vatDueWords(due, language);
  return words ? { text: words, late: false } : null;
}

/** How long a search rests before it is counted (one `client_search_used` per settled search). */
const SEARCH_SETTLE_MS = 800;
/** The values the table's columns show: its cell is lit instead of a hint under the name (MUT-1631). Without the identity columns: the name, owner and email. */
const ON_COLUMN: ReadonlySet<MatchField> = new Set(['name', 'ownerName', 'email']);
const ON_IDENTITY_COLUMN: ReadonlySet<MatchField> = new Set(['name', 'ownerName', 'clientNumber', 'companyNumber', 'idNumber', 'withholdingFile', 'phone']);
function hintOf(row: DeskRow, field: MatchField | undefined, onColumn: ReadonlySet<MatchField> = ON_COLUMN): string | null {
  if (!field || onColumn.has(field) || !row.client) return null;
  return matchedValue(row.client, field);
}

/** The rows the query matches and by which field: the desk's own search, shared by the table and the results. */
function useDeskMatches(items: readonly DeskRow[], query: string) {
  // MUT-1408: a full ID number no loaded row holds goes to the server's digest lookup (asked once, online only).
  const online = useOnline();
  const idQuery = fullIdQuery(query);
  const localHit = useMemo(() => items.some((row) => matchDeskRow(row, query) !== null), [items, query]);
  const lookup = useClientIdLookup(idQuery !== null && !localHit && online ? idQuery : null);
  const idHits = useMemo(() => new Set((lookup.data?.items ?? []).map((client) => client.profileId)), [lookup.data]);
  const matchOf = useMemo(() => {
    const out = new Map<string, MatchField>();
    for (const row of items) {
      const field = matchDeskRow(row, query) ?? (row.client && idHits.has(row.client.profileId) ? ('idLookup' as const) : null);
      if (field) out.set(row.key, field);
    }
    return out;
  }, [items, query, idHits]);
  return { online, idQuery, localHit, lookup, matchOf };
}

function ClientBooksTable({ identity, onClient, items, query, filter, manager, vatBy, vatFilter, filing, isPhone, nav, held, requests, sort, onSort, now, onContact, onVat, onSubscribe, onOpen }: TableProps) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const tp = useTp();
  // MUT-1412: the table sorts by No. or Client name on a tap of the header; a second tap returns to the desk's own order.
  const { online, idQuery, localHit, lookup, matchOf } = useDeskMatches(items, query);
  const rows = useMemo(() => {
    const shown = items.filter(
      (row) =>
        matchesDeskFilter(row, filter) &&
        (manager === null || matchesScope(row, manager.scope, manager.userId)) &&
        matchOf.has(row.key) &&
        (vatFilter === 'all' || matchesVatFilter(row.client ? vatBy?.get(row.client.profileId) : undefined, vatFilter)) &&
        (filing === 'all' || matchesFiling(row.client ? vatBy?.get(row.client.profileId) : undefined, filing)),
    );
    return sort === 'urgency' ? sortByUrgency(shown, vatBy, now) : sortRows(shown, sort);
  }, [items, matchOf, filter, manager, vatBy, vatFilter, filing, now, sort]);
  // MUT-1728: a book's ‹ › step through these rows, in this order; Back flashes the row the person finished on.
  useDeskOrder(rows.flatMap((row) => (row.client && row.state !== 'ended' && !needsPlan(row.client) ? [row.client.profileId] : [])), useMe().user.id);
  const searched = query.trim() !== '';
  const lookingUp = idQuery !== null && !localHit && online && lookup.isFetching;
  const idOffline = idQuery !== null && !localHit && !online;
  // One count per settled search: the field of the top row that matched, never the query.
  const reported = useRef<string | null>(null);
  const topField = rows.length > 0 ? matchOf.get(rows[0]!.key) : undefined;
  useEffect(() => {
    if (!searched || !topField || lookingUp) return;
    const timer = window.setTimeout(() => {
      if (reported.current === query) return;
      reported.current = query;
      trackClientSearch(matchedFieldEvent(topField), 'desk');
    }, SEARCH_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [searched, query, topField, lookingUp]);
  const itemOf = (row: DeskRow) => (row.client ? vatBy?.get(row.client.profileId) : undefined);
  // MUT-996: the payslip column, where payroll is on for this accountant and at least one client has an employee that month
  const payrollOn = useMe().user.features.includes(PAYROLL_FEATURE);
  const payrollStatus = useMonthStatus(undefined, payrollOn);
  const payslips = useMemo(() => {
    // MUT-2574: gone from Me means gone from the desk, whatever was read before
    const data = payrollOn ? payrollStatus.data : undefined;
    if (!data || !data.items.some((item) => item.active > 0)) return null;
    return { month: data.month, by: new Map(data.items.map((item) => [item.profileId, item])) };
  }, [payrollOn, payrollStatus.data]);
  // MUT-1730: the office's owed figure per client, a column only while the server sends it (an office with ACCOUNTANT_OFFICE on).
  const hasOfficeOwed = items.some((row) => row.client?.officeOwed != null);
  const columns = useMemo<Column<DeskRow>[]>(
    () => [
      {
        key: 'customer', phone: 'title',
        header: identity ? <SortHeader label={t('hosted.desk.cols.client')} active={sort === 'name'} onClick={() => onSort(sort === 'name' ? 'urgency' : 'name')} /> : t('hosted.desk.cols.client'),
        cell: (row) => (
          <>
            {row.client && row.state !== 'ended' && !needsPlan(row.client) ? (
              <Link to="/client-books/$profileId" params={{ profileId: row.client.profileId }} aria-label={t('hosted.clientBooks.open', { profile: bizName(row) })}>
                <Lit on={searched && matchOf.get(row.key) === 'name'}>
                  <bdi dir="auto">{bizName(row)}</bdi>
                </Lit>
              </Link>
            ) : (
              <Lit on={searched && matchOf.get(row.key) === 'name'}>
                <bdi dir="auto">{bizName(row)}</bdi>
              </Lit>
            )}
            {row.ownerName && row.ownerName !== row.name && (
              <div className="hp-muted">
                <Lit on={matchOf.get(row.key) === 'ownerName'}>
                  <bdi dir="auto">{row.ownerName}</bdi>
                </Lit>
              </div>
            )}
            {searched && row.client && <MatchHint value={hintOf(row, matchOf.get(row.key), identity ? ON_IDENTITY_COLUMN : ON_COLUMN)} />}
            {(row.customer || row.state === 'ended') && (
              <div>
                <DeskBadge state={row.state} />
              </div>
            )}
            {row.customer?.trial && row.state !== 'ended' && (
              <div>
                <TrialBadge trial={row.customer.trial} />
              </div>
            )}
            {row.client?.viaPartnerLink && row.state !== 'ended' && (
              <div>
                <ViaLinkBadge show />
              </div>
            )}
            {identity && row.client && row.state !== 'ended' && !needsPlan(row.client) && (
              <button type="button" className="hp-link-button press" onClick={() => onClient(row)} aria-label={t('hosted.desk.identity.openAria', { profile: bizName(row) })} data-testid="client-open-drawer">
                {t('hosted.desk.identity.details')}
              </button>
            )}
            {needsPlan(row.client) && row.state !== 'ended' && <div className="hp-ended-note">{t('hosted.clientBooks.needsPlan')}</div>}
            {(row.client?.overdueBills ?? 0) > 0 && row.state !== 'ended' && <div className="hp-desk-cant">{tp('hosted.desk.overdueBills', row.client!.overdueBills!)}</div>}
            {(row.client?.writtenOffInvoiced ?? 0) > 0 && row.state !== 'ended' && <div className="hp-desk-cant">{t('hosted.desk.writtenOffInvoiced', { count: row.client!.writtenOffInvoiced! })}</div>}
            <HeldInvoices row={row} held={held} />
            {row.client && row.state !== 'ended' && !needsPlan(row.client) && <DeskRequestCounts profileId={row.client.profileId} counts={requests.counts.get(row.client.profileId)} />}
          </>
        ),
      },
      ...(identity
        ? ([
            {
              key: 'number',
              header: <SortHeader label={t('hosted.desk.identity.cols.no')} active={sort === 'number'} onClick={() => onSort(sort === 'number' ? 'urgency' : 'number')} />,
              cell: (row) => {
                const n = row.client && row.state !== 'ended' && !needsPlan(row.client) ? row.client.clientNumber : null;
                return n != null ? (
                  <Lit on={matchOf.get(row.key) === 'clientNumber'}>
                    <bdi dir="ltr" className="hp-number">{n}</bdi>
                  </Lit>
                ) : (
                  <span className="hp-muted">—</span>
                );
              },
            },
            {
              key: 'type',
              header: t('hosted.desk.identity.cols.type'),
              cell: (row) => {
                const identityOf = row.client && row.state !== 'ended' && !needsPlan(row.client) ? row.client.identity : null;
                const dot = changedByClientOf(row.client).has('businessType');
                return (
                  <>
                    {identityOf?.businessType ? t(`hosted.taxIdentity.types.${identityOf.businessType}`) : <span className="hp-muted">—</span>}
                    {dot && <ChangedDot label={t('hosted.desk.identity.changedByClient')} />}
                  </>
                );
              },
            },
            {
              key: 'registration',
              header: t('hosted.desk.identity.cols.reg'),
              cell: (row) => {
                const { value, field } = row.client && row.state !== 'ended' && !needsPlan(row.client) ? registrationOf(row.client) : { value: null, field: null };
                return (
                  <>
                    {value ? (
                      <Lit on={field !== null && matchOf.get(row.key) === field}>
                        <bdi dir="ltr" className="hp-number">{value}</bdi>
                      </Lit>
                    ) : (
                      <span className="hp-muted">—</span>
                    )}
                    {field && changedByClientOf(row.client).has(field) && <ChangedDot label={t('hosted.desk.identity.changedByClient')} />}
                  </>
                );
              },
            },
            {
              key: 'withholding',
              header: t('hosted.desk.identity.cols.wh'),
              cell: (row) => {
                const value = row.client && row.state !== 'ended' && !needsPlan(row.client) ? (row.client.identity?.withholdingFileNumber ?? null) : null;
                return (
                  <>
                    {value ? (
                      <Lit on={matchOf.get(row.key) === 'withholdingFile'}>
                        <bdi dir="ltr" className="hp-number">{value}</bdi>
                      </Lit>
                    ) : (
                      <span className="hp-muted">—</span>
                    )}
                    {changedByClientOf(row.client).has('withholdingFileNumber') && <ChangedDot label={t('hosted.desk.identity.changedByClient')} />}
                  </>
                );
              },
            },
          ] satisfies Column<DeskRow>[])
        : []),
      ...(hasOfficeOwed
        ? ([
            {
              key: 'officeOwed', phone: 'amount',
              header: t('hosted.fees.cols.owed'),
              numeric: true,
              cell: (row) => {
                const owed = (row.client?.officeOwed ?? []).filter((o) => !/^-?0+(\.0+)?$/.test(o.balance));
                return owed.length === 0 ? (
                  <span className="hp-muted">—</span>
                ) : (
                  <span data-testid="desk-office-owed">
                    {owed.map((o) => (
                      <bdi key={o.currency} dir="ltr" className="hp-fee-owed-line">
                        {formatDecimal(o.balance, o.currency, language)}
                      </bdi>
                    ))}
                  </span>
                );
              },
            },
          ] satisfies Column<DeskRow>[])
        : []),
      ...(manager
        ? ([
            {
              key: 'manager',
              header: t('hosted.desk.cols.manager'),
              cell: (row) =>
                row.client && row.state !== 'ended' && !needsPlan(row.client) ? (
                  <bdi dir="auto" data-testid="desk-manager">{managerName(manager.choices, row.client.managerUserId) ?? t('hosted.desk.manager.partners')}</bdi>
                ) : (
                  <span className="hp-muted">—</span>
                ),
            },
          ] satisfies Column<DeskRow>[])
        : []),
      {
        key: 'contact',
        header: t(identity ? 'hosted.desk.identity.cols.phone' : 'hosted.desk.cols.contact'),
        cell: (row) => {
          const client = row.client && row.state !== 'ended' && !needsPlan(row.client) ? row.client : null;
          const email = client?.ownerEmail ?? (row.state === 'ended' ? null : row.email);
          const phone = client?.ownerPhone ?? client?.contactPhone ?? null;
          return (
            <>
              {!identity &&
                (email ? (
                  <Lit on={matchOf.get(row.key) === 'email'}>
                    <bdi dir="ltr">{email}</bdi>
                  </Lit>
                ) : (
                  <span className="hp-muted">—</span>
                ))}
              {client &&
                (phone ? (
                  <div>
                    <Lit on={matchOf.get(row.key) === 'phone'}>
                      {client.ownerPhone ? (
                        <bdi dir="ltr" className="hp-muted">
                          {phone}
                        </bdi>
                      ) : (
                        <button type="button" className="hp-link-button press hp-muted" onClick={() => onContact(row)} aria-label={t('hosted.desk.contact.aria', { profile: bizName(row) })}>
                          <bdi dir="ltr">{phone}</bdi>
                        </button>
                      )}
                    </Lit>
                  </div>
                ) : (
                  <div>
                    <button type="button" className="hp-link-button press" onClick={() => onContact(row)} aria-label={t('hosted.desk.contact.aria', { profile: bizName(row) })}>
                      {t('hosted.desk.contact.addPhone')}
                    </button>
                  </div>
                ))}
            </>
          );
        },
      },
      ...(vatBy
        ? [
            ...(identity
              ? []
              : [
                  {
                    key: 'lastFiled', phone: (row: DeskRow) => (row.client && row.state !== 'ended' && !needsPlan(row.client) ? 'detail' : 'hide'),
                    header: t('hosted.desk.cols.lastFiled'),
                    cell: (row: DeskRow) => (row.client && row.state !== 'ended' && !needsPlan(row.client) ? lastFiledWords(row.client.lastFiled, language, t('hosted.desk.lastFiledNone')) : '—'),
                  } satisfies Column<DeskRow>,
                ]),
            {
              key: 'vat', phone: (row: DeskRow) => (row.client && row.state !== 'ended' && !needsPlan(row.client) && itemOf(row)?.period?.state !== 'CONFIRMED' ? 'detail' : 'hide'),
              header: t('hosted.desk.cols.status'),
              cell: (row: DeskRow) => {
                if (!row.client || row.state === 'ended') return '—';
                if (needsPlan(row.client)) return '—';
                const period = itemOf(row)?.period ?? null;
                const line = period ? dueLine(pillOf(itemOf(row), now), period.due, language, t) : null;
                const inside = (
                  <>
                    {period ? (
                      <>
                        <VatBadge state={period.state} />
                        <span className="hp-muted">
                          {vatPeriodWords(period, language)}
                          {line && (
                            <>
                              {' · '}
                              <span className={line.late ? 'hp-desk-cant' : undefined}>{line.text}</span>
                            </>
                          )}
                        </span>
                      </>
                    ) : (
                      <span className="hp-vat-unset-chip">{t('hosted.vat.unset')}</span>
                    )}
                  </>
                );
                // MUT-2543: the period is confirmed in the client's book, beside its entries
                return nav && period ? (
                  <Link to="/client-books/$profileId" params={{ profileId: row.client.profileId }} className="hp-vat-cell" aria-label={t('hosted.vat.openAria', { profile: bizName(row) })}>
                    {inside}
                  </Link>
                ) : (
                  <button type="button" className="hp-vat-cell" onClick={() => onVat(row)} aria-label={t('hosted.vat.openAria', { profile: bizName(row) })}>
                    {inside}
                  </button>
                );
              },
            } satisfies Column<DeskRow>,
          ]
        : []),
      // MUT-1631: the identity desk is the plan's smaller table (No., Client, Type, ID / Company no., Withholding file, Phone); the counts stay on the old desk
      ...(identity
        ? []
        : ([
            {
              key: 'invoices',
              header: t('hosted.desk.cols.invoices'),
              numeric: true,
              cell: (row) => (row.client && row.state !== 'ended' && !needsPlan(row.client) ? <CountCell value={row.client.invoicesSince} /> : '—'),
            },
            {
              key: 'receipts',
              header: t('hosted.desk.cols.receipts'),
              numeric: true,
              cell: (row) => {
                if (!row.client || row.state === 'ended' || needsPlan(row.client)) return '—';
                const cant = row.client.receiptsCantClaim ?? 0;
                return (
                  <>
                    <CountCell value={row.client.receiptsSince} />
                    {cant > 0 && <div className="hp-desk-cant">{t('hosted.desk.cantClaim', { count: cant })}</div>}
                  </>
                );
              },
            },
          ] satisfies Column<DeskRow>[])),
      ...(payslips
        ? [
            {
              key: 'payslips',
              header: t('hosted.desk.cols.payslips', { month: monthName(payslips.month, language) }),
              numeric: true,
              cell: (row) => {
                const count = row.client && row.state !== 'ended' && !needsPlan(row.client) ? monthCount(payslips.by.get(row.client.profileId)) : null;
                if (!row.client || !count) return '—';
                return (
                  <Link to="/client-books/$profileId" params={{ profileId: row.client.profileId }} search={{ view: 'payroll', month: payslips.month } as never} className="hp-desk-payslips" data-complete={count.done >= count.of || undefined}>
                    {t('hosted.employees.payroll.count', { n: String(count.done), total: String(count.of) })}
                    {paidCount(payslips.by.get(row.client.profileId)) > 0 && ` · ${t('hosted.desk.paidCount', { n: String(paidCount(payslips.by.get(row.client.profileId))) })}`}
                  </Link>
                );
              },
            } satisfies Column<DeskRow>,
          ]
        : []),
      {
        key: 'action',
        header: t('hosted.clientBooks.cols.action'),
        stickyEnd: true,
        cell: (row) => <DeskRowActions row={row} all={nav} onOpen={onOpen} onSubscribe={onSubscribe} canAsk={requests.canAsk} />,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tp` follows `t`; `itemOf` closes over `vatBy`
    [t, tp, language, onSubscribe, onOpen, onContact, vatBy, onVat, now, payslips, matchOf, searched, identity, onClient, sort, onSort, nav, held, requests.counts, requests.canAsk, manager, hasOfficeOwed],
  );
  if (rows.length === 0) return <p className="hp-muted" role="status">{lookingUp ? t('hosted.desk.lookingUp') : idOffline ? t('hosted.taxIdentity.offline') : query.trim() ? t('hosted.clientBooks.searchEmpty', { query: query.trim() }) : t('hosted.desk.noMatch')}</p>;
  if (isPhone) return (
    <>
      {nav && identity && <DeskSortControl sort={sort} onSort={onSort} />}
      <DeskList rows={rows} vatBy={vatBy} now={now} label={t('hosted.clientBooks.title')} onContact={onContact} payslips={payslips} managers={manager?.choices ?? null} requests={requests} hints={new Map(rows.map((row) => [row.key, searched ? hintOf(row, matchOf.get(row.key)) : null]))} more={nav ? { held, vat: vatBy !== null, identity, onClient, onVat, onOpen, onSubscribe } : null} />
    </>
  );
  return (
    <HostedTable
      columns={columns}
      rows={rows}
      rowKey={(row) => row.key}
      label={t('hosted.clientBooks.title')}
      rowClassName={(row) => rowClass(row, itemOf(row), now)}
      rowAttrs={(row) => ({ 'data-client-row': row.client?.profileId ?? row.key })}
    />
  );
}

/** The row's classes: the coloured edge, a calm look once nothing is waiting, and the faded look of an ended or locked book. */
function rowClass(row: DeskRow, item: ClientVat | undefined, now: Date): string | undefined {
  if (row.state === 'ended') return 'hp-row-ended';
  if (needsPlan(row.client)) return 'hp-row-ended hp-row-needs-plan';
  const edge = edgeOf(row, item, now);
  const calm = !edge && pillOf(item, now).kind === 'filed' && (row.client?.receiptsCantClaim ?? 0) === 0;
  return [edge ? `hp-edge hp-edge-${edge}` : '', calm ? 'hp-row-calm' : ''].filter(Boolean).join(' ') || undefined;
}
