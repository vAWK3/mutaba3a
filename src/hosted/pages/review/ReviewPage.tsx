import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useRouterState } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { ReviewItem } from '../../api/client';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReceiptEmailEmptyAddress } from '../../components/ReceiptEmailEmptyAddress';
import { useToast } from '../../components/Toast';
import { REVIEW_VIEWS, afterConfirm, groupCounts, groupReview, isClaudeBatch, isConfirmable, reviewPathOf, walkTo, type ReviewView } from '../../data/reviewRows';
import { useConfirmItems, useDeleteAgentExpense, useFileEntry, useRemoveItem, useReview, useReviewCounts, useReviewInbox, useRouteItem, useSetDocumentKind } from '../../data/reviewQueries';
import { useCheckAfterApprove } from '../../data/allocationCheckQueries';
import { useMarkUnknown, useUnassignedPlace } from '../../data/unassignedQueries';
import { useWaitingOn } from '../../data/waitingQueries';
import { trackUnassignedMarked } from '../../analytics/unassignedAnalytics';
import { useOnline } from '../../data/useOnline';
import { useProfile, useWriteGate } from '../../session/me';
import { PageHeader } from '../views/shared';
import { PageExpenseDrawer } from '../../components/PageExpenseDrawer';
import { focusHead, type Bulk } from '../waiting/WaitingSections';
import { AgentExpenses } from './AgentExpenses';
import { ReviewDrawer } from './ReviewDrawer';
import { ReviewRow } from './ReviewRow';
import './review.css';

export interface ReviewPageProps {
  search?: { view?: ReviewView; item?: string };
  setSearch?: (next: { view?: ReviewView; item?: string }) => void;
}

const lower = (s: string) => s.toLowerCase();
const eventKind = (item: ReviewItem) => lower(item.kind);
const eventSource = (item: ReviewItem) => lower(item.source);

/**
 * MUT-1491 (epic MUT-1402, Basel's pick A of MUT-1444): To review, one list for everything that arrives untyped, money in and
 * out. Rows confirm in place when clean; the direction question comes first; a typed entry files here; the rest open the
 * review that already exists for their kind. Only while the server names `review_inbox`.
 */
export function ReviewPage({ search = {}, setSearch = () => undefined }: ReviewPageProps) {
  const profile = useProfile();
  const on = useReviewInbox();
  if (!on) return <Navigate to={`/p/${profile.id}`} replace />;
  const view = search.view ?? 'all';
  const keep = (next: { view?: ReviewView; item?: string }) => setSearch({ ...(next.view && next.view !== 'all' ? { view: next.view } : {}), ...(next.item ? { item: next.item } : {}) });
  return <ReviewBody view={view} open={search.item} setView={(v) => keep({ view: v })} setOpen={(item) => keep({ view, ...(item ? { item } : {}) })} />;
}

/** MUT-2227: Income's State filter shows To review's income view in place: no page header, no view chips, the same rows and drawer. */
export function ReviewInline({ open, setOpen }: { open: string | undefined; setOpen: (id: string | undefined) => void }) {
  return <ReviewBody view="income" open={open} setView={() => undefined} setOpen={setOpen} embedded />;
}

/** MUT-2542: To review as Waiting for you's Check part: its kinds, rows and drawer, under that page's own header. */
export function ReviewPart({ view, open, setView, setOpen, head }: { view: ReviewView; open: string | undefined; setView: (view: ReviewView) => void; setOpen: (id: string | undefined) => void; head: (bulk: Bulk | null) => ReactNode }) {
  return <ReviewBody view={view} open={open} setView={setView} setOpen={setOpen} part head={head} />;
}

