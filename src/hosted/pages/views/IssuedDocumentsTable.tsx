import { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Drawer } from '../../components/Drawer';
import { rememberDocumentsList } from '../../data/documentsListMemory';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type Currency, type HostedProfile, type IssuedDocumentListItem, type IssuedDocumentsQuery } from '../../api/client';
import { trackDocumentsList } from '../../analytics/portalAnalytics';
import { IssuedDocumentChips } from '../../components/IssuedDocumentChips';
import { stateLabel } from '../../components/IssuedStatusLine';
import { Skeleton } from '../../components/QueryView';
import { DocTypeIcon } from './docTypeIcons';
import { SearchInput } from '../../../components/filters/SearchInput';
import { getLocale } from '../../../lib/i18n/core';
import { DEFAULT_DOC_SORT, DOC_SORTS, type DocSort, type DocumentsListSearch } from '../../data/filters';
import { countFiltersOf, listQueryOf, recentMonths } from '../../data/issuedListQuery';
import { useIssuedDocumentCounts, useIssuedDocumentList } from '../../data/issuedQueries';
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

const customerName = (doc: IssuedDocumentListItem) => (typeof doc.customer.name === 'string' ? doc.customer.name : '');
const FILTER_EVENT_DEBOUNCE_MS = 800;
const SEARCH_DEBOUNCE_MS = 300;
const monthName = (value: string, language: Parameters<typeof getLocale>[0]) => {
  const [year, month] = value.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
};
/** A header sorts both ways: its first click is the default direction of the pair. */
const flipSort = (current: DocSort, desc: DocSort, asc: DocSort): DocSort => (current === desc ? asc : desc);
const ariaSort = (current: DocSort, desc: DocSort, asc: DocSort): 'ascending' | 'descending' | 'none' => (current === desc ? 'descending' : current === asc ? 'ascending' : 'none');

