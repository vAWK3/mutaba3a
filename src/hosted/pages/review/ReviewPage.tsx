import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useRouterState } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { ReviewItem } from '../../api/client';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ApiError, apiErrorReason, type Currency } from '../../api/client';
import { ReceiptEmailEmptyAddress } from '../../components/ReceiptEmailEmptyAddress';
import { useToast } from '../../components/Toast';
import { REVIEW_VIEWS, afterConfirm, dayPick, dayUnits, groupCounts, groupReview, isAgentExpense, isClaudeBatch, isConfirmable, reviewPathOf, walkTo, type ReviewDay, type ReviewView } from '../../data/reviewRows';
import { useApproveDays, useUndoDays, useConfirmItems, useDeleteAgentExpense, useFileEntry, useRemoveItem, useReview, useReviewCounts, useReviewInbox, useRouteItem, useSetDocumentKind } from '../../data/reviewQueries';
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
import { DayRow } from './DayRow';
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

/** MUT-2817: the books' first step is this list without statements (their own step), and on a month's page one month of it. */
export interface ReviewScope {
  /** YYYY-MM, by the day read off the paper. */
  month?: string;
  noStatements?: boolean;
}

const inScope = (item: ReviewItem, { month, noStatements }: ReviewScope) => (!noStatements || item.source !== 'STATEMENT') && (!month || item.read.date?.slice(0, 7) === month);

/** MUT-2542: To review as Waiting for you's Check part: its kinds, rows and drawer, under that page's own header. */
export function ReviewPart({ view, open, setView, setOpen, head, month, noStatements }: ReviewScope & { view: ReviewView; open: string | undefined; setView: (view: ReviewView) => void; setOpen: (id: string | undefined) => void; head: (bulk: Bulk | null) => ReactNode }) {
  return <ReviewBody view={view} open={open} setView={setView} setOpen={setOpen} part head={head} month={month} noStatements={noStatements} />;
}

