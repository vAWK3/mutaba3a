import { useEffect, useMemo, useState } from 'react';
import { useMattersOn } from '../../session/mattersOn';
import { useNavigate } from '@tanstack/react-router';
import { SearchInput } from '../../../components/filters/SearchInput';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackIncomeBucketOpened, useIncomeListViewed, usePortalListFiltered } from '../../analytics/moneyLists';
import { trackWriteOffUndone } from '../../analytics/writeOff';
import { BulkSendDrawer } from '../../components/BulkSendDrawer';
import { CollectionRowActions } from '../../components/collections/CollectionRowActions';
import { WithoutDocument } from '../../components/documentFirst/WithoutDocument';
import { Drawer } from '../../components/Drawer';
import { CurrencyFilter, DateFilter, FilterBar, PickFilter, SelectFilter } from '../../components/FilterControls';
import { FilterToggle } from '../../components/FilterToggle';
import { IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { IssueDocumentDrawer } from '../../components/IssueDocumentDrawer';
import { IssuedSelectionBar } from '../../components/IssuedSelectionBar';
import { AllocationDrawer } from '../../components/allocation/AllocationDrawer';
import { AllocationNoticeDrawer } from '../../components/allocation/AllocationNoticeDrawer';
import { CopyChoiceMenu } from '../../components/CopyChoiceMenu';
import { useMissingAllocations } from '../../data/afterIssue';
import { useDownloadFlow } from '../../data/useDownloadFlow';
import { MissingAllocationList } from './MissingAllocationList';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { Scene } from '../../components/Scene';
import { useToast } from '../../components/Toast';
import { ExportListButton } from '../../components/transfer/ExportListButton';
import { INCOME_DOC_TYPES, splitIncomeDrawer, type IncomePageSearch } from '../../data/filters';
import { canWriteOff, incomeAffordancesFor, redateAffordancesFor } from '../../data/incomeAffordances';
import { useNoteMark } from '../../data/noteMark';
import { useDocumentsDue, useMarkNotForInvoice } from '../../data/documentsDueQueries';
import { BULK_SEND_MAX } from '../../data/issuedBulkSend';
import { useIncomeList } from '../../data/issuedQueries';
import { ISSUED_ZIP_MAX_FILES, useIssuedZip } from '../../data/issuedZip';
import { useCanIssue } from '../../data/issuingAccess';
import { useCustomerDirectory, useProjectDirectory } from '../../data/queries';
import { useReceiptSelection } from '../../data/receiptSelection';
import { useIssuedBulkSend } from '../../data/useIssuedBulkSend';
import { useOnline } from '../../data/useOnline';
import { useUndoWriteOff, useWriteOffOn } from '../../data/writeOffQueries';
import { todayInZone } from '../../format/dates';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { DocumentsDuePage } from '../views/DocumentsDuePage';
import { IssuedDocumentPage } from '../views/IssuedDocuments';
import { useIncomeViewFacts } from '../views/incomeViews';
import { PaymentsList } from '../views/PaymentsList';
import { NoMatch, PageHeader, ShowMore } from '../views/shared';
import '../views/incomeDocuments.css';
import './incomeList.css';
import { IncomeHeaderActions } from './IncomeHeaderActions';
import { IncomeListRowItem } from './IncomeListRows';
import { IncomeTotalRow } from './IncomeTotalRow';
import { INCOME_STATES, incomeFiltersOf, incomeListRow, incomeNarrowed, incomeQueryOf, incomeSearchOf, type IncomeFilters, type IncomeListRow, type IncomeState } from './incomePlace';
import { useNoteInvoice } from './useNoteInvoice';

const STATE_WORD: Record<Exclude<IncomeState, 'reversed'>, string> = { all: 'all', 'to-collect': 'toCollectState', collected: 'collected', 'to-issue': 'toIssue', 'written-off': 'writtenOff' };

/**
 * MUT-2539 (epic MUT-2445, ADR-763): Income of the new navigation. Every document that stands for money, the entries with
 * none, another program's invoices, delivery notes still to invoice and what was written off, in one list with its states,
 * search and filters in the address. The filters and the total row (MUT-2616) are the server's, over the whole list. Picking documents
 * brings the bar of the issued list (send, ZIP). To issue adds what is due a document (DocumentsDuePage) under the notes, and
 * Without document closes All and Collected: its drawer holds the money
 * received that is marked not for invoice. An owed entry so marked offers Needs a document on its own row (MUT-2760).
 * MUT-2761: Reversed is not part of that list or its totals: it is the payments list, narrowed to the reversed ones.
 */
export function IncomeListPage({ search, setSearch }: { search: IncomePageSearch; setSearch: (next: IncomePageSearch) => void }) {
  const profile = useProfile();
  const { user } = useMe();
  const { t, language } = useLanguage();
  const mattersOn = useMattersOn();
  const toast = useToast();
  const online = useOnline();
  const navigate = useNavigate();
  const facts = useIncomeViewFacts();
  const { writable } = useWriteGate();
  const today = useMemo(() => todayInZone(profile.timezone), [profile.timezone]);
  const { drawer } = splitIncomeDrawer(search);
  const filters = incomeFiltersOf(search);
  const { state } = filters;
  const toIssue = state === 'to-issue';
  const reversed = state === 'reversed';

  const { kinds, canSettle } = incomeAffordancesFor(profile, writable);
  const redate = redateAffordancesFor(profile, writable);
  const mayIssue = useCanIssue(profile);
  const canIssue = mayIssue && facts.issuing && !facts.issuesElsewhere;
  const canSend = mayIssue && user.features.includes('document_send');
  const writeOffOn = useWriteOffOn();
  const undo = useUndoWriteOff(profile.id);

  const customers = useCustomerDirectory(profile.id);
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  const query = incomeQueryOf(filters);
  const list = useIncomeList(profile.id, query, !reversed);
  // The first page carries the total of everything the filters keep, so it cannot lag behind the rows.
  const rowTotals = list.data?.pages[0]?.rowTotals ?? [];
  // Reversed reads no income list; what the last state left behind is not its rows.
  const items = useMemo(() => (reversed ? undefined : list.data?.pages.flatMap((page) => page.items)), [reversed, list.data]);
  const words = useMemo(() => ({ today, walkIn: t('common.walkInCustomer'), noClient: t('hosted.documentsDue.noClient') }), [today, t]);
  const rows = useMemo(() => items?.map((item) => incomeListRow(item, words)), [items, words]);
  const narrowed = incomeNarrowed(filters);

  useIncomeListViewed(reversed ? 'all' : state, !reversed);
  usePortalListFiltered('income', { period: !!(filters.from || filters.to), payer: !!filters.customerId, search: !!filters.q, category: false, supplier: false }, rows?.length ?? null);

  // The address is the filters and the open drawer or document; a filter change closes neither by accident, it starts clean.
  const change = (patch: Partial<IncomeFilters>) => setSearch(incomeSearchOf({ ...filters, ...patch }));
  const openOver = (patch: Partial<IncomePageSearch>) => setSearch({ ...incomeSearchOf(filters), ...patch });
  const closeOver = () => setSearch(incomeSearchOf(filters));

  // MUT-2799: the documents still without an allocation number: a chip with their count, their own list, and each row's state.
  const missing = useMissingAllocations(profile.id, facts.issuing);
  const missingItems = useMemo(() => missing.data?.items ?? [], [missing.data]);
  const missingIds = useMemo(() => new Set(missingItems.map((m) => m.id)), [missingItems]);
  const onlyMissing = filters.noNumber === true && missing.data?.available !== false;
  const [adding, setAdding] = useState<string | null>(null);
  const shownMissing = useMemo(() => {
    const q = filters.q?.toLocaleLowerCase();
    return missingItems.filter((m) => (!q || `${m.customerName} ${m.number}`.toLocaleLowerCase().includes(q)) && (!filters.from || m.documentDate >= filters.from) && (!filters.to || m.documentDate <= filters.to));
  }, [missingItems, filters.q, filters.from, filters.to]);

  // The picked documents belong to this result: another state or filter starts them over.
  const loadedIds = useMemo(() => (onlyMissing ? shownMissing.map((m) => m.id) : (rows ?? []).filter((r) => r.kind === 'document').map((r) => r.id)), [onlyMissing, shownMissing, rows]);
  const selection = useReceiptSelection(JSON.stringify(query) + String(onlyMissing), loadedIds);
  const pickedIds = useMemo(() => selection.state.ids.filter((id) => loadedIds.includes(id)), [selection.state.ids, loadedIds]);
  const zip = useIssuedZip(profile.id, JSON.stringify(query) + pickedIds.length);
  const bulk = useIssuedBulkSend(profile.id, { body: () => ({ ids: pickedIds.slice(0, BULK_SEND_MAX) }), selectedCount: pickedIds.length, onSent: selection.drop });
  const allPicked = loadedIds.length > 0 && loadedIds.every((id) => selection.isSelected(id));
  useEffect(() => {
    if (!selection.active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.drawer')) selection.clear();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selection]);
  // MUT-2799, MUT-2800: the choice of copy and the documents without an allocation number, before either leaves.
  const flow = useDownloadFlow({
    profileId: profile.id,
    request: selection.active ? { ids: pickedIds } : null,
    download: (mark) => void zip.download({ ids: pickedIds, locale: language, ...(mark ? { mark } : {}) }, pickedIds.length, false),
    send: () => void bulk.start(),
    notice: !onlyMissing,
  });
  const titleOf = (id: string, docType: string, number: number) => `${t(`hosted.issue.types.${docType}`)} ${rows?.find((r) => r.id === id)?.number ?? number}`;

  const [issuing, setIssuing] = useState(false);
  const note = useNoteInvoice(profile, canIssue);
  const mark = useNoteMark(profile.id);
  // MUT-2760: which owed rows carry "Not for invoice"; read only while a row could, and by who may issue.
  const mayBeMarked = mayIssue && (rows ?? []).some((r) => r.kind === 'owed' && r.entry?.mark === 'WITHOUT_DOCUMENT' && !r.writtenOff);
  const optedOut = useDocumentsDue(profile.id, 'not-for-invoice', 0, mayBeMarked);
  const marked = useMemo(() => new Set((optedOut.data?.groups ?? []).flatMap((g) => g.items).filter((i) => i.entry.kind === 'owed').map((i) => i.entry.id)), [optedOut.data]);
  const entryMark = useMarkNotForInvoice(profile.id);
  const setEntryMark = (id: string, value: boolean, done?: () => void) =>
    entryMark.mutate({ items: [{ kind: 'owed', id }], value }, { ...(done ? { onSuccess: done } : {}), onError: () => toast(t('hosted.documentsDue.markFailed')) });
  const needsDocument = (id: string) => setEntryMark(id, false, () => toast(t('hosted.documentsDue.rowBack'), { tone: 'info', action: { label: t('hosted.documentsDue.undo'), onAction: () => setEntryMark(id, true) } }));
  const openRecord = kinds.length > 0 ? () => openOver({ newIncome: state === 'collected' && kinds.includes('received') ? 'received' : kinds.includes('owed') ? 'owed' : kinds[0] }) : undefined;
  const undoWriteOff = (receivableId: string) =>
    undo.mutate({ receivableId, idempotencyKey: crypto.randomUUID() }, { onSuccess: () => trackWriteOffUndone('undo'), onError: () => toast(t('hosted.writeOff.failed')) });

  // MUT-2324: each customer's first late row in a currency carries their collection steps.
  const chase = useMemo(() => {
    const byRow = new Map<string, string>();
    if (state !== 'to-collect') return byRow;
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const at = `${row.customerId}:${row.currency}`;
      if (!row.customerId || row.chip?.kind !== 'overdue' || seen.has(at)) continue;
      seen.add(at);
      byRow.set(row.key, row.customerId);
    }
    return byRow;
  }, [state, rows]);

  const openedId = drawer.income ?? drawer.payment;
  const opened = openedId ? items?.find((item) => item.source !== 'document' && item.id === openedId && item.state !== 'WRITTEN_OFF') : undefined;
  const manyCurrencies = new Set([...rowTotals, ...(rows ?? [])].map((x) => x.currency)).size > 1;
  // A Malafat firm's Bookkeeper records payments against an Owed they may not change: the row opens that instead.
  const openOwed = (row: IncomeListRow) => (redate.owed ? () => openOver({ income: row.id }) : canSettle && row.word === 'UNPAID' ? () => openOver({ settle: row.id }) : undefined);

  return (
    <>
      <PageHeader help="income" title={t('hosted.destinations.income')}>
        <IncomeHeaderActions canIssue={canIssue} onIssue={() => setIssuing(true)} onRecord={openRecord} />
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <SegmentedTabs<IncomeState>
        className="hp-tabs"
        label={t('hosted.destinations.income')}
        options={INCOME_STATES.filter((s) => s !== 'written-off' || writeOffOn).map((value) => ({
          value,
          label: value === 'reversed' ? t('hosted.status.payment.REVERSED') : value === 'to-issue' && facts.issuesElsewhere ? t('hosted.invoices.tabs.toAttach') : t(`hosted.moneyPages.${STATE_WORD[value]}`),
        }))}
        value={state}
        onChange={(next) => change({ state: next, late: undefined, noNumber: undefined })}
      />
      {reversed ? (
        <PaymentsList
          reversedOnly
          filters={{ status: 'REVERSED', customerId: filters.customerId, projectId: filters.projectId, receivedFrom: filters.from, receivedTo: filters.to }}
          setFilters={(next) => change({ customerId: next.customerId, projectId: next.projectId, from: next.receivedFrom, to: next.receivedTo })}
          onRedate={redate.payments ? (paymentId) => openOver({ payment: paymentId }) : undefined}
        />
      ) : (
      <>
      <FilterBar className="hp-money-filters">
        <div className="hp-search">
          <SearchInput value={filters.q ?? ''} onChange={(q) => change({ q: q.trim() || undefined })} placeholder={t('hosted.moneyPages.searchIncome')} debounceMs={300} />
        </div>
        {!onlyMissing && <PickFilter label={t('hosted.moneyPages.customer')} value={filters.customerId} options={customers.data} onChange={(customerId) => change({ customerId })} />}
        <DateFilter label={t('hosted.filters.from')} value={filters.from} onChange={(from) => change({ from })} />
        <DateFilter label={t('hosted.filters.to')} value={filters.to} onChange={(to) => change({ to })} />
        {!toIssue && missing.data?.available && (missing.data.total > 0 || onlyMissing) && (
          <FilterToggle label={`${t('hosted.expenses.allocation.badge')} ${missing.data.total}`} on={onlyMissing} onChange={(on) => setSearch(incomeSearchOf(on ? { state: 'all', noNumber: true } : { state: 'all' }))} testId="income-filter-no-number" />
        )}
        {!toIssue && !onlyMissing && (
          <>
            <SelectFilter label={t('hosted.moneyPages.type')} value={filters.docType} options={INCOME_DOC_TYPES.map((value) => ({ value, label: t(`hosted.issue.types.${value}`) }))} onChange={(docType) => change({ docType })} />
            {((projects.data?.size ?? 0) > 0 || filters.projectId) && <PickFilter label={t(mattersOn ? 'hosted.mattersPage.either' : 'hosted.moneyPages.project')} value={filters.projectId} options={projects.data} onChange={(projectId) => change({ projectId })} />}
            {(filters.currency || manyCurrencies) && <CurrencyFilter value={filters.currency} onChange={(currency) => change({ currency })} />}
            {state === 'to-collect' && <FilterToggle label={t('hosted.moneyPages.lateFilter')} on={filters.late === true} onChange={(on) => change({ late: on ? true : undefined })} testId="income-filter-late" />}
            <FilterToggle label={t('hosted.moneyPages.external')} on={filters.external === true} onChange={(on) => change({ external: on ? true : undefined, notSent: undefined })} testId="income-filter-external" />
            {canSend && !filters.external && state !== 'written-off' && <FilterToggle label={t('hosted.issue.list.chip.notSent')} on={filters.notSent === true} onChange={(on) => change({ notSent: on ? true : undefined })} testId="income-filter-not-sent" />}
          </>
        )}
        <ExportListButton profile={profile} list="documents" filters={{ ...query, list: 'full' }} />
      </FilterBar>
      {onlyMissing ? (
        <MissingAllocationList
          query={missing}
          items={shownMissing}
          selection={selection}
          offline={!online}
          onOpen={(id) => openOver({ doc: id })}
          onAdd={mayIssue ? setAdding : undefined}
        />
      ) : (
      <QueryView
        queries={[list]}
        data={rows}
        loading={<Skeleton rows={4} />}
        isEmpty={(r) => r.length === 0}
        empty={
          toIssue ? null : narrowed ? (
            <NoMatch onClear={() => setSearch(incomeSearchOf({ state }))} />
          ) : (
            <Empty
              {...(state === 'all' ? { className: 'hp-documents-empty', art: <Scene name="documents-empty" size={120} motion="drop-in" /> } : {})}
              title={t(state === 'all' ? 'hosted.moneyPages.noIncome' : 'hosted.moneyPages.nothing')}
              action={
                state === 'all' && canIssue ? (
                  <Button variant="primary" size="sm" onClick={() => setIssuing(true)} data-testid="income-empty-issue">
                    {t('hosted.moneyPages.issue')}
                  </Button>
                ) : undefined
              }
            />
          )
        }
      >
        {(r) => (
          <>
            <section className="hp-idoc-section hp-idoc-section--dated" aria-label={t('hosted.destinations.income')}>
              <div className="hp-income-head">
                <span className="hp-income-pick">
                  {loadedIds.length > 0 && (
                    <input type="checkbox" aria-label={t('hosted.issue.list.sel.all')} checked={allPicked} disabled={!online} onChange={() => (allPicked ? selection.clear() : selection.selectLoaded(loadedIds))} data-testid="income-pick-all" />
                  )}
                </span>
                <div className="hp-idoc-head" aria-hidden="true">
                  <span>{t('hosted.issue.colDocument')}</span>
                  <span>{t('hosted.moneyPages.customer')}</span>
                  <span>{t('hosted.issue.colDate')}</span>
                  <span>{t('hosted.expenseDocuments.columns.due')}</span>
                  <span>{t('hosted.incomeDocuments.columns.state')}</span>
                  <span>{t('hosted.issue.colAmount')}</span>
                </div>
              </div>
              <ul className="hp-idoc-list">
                <IncomeTotalRow totals={rowTotals} />
                {r.map((row) => (
                  <IncomeListRowItem
                    key={row.key}
                    row={row}
                    noNumber={row.kind === 'document' && missingIds.has(row.id)}
                    onOpen={row.kind === 'document' ? () => openOver({ doc: row.id }) : row.kind === 'owed' ? openOwed(row) : redate.payments ? () => openOver({ payment: row.id }) : undefined}
                    onOpenCreditNote={(id) => openOver({ doc: id })}
                    pick={row.kind === 'document' ? { checked: selection.isSelected(row.id), disabled: !online, onPick: (shift) => (shift ? selection.range(row.id, loadedIds) : selection.toggle(row.id)) } : undefined}
                    action={
                      row.toInvoice && mayIssue ? (
                        <>
                          <button type="button" className="hp-link-button press" disabled={mark.busy} onClick={() => mark.set(row.id, true, 'to_issue')} data-testid="income-not-for-invoice">
                            {t('hosted.documentsDue.notForInvoice')}
                          </button>
                          {canIssue && (
                            <Button variant="secondary" size="sm" disabled={note.busy !== null} onClick={() => void note.open(row.id)} data-testid="income-make-invoice">
                              {t('hosted.moneyPages.makeInvoice')}
                            </Button>
                          )}
                        </>
                      ) : row.writtenOff && writeOffOn && redate.owed && canWriteOff(profile) ? (
                        <Button variant="secondary" size="sm" disabled={undo.isPending} onClick={() => undoWriteOff(row.writtenOff!)} data-testid="income-undo-write-off">
                          {t('hosted.moneyPages.undo')}
                        </Button>
                      ) : mayIssue && row.kind === 'owed' && !row.writtenOff && marked.has(row.id) ? (
                        <button type="button" className="hp-link-button press" disabled={!online || entryMark.isPending} onClick={() => needsDocument(row.id)} data-testid="income-needs-document">
                          {t('hosted.documentFirst.needsDocument')}
                        </button>
                      ) : undefined
                    }
                  >
                    {chase.has(row.key) && <CollectionRowActions profile={profile} customerId={chase.get(row.key)!} customerName={row.client} currency={row.currency} late />}
                  </IncomeListRowItem>
                ))}
              </ul>
            </section>
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      )}
      </>
      )}
      {toIssue && <DocumentsDuePage profile={profile} filter={{ q: filters.q, customerId: filters.customerId, from: filters.from, to: filters.to }} quietEmpty={(rows?.length ?? 0) > 0} />}

      {(state === 'all' || state === 'collected') && !narrowed && !onlyMissing && (
        <WithoutDocument
          profile={profile}
          enabled
          open={search.withoutDocument === true}
          onOpen={() => {
            trackIncomeBucketOpened('without_document');
            openOver({ withoutDocument: true });
          }}
          onClose={closeOver}
        />
      )}

      <IssuedSelectionBar
        open={selection.active}
        count={pickedIds.length}
        allMatching={false}
        selectAllCount={null}
        overCount={pickedIds.length > ISSUED_ZIP_MAX_FILES}
        canSend={canSend}
        sendFirst={state === 'to-collect' || filters.notSent === true}
        offline={!online}
        phase={zip.phase}
        onClear={selection.clear}
        onSelectAll={() => undefined}
        onDownload={() => void flow.pressDownload()}
        onSend={flow.pressSend}
        asks={flow.asks}
        choice={flow.asking && flow.check?.copies ? <CopyChoiceMenu copies={flow.check.copies} timeZone={profile.timezone} onPick={flow.pick} onClose={flow.closeAsk} /> : null}
      />
      <AllocationNoticeDrawer profileId={profile.id} flow={flow} count={pickedIds.length} onShowAll={() => setSearch(incomeSearchOf({ state: 'all', noNumber: true }))} />
      {adding && missingItems.some((m) => m.id === adding) && (
        <AllocationDrawer profileId={profile.id} item={missingItems.find((m) => m.id === adding)!} requestUrl={missing.data?.requestUrl ?? null} onClose={() => setAdding(null)} />
      )}
      {bulk.phase && (
        <BulkSendDrawer
          phase={bulk.phase}
          selected={pickedIds.length}
          titleOf={titleOf}
          onConfirm={() => void bulk.confirm()}
          onCancel={bulk.close}
          onShowSkipped={(ids) => {
            // What was left out stays picked, so it is what the list shows as chosen.
            bulk.close();
            selection.selectLoaded(ids.filter((id) => loadedIds.includes(id)));
          }}
          onRetry={(ids) => void bulk.start(ids)}
        />
      )}
      {search.doc && (
        <Drawer title={t('hosted.issue.listTitle')} onClose={closeOver} closeLabel={t('hosted.issue.list.panel.close')} size="document">
          <div data-testid="issued-panel">
            <IssuedDocumentPage key={search.doc} profile={profile} documentId={search.doc} justIssued={false} embedded />
          </div>
        </Drawer>
      )}
      <IncomeDrawerHost profile={profile} drawer={drawer} documentFor={opened && opened.source !== 'document' ? opened : undefined} onClose={closeOver} onOpen={(next) => openOver(next)} />
      {(issuing || note.start) && (
        <IssueDocumentDrawer
          profile={profile}
          {...(note.start ? { start: note.start } : {})}
          onClose={() => {
            setIssuing(false);
            note.close();
          }}
          onIssued={(doc) => {
            setIssuing(false);
            note.close();
            void navigate({ to: `/p/${profile.id}/documents/issued/${doc.id}`, search: { issued: true } } as never);
          }}
        />
      )}
    </>
  );
}