export function IssuedDocumentsTable({ profile, customerId, base, search, change, canSend, onIssue, emptyExtra, docHref, renderDocument }: IssuedDocumentsTableProps) {
  const { t, language } = useLanguage();
  const online = useOnline();
  const today = useMemo(() => todayInZone(profile.timezone), [profile.timezone]);
  const query = listQueryOf(search, canSend, customerId, base);
  const list = useIssuedDocumentList(profile.id, query);
  const counts = useIssuedDocumentCounts(profile.id, countFiltersOf(query));
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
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
  const narrowed = Boolean(search.state || search.notSent || search.q || search.month);

  // MUT-1594 AC7: which controls are on (never a term or a month), once the person stops changing them; never on first load.
  const filteredKey = JSON.stringify({ state: search.state ?? 'all', not_sent: search.notSent === true, search: Boolean(search.q), sort: search.sort ?? DEFAULT_DOC_SORT, month: Boolean(search.month), from: customerId ? 'client' : 'income' });
  const initialKey = useRef(filteredKey);
  useEffect(() => {
    if (filteredKey === initialKey.current) return;
    const timer = window.setTimeout(() => trackDocumentsList('documents_list_filtered', JSON.parse(filteredKey) as Record<string, string | boolean>), FILTER_EVENT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filteredKey]);

  const sort = search.sort ?? DEFAULT_DOC_SORT;
  const months = useMemo(() => recentMonths(today), [today]);
  const notFound = list.error instanceof ApiError && list.error.status === 404;
  if (notFound) return null;
  return (
    <>
      <div className="hp-issued-toolbar" data-testid="issued-toolbar">
        <SearchInput value={search.q ?? ''} onChange={(value) => change({ q: value.trim() || undefined })} placeholder={t('hosted.issue.list.search')} debounceMs={SEARCH_DEBOUNCE_MS} />
        <select className="hp-issued-sort-menu" aria-label={t('hosted.issue.list.sort.label')} value={sort} disabled={!online} onChange={(e) => change({ sort: e.target.value === DEFAULT_DOC_SORT ? undefined : (e.target.value as DocumentsListSearch['sort']) })} data-testid="issued-sort">
          {DOC_SORTS.map((key) => (
            <option key={key} value={key}>
              {t(`hosted.issue.list.sort.${key}`)}
            </option>
          ))}
        </select>
        <select aria-label={t('hosted.issue.list.month.label')} value={search.month ?? ''} disabled={!online} onChange={(e) => change({ month: e.target.value || undefined })} data-testid="issued-month">
          <option value="">{t('hosted.issue.list.month.all')}</option>
          {(search.month && !months.includes(search.month) ? [search.month, ...months] : months).map((value) => (
            <option key={value} value={value}>
              {monthName(value, language)}
            </option>
          ))}
        </select>
      </div>
      <IssuedDocumentChips
        counts={counts.data}
        state={search.state}
        notSent={search.notSent === true}
        showNotSent={canSend}
        disabled={!online}
        onState={(state) => change({ state })}
        onNotSent={(on) => change({ notSent: on ? true : undefined })}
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
          {/* TODO(MUT-1585 empty state): the Claude Design still for "No documents yet" goes here; text only until it is picked. */}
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
          <Button variant="secondary" size="sm" onClick={() => change({ state: undefined, notSent: undefined, q: undefined, month: undefined })}>
            {t('hosted.issue.list.noMatch.action')}
          </Button>
        </div>
      ) : (
        <>
          <table className="hp-issued-table" data-testid="issued-table">
            <thead>
              <tr>
                <th scope="col">{t('hosted.issue.colDocument')}</th>
                {!customerId && <th scope="col">{t('hosted.issue.colClient')}</th>}
                <th scope="col" aria-sort={ariaSort(sort, 'date_desc', 'date_asc')}>
                  <button type="button" className="hp-issued-sort" disabled={!online} onClick={() => change({ sort: flipSort(sort, 'date_desc', 'date_asc') === DEFAULT_DOC_SORT ? undefined : (flipSort(sort, 'date_desc', 'date_asc') as DocumentsListSearch['sort']) })} data-testid="issued-sort-date">
                    {t('hosted.issue.colDate')}
                  </button>
                </th>
                <th scope="col">{t('hosted.issue.colStatus')}</th>
                {canSend && <th scope="col">{t('hosted.issue.list.col.delivery')}</th>}
                <th scope="col" className="hp-num" aria-sort={ariaSort(sort, 'amount_desc', 'amount_asc')}>
                  <button type="button" className="hp-issued-sort" disabled={!online} onClick={() => change({ sort: flipSort(sort, 'amount_desc', 'amount_asc') as DocumentsListSearch['sort'] })} data-testid="issued-sort-amount">
                    {t('hosted.issue.colAmount')}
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
                    <td>
                      <Link className="hp-link hp-issued-doc" to={docHref(doc)} onClick={renderDocument ? (e) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); openDoc(doc.id); } } : undefined}>
                        <DocTypeIcon type={doc.docType} />
                        {`${t(`hosted.issue.types.${doc.docType}`)} ${doc.displayNumber ?? doc.number}`}
                      </Link>
                    </td>
                    {!customerId && <td dir="auto">{customerName(doc)}</td>}
                    <td>{formatDay(doc.documentDate, language)}</td>
                    <td>
                      <Badge variant={status.chip.tone} size="sm" data-testid="issued-status">
                        {stateLabel(t, language, status.chip)}
                      </Badge>
                    </td>
                    {canSend && (
                      <td className="hp-issued-row-delivery" data-testid="issued-delivery">
                        {delivery ? t(`hosted.issue.list.delivery.${delivery.emailState === 'BOUNCED' ? 'BOUNCED' : delivery.state}`) : ''}
                      </td>
                    )}
                    <td className="hp-num">{formatDecimal(doc.gross, doc.currency as Currency, language)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.hasNextPage && (
            <Button variant="secondary" size="sm" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage} data-testid="issued-more">
              {t('hosted.issue.list.showMore')}
            </Button>
          )}
        </>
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