function ReviewBody({ view, open, setView, setOpen, embedded, part, head }: { view: ReviewView; open: string | undefined; setView: (view: ReviewView) => void; setOpen: (id: string | undefined) => void; embedded?: boolean; part?: boolean; head?: (bulk: Bulk | null) => ReactNode }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const online = useOnline();
  const { writable } = useWriteGate();
  const list = useReview(profile.id, view);
  const counts = useReviewCounts(profile.id, true);
  const confirm = useConfirmItems(profile.id);
  const checkAfterApprove = useCheckAfterApprove(profile);
  const route = useRouteItem(profile.id);
  const file = useFileEntry(profile.id);
  const setKind = useSetDocumentKind(profile.id);
  const remove = useRemoveItem(profile.id);
  const deleteAgent = useDeleteAgentExpense(profile.id);
  const markUnknown = useMarkUnknown(profile.id);
  const hasUnassigned = useUnassignedPlace(profile);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // MUT-2236: the agent expense open in the usual expense drawer, to edit before Confirm.
  const [editing, setEditing] = useState<string | null>(null);
  const busy = !writable || !online || confirm.isPending || route.isPending || file.isPending || setKind.isPending || remove.isPending || deleteAgent.isPending || markUnknown.isPending;

  // MUT-2150: the door the person came through (Expenses' or Income's line) rides in the link's state; none is the list itself.
  const doorState = useRouterState({ select: (s) => (s.location.state as { reviewPlace?: string } | undefined)?.reviewPlace });
  const door = doorState === 'expenses' || doorState === 'income' ? doorState : 'list';
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !counts.data) return;
    opened.current = true;
    void trackPortal('review_opened', { place: door, count: counts.data.total, unknown_count: counts.data.unknownDirection });
  }, [counts.data, door]);

  // MUT-2542: a deleted receipt leaves at once and is deleted when its Undo goes
  const mayDelete = useWaitingOn();
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const shown = list.data?.filter((i) => !held.has(i.id));
  const items = shown ?? [];
  const openItem = open ? items.find((i) => i.id === open) : undefined;

  // MUT-1365: the «Also in» notice was seen in the drawer: once per item, never its profile or file.
  const alsoInSeen = useRef<string | null>(null);
  const alsoInOpenId = openItem?.alsoIn ? openItem.id : null;
  useEffect(() => {
    if (alsoInOpenId === null || alsoInSeen.current === alsoInOpenId) return;
    alsoInSeen.current = alsoInOpenId;
    void trackPortal('review_also_in_opened', { place: 'drawer' });
  }, [alsoInOpenId]);
  const clean = items.filter(isConfirmable);
  const chosen = clean.filter((i) => selected.has(i.id));
  // MUT-2767: Select all takes every clean one, so the pages not read yet are read first
  const [reading, setReading] = useState(false);
  const selectAll = async () => {
    if (clean.length > 0 && chosen.length === clean.length && !list.hasNextPage) return setSelected(new Set());
    setReading(true);
    let all = items;
    for (let more = list.hasNextPage; more; ) {
      const page = await list.fetchNextPage();
      if (page.isError) break;
      all = page.data ?? all;
      more = page.hasNextPage;
    }
    setReading(false);
    setSelected(new Set(all.filter((i) => isConfirmable(i) && !held.has(i.id)).map((i) => i.id)));
  };

  const settle = (results: Array<{ status: string }>) => {
    const ok = results.filter((r) => r.status === 'confirmed').length;
    const refused = results.length - ok;
    // One toast: the portal shows one at a time.
    const parts = [ok > 0 ? tp('hosted.review.confirmed', ok) : null, refused > 0 ? tp('hosted.review.refused', refused) : null].filter(Boolean).join(' · ');
    if (parts) showToast(parts, refused > 0 ? undefined : { tone: 'info' });
  };
  const confirmItems = (rows: ReviewItem[], after?: () => void) => {
    // The drawer walks on after Confirm: to the next item (or the previous when this was the last), or closes with none left.
    const opening = open !== undefined && rows.some((r) => r.id === open);
    const next = opening ? afterConfirm(items, open) : null;
    confirm.mutate(rows, {
      onSuccess: (done) => {
        settle(done.results);
        // MUT-574: a confirmed expense is checked with the Tax Authority after the fact (the answer never gates the confirm).
        for (const result of done.results) if (result.status === 'confirmed' && result.entry?.kind === 'EXPENSE') checkAfterApprove(result.entry.id);
        if (opening && done.results.find((r) => r.id === open)?.status === 'confirmed') setOpen(next?.id);
        for (const row of rows) {
          const result = done.results.find((r) => r.id === row.id);
          if (result?.status === 'confirmed') void trackPortal('review_item_confirmed', { source: eventSource(row), kind: eventKind(row), direction: lower(row.direction === 'UNKNOWN' ? 'out' : row.direction), changed_kind: false, changed_direction: false, bulk: rows.length > 1 });
        }
        setSelected(new Set());
        after?.();
      },
      onError: () => showToast(t('hosted.review.failed')),
    });
  };
  const leaving = confirm.isPending ? new Set(confirm.variables.map((r) => r.id)) : new Set<string>();
  // MUT-2236 (ADR-708): an agent's expenses, confirmed one or all at once, or deleted; one event per action that went through.
  const confirmAgent = (rows: ReviewItem[], all: boolean) =>
    confirm.mutate(rows, {
      onSuccess: (done) => {
        const ok = done.results.filter((r) => r.status === 'confirmed').length;
        const refused = done.results.length - ok;
        const parts = [ok > 0 ? tp('hosted.review.agent.confirmed', ok) : null, refused > 0 ? tp('hosted.review.refused', refused) : null].filter(Boolean).join(' · ');
        if (parts) showToast(parts, refused > 0 ? undefined : { tone: 'info' });
        if (ok > 0) void trackPortal('agent_expense_reviewed', { action: all ? 'confirm_all' : 'confirm', count: ok });
      },
      onError: () => showToast(t('hosted.review.failed')),
    });
  const deleteAgentItem = (item: ReviewItem) =>
    deleteAgent.mutate(item, {
      onSuccess: () => void trackPortal('agent_expense_reviewed', { action: 'delete', count: 1 }),
      onError: () => showToast(t('hosted.review.failed')),
    });
  const routeItem = (item: ReviewItem, change: { direction?: 'IN' | 'OUT'; profileId?: string }) => {
    const next = open === item.id && change.profileId ? afterConfirm(items, item.id) : null;
    route.mutate(
      { item, ...change },
      {
        onSuccess: (made) => {
          // A re-route to the other direction becomes another record: the drawer follows it; another profile's item leaves this list.
          if (open === item.id) setOpen(change.profileId ? next?.id : made.id);
          void trackPortal('review_item_rerouted', { from_kind: eventKind(item), to_kind: lower(made.kind), changed_profile: !!change.profileId });
        },
        onError: () => showToast(t('hosted.review.failed')),
      },
    );
  };
  const fileItem = (item: ReviewItem) => {
    const next = open === item.id ? afterConfirm(items, item.id) : null;
    file.mutate(item, {
      onSuccess: () => {
        if (open === item.id) setOpen(next?.id);
        void trackPortal('review_item_confirmed', { source: eventSource(item), kind: eventKind(item), direction: lower(item.direction === 'IN' ? 'in' : 'out'), changed_kind: false, changed_direction: false, bulk: false });
      },
      onError: () => showToast(t('hosted.review.failed')),
    });
  };
  const removeItem = (item: ReviewItem) => {
    const next = open === item.id ? afterConfirm(items, item.id) : null;
    remove.mutate(item, {
      onSuccess: () => {
        if (open === item.id) setOpen(next?.id);
        showToast(t('hosted.review.alsoIn.removed'), { tone: 'info' });
        void trackPortal('review_item_dismissed', { source: eventSource(item) });
      },
      onError: () => showToast(t('hosted.review.failed')),
    });
  };
  const deleteItem = (item: ReviewItem) => {
    const next = afterConfirm(items, item.id);
    let undone = false;
    const release = () => setHeld((prev) => new Set([...prev].filter((id) => id !== item.id)));
    setHeld((prev) => new Set(prev).add(item.id));
    setOpen(next?.id);
    showToast(t('hosted.waiting.deleted'), {
      tone: 'info',
      motion: 'undo',
      action: {
        label: t('hosted.waiting.undo'),
        onAction: () => {
          undone = true;
          release();
        },
      },
      onClose: () => {
        if (undone) return;
        remove.mutate(item, {
          onSuccess: () => void trackPortal('review_item_dismissed', { source: eventSource(item) }),
          onError: () => {
            release();
            showToast(t('hosted.review.failed'));
          },
        });
      },
    });
  };
  // MUT-2547: the file waits in Unassigned from now; Undo brings it back here
  const unknownItem = async (item: ReviewItem) => {
    const next = open === item.id ? afterConfirm(items, item.id) : null;
    const kind = item.opens.kind === 'INVOICE_COPY' ? 'invoice_copy' : 'receipt';
    try {
      const marked = await markUnknown.mutateAsync({ file: item, unknown: true });
      if (open === item.id) setOpen(next?.id);
      trackUnassignedMarked(kind, false);
      const undo = () =>
        markUnknown.mutateAsync({ file: { id: item.id, version: marked.version ?? item.version + 1 }, unknown: false }).then(
          () => trackUnassignedMarked(kind, true),
          () => showToast(t('hosted.review.failed')),
        );
      showToast(t('hosted.unassigned.marked'), { tone: 'info', motion: 'undo', action: { label: t('hosted.waiting.undo'), onAction: () => void undo() } });
    } catch {
      showToast(t('hosted.review.failed'));
    }
  };
  const changeKind = (item: ReviewItem, documentKind: NonNullable<ReviewItem['documentKind']>) =>
    setKind.mutate(
      { item, documentKind },
      { onSuccess: () => void trackPortal('receipt_kind_corrected', { from: lower(item.documentKind ?? 'other'), to: lower(documentKind) }), onError: () => showToast(t('hosted.review.failed')) },
    );
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  // MUT-1391: the link Claude gives and its push name the set; it opens its rows, not the drawer.
  if (openItem && isClaudeBatch(openItem)) return <Navigate to={reviewPathOf(profile.id, openItem)!.to} replace />;

  const chips = REVIEW_VIEWS.map((value) => ({
    value,
    label: value === 'unknown' || value === 'statements' ? t(`hosted.review.groups.${value}`) : t(`hosted.review.views.${value}`),
    count: counts.data ? (value === 'all' ? counts.data.total : value === 'income' ? counts.data.byDirection.IN : value === 'expenses' ? counts.data.byDirection.OUT : groupCounts(counts.data)[value]) : undefined,
  }));

  return (
    <>
      {!embedded && !part && <PageHeader title={t('hosted.review.title')} />}
      {openItem && (
        <ReviewDrawer
          profileId={profile.id}
          item={openItem}
          items={items}
          busy={busy}
          onWalk={(step) => {
            const next = walkTo(items, openItem.id, step);
            if (next) {
              setOpen(next.id);
              void trackPortal('review_item_opened', { source: eventSource(next), kind: eventKind(next) });
            }
          }}
          onClose={() => setOpen(undefined)}
          onConfirm={() => confirmItems([openItem])}
          onFile={() => fileItem(openItem)}
          onRemove={() => removeItem(openItem)}
          onRoute={(change) => routeItem(openItem, change)}
          onKind={(next) => changeKind(openItem, next)}
          {...(mayDelete ? { onDelete: () => deleteItem(openItem) } : {})}
          {...(hasUnassigned ? { onUnknown: () => void unknownItem(openItem) } : {})}
          onCreditDone={() => setOpen(afterConfirm(items, openItem.id)?.id)}
        />
      )}
      {editing && <PageExpenseDrawer profile={profile} expenseId={editing} onClose={() => setEditing(null)} />}
      {head?.(
        writable && clean.length > 0
          ? {
              all: clean.length,
              more: list.hasNextPage,
              selected: chosen.length,
              state: chosen.length === 0 ? 'none' : chosen.length === clean.length && !list.hasNextPage ? 'all' : 'some',
              onAll: () => void selectAll(),
              onClear: () => {
                setSelected(new Set());
                focusHead();
              },
              action: tp('hosted.review.confirmN', chosen.length),
              onAct: () => confirmItems(chosen, focusHead),
              busy: busy || reading,
            }
          : null,
      )}
      {!embedded && <SegmentedTabs<ReviewView> label={t('hosted.review.views.label')} options={chips} value={view} onChange={setView} />}
      {!head && chosen.length > 0 && (
        <div className="hp-review-bulk">
          <Button onClick={() => confirmItems(chosen)} disabled={busy}>
            {tp('hosted.review.confirmN', chosen.length)}
          </Button>
        </div>
      )}
      <QueryView
        queries={[list]}
        data={shown}
        isEmpty={(rows) => rows.length === 0}
        loading={<Skeleton rows={4} />}
        // MUT-2670: the whole list empty is where a person wonders how receipts arrive (MUT-1077)
        empty={<Empty title={t('hosted.review.empty')} action={!embedded && !part && view === 'all' ? <ReceiptEmailEmptyAddress /> : undefined} />}
      >
        {(rows) => {
          const { question, agent, rest } = groupReview(rows);
          const row = (item: ReviewItem) => (
            <ReviewRow
              key={item.id}
              profileId={profile.id}
              item={item}
              selected={selected.has(item.id)}
              busy={busy}
              onSelect={(on) => toggle(item.id, on)}
              onConfirm={() => confirmItems([item])}
              onRoute={(direction) => routeItem(item, { direction })}
              leaving={leaving.has(item.id)}
              onOpenDrawer={() => setOpen(item.id)}
              onFile={() => fileItem(item)}
              onAlsoIn={() => void trackPortal('review_also_in_opened', { place: 'row' })}
              onKind={(next) => changeKind(item, next)}
              onOpened={() => void trackPortal('review_item_opened', { source: eventSource(item), kind: eventKind(item) })}
            />
          );
          return (
            <>
              {question.length > 0 && (
                <section className="hp-review-group" aria-label={t('hosted.review.question')}>
                  <h2 className="hp-review-group-title">
                    {t('hosted.review.question')} · {question.length}
                  </h2>
                  <ul className="hp-review-list">{question.map(row)}</ul>
                </section>
              )}
              {agent.length > 0 && (
                <AgentExpenses
                  profileId={profile.id}
                  items={agent}
                  busy={busy}
                  leaving={leaving}
                  onConfirm={(item) => confirmAgent([item], false)}
                  onConfirmAll={() => confirmAgent(agent, true)}
                  onDelete={deleteAgentItem}
                  onEdit={(item) => setEditing(item.opens.id)}
                />
              )}
              {rest.length > 0 && <ul className="hp-review-list">{rest.map(row)}</ul>}
              {list.hasNextPage && (
                <Button variant="secondary" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                  {t('hosted.review.loadMore')}
                </Button>
              )}
            </>
          );
        }}
      </QueryView>
    </>
  );
}
