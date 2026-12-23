import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReceiptCard } from '../../components/ReceiptCard';
import { ReceiptCountLine, ReceiptFilterBar } from '../../components/ReceiptFilterBar';
import { ReceiptsTable } from '../../components/ReceiptsTable';
import { ReceiptSelectionBar } from '../../components/ReceiptSelectionBar';
import { Scene } from '../../components/Scene';
import { useHeldReceiptIds } from '../../data/heldReceiptDelete';
import { useDeleteReceipts } from '../../data/useDeleteReceipts';
import { clearSelectionForRetry, saveSelectionForRetry, takeSelectionForRetry, useReceiptSelection } from '../../data/receiptSelection';
import { overCount, useReceiptsZip, zipFilterOf } from '../../data/receiptZip';
import { trackReceipts } from '../../analytics/portalAnalytics';
import { anyFilterProps, filterProps, hasAnyFilter, hasDateFilter, receiptListFilters, WIDE_QUERY, withoutFilters, type ReceiptsFilteredProps } from '../../data/receiptFilters';
import { useCurrentVatPeriod } from '../../data/vatPeriodQueries';
import { todayInZone } from '../../format/dates';
import type { VatRhythm } from '../../lib/receiptDatePresets';
import { DEFAULT_RECEIPT_STATUS, type ReceiptStatusFilter, type ReceiptsPageSearch } from '../../data/filters';
import { mayMoveExpensesFrom } from '../../data/profileRules';
import { mayMoveReceiptsFrom } from '../../data/roleAccess';
import { RECEIPT_MIME_TYPES } from '../../data/receiptFileRules';
import { filingStatusOf, useReceiptCounts, useReceiptsAvailability, useReceiptsPage, type PendingUpload } from '../../data/receiptQueries';
import { useReceiptFiles } from '../../data/useReceiptFiles';
import { ReceiptEmailEmptyAddress } from '../../components/ReceiptEmailEmptyAddress';
import { BooksCheckBatchBanner } from '../../components/BooksCheckBatchBanner';
import { ReceiptEmailStrip } from '../../components/ReceiptEmailStrip';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import { useIsLocalMode } from '../../session/mode';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import type { HostedProfile, ReceiptListItem } from '../../api/client';
import { MoveExpenseDrawer } from '../../components/MoveExpenseDrawer';
import { MoveReceiptDrawerHost } from '../../components/MoveReceiptDrawer';
import { LinkToDrawer } from '../../components/linked/LinkToDrawer';
import { useLinkedPapersOn } from '../../data/linkedPapersQueries';
import { hasOtherProfiles, useExpenseMovedToast, useMovedToast } from '../../components/useMovedToast';
import { useReviewInbox } from '../../data/reviewQueries';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { PageHeader, ShowMore } from './shared';

/**
 * Expenses › Receipts (MUT-260 D1, layout B): the profile's receipts library as a thumbnail gallery, To review by
 * default (Filed and All beside it, each with its count), and Upload receipt (D9). A card opens its review page. When
 * the library is off (the counts answer 404 or 503, D4/A11) the page says so instead. A read-only profile browses
 * and opens originals, with nothing to upload (D11).
 */
const SKELETON_ROWS = 3;
const FILTER_EVENT_DEBOUNCE_MS = 1_000;
/** DR4: how long a moved card takes to leave (--duration-toggle) before focus moves on. */
const LEAVE_MS = 260;

export interface ReceiptsGalleryProps {
  search: ReceiptsPageSearch;
  setSearch: (next: ReceiptsPageSearch) => void;
}

/** MUT-1418: the gallery is Expenses' To review view, and the Receipts view's grid layout. */
type GalleryPageProps = ReceiptsGalleryProps & { active?: 'review' | 'receipts' | 'documents' };

export function ReceiptsUnavailable() {
  const { t } = useLanguage();
  return <Empty title={t('hosted.receipts.unavailable.title')} />;
}

export function ReceiptsGallery({ search, setSearch, active = 'review' }: GalleryPageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability } = useReceiptsAvailability(profile.id);

  return (
    <>
      <PageHeader help="expenses" title={t('hosted.expenses.title')} />
      <ExpensesNav active={active} layout={active === 'review' ? undefined : 'grid'} />
      {availability === 'checking' && <Skeleton rows={SKELETON_ROWS} />}
      {availability === 'off' && <ReceiptsUnavailable />}
      {availability === 'on' && <GalleryBody search={search} setSearch={setSearch} />}
    </>
  );
}

