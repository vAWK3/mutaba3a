import { useMemo } from 'react';
import { CollectionRowActions } from '../../components/collections/CollectionRowActions';
import { ExportListButton } from '../../components/transfer/ExportListButton';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { trackIncomeBucketOpened, useIncomeListViewed } from '../../analytics/moneyLists';
import { BucketRow } from '../../components/documentFirst/BucketRow';
import { WithoutDocument } from '../../components/documentFirst/WithoutDocument';
import { Drawer } from '../../components/Drawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useDocumentsDue } from '../../data/documentsDueQueries';
import { INCOME_DOC_STATES, type DocumentsListSearch, type IncomeDocState } from '../../data/filters';
import { redateAffordancesFor } from '../../data/incomeAffordances';
import { useIncomeAmounts, useIssuedDocumentList } from '../../data/issuedQueries';
import { useWriteGate } from '../../session/me';
import { todayInZone } from '../../format/dates';
import { needsBucketCurrencies } from '../expenses/expenseDocumentRows';
import { IncomeDocumentRow, IncomeDocumentsHead } from './IncomeDocumentRow';
import { IssuedDocumentPage } from './IssuedDocuments';
import { entryRow, incomeBucketsShown, incomeRow, serverStateOf, type IncomeDocumentRow as Row } from './incomeDocumentRows';
import { ShowMore } from './shared';
import './incomeDocuments.css';

/**
 * MUT-2030 (layout C): Income's Documents on a business profile with `business_terms`, and the client page's income list
 * (`customerId`). One list of the issued documents that stand for an amount (`billing=true`, MUT-2069), a segment
 * All · To collect · Collected, a state word per row. Receipts sit inside the row of the tax invoice they paid; credit notes
 * stay in the documents library. After the list (All): the To issue and Without document bucket rows. A row opens the
 * document in a panel (`?doc=`), as the older table did.
 * MUT-2387: with `showUndocumented` the list reads `/v1/income/amounts`: the same documents with the Owed and Received no
 * document stands for, each marked; an entry opens its own drawer (`?income=` / `?payment=`), and the Without document row
 * (whose records are then in the list) goes.
 */
export type IncomeListSearch = DocumentsListSearch & { withoutDocument?: true };

export interface IncomeDocumentsListProps {
  profile: HostedProfile;
  state: IncomeDocState;
  search: IncomeListSearch;
  /** Merges into the page's search; the caller keeps its own keys (view, tab). */
  onChange: (patch: Partial<IncomeListSearch> & { income?: string; payment?: string }) => void;
  /** MUT-2387: the "Show without document" switch is on (the page holds it, beside its State control). */
  showUndocumented?: boolean;
  /** A client's list: the client is fixed, its column and the buckets go. */
  customerId?: string | undefined;
  onOpenToIssue?: (() => void) | undefined;
  /** MUT-2073: Income's State filter sits above the page, so the list draws no segment row and no To issue bucket row. */
  stateMenu?: boolean;
}

