import { useEffect, useMemo, useRef, useState } from 'react';
import { ExportListButton } from '../../components/transfer/ExportListButton';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { Drawer } from '../../components/Drawer';
import { rememberDocumentsList } from '../../data/documentsListMemory';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, api, type Schemas, type Currency, type HostedProfile, type IssuedDocumentListItem, type IssuedDocumentsQuery } from '../../api/client';
import { trackDocumentsList } from '../../analytics/portalAnalytics';
import { BulkSendDrawer, type BulkPhase } from '../../components/BulkSendDrawer';
import { IssuedDocumentChips } from '../../components/IssuedDocumentChips';
import { IssuedSelectionBar } from '../../components/IssuedSelectionBar';
import { bulkSentProps, BULK_SEND_MAX, type BulkPlan, type BulkResult } from '../../data/issuedBulkSend';
import { ISSUED_ZIP_MAX_FILES, useIssuedZip } from '../../data/issuedZip';
import { useReceiptSelection } from '../../data/receiptSelection';
import { createAttemptKey } from '../../data/attemptKey';
import { profileKey } from '../../session/me';
import { stateLabel } from '../../components/stateLabel';
import { StateChip } from '../../components/StateChip';
import { Scene } from '../../components/Scene';
import { Skeleton } from '../../components/QueryView';
import { SortDownIcon, SortUpIcon } from '../../../components/icons/generated';
import { DocTypeIcon } from './docTypeIcons';
import { SearchInput } from '../../../components/filters/SearchInput';
import { getLocale } from '../../../lib/i18n/core';
import { DEFAULT_DOC_SORT, DOC_SORTS, DOC_STATES, type DocSort, type DocumentsListSearch } from '../../data/filters';
import { countQueryOf, listQueryOf, menuMonths } from '../../data/issuedListQuery';
import { quoteAcceptOn, quotesOn } from '../../data/quotes';
import { useMeOrNull } from '../../session/me';
import { useIssuedDocumentCounts, useIssuedDocumentList } from '../../data/issuedQueries';
import { documentTypeSettingsOf } from '../../data/documentTypes';
import { quantitySummary } from '../../data/deliveryNote';
import { useIssuingRules } from '../../data/issuingRules';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { useOnline } from '../../data/useOnline';
import { deliveryOf, statusOf } from './issuedStatus';

/**
 * MUT-1594 (epic MUT-1585): the issued documents list: state chips with counts, the Not sent toggle, every document page
 * after page, and each row's state and delivery in the MUT-1584 words. The list's state lives in the URL (`search`), so
 * Back, reload and a pasted link reproduce it. Income's Documents view and a client's Documents tab are this one list.
 */
export interface IssuedDocumentsTableProps {
  profile: HostedProfile;
  /** A client's Documents tab: the client is fixed, its column goes. */
  customerId?: string | undefined;
  /** The client tab's own filters (type, currency, period), beside the list's. */
  base?: Pick<IssuedDocumentsQuery, 'docType' | 'currency' | 'from' | 'to'> | undefined;
  search: DocumentsListSearch;
  change: (next: Partial<DocumentsListSearch>) => void;
  /** DOCUMENT_SEND is on and the person may issue: Not sent and the Delivery column exist. */
  canSend: boolean;
  /** The empty profile's action, when the person may issue. */
  onIssue?: (() => void) | undefined;
  /** Where the empty profile's guide goes. */
  emptyExtra?: React.ReactNode;
  /** Opens a document: its deep link (a new tab, a pasted link). */
  docHref: (doc: IssuedDocumentListItem) => string;
  /** MUT-1593: the document's own view, shown in the panel over the list (the same component as the deep-link page). */
  renderDocument?: ((documentId: string) => React.ReactNode) | undefined;
}