function GalleryBody({ search, setSearch }: ReceiptsGalleryProps) {
  const profile = useProfile();
  const { writable } = useWriteGate();
  const local = useIsLocalMode();
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  // MUT-2150: where To review is the inbox (Expenses' line), the grid holds what is filed: it has no To review filter.
  const reviewOn = useReviewInbox();
  const defaultStatus: ReceiptStatusFilter = reviewOn ? 'filed' : DEFAULT_RECEIPT_STATUS;
  const status: ReceiptStatusFilter = search.status ?? defaultStatus;
  // MUT-1334: presets resolve against today in the profile's zone; the VAT preset follows the profile's rhythm (MUT-782).
  const today = useMemo(() => todayInZone(profile.timezone), [profile.timezone]);
  const vatKind = useCurrentVatPeriod(profile.id, true).data?.kind;
  const vat: VatRhythm = vatKind ?? null;
  const filters = useMemo(() => receiptListFilters(search, today, vat), [search, today, vat]);
  const list = useReceiptsPage(profile.id, status, filters);
  // MUT-430: files being deleted (their Undo is up) stay out of the grid, whatever the list re-polls (MUT-934).
  const held = useHeldReceiptIds(profile.id);
  const allRows = list.data?.items;
  const rows = useMemo(() => (allRows && held.size > 0 ? allRows.filter((item) => !held.has(item.id)) : allRows), [allRows, held]);
  const heldHere = allRows && rows ? allRows.length - rows.length : 0;
  const wide = useMediaQuery(WIDE_QUERY);
  const filteredProps = filterProps(search);
  const filteredKey = JSON.stringify(filteredProps);
  // MUT-1334 AC9: which filters are on (never their values), once the person stops changing them.
  useEffect(() => {
    const props = JSON.parse(filteredKey) as ReceiptsFilteredProps;
    if (!anyFilterProps(props)) return;
    const timer = window.setTimeout(() => trackReceipts('receipts_filtered', props), FILTER_EVENT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filteredKey]);

  // MUT-1333: the selection belongs to this result (tab, filters, sort); anything else starts it over. What is picked is
  // only what is still in the list, so a receipt refiled or deleted (MUT-1327/1328) drops out by itself.
  const loadedIds = useMemo(() => rows?.map((item) => item.id) ?? [], [rows]);
  const selection = useReceiptSelection(`${status}|${JSON.stringify(filters)}`, loadedIds);
  const pickedIds = useMemo(() => selection.state.ids.filter((id) => loadedIds.includes(id)), [selection.state.ids, loadedIds]);
  const matching = list.data?.matchingCount != null ? Math.max(0, list.data.matchingCount - heldHere) : null;
  const selectedCount = selection.state.allMatching ? (matching ?? 0) : pickedIds.length;
  const zip = useReceiptsZip(profile.id, `${selection.state.key}|${selection.state.allMatching ? 'all' : pickedIds.join(',')}`);
  const zipFilter = zipFilterOf(filters, filingStatusOf(status));
  const downloadSelected = () => {
    // MUT-1343: a refused stream sends the page back; the selection comes back with it.
    saveSelectionForRetry(profile.id, { ...selection.state, ids: pickedIds });
    void zip.download(selection.state.allMatching ? { filter: zipFilter } : { ids: pickedIds }, selectedCount);
  };
  const downloadMatching = () => void zip.download({ filter: zipFilter }, matching ?? 0);
  const pickOne = (id: string, shift: boolean) => (shift ? selection.range(id, loadedIds) : selection.toggle(id));
  const allLoadedPicked = selection.state.allMatching || (loadedIds.length > 0 && pickedIds.length === loadedIds.length);
  // MUT-1343: Cancel, Esc and Clear also let go of the selection kept for a refused download.
  const clearSelection = () => {
    clearSelectionForRetry(profile.id);
    selection.clear();
  };
  const pickLoaded = () => (allLoadedPicked ? clearSelection() : selection.selectLoaded(loadedIds));
  // Esc clears the selection (the bar's own words say how to leave it).
  useEffect(() => {
    if (!selection.active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clearSelection();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);
  // MUT-1343: arriving from a refused download, the same receipts are picked again once the list is here (the ones that
  // left it drop out of `pickedIds`); any other arrival lets go of a selection kept earlier. A tab or filter change lets go too.
  const arrivedRefused = useRef(zip.phase === 'failed');
  const selectionKey = selection.state.key;
  const keyAtArrival = useRef(selectionKey);
  useEffect(() => {
    if (selectionKey !== keyAtArrival.current) clearSelectionForRetry(profile.id);
  }, [selectionKey, profile.id]);
  useEffect(() => {
    if (!list.isSuccess) return;
    if (!arrivedRefused.current) {
      clearSelectionForRetry(profile.id);
      return;
    }
    arrivedRefused.current = false;
    const saved = takeSelectionForRetry(profile.id, selectionKey);
    if (saved) selection.restore(saved.ids, saved.allMatching);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.isSuccess]);
  const barOpen = selection.active || zip.phase === 'failed';
  // MUT-430 (F2): To review only, explicit picks only; the files collapse at once and Undo brings them back picked.
  const deleteReceipts = useDeleteReceipts(profile.id);
  const canDelete = writable && !local && status === 'to_review';
  const deleteSelected = () => {
    const ids = [...pickedIds];
    selection.clear();
    deleteReceipts(ids, 'selection', () => selection.selectLoaded(ids));
  };
  const counts = useReceiptCounts(profile.id);
  const me = useMe();
  const navigate = useNavigate();
  const movedToast = useMovedToast();
  const papersOn = useLinkedPapersOn();
  const [linkItem, setLinkItem] = useState<ReceiptListItem | null>(null);
  // MUT-503 (DR2): no Move where there is nowhere to move to, or nothing may be written here.
  // MUT-305: a firm submitter's receipts stay on the firm.
  const canMove = writable && hasOtherProfiles(me, profile.id) && mayMoveReceiptsFrom(profile);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const reviewPath = (id: string) => `/p/${profile.id}/expenses/receipts/${id}`;
  const closeMove = () => setSearch({ ...search, move: undefined });
  // MUT-589: a filed receipt moves with its expense (the expense's own move drawer), offered only to an owner of a
  // profile Malafat doesn't feed; anyone else sees no such item.
  const canMoveExpense = canMove && mayMoveExpensesFrom(profile);
  const expenseMovedToast = useExpenseMovedToast();
  /** The card's and the row's ⋯ menu: Move a To-review receipt, or a Filed one with its expense. */
  const linkToAction = (item: ReceiptListItem) => (papersOn && writable && item.filingStatus === 'TO_REVIEW' ? [{ label: t('hosted.linkedDocs.linkTo'), onSelect: () => setLinkItem(item) }] : []);
  const actionsFor = (item: ReceiptListItem) =>
    canMove && item.filingStatus === 'TO_REVIEW'
      ? [
          { label: t('hosted.receipts.move.open'), onSelect: () => void navigate({ to: reviewPath(item.id) }) },
          { label: t('hosted.receipts.move.action'), onSelect: () => setSearch({ ...search, move: item.id }) },
          ...linkToAction(item),
        ]
      : papersOn && writable && item.filingStatus === 'TO_REVIEW'
        ? [{ label: t('hosted.receipts.move.open'), onSelect: () => void navigate({ to: reviewPath(item.id) }) }, ...linkToAction(item)]
        : canMoveExpense && item.filingStatus === 'FILED' && item.expenseId
        ? [
            { label: t('hosted.receipts.move.open'), onSelect: () => void navigate({ to: reviewPath(item.id) }) },
            { label: t('hosted.expenses.move.withExpense'), onSelect: () => setSearch({ ...search, moveExpense: item.expenseId! }) },
          ]
        : undefined;
  const closeExpenseMove = () => setSearch({ ...search, moveExpense: undefined });
  const onExpenseMoved = (target: HostedProfile) => {
    const id = search.moveExpense;
    closeExpenseMove();
    if (id) expenseMovedToast(target, id);
  };
  /** DR4: the card leaves, focus goes to its neighbour (or the tabs when it was the last), the toast names where it went. */
  const onMoved = (target: HostedProfile) => {
    const id = search.move;
    if (!id) return;
    const ids = rows?.map((item) => item.id) ?? [];
    const at = ids.indexOf(id);
    const neighbour = ids[at + 1] ?? ids[at - 1] ?? null;
    setLeavingId(id);
    closeMove();
    movedToast(target, id);
    window.setTimeout(() => {
      const next = neighbour ? document.querySelector<HTMLElement>(`[data-receipt-id="${neighbour}"] .hp-receipt-card-link`) : null;
      (next ?? document.querySelector<HTMLElement>('.hp-receipts-bar [role="tab"][aria-selected="true"], .hp-receipts-bar button'))?.focus();
    }, LEAVE_MS);
  };
  // The search as it is when an upload finishes, not as it was when it started (the person may have switched tabs).
  const latestSearch = useRef(search);
  useEffect(() => {
    latestSearch.current = search;
  });

  // AC2: an upload lands in To review, so show that list (unless the person moved to All meanwhile).
  const uploads = useReceiptFiles(profile.id, {
    onLanded: () => {
      if (latestSearch.current.status === 'filed') setSearch({ ...latestSearch.current, status: undefined });
    },
  });
  const onFiles = uploads.onFiles;

  // One file input for the page; the toolbar's and the empty state's buttons both open it.
  const fileInput = writable ? (
    <input
      ref={inputRef}
      type="file"
      multiple
      accept={RECEIPT_MIME_TYPES.join(',')}
      hidden
      data-testid="receipts-upload-input"
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = '';
        if (files.length > 0) void onFiles(files);
      }}
    />
  ) : null;
  const uploadButton = writable ? (
    <Button variant="primary" size="sm" onClick={() => inputRef.current?.click()} disabled={uploads.uploading}>
      {t(uploads.uploading ? 'hosted.receipts.uploading' : 'hosted.receipts.upload')}
    </Button>
  ) : null;

  const options: { value: ReceiptStatusFilter; label: string; count?: number }[] = [
    ...(reviewOn ? [] : [{ value: 'to_review' as const, label: t('hosted.receipts.status.to_review'), count: counts.data?.toReview }]),
    { value: 'filed', label: t('hosted.receipts.status.filed'), count: counts.data?.filed },
    { value: 'all', label: t('hosted.receipts.status.all') },
  ];

  return (
    <>
      {fileInput}
      {/* MUT-731 (wireframe 2): Starter's scans used up; the expense can still be added by hand. */}
      {uploads.planLimit && <PlanLimitNotice limit={uploads.planLimit} onByHand={uploads.byHand} onContinue={uploads.continueWithGift} continuing={uploads.acceptingGift} />}
      {/* MUT-1062: a batch's books check result, where the person already is */}
      {!local && <BooksCheckBatchBanner />}
      {/* MUT-1075: the door to receipts by email, where the server has it on and the plan includes it */}
      {!local && <ReceiptEmailStrip />}
      <div className="hp-receipts-bar">
        <SegmentedTabs<ReceiptStatusFilter>
          options={options}
          value={status}
          onChange={(next) => setSearch({ ...search, status: next === 'to_review' || next === defaultStatus ? undefined : next })}
        />
        <span className="hp-receipts-bar-actions">
          {!wide && (rows?.length ?? 0) > 0 && (
            <Button variant="secondary" size="sm" onClick={() => (selection.active ? clearSelection() : selection.enter())}>
              {t(selection.active ? 'hosted.receipts.library.cancel' : 'hosted.receipts.library.select')}
            </Button>
          )}
          {uploadButton}
        </span>
      </div>
      <ReceiptFilterBar search={search} setSearch={setSearch} today={today} vat={vat} />
      <ReceiptCountLine
        count={matching}
        search={search}
        onClear={() => setSearch(withoutFilters(search))}
        trailing={
          hasDateFilter(search) && !selection.active && matching !== null && matching > 0 ? (
            overCount(matching) ? (
              <span className="hp-selbar-note-notice">{t('hosted.receipts.library.zip.overCount')}</span>
            ) : (
              <button type="button" className="hp-link-button press" onClick={downloadMatching} disabled={zip.phase === 'busy'}>
                {t('hosted.receipts.library.downloadThese', { count: matching })}
              </button>
            )
          ) : undefined
        }
      />
      <div className={barOpen ? 'hp-receipts-padded' : undefined}>
      <QueryView
        queries={[list]}
        data={rows}
        loading={<Skeleton rows={SKELETON_ROWS} />}
        isEmpty={(items) => items.length === 0 && uploads.pending.length === 0}
        empty={
          hasAnyFilter(search) ? (
            <Empty title={t('hosted.receipts.library.empty.noMatch')} action={<Button variant="secondary" size="sm" onClick={() => setSearch(withoutFilters(search))}>{t('hosted.receipts.library.clearFilters')}</Button>} />
          ) : (
            <Empty title={t(`hosted.receipts.empty.${status}.title`)} art={status === 'to_review' ? <Scene name="empty-state" /> : undefined} body={status === 'all' ? t('hosted.receipts.empty.all.body') : undefined} action={<>{uploadButton}{!local && status === 'to_review' && <ReceiptEmailEmptyAddress />}</>} />
          )
        }
      >
        {(items) => (
          <>
            {wide ? (
              <>
                {status !== 'filed' && uploads.pending.length > 0 && <ul className="hp-receipts-grid hp-receipts-pending">{uploads.pending.map((p) => <UploadingCard key={p.key} pending={p} />)}</ul>}
                <ReceiptsTable profileId={profile.id} items={items} pathOf={(item) => reviewPath(item.id)} actionsFor={actionsFor} sort={search.sort} onSort={(next) => setSearch({ ...search, sort: next })} onOpen={(item) => void navigate({ to: reviewPath(item.id) })} leavingId={leavingId}
                  select={{
                    selecting: selection.active,
                    isSelected: (id) => selection.state.allMatching || pickedIds.includes(id),
                    onPick: pickOne,
                    loaded: allLoadedPicked ? 'all' : pickedIds.length > 0 ? 'some' : 'none',
                    onPickLoaded: pickLoaded,
                  }}
                />
              </>
            ) : (
            <ul className="hp-receipts-grid" aria-label={t('hosted.receipts.listLabel')}>
              {status !== 'filed' && uploads.pending.map((p) => <UploadingCard key={p.key} pending={p} />)}
              {items.map((item) => (
                <ReceiptCard
                  key={item.id}
                  profileId={profile.id}
                  item={item}
                  to={reviewPath(item.id)}
                  leaving={item.id === leavingId}
                  actions={actionsFor(item)}
                  select={{ selecting: selection.active, selected: selection.isSelected(item.id) && (selection.state.allMatching || pickedIds.includes(item.id)), onPick: (shift) => pickOne(item.id, shift) }}
                />
              ))}
            </ul>
            )}
            <ShowMore hasMore={Boolean(list.hasNextPage)} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
      </div>
      <ReceiptSelectionBar
        open={barOpen}
        noteOnly={!selection.active}
        count={selectedCount}
        allMatching={selection.state.allMatching}
        selectAllCount={allLoadedPicked && !selection.state.allMatching && matching !== null && matching > loadedIds.length ? matching : null}
        overCount={overCount(selectedCount)}
        phase={zip.phase}
        canRetry={zip.canRetry}
        onClear={clearSelection}
        onSelectAll={selection.selectAllMatching}
        onDownload={downloadSelected}
        {...(canDelete ? { onDelete: deleteSelected } : {})}
        onRetry={() => void zip.retry()}
      />
      {linkItem && <LinkToDrawer profileId={profile.id} receipt={linkItem} onClose={() => setLinkItem(null)} />}
      {search.move && canMove && <MoveReceiptDrawerHost profile={profile} receiptId={search.move} onClose={closeMove} onMoved={onMoved} />}
      {search.moveExpense && canMoveExpense && <MoveExpenseDrawer profile={profile} expenseId={search.moveExpense} onClose={closeExpenseMove} onMoved={onExpenseMoved} />}
    </>
  );
}

function UploadingCard({ pending }: { pending: PendingUpload }) {
  const { t } = useLanguage();
  return (
    <li className="hp-receipt-card hp-receipt-card-uploading" aria-busy="true">
      <span className="hp-receipt-thumb">
        <BrandLoader size={24} delay={0} />
      </span>
      <span className="hp-receipt-card-meta">
        <bdi className="hp-receipt-card-day">{t('hosted.receipts.uploadingName', { name: pending.name })}</bdi>
      </span>
    </li>
  );
}