export function IncomeDocumentsList({ profile, state, search, onChange, customerId, onOpenToIssue, stateMenu, showUndocumented = false }: IncomeDocumentsListProps) {
  const { t } = useLanguage();
  const today = useMemo(() => todayInZone(profile.timezone), [profile.timezone]);
  const serverState = serverStateOf(state);
  const documents = useIssuedDocumentList(profile.id, { billing: 'true', ...(serverState ? { state: serverState } : {}), ...(customerId ? { customerId } : {}) }, !showUndocumented);
  const amounts = useIncomeAmounts(profile.id, { state: serverState }, showUndocumented);
  const list = showUndocumented ? amounts : documents;
  useIncomeListViewed(state, true);
  const noClient = t('hosted.documentsDue.noClient');
  const items = useMemo(
    () =>
      showUndocumented
        ? amounts.data?.pages.flatMap((page) => page.items)
        : documents.data?.pages.flatMap((page) => page.items).map((document) => ({ source: 'document' as const, document })),
    [showUndocumented, amounts.data, documents.data],
  );
  const walkInLabel = t('common.walkInCustomer');
  const rows = useMemo<Row[] | undefined>(() => items?.map((item) => (item.source === 'document' ? incomeRow(item.document, today, walkInLabel) : entryRow(item, today, noClient))), [items, today, noClient, walkInLabel]);
  const buckets = !customerId && incomeBucketsShown(state);
  const due = useDocumentsDue(profile.id, 'to-issue', 0, buckets && !stateMenu);
  const dueItems = useMemo(() => (due.data?.groups ?? []).flatMap((g) => g.items), [due.data]);
  const dueCurrencies = useMemo(() => needsBucketCurrencies(dueItems), [dueItems]);

  const segments = INCOME_DOC_STATES.map((value) => ({
    value,
    label: value === 'all' ? t('hosted.incomeDocuments.filter.all') : value === 'to-collect' ? t('hosted.invoices.tabs.owed') : t('hosted.invoices.tabs.received'),
  }));
  // MUT-2324: on To collect, each customer's first late document in a currency carries their steps (nothing while Collections is off).
  const chaseRows = useMemo(() => {
    const byDoc = new Map<string, string>();
    if (state !== 'to-collect') return byDoc;
    const customerOf = new Map((items ?? []).map((item) => (item.source === 'document' ? [item.document.id, item.document.customerId] : [item.id, item.customerId])));
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      const id = customerOf.get(row.id);
      if (!id || row.chip?.kind !== 'overdue' || seen.has(`${id}:${row.currency}`)) continue;
      seen.add(`${id}:${row.currency}`);
      byDoc.set(row.id, id);
    }
    return byDoc;
  }, [state, rows, items]);
  const { writable } = useWriteGate();
  const drawers = redateAffordancesFor(profile, writable);
  const open = (row: Row) => onChange({ doc: row.id });
  const openOwed = drawers.owed ? (row: Row) => onChange({ income: row.id }) : undefined;
  const openPayment = drawers.payments ? (row: Row) => onChange({ payment: row.id }) : undefined;
  const docId = search.doc;
  const showClient = !customerId;

  return (
    <>
      <div className="hp-issued-toolbar">
        <ExportListButton profile={profile} list="documents" filters={{ billing: 'true', state: serverState, customerId, undocumented: showUndocumented ? 'with' : undefined }} />
      </div>
      {!stateMenu && (
        <SegmentedTabs<IncomeDocState>
          label={t('hosted.incomeDocuments.filter.label')}
          options={segments}
          value={state}
          onChange={(next) => onChange({ state: next === 'all' ? undefined : next, doc: undefined })}
        />
      )}
      <QueryView
        queries={[list]}
        data={rows}
        loading={<Skeleton rows={4} />}
        isEmpty={(r) => r.length === 0}
        empty={
          state === 'to-collect' ? (
            <Empty title={t('hosted.incomeDocuments.empty.toCollect')} />
          ) : (
            <Empty title={t('hosted.incomeDocuments.empty.all')} />
          )
        }
      >
        {(r) => (
          <>
            <section className="hp-idoc-section hp-idoc-section--dated" aria-label={t('hosted.incomeDocuments.table')}>
              <ul className={`hp-idoc-list${showClient ? '' : ' hp-idoc-list--no-client'}`}>
                <li aria-hidden="true">
                  <IncomeDocumentsHead showClient={showClient} />
                </li>
                {r.map((row) => (
                  <IncomeDocumentRow key={row.id} row={row} showClient={showClient} onOpen={!row.entry ? open : row.entry.source === 'owed' ? openOwed : openPayment}>
                    {chaseRows.has(row.id) && <CollectionRowActions profile={profile} customerId={chaseRows.get(row.id)!} customerName={row.client} currency={row.currency} late />}
                  </IncomeDocumentRow>
                ))}
              </ul>
            </section>
            <ShowMore hasMore={!!list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      {buckets && (
        <>
          {!stateMenu && dueItems.length > 0 && onOpenToIssue && (
            <BucketRow
              kind="income"
              label={t('hosted.invoices.tabs.toIssue')}
              countText={String(dueItems.length)}
              currencies={dueCurrencies}
              onOpen={() => {
                trackIncomeBucketOpened('to_issue');
                onOpenToIssue();
              }}
            />
          )}
          {!showUndocumented && (
            <WithoutDocument
              profile={profile}
              enabled
              open={search.withoutDocument === true}
              onOpen={() => {
                trackIncomeBucketOpened('without_document');
                onChange({ withoutDocument: true });
              }}
              onClose={() => onChange({ withoutDocument: undefined })}
            />
          )}
        </>
      )}
      {docId && (
        <Drawer title={t('hosted.issue.listTitle')} onClose={() => onChange({ doc: undefined })} closeLabel={t('hosted.issue.list.panel.close')} size="document">
          <div data-testid="issued-panel">
            <IssuedDocumentPage key={docId} profile={profile} documentId={docId} justIssued={false} embedded />
          </div>
        </Drawer>
      )}
    </>
  );
}