/** The older table's chip; layout C's segment values (to-collect, collected) are not chips. */
const chipOf = (state: DocumentsListSearch['state']) => (state && (DOC_STATES as readonly string[]).includes(state) ? (state as (typeof DOC_STATES)[number]) : undefined);
const customerName = (doc: IssuedDocumentListItem) => (typeof doc.customer.name === 'string' ? doc.customer.name : '');
const FILTER_EVENT_DEBOUNCE_MS = 800;
const SEARCH_DEBOUNCE_MS = 300;
const monthName = (value: string, language: Parameters<typeof getLocale>[0]) => {
  const [year, month] = value.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
};
/** A header sorts both ways: its first click is the default direction of the pair. */
const flipSort = (current: DocSort, desc: DocSort, asc: DocSort): DocSort => (current === desc ? asc : desc);
/** The sorted header's direction mark: decorative, `aria-sort` carries the meaning. */
function SortMark({ direction }: { direction: 'ascending' | 'descending' | 'none' }) {
  if (direction === 'none') return null;
  return (
    <span className="hp-issued-sort-mark" aria-hidden="true" data-sort-icon={direction}>
      {direction === 'descending' ? <SortDownIcon size={16} /> : <SortUpIcon size={16} />}
    </span>
  );
}
const ariaSort = (current: DocSort, desc: DocSort, asc: DocSort): 'ascending' | 'descending' | 'none' => (current === desc ? 'descending' : current === asc ? 'ascending' : 'none');

