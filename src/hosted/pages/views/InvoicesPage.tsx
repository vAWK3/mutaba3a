import { useEffect, useMemo, type ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { Empty, Skeleton, Unreachable } from '../../components/QueryView';
import { Scene } from '../../components/Scene';
import { Button } from '../../../components/ui/Button';
import { InvoiceDropStrip } from '../../components/invoices/InvoiceDropStrip';
import { InvoiceReviewDrawer } from '../../components/invoices/InvoiceReviewDrawer';
import { InvoiceSheet } from '../../components/invoices/InvoiceSheet';
import { InvoiceUploadList } from '../../components/invoices/InvoiceUploadList';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import type { IncomeInvoice, IncomeInvoiceDailyGroup } from '../../api/client';
import type { InvoicesPageSearch } from '../../data/filters';
import { incomeInvoicesKey, isInboxOff, useIncomeInvoiceList, useInvoiceInboxAvailability, type InvoiceView } from '../../data/incomeInvoiceQueries';
import { useReceiptsAvailability } from '../../data/receiptQueries';
import { useInvoiceFiles } from '../../data/useInvoiceFiles';
import { useOnline } from '../../data/useOnline';
import { useProfile, useWriteGate } from '../../session/me';
import { IncomeViewSwitch } from '../income/IncomeViewSwitch';
import { useIncomeViewOpened } from '../../analytics/incomeViewOpened';
import { useIsLocalMode } from '../../session/mode';
import { PageHeader } from './shared';
import '../../components/invoices/invoices.css';

/**
 * MUT-509: Income › Invoices. Drop invoices issued elsewhere, review them in the sheet or one at a time beside the
 * original, approve. Shown only where the inbox serves the profile; a direct link elsewhere goes back to Owed.
 * `top` holds MUT-1297's copies address row (passed in by the router), above the drop strip in every view.
 */
export interface InvoicesPageProps {
  search: InvoicesPageSearch;
  /** MUT-2227: Income's State filter shows To review in place, so the body draws no view tabs of its own (the view is To review). */
  embedded?: boolean;
  setSearch: (next: InvoicesPageSearch) => void;
  top?: ReactNode;
}

const SKELETON_ROWS = 5;

export function InvoicesPage(props: InvoicesPageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability } = useInvoiceInboxAvailability(profile);
  useIncomeViewOpened('invoices', useIsLocalMode());
  if (availability === 'off') return <Navigate to={`/p/${profile.id}/owed` as never} replace />;
  return (
    <>
      <PageHeader help="income" title={t('hosted.destinations.income')} />
      <IncomeViewSwitch active="invoices" />
      {availability === 'checking' ? <Skeleton rows={SKELETON_ROWS} /> : <InvoicesBody {...props} />}
    </>
  );
}

const viewOf = (search: InvoicesPageSearch): InvoiceView => search.view ?? 'to-review';

export function InvoicesBody({ search, setSearch, top, embedded }: InvoicesPageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const view = viewOf(search);
  const list = useIncomeInvoiceList(profile.id, view);
  const { writable } = useWriteGate();
  const online = useOnline();
  const gone = list.isError && isInboxOff(list.error);
  const files = useInvoiceFiles(profile.id);
  const canDrop = writable && view === 'to-review';
  const receiptsLibrary = useReceiptsAvailability(profile.id).availability === 'on';
  const queue = useMemo(() => reviewQueue(list.list), [list.list]);

  useEffect(() => {
    // The switch turned off mid-session (or the profile lost the inbox): the counts say so, and the tab goes.
    if (gone) void queryClient.invalidateQueries({ queryKey: incomeInvoicesKey(profile.id, 'counts') });
  }, [gone, queryClient, profile.id]);
  if (gone) return <Navigate to={`/p/${profile.id}/owed` as never} replace />;

  const views: { value: InvoiceView; label: string }[] = [
    { value: 'to-review', label: t('hosted.invoices.view.toReview') },
    { value: 'registered', label: t('hosted.invoices.view.registered') },
    { value: 'all', label: t('hosted.invoices.view.all') },
  ];

  // The whole tab takes a drop too, not only the strip (AC2).
  const dropOnTab = canDrop && online && !files.uploading;
  return (
    <div
      className="hp-invoice-page"
      onDragOver={(event) => {
        if (dropOnTab) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!dropOnTab) return;
        event.preventDefault();
        const dropped = Array.from(event.dataTransfer.files);
        if (dropped.length > 0) void files.onFiles(dropped);
      }}
    >
      {top}
      {canDrop && (
        <InvoiceDropStrip onFiles={(dropped) => void files.onFiles(dropped)} disabled={!online || files.uploading} hint={online ? undefined : t('hosted.statements.offline')}>
          {files.planLimit && <PlanLimitNotice limit={files.planLimit} onContinue={files.continueWithGift} continuing={files.acceptingGift} />}
          <InvoiceUploadList rows={files.rows} items={list.list?.items ?? []} onRetry={(key) => void files.retry(key)} />
        </InvoiceDropStrip>
      )}
      {!embedded && (
        <SegmentedTabs
          label={t('hosted.invoices.view.label')}
          options={views}
          value={view}
          onChange={(next) => setSearch({ ...(next === 'to-review' ? {} : { view: next }) })}
          className="hp-invoice-views"
        />
      )}
      {list.isPending ? (
        <Skeleton rows={SKELETON_ROWS} />
      ) : list.isError ? (
        <Unreachable onRetry={() => void list.refetch()} />
      ) : list.list && list.list.items.length === 0 ? (
        <Empty title={t(`hosted.invoices.empty.${view === 'to-review' ? 'toReview' : view}`)} art={<Scene name="empty-state" />} />
      ) : list.list ? (
        <InvoiceSheet
          profileId={profile.id}
          view={view}
          items={list.list.items}
          dailyGroups={list.list.dailyGroups}
          filter={search.filter ?? 'all'}
          onFilter={(filter) => setSearch({ ...search, filter: filter === 'all' ? undefined : filter })}
          onOpen={(id) => setSearch({ ...search, invoice: id })}
          receiptsLibrary={receiptsLibrary}
          writable={writable}
          online={online}
          footer={
            list.hasNextPage && (
              <Button variant="secondary" size="sm" className="hp-invoice-more" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                {t('hosted.invoices.more')}
              </Button>
            )
          }
        />
      ) : null}
      {search.invoice && (
        <InvoiceReviewDrawer
          id={search.invoice}
          initial={list.list?.items.find((item) => item.id === search.invoice)}
          queue={queue}
          onNavigate={(id) => setSearch({ ...search, invoice: id })}
          onClose={() => setSearch({ ...search, invoice: undefined })}
        />
      )}
    </div>
  );
}

/** The drawer's pager: the view's invoices in the sheet's order, a day's walk-ins left to their total row. */
function reviewQueue(list: { items: IncomeInvoice[]; dailyGroups: IncomeInvoiceDailyGroup[] } | undefined): { id: string }[] {
  if (!list) return [];
  const days = new Set(list.dailyGroups.map((g) => g.key));
  return list.items.filter((item) => !(item.dailyGroup && days.has(item.dailyGroup)));
}