function ReviewBody({ view, open, setView, setOpen, embedded, part, head, month, noStatements }: ReviewScope & { view: ReviewView; open: string | undefined; setView: (view: ReviewView) => void; setOpen: (id: string | undefined) => void; embedded?: boolean; part?: boolean; head?: (bulk: Bulk | null) => ReactNode }) {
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
  // MUT-2793: the days open, the papers left out of their day, and the days picked for the one Confirm.
  const approveDays = useApproveDays(profile.id);
  const undoDays = useUndoDays(profile.id);
  const [openDays, setOpenDays] = useState<ReadonlySet<string>>(new Set());
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const [pickedDays, setPickedDays] = useState<ReadonlySet<string>>(new Set());
  const busy = !writable || !online || approveDays.isPending || confirm.isPending || route.isPending || file.isPending || setKind.isPending || remove.isPending || deleteAgent.isPending || markUnknown.isPending;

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
  const scope = { month, noStatements };
  const shown = list.data?.filter((i) => !held.has(i.id) && inScope(i, scope));
  // A month is one part of the list, so all its pages are read
  useEffect(() => {
    if (month && list.hasNextPage && !list.isFetchingNextPage && !list.isError) void list.fetchNextPage();
  }, [month, list]);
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
  // A day stands for its papers: they are never picked or confirmed one by one.
  const days = dayUnits(items.filter((i) => !isAgentExpense(i))).flatMap((u) => (u.day ? [u.day] : []));
  const inDay = new Set(days.flatMap((d) => d.papers.map((p) => p.id)));
  const clean = items.filter((i) => isConfirmable(i) && !inDay.has(i.id));
  const chosen = clean.filter((i) => selected.has(i.id));
  const ready = days.filter((d) => {
    const pick = dayPick(d, leftOut);
    return pick.ids.length > 0 && !pick.short;
  });
  const chosenDays = ready.filter((d) => pickedDays.has(d.key));
  // The number counts papers, as it did before days.
  const chosenCount = chosen.length + chosenDays.reduce((n, d) => n + dayPick(d, leftOut).ids.length, 0);
  const allCount = clean.length + ready.reduce((n, d) => n + dayPick(d, leftOut).ids.length, 0);
  // MUT-2767: Select all takes every clean one, so the pages not read yet are read first
  const [reading, setReading] = useState(false);
  const selectAll = async () => {
    if (allCount > 0 && chosenCount === allCount && !list.hasNextPage) {
      setPickedDays(new Set());
      return setSelected(new Set());
    }
    setReading(true);
    let all = items;
    for (let more = list.hasNextPage; more; ) {
      const page = await list.fetchNextPage();
      if (page.isError) break;
      all = page.data ?? all;
      more = page.hasNextPage;
    }
    setReading(false);
    const units = dayUnits(all.filter((i) => !isAgentExpense(i) && !held.has(i.id) && inScope(i, scope)));
    setSelected(new Set(units.flatMap((u) => (u.item && isConfirmable(u.item) ? [u.item.id] : []))));
    setPickedDays(new Set(units.flatMap((u) => (u.day ? [u.day.key] : []))));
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
  const refusalText = (reason: string | undefined) => t(`hosted.invoices.refusal.${reason ?? 'BUSY'}`);
  const undoFailed = (error: unknown) => {
    const reason = error instanceof ApiError ? apiErrorReason(error) : undefined;
    if (error instanceof ApiError && error.code === 'PERIOD_CLOSED') return showToast(t('hosted.cheques.errors.periodClosed'));
    showToast(reason === 'INVOICED' ? refusalText('HAS_DOCUMENT') : reason === 'ENTRY_CHANGED' ? refusalText('ENTRY_NOT_OPEN') : t('hosted.review.failed'));
  };
  /** MUT-2793: each day as one total; the toast's Undo takes back what it added. */
  const confirmDays = (picked: ReviewDay[], after?: () => void) =>
    approveDays.mutate(
      picked.map((d) => ({ ids: dayPick(d, leftOut).ids, day: d.date, currency: d.currency as Currency })),
      {
        onSuccess: (done) => {
          const made = [...new Set(done.results.flatMap((r) => (r.status === 'approved' && r.outcome?.receivableId ? [r.outcome.receivableId] : [])))];
          const refused = done.results.find((r) => r.status !== 'approved');
          setPickedDays(new Set());
          if (made.length > 0)
            showToast(t('hosted.invoices.toast.daily'), {
              tone: 'info',
              motion: 'undo',
              action: { label: t('hosted.waiting.undo'), onAction: () => undoDays.mutate(made, { onError: undoFailed }) },
            });
          else if (refused) showToast(refusalText(refused.reason ?? undefined));
          after?.();
        },
        onError: () => showToast(t('hosted.review.failed')),
      },
    );
  const confirmChosen = (after?: () => void) => {
    if (chosen.length > 0) confirmItems(chosen, after);
    if (chosenDays.length > 0) confirmDays(chosenDays, chosen.length > 0 ? undefined : after);
  };
  const flip = (set: ReadonlySet<string>, key: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  };
  /** Opening a day reads on until all its papers are here. */
  const toggleDay = async (day: ReviewDay) => {
    const opening = !openDays.has(day.key);
    setOpenDays((prev) => flip(prev, day.key, opening));
    if (!opening) return;
    const wanted = new Set(day.ids);
    let found = day.papers.length;
    for (let more = list.hasNextPage; more && found < wanted.size; ) {
      const page = await list.fetchNextPage();
      if (page.isError) break;
      found = (page.data ?? []).filter((i) => wanted.has(i.opens.id)).length;
      more = page.hasNextPage;
    }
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

  const statementCount = counts.data && noStatements ? groupCounts(counts.data).statements : 0;
  const chips = REVIEW_VIEWS.filter((value) => !noStatements || value !== 'statements').map((value) => ({
    value,
    label: value === 'unknown' || value === 'statements' ? t(`hosted.review.groups.${value}`) : t(`hosted.review.views.${value}`),
    count: counts.data ? (value === 'all' ? counts.data.total - statementCount : value === 'income' ? counts.data.byDirection.IN : value === 'expenses' ? counts.data.byDirection.OUT : groupCounts(counts.data)[value]) : undefined,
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
        writable && allCount > 0
          ? {
              all: allCount,
              more: list.hasNextPage,
              selected: chosenCount,
              state: chosenCount === 0 ? 'none' : chosenCount === allCount && !list.hasNextPage ? 'all' : 'some',
              onAll: () => void selectAll(),
              onClear: () => {
                setSelected(new Set());
                setPickedDays(new Set());
                focusHead();
              },
              action: tp('hosted.review.confirmN', chosenCount),
              onAct: () => confirmChosen(focusHead),
              busy: busy || reading,
            }
          : null,
      )}
      {!embedded && !month && <SegmentedTabs<ReviewView> label={t('hosted.review.views.label')} options={chips} value={view} onChange={setView} />}
      {!head && chosenCount > 0 && (
        <div className="hp-review-bulk">
          <Button onClick={() => confirmChosen()} disabled={busy}>
            {tp('hosted.review.confirmN', chosenCount)}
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
              {rest.length > 0 && (
                <ul className="hp-review-list">
                  {dayUnits(rest).map(({ day, item }) =>
                    day ? (
                      <DayRow
                        key={day.key}
                        day={day}
                        expanded={openDays.has(day.key)}
                        leftOut={leftOut}
                        selected={pickedDays.has(day.key)}
                        busy={busy}
                        onToggle={() => void toggleDay(day)}
                        onSelect={(on) => setPickedDays((prev) => flip(prev, day.key, on))}
                        onLeaveOut={(id) => setLeftOut((prev) => flip(prev, id, !prev.has(id)))}
                        onConfirm={() => confirmDays([day])}
                        onOpenPaper={(paper) => setOpen(paper.id)}
                      />
                    ) : (
                      row(item)
                    ),
                  )}
                </ul>
              )}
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