export function IssuedDocumentsTable({ profile, customerId, base, search, change, canSend, onIssue, emptyExtra, docHref, renderDocument }: IssuedDocumentsTableProps) {
  const { t, language } = useLanguage();
  const online = useOnline();
  const today = useMemo(() => todayInZone(profile.timezone), [profile.timezone]);
  const query = listQueryOf(search, canSend, customerId, base);
  const list = useIssuedDocumentList(profile.id, query);
  const counts = useIssuedDocumentCounts(profile.id, countQueryOf(search, canSend, customerId, base));
  // MUT-1975: the Quotes chip, while /v1/me names quotes (or a link already asks for quotes).
  const quotesShown = quotesOn(useMeOrNull()?.user.features) || search.quotes === true;
  const acceptOn = quoteAcceptOn(useMeOrNull()?.user.features);
  // MUT-2171: the Delivery notes chip shows once the business has issued a note (a switch turned off later keeps it); asked only while the type is switchable at all.
  const rules = useIssuingRules(profile.id);
  const notesSwitchable = documentTypeSettingsOf(rules.data?.rules).length > 0;
  const anyNote = useIssuedDocumentList(profile.id, { docType: 'DELIVERY_NOTE' }, notesSwitchable);
  const notesShown = notesSwitchable && ((anyNote.data?.pages[0]?.items.length ?? 0) > 0 || search.notes === true);
  const listRows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  // MUT-1595: "Show them": the documents a bulk send skipped, each with its reason, in place of the list until cleared.
  const [skipped, setSkipped] = useState<Array<{ id: string; reason: string }> | null>(null);
  const skippedDocs = useQueries({ queries: (skipped ?? []).map((s) => ({ queryKey: profileKey(profile.id, 'issued', 'doc', s.id), queryFn: ({ signal }: { signal: AbortSignal }) => api.issuedDocument(profile.id, s.id, signal) })) });
  const rows = useMemo(() => (skipped ? skippedDocs.flatMap((q) => (q.data ? [q.data as IssuedDocumentListItem] : [])) : listRows), [skipped, skippedDocs, listRows]);
  const reasonOf = useMemo(() => new Map((skipped ?? []).map((s) => [s.id, s.reason])), [skipped]);
  const navigate = useNavigate();
  const router = useRouter();
  // MUT-1593: the open document is the URL's `doc`; opening pushes a history entry, so Back closes it.
  const docId = search.doc;
  const openedHere = useRef(false);
  const goDoc = (id: string | undefined, replace: boolean) => void navigate({ to: '.', search: ((prev: Record<string, unknown>) => ({ ...prev, doc: id })) as never, replace });
  const openDoc = (id: string) => {
    openedHere.current = true;
    goDoc(id, false);
  };
  const closeDoc = () => {
    const id = docId;
    if (openedHere.current) {
      openedHere.current = false;
      router.history.back();
    } else goDoc(undefined, true);
    if (id) window.setTimeout(() => document.querySelector<HTMLElement>(`[data-doc-id="${id}"]`)?.focus(), 0);
  };
  const at = docId ? rows.findIndex((row) => row.id === docId) : -1;
  const neighbour = (step: -1 | 1) => (at >= 0 ? rows[at + step] : undefined);
  // MUT-1593 AC7: once per open (not per previous/next), never carrying a number or a client.
  const openedType = at >= 0 ? rows[at]!.docType.toLowerCase() : null;
  const trackedOpen = useRef<string | null>(null);
  useEffect(() => {
    if (!docId) {
      trackedOpen.current = null;
      return;
    }
    if (trackedOpen.current === null && openedType) {
      trackedOpen.current = docId;
      trackDocumentsList('document_preview_opened', { doc_type: openedType, from: customerId ? 'client' : 'income' });
    }
  }, [docId, openedType, customerId]);
  // The deep-link page's back link returns to this list with its filters.
  const rememberKey = JSON.stringify({ ...search, doc: undefined });
  useEffect(() => rememberDocumentsList(profile.id, JSON.parse(rememberKey) as Record<string, unknown>), [profile.id, rememberKey]);
  const narrowed = Boolean(search.state || search.quotes || search.notes || search.notSent || search.q || search.month);

  // MUT-1594 AC7: which controls are on (never a term or a month), once the person stops changing them; never on first load.
  const filteredKey = JSON.stringify({ state: search.state ?? 'all', not_sent: search.notSent === true, search: Boolean(search.q), sort: search.sort ?? DEFAULT_DOC_SORT, month: Boolean(search.month), from: customerId ? 'client' : 'income' });
  const initialKey = useRef(filteredKey);
  useEffect(() => {
    if (filteredKey === initialKey.current) return;
    const timer = window.setTimeout(() => trackDocumentsList('documents_list_filtered', JSON.parse(filteredKey) as Record<string, string | boolean>), FILTER_EVENT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filteredKey]);

  // MUT-1595: the selection belongs to this result (chip, search, month, sort); another result starts it over.
  const loadedIds = useMemo(() => rows.map((row) => row.id), [rows]);
  const selection = useReceiptSelection(JSON.stringify(query), loadedIds);
  const pickedIds = useMemo(() => selection.state.ids.filter((id) => loadedIds.includes(id)), [selection.state.ids, loadedIds]);
  const quoteCounts = counts.data?.quotes;
  const matching = search.quotes ? (quoteCounts ? (search.quoteState ? quoteCounts[search.quoteState] : Object.values(quoteCounts).reduce((a, b) => a + b, 0)) : null) : (counts.data?.[chipOf(search.state) ?? 'all'] ?? null);
  const selectedCount = selection.state.allMatching ? (matching ?? 0) : pickedIds.length;
  const allLoadedPicked = loadedIds.length > 0 && loadedIds.every((id) => selection.isSelected(id));
  const selectAllCount = !skipped && allLoadedPicked && list.hasNextPage && matching !== null && matching > loadedIds.length ? matching : null;
  const zip = useIssuedZip(profile.id, JSON.stringify(query) + selectedCount);
  const filterBody = (): Schemas['IssuedSelectionFilter'] =>
    ({ ...(query.state ? { state: query.state } : {}), ...(query.notSent ? { notSent: true } : {}), ...(query.q ? { q: query.q } : {}), ...(query.from ? { from: query.from } : {}), ...(query.to ? { to: query.to } : {}), ...(query.docType ? { docType: query.docType } : {}), ...(query.customerId ? { customerId: query.customerId } : {}), ...(query.currency ? { currency: query.currency } : {}) }) as Schemas['IssuedSelectionFilter'];
  const download = () => void zip.download(selection.state.allMatching ? { filter: filterBody(), locale: language } : { ids: pickedIds, locale: language }, selectedCount, selection.state.allMatching);
  const pick = (id: string, shift: boolean) => (shift ? selection.range(id, loadedIds) : selection.toggle(id));
  useEffect(() => {
    if (!selection.active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.drawer')) selection.clear();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selection]);

  const queryClient = useQueryClient();
  const [bulk, setBulk] = useState<BulkPhase | null>(null);
  const sendBody = useRef<{ ids: string[] } | { filter: Schemas['IssuedSelectionFilter'] }>({ ids: [] });
  const attempt = useRef(createAttemptKey());
  const startSend = async (ids?: string[]) => {
    sendBody.current = ids ? { ids: ids.slice(0, BULK_SEND_MAX) } : selection.state.allMatching ? { filter: filterBody() } : { ids: pickedIds.slice(0, BULK_SEND_MAX) };
    setBulk({ kind: 'planning' });
    try {
      setBulk({ kind: 'confirm', plan: (await api.sendIssuedBatch(profile.id, { ...sendBody.current, dryRun: true }, null)) as BulkPlan });
    } catch {
      setBulk({ kind: 'error' });
    }
  };
  const confirmSend = async () => {
    if (bulk?.kind !== 'confirm') return;
    const { plan } = bulk;
    setBulk({ kind: 'sending', plan });
    try {
      const result = (await api.sendIssuedBatch(profile.id, sendBody.current, attempt.current.keyFor(sendBody.current))) as BulkResult;
      trackDocumentsList('documents_bulk_sent', bulkSentProps(result, plan.alreadySent.length > 0, plan.capped || selectedCount > BULK_SEND_MAX));
      if (selection.state.allMatching) selection.clear();
      else selection.drop(result.sent.map((x) => x.id));
      void queryClient.invalidateQueries({ queryKey: profileKey(profile.id, 'issued') });
      setBulk({ kind: 'result', plan, result });
    } catch {
      setBulk({ kind: 'error' });
    }
  };
  const titleOf = (id: string, docType: string, number: number) => {
    const row = rows.find((r) => r.id === id);
    return `${t(`hosted.issue.types.${docType}`)} ${row?.displayNumber ?? number}`;
  };
  const sendFirst = search.state === 'unpaid' || search.state === 'overdue' || search.notSent === true;

  const sort = search.sort ?? DEFAULT_DOC_SORT;
  const months = menuMonths(counts.data?.months, search.month);
  const notFound = list.error instanceof ApiError && list.error.status === 404;
  if (notFound) return null;
  return (
    <>
      <div className="hp-issued-toolbar" data-testid="issued-toolbar">
        <SearchInput value={search.q ?? ''} onChange={(value) => change({ q: value.trim() || undefined })} placeholder={t('hosted.issue.list.search')} debounceMs={SEARCH_DEBOUNCE_MS} />
        <ExportListButton profile={profile} list="documents" filters={query} />
        <select className="hp-issued-sort-menu" aria-label={t('hosted.issue.list.sort.label')} value={sort} disabled={!online} onChange={(e) => change({ sort: e.target.value === DEFAULT_DOC_SORT ? undefined : (e.target.value as DocumentsListSearch['sort']) })} data-testid="issued-sort">
          {DOC_SORTS.map((key) => (
            <option key={key} value={key}>
              {t(`hosted.issue.list.sort.${key}`)}
            </option>
          ))}
        </select>
        <select aria-label={t('hosted.issue.list.month.label')} value={search.month ?? ''} disabled={!online} onChange={(e) => change({ month: e.target.value || undefined })} data-testid="issued-month">
          <option value="">{t('hosted.issue.list.month.all')}</option>
          {months.map((value) => (
            <option key={value} value={value}>
              {monthName(value, language)}
            </option>
          ))}
        </select>
      </div>
      {skipped && (
        <div className="hp-doc-chips" data-testid="issued-skipped-chip">
          <button type="button" className="hp-doc-chip" aria-pressed="true" onClick={() => setSkipped(null)}>
            {t('hosted.issue.list.chipSkipped', { n: String(skipped.length) })} <bdi className="hp-doc-chip-count">{t('hosted.issue.list.chipSkippedClear')}</bdi>
          </button>
        </div>
      )}
      <IssuedDocumentChips
        counts={counts.data}
        state={chipOf(search.state)}
        notSent={search.notSent === true}
        showNotSent={canSend}
        disabled={!online}
        onState={(state) => change({ state, quotes: undefined, quoteState: undefined, notes: undefined })}
        onNotSent={(on) => change({ notSent: on ? true : undefined })}
        notes={notesShown ? { on: search.notes === true, onToggle: (on) => change({ notes: on ? true : undefined, quotes: undefined, quoteState: undefined, state: undefined }) } : undefined}
        quotes={quotesShown ? { on: search.quotes === true, state: search.quoteState, accepted: acceptOn ? search.accepted === true : undefined, counts: quoteCounts, onToggle: (on) => change({ quotes: on ? true : undefined, quoteState: undefined, accepted: undefined, state: undefined, notes: undefined }), onState: (quoteState) => change({ quoteState }), onAccepted: (accepted) => change({ accepted: accepted ? true : undefined }) } : undefined}
      />
      {list.isError ? (
        <div role="alert" data-testid="issued-error">
          <p>{t('hosted.issue.list.error')}</p>
          <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>
            {t('hosted.issue.list.retry')}
          </Button>
        </div>
      ) : !list.data ? (
        <Skeleton />
      ) : rows.length === 0 && !narrowed ? (
        <div data-testid="issued-empty">
          <div className="hp-documents-empty">
            <Scene name="documents-empty" size={120} motion="drop-in" />
          </div>
          <p className="hp-muted">{t('hosted.issue.list.empty.title')}</p>
          {onIssue && (
            <Button variant="secondary" size="sm" onClick={onIssue} data-testid="issued-empty-issue">
              {t('hosted.issue.list.empty.action')}
            </Button>
          )}
          {emptyExtra}
        </div>
      ) : rows.length === 0 ? (
        <div data-testid="issued-no-match">
          <p className="hp-muted">{t('hosted.issue.list.noMatch.title')}</p>
          <Button variant="secondary" size="sm" onClick={() => change({ state: undefined, quotes: undefined, quoteState: undefined, notSent: undefined, q: undefined, month: undefined })}>
            {t('hosted.issue.list.noMatch.action')}
          </Button>
        </div>
      ) : (
        <>
          <table className="hp-issued-table" data-testid="issued-table">
            <thead>
              <tr>
                <th scope="col" className="hp-issued-check">
                  <input
                    type="checkbox"
                    aria-label={t('hosted.issue.list.sel.all')}
                    checked={allLoadedPicked}
                    disabled={!online}
                    onChange={() => (allLoadedPicked ? selection.clear() : selection.selectLoaded(loadedIds))}
                    data-testid="issued-check-all"
                  />
                </th>
                <th scope="col">{t('hosted.issue.colDocument')}</th>
                {!customerId && <th scope="col">{t('hosted.issue.colClient')}</th>}
                <th scope="col" aria-sort={ariaSort(sort, 'date_desc', 'date_asc')}>
                  <button type="button" className="hp-issued-sort" disabled={!online} onClick={() => change({ sort: flipSort(sort, 'date_desc', 'date_asc') === DEFAULT_DOC_SORT ? undefined : (flipSort(sort, 'date_desc', 'date_asc') as DocumentsListSearch['sort']) })} data-testid="issued-sort-date">
                    {t('hosted.issue.colDate')}
                    <SortMark direction={ariaSort(sort, 'date_desc', 'date_asc')} />
                  </button>
                </th>
                <th scope="col">{t('hosted.issue.colStatus')}</th>
                {canSend && <th scope="col">{t('hosted.issue.list.col.delivery')}</th>}
                <th scope="col" className="hp-num" aria-sort={ariaSort(sort, 'amount_desc', 'amount_asc')}>
                  <button type="button" className="hp-issued-sort" disabled={!online} onClick={() => change({ sort: flipSort(sort, 'amount_desc', 'amount_asc') as DocumentsListSearch['sort'] })} data-testid="issued-sort-amount">
                    {t('hosted.issue.colAmount')}
                    <SortMark direction={ariaSort(sort, 'amount_desc', 'amount_asc')} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((doc) => {
                const status = statusOf(doc, today);
                const delivery = deliveryOf(doc, canSend);
                return (
                  <tr key={doc.id} className="hp-issued-row" tabIndex={-1} data-doc-id={doc.id} aria-selected={doc.id === docId} data-testid="issued-row" onClick={renderDocument ? (e) => { if (!(e.target as HTMLElement).closest('a,button,input,select')) openDoc(doc.id); } : undefined}>
                    <td className="hp-issued-check">
                      <input
                        type="checkbox"
                        aria-label={t('hosted.issue.list.sel.row', { name: `${t(`hosted.issue.types.${doc.docType}`)} ${doc.displayNumber ?? doc.number}` })}
                        checked={selection.isSelected(doc.id)}
                        disabled={!online}
                        onChange={() => undefined}
                        onClick={(e) => pick(doc.id, e.shiftKey)}
                        data-testid="issued-check"
                      />
                    </td>
                    <td>
                      <Link className="hp-link hp-issued-doc" to={docHref(doc)} onClick={renderDocument ? (e) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); openDoc(doc.id); } } : undefined}>
                        <DocTypeIcon type={doc.docType} />
                        {`${t(`hosted.issue.types.${doc.docType}`)} ${doc.displayNumber ?? doc.number}`}
                      </Link>
                      {reasonOf.get(doc.id) && (
                        <div className="hp-muted" data-testid="issued-skip-reason">
                          {t(`hosted.issue.list.bulk.rowReason.${reasonOf.get(doc.id)}`)}
                        </div>
                      )}
                    </td>
                    {!customerId && <td dir="auto">{customerName(doc)}</td>}
                    <td>{formatDay(doc.documentDate, language)}</td>
                    <td>
                      {/* MUT-2171: a delivery note owes nothing: only a cancelled one carries a chip. */}
                      {(doc.docType !== 'DELIVERY_NOTE' || status.chip.key === 'CANCELLED') && (
                        <StateChip tone={status.chip.tone} testId="issued-status">
                          {stateLabel(t, language, status.chip)}
                        </StateChip>
                      )}
                      {/* MUT-2214: a quote that was accepted says so, once and without colour alarm (QUOTE_ACCEPT). */}
                      {acceptOn && doc.docType === 'QUOTE' && doc.acceptance && (
                        <StateChip tone="paid" testId="issued-quote-accepted">
                          {t('hosted.quote.accepted')}
                        </StateChip>
                      )}
                    </td>
                    {canSend && (
                      <td className="hp-issued-row-delivery" data-testid="issued-delivery">
                        {delivery ? t(`hosted.issue.list.delivery.${delivery.emailState === 'BOUNCED' ? 'BOUNCED' : delivery.state}`) : ''}
                      </td>
                    )}
                    {/* MUT-2171: a note's amount slot is its quantities, muted, never money and never in a total. */}
                    {doc.docType === 'DELIVERY_NOTE' && !doc.deliveryNote?.pricesShown ? (
                      <td className="hp-num hp-muted" data-testid="issued-quantities">
                        <bdi dir="auto">{quantitySummary(doc.lines)}</bdi>
                      </td>
                    ) : (
                      <td className="hp-num">{formatDecimal(doc.gross, doc.currency as Currency, language)}</td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!skipped && list.hasNextPage && (
            <Button variant="secondary" size="sm" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage} data-testid="issued-more">
              {t('hosted.issue.list.showMore')}
            </Button>
          )}
        </>
      )}
          <IssuedSelectionBar
        open={selection.active}
        count={selectedCount}
        allMatching={selection.state.allMatching}
        selectAllCount={selectAllCount}
        overCount={selectedCount > ISSUED_ZIP_MAX_FILES}
        canSend={canSend}
        sendFirst={sendFirst}
        offline={!online}
        phase={zip.phase}
        onClear={selection.clear}
        onSelectAll={selection.selectAllMatching}
        onDownload={download}
        onSend={() => void startSend()}
      />
      {bulk && (
        <BulkSendDrawer
          phase={bulk}
          selected={selectedCount}
          titleOf={titleOf}
          onConfirm={() => void confirmSend()}
          onCancel={() => setBulk(null)}
          onShowSkipped={(ids) => {
            const all = bulk.kind === 'result' ? bulk.result.skipped : bulk.kind === 'confirm' ? bulk.plan.skipped : [];
            setSkipped(all.filter((x) => ids.includes(x.id)));
            setBulk(null);
            selection.clear();
          }}
          onRetry={(ids) => void startSend(ids)}
        />
      )}
      {docId && renderDocument && (
        <Drawer title={at >= 0 ? `${t(`hosted.issue.types.${rows[at]!.docType}`)} ${rows[at]!.displayNumber ?? rows[at]!.number}` : t('hosted.issue.listTitle')} onClose={closeDoc} closeLabel={t('hosted.issue.list.panel.close')} size="document">
          <div
            data-testid="issued-panel"
            onKeyDown={(e) => {
              const target = e.target as HTMLElement;
              if (target.closest('input,textarea,select,[contenteditable="true"]')) return;
              const next = e.key === 'ArrowDown' ? neighbour(1) : e.key === 'ArrowUp' ? neighbour(-1) : undefined;
              if (next) {
                e.preventDefault();
                goDoc(next.id, true);
              }
            }}
          >
            {at >= 0 && (
              <div className="hp-issued-panel-nav">
                <Button variant="secondary" size="sm" disabled={!neighbour(-1)} onClick={() => goDoc(neighbour(-1)!.id, true)} data-testid="issued-panel-prev">
                  {t('hosted.issue.list.panel.prev')}
                </Button>
                <Button variant="secondary" size="sm" disabled={!neighbour(1)} onClick={() => goDoc(neighbour(1)!.id, true)} data-testid="issued-panel-next">
                  {t('hosted.issue.list.panel.next')}
                </Button>
              </div>
            )}
            {renderDocument(docId)}
          </div>
        </Drawer>
      )}
    </>
  );
}
