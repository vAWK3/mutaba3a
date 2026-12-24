import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Input, Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { api, ApiError, apiErrorReason, type Currency, type Customer, type DueEntryRef, type DueItem, type HostedProfile, type IssueDueResult } from '../../api/client';
import { AttachExternalInvoiceDrawer, type ExternalEntry } from '../../components/AttachExternalInvoiceDrawer';
import { WaysToAttach } from '../../components/documentFirst/WaysToAttach';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { issueStartForDue, issueStartForRepeat } from './issueStartForDue';
import { RepeatDueRow } from '../../components/repeat/RepeatDueRow';
import { useRepeatMutations } from '../../data/repeatQueries';
import { trackRepeat } from '../../analytics/repeatAnalytics';

import { IssueDocumentDrawer, type IssueStart } from '../../components/IssueDocumentDrawer';
import { HeldItemsPanel } from '../../components/HeldItemsPanel';
import { PendingIcon } from '../../../components/icons/generated';
import { Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { refreshAfterDue, useDocumentsDue, useIssueDue, useMarkNotForInvoice, type DueView } from '../../data/documentsDueQueries';
import { useQueryClient } from '@tanstack/react-query';
import { issuesElsewhere, useIssuingSetup } from '../../data/issuingQueries';
import { useCustomerDirectory } from '../../data/queries';
import { useUpdateCustomer } from '../../data/customerQueries';
import { homeCountryOf, useIssuingRules } from '../../data/issuingRules';
import { trackCustomerSaved } from '../../analytics/customerSaved';
import { dueStateLine } from '../../data/incomeBacking';
import { useBusinessTerms } from '../../i18n/BusinessTerms';
import { useMeOrNull } from '../../session/me';
import { formatDay, todayInZone } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';
import { useCanIssue } from '../../data/issuingAccess';
import { shownProps } from '../../data/nextStep';
import { trackPortal } from '../../analytics/portalAnalytics';
import { isTwoFactorRefusal } from '../../twoFactor/twoFactor';
import { useAccountDrawers } from '../../shell/AccountDrawers';

/**
 * MUT-660 (ADR-270, wireframe screen 2): Documents › To issue. What each income entry is due, by client (No client
 * last), each group with Issue all and each row with Issue (the issue drawer, filled in). A row that can't be issued
 * here says why and offers Attach (an invoice issued elsewhere) and Not for invoice. Rows can be selected for one bulk
 * Not for invoice (or Back to invoice in the other view), confirmed in place with the count, with Undo after.
 */

/** Canvas D21: the older-than choices, in months (0 = any date). */
export const OLDER_THAN_MONTHS = [0, 1, 3, 6, 12] as const;

type Group = { customerId: string | null; privateSale: boolean; items: DueItem[] };
/** MUT-1956 (S3b): private sales and No client both have no client: two groups, two keys. */
const groupKeyOf = (g: Pick<Group, 'customerId' | 'privateSale'>) => g.customerId ?? (g.privateSale ? 'private' : 'none');
const keyOf = (e: { kind: string; id: string }) => `${e.kind}:${e.id}`;
// MUT-2008: a REPEAT row (entry kind `repeat`, only with REPEAT_DOCUMENTS) is issued from its schedule, never by Issue all; the repeat UI ticket draws it.
const refOf = (item: DueItem): DueEntryRef => ({ kind: item.entry.kind as DueEntryRef['kind'], id: item.entry.id });
/** MUT-2004: an item the Tax Authority holds waits for the accountant; Issue all skips it (MUT-864: the held panel walks it). */
const isHeld = (item: DueItem) => !!item.hold;

/** MUT-2539: the filters of Income's page over this list, which is read whole, so they run here. */
export interface DueFilter {
  q?: string | undefined;
  customerId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

/** The items a filter keeps: the client's name, the entry's number or its amount hold the words; dates are the entry's. */
export function dueKept(item: Pick<DueItem, 'customerId' | 'date' | 'amount' | 'entry'>, clientName: string, { q, customerId, from, to }: DueFilter): boolean {
  const words = q?.trim().toLowerCase();
  if (customerId && item.customerId !== customerId) return false;
  if ((from && item.date < from) || (to && item.date > to)) return false;
  return !words || [clientName, item.entry.number, item.amount].some((v) => v.toLowerCase().includes(words));
}

/** MUT-1413: Income's To issue view; the header and the view chips are Income's. `quietEmpty`: the page above has rows, so an empty list says nothing. */
export function DocumentsDuePage({ profile, filter, quietEmpty = false }: { profile: HostedProfile; filter?: DueFilter; quietEmpty?: boolean }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const [view, setView] = useState<DueView>('to-issue');
  const [olderThan, setOlderThan] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [groupConfirm, setGroupConfirm] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<IssueStart | null>(null);
  const repeats = useRepeatMutations(profile.id);
  const [repeatBusy, setRepeatBusy] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [attach, setAttach] = useState<ExternalEntry | null>(null);
  // MUT-864 (Basel's pick C): the held panel, open on one client's held items at `at`.
  const [heldPanel, setHeldPanel] = useState<{ gid: string; at: number } | null>(null);
  const queryClient = useQueryClient();
  // MUT-1652 (MUT-1650 D9, amends ADR-457): while the profile issues its invoices in another system this view is To attach:
  // the same list, each item an invoice made there still to attach (`action: ATTACH`). No issuing, so no setup is read.
  const elsewhere = issuesElsewhere(profile);
  const setup = useIssuingSetup(profile.id, !elsewhere);
  const due = useDocumentsDue(profile.id, view, olderThan, elsewhere || !!setup.data);
  const names = useCustomerDirectory(profile.id);
  const issueAll = useIssueDue(profile.id);
  const accountDrawers = useAccountDrawers();
  const mark = useMarkNotForInvoice(profile.id);
  const businessTerms = useBusinessTerms(profile);
  const stateOf = (item: DueItem) => dueStateLine(item, t, (value) => formatDecimal(value, item.currency as Currency, language));
  const writable = useCanIssue(profile);
  // MUT-1855 (MUT-1853, A): with tax details required, a business client without its number can't be issued a tax document.
  const taxDetailsRequired = useMeOrNull()?.user.features.includes('tax_details_required') === true;
  const home = homeCountryOf(useIssuingRules(profile.id, taxDetailsRequired).data);
  const missingNumber = (g: Group): Customer | null => {
    const c = taxDetailsRequired && g.customerId ? names.data?.get(g.customerId) : undefined;
    if (!c || c.kind !== 'BUSINESS' || c.taxId || (c.country && c.country !== home)) return null;
    return g.items.some((i) => i.issuable && i.origin !== 'REPEAT' && (i.kind === 'TAX_INVOICE' || i.kind === 'TAX_INVOICE_RECEIPT')) ? c : null;
  };

  const nameOf = (customerId: string | null, privateSale = false) => (customerId ? (names.data?.get(customerId)?.name ?? '—') : privateSale ? t('hosted.customerFirst.privateSale') : t('hosted.documentsDue.noClient'));
  const groupName = (g: Pick<Group, 'customerId' | 'privateSale'>) => nameOf(g.customerId, g.privateSale);
  const groups: Group[] = useMemo(() => {
    const list = (due.data?.groups ?? [])
      .map((g) => ({ customerId: g.customerId, privateSale: g.privateSale === true, items: filter ? g.items.filter((i) => dueKept(i, nameOf(g.customerId, g.privateSale === true), filter)) : g.items }))
      .filter((g) => !filter || g.items.length > 0);
    // Clients by name; then private sales, then No client, last.
    const rank = (g: Group) => (g.customerId ? 0 : g.privateSale ? 1 : 2);
    return list.sort((a, b) => rank(a) - rank(b) || (a.customerId && b.customerId ? nameOf(a.customerId).localeCompare(nameOf(b.customerId), language) : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due.data, names.data, language, filter?.q, filter?.customerId, filter?.from, filter?.to]);
  const shown = groups.flatMap((g) => g.items);
  const chosen = shown.filter((i) => selected.has(keyOf(i.entry)));

  if (setup.error instanceof ApiError && setup.error.status === 404) return null;

  const resetSelection = () => {
    setSelected(new Set());
    setBulkConfirm(false);
  };
  const toggle = (item: DueItem) => {
    const next = new Set(selected);
    const k = keyOf(item.entry);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setSelected(next);
    setBulkConfirm(false);
  };
  const toggleGroup = (g: Group, on: boolean) => {
    const next = new Set(selected);
    for (const i of g.items) {
      if (on) next.add(keyOf(i.entry));
      else next.delete(keyOf(i.entry));
    }
    setSelected(next);
    setBulkConfirm(false);
  };
  const changeView = (next: DueView) => {
    setView(next);
    resetSelection();
  };

  const runBulk = () => {
    const items = chosen.map(refOf);
    const value = view === 'to-issue';
    mark.mutate(
      { items, value },
      {
        onSuccess: ({ changed }) => {
          resetSelection();
          toast(value ? tp('hosted.documentsDue.toastMarked', changed) : tp('hosted.documentsDue.toastBack', changed), {
            tone: 'info',
            action: { label: t('hosted.documentsDue.undo'), onAction: () => mark.mutate({ items, value: !value }) },
          });
        },
        onError: (error) => {
          setBulkConfirm(false);
          const reason = error instanceof ApiError ? (error.details as { reason?: string } | null)?.reason : undefined;
          toast(reason === 'HAS_TAX_DOCUMENT' ? t('hosted.documentsDue.creditNoteFirst') : t('hosted.documentsDue.markFailed'));
        },
      },
    );
  };

  const runIssueAll = (g: Group) => {
    const items = g.items.filter((i) => i.issuable && i.origin !== 'REPEAT' && !isHeld(i)).map(refOf);
    issueAll.mutate(
      { customerId: g.customerId, ...(g.customerId ? {} : { privateSale: g.privateSale }), items },
      {
        onSuccess: (result) => {
          setGroupConfirm(null);
          // MUT-1957: the toast is Issue all's result card; shown once, for the first that waits (closed lists, no names).
          const waiting = result.results.find((r) => r.next?.state === 'WAITS' && r.next.place === 'TO_ISSUE')?.next;
          if (waiting) void trackPortal('money_next_step_shown', shownProps(waiting, 'issue_all', g.items[0]?.currency ?? profile.defaultCurrency, null));
          // Only a refusal is red; one that waits in To issue is a next step (Basel 2026-12-14).
          const refused = result.results.some((r) => r.status === 'refused');
          toast(issueSummary(result, tp, groupName(g)), { tone: refused ? 'error' : 'info' });
          // MUT-864: what the Tax Authority held opens the panel, one by one.
          const held = result.results.filter((r) => r.status === 'held').length;
          if (held) {
            setHeldPanel({ gid: groupKeyOf(g), at: 0 });
            void trackPortal('issue_held_panel_opened', { via: 'issue_all', count: held });
          }
        },
        onError: (error) => {
          setGroupConfirm(null);
          // MUT-710 (D10): issuing needs two-step sign-in; the toast says so and opens its setup.
          if (isTwoFactorRefusal(error)) return toast(t('hosted.twoFactor.issuing.title'), { action: { label: t('hosted.twoFactor.issuing.setUp'), onAction: accountDrawers.openTwoFactor } });
          toast(t('hosted.documentsDue.issueFailed'));
        },
      },
    );
  };

  const openIssue = (item: DueItem) => setDrawer(issueStartForDue(item, t, 'to_issue'));
  // MUT-2219: a repeat schedule's date. Issue reads the schedule's start; Skip waits out its Undo before it is sent.
  const today = todayInZone(profile.timezone);
  const repeatKey = (item: DueItem) => `${item.repeat?.scheduleId}|${item.date}`;
  const openRepeatIssue = async (item: DueItem) => {
    if (!item.repeat) return;
    setRepeatBusy(repeatKey(item));
    try {
      setDrawer(issueStartForRepeat(await api.repeatIssueStart(profile.id, item.repeat.scheduleId, item.date), item.repeat, t));
    } catch {
      toast(t('hosted.repeat.notSaved'));
    } finally {
      setRepeatBusy(null);
    }
  };
  const skipRepeat = (item: DueItem) => {
    if (!item.repeat) return;
    const key = repeatKey(item);
    const { scheduleId } = item.repeat;
    let undone = false;
    setSkipped((prev) => new Set(prev).add(key));
    toast(t('hosted.repeat.skippedToast', { date: formatDay(item.date, language) }), {
      tone: 'info',
      motion: 'undo',
      action: {
        label: t('hosted.repeat.undo'),
        onAction: () => {
          undone = true;
          setSkipped((prev) => new Set([...prev].filter((k) => k !== key)));
        },
      },
      onClose: () => {
        if (undone) return;
        repeats.skip.mutate(
          { id: scheduleId, date: item.date },
          {
            onSuccess: () => trackRepeat('document_repeat_skipped'),
            onError: () => {
              setSkipped((prev) => new Set([...prev].filter((k) => k !== key)));
              toast(t('hosted.repeat.notSaved'));
            },
          },
        );
      },
    });
  };

  const heldOf = (g: Group) => g.items.filter(isHeld);
  const openHeld = (g: Group, at: number, via: 'chip' | 'row') => {
    setHeldPanel({ gid: groupKeyOf(g), at });
    void trackPortal('issue_held_panel_opened', { via, count: heldOf(g).length });
  };
  // The accountant approved: send the item again with its hold's key (MUT-2004); the answer is the toast.
  const issueApproved = (g: Group, item: DueItem): Promise<boolean> =>
    issueAll
      .mutateAsync({ customerId: g.customerId, ...(g.customerId ? {} : { privateSale: g.privateSale }), items: [{ ...refOf(item), heldKey: item.hold!.heldKey }] })
      .then((result) => {
        toast(issueSummary(result, tp, groupName(g)), { tone: result.issued > 0 ? 'info' : 'error' });
        return result.issued > 0;
      })
      .catch((error: unknown) => {
        if (isTwoFactorRefusal(error)) toast(t('hosted.twoFactor.issuing.title'), { action: { label: t('hosted.twoFactor.issuing.setUp'), onAction: accountDrawers.openTwoFactor } });
        else toast(t('hosted.documentsDue.issueFailed'));
        return false;
      });

  const openAttach = (item: DueItem) =>
    setAttach({ kind: item.entry.kind === 'owed' ? 'OWED' : 'RECEIVED', id: item.entry.id, client: nameOf(item.customerId), amount: item.amount, currency: item.currency as Currency });

  const markOne = (item: DueItem, value: boolean) =>
    mark.mutate(
      { items: [refOf(item)], value },
      {
        onSuccess: () => toast(value ? tp('hosted.documentsDue.toastMarked', 1) : tp('hosted.documentsDue.toastBack', 1), { tone: 'info', action: { label: t('hosted.documentsDue.undo'), onAction: () => mark.mutate({ items: [refOf(item)], value: !value }) } }),
        onError: (error) => {
          const reason = error instanceof ApiError ? (error.details as { reason?: string } | null)?.reason : undefined;
          toast(reason === 'HAS_TAX_DOCUMENT' ? t('hosted.documentsDue.creditNoteFirst') : t('hosted.documentsDue.markFailed'));
        },
      },
    );

  return (
    <section className="hp-issued hp-due" aria-labelledby="hp-due-title">
      <h2 id="hp-due-title" className="sr-only">
        {t('hosted.documentsDue.title')}
      </h2>
      <div className="hp-due-toolbar">
        <div className="hp-home-switch" role="group" aria-label={t('hosted.documentsDue.viewLabel')}>
          {(['to-issue', 'not-for-invoice'] as const).map((v) => (
            <button key={v} type="button" className="press" aria-pressed={view === v} onClick={() => changeView(v)} data-testid={`due-view-${v}`}>
              {v === 'to-issue' ? t('hosted.documentsDue.viewToIssue') : t('hosted.documentsDue.viewNotForInvoice')}
              {view === v && due.data ? ` · ${due.data.counts.total}` : ''}
            </button>
          ))}
        </div>
        <div className="hp-due-filters">
          <label htmlFor="hp-due-older" className="hp-muted">
            {t('hosted.documentsDue.olderThan')}
          </label>
          <Select
            id="hp-due-older"
            value={String(olderThan)}
            onChange={(e) => {
              setOlderThan(OLDER_THAN_MONTHS.find((m) => String(m) === e.target.value) ?? 0);
              resetSelection();
            }}
            data-testid="due-older"
          >
            {OLDER_THAN_MONTHS.map((m) => (
              <option key={m} value={m}>
                {m === 0 ? t('hosted.documentsDue.anyDate') : tp('hosted.documentsDue.months', m)}
              </option>
            ))}
          </Select>
          {writable && shown.length > 0 && (
            <button type="button" className="hp-link-button press" onClick={() => setSelected(new Set(shown.map((i) => keyOf(i.entry))))} data-testid="due-select-all">
              {t('hosted.documentsDue.selectAll')}
            </button>
          )}
        </div>
      </div>

      {elsewhere && view === 'to-issue' && groups.length > 0 && <WaysToAttach profile={profile} />}
      {!due.data ? (
        <Skeleton />
      ) : groups.length === 0 ? (quietEmpty && view === 'to-issue' ? null :
        <div className="hp-due-empty" data-testid="due-empty">
          <p className="hp-due-empty-title">
            {view === 'not-for-invoice' ? t('hosted.documentsDue.emptyNfiTitle') : elsewhere ? t('hosted.documentFirst.emptyAttach') : t('hosted.documentsDue.emptyTitle')}
          </p>
          {/* MUT-1652 (D9): an empty To attach lists the ways to attach. */}
          {elsewhere && view === 'to-issue' && <WaysToAttach profile={profile} />}
        </div>
      ) : (
        groups.map((g) => {
          const gKey = groupKeyOf(g);
          const issuable = g.items.filter((i) => i.issuable && i.origin !== 'REPEAT' && !isHeld(i)).length;
          const held = heldOf(g);
          const allOn = g.items.every((i) => selected.has(keyOf(i.entry)));
          return (
            <section key={gKey} className="hp-due-group" aria-label={groupName(g)} data-testid={`due-group-${gKey}`}>
              <div className="hp-due-group-head">
                {writable && <input type="checkbox" className="hp-due-check" checked={allOn} onChange={(e) => toggleGroup(g, e.target.checked)} aria-label={t('hosted.documentsDue.selectGroup', { client: groupName(g) })} />}
                <h3 dir="auto">{groupName(g)}</h3>
                {view === 'to-issue' && !elsewhere && missingNumber(g) && <Badge variant="neutral">{t('hosted.documentsDue.needsNumber')}</Badge>}
                {view === 'to-issue' && held.length > 0 && (
                  <button type="button" className="hp-held-chip press" onClick={() => openHeld(g, 0, 'chip')} data-testid={`due-held-chip-${gKey}`}>
                    <PendingIcon className="hp-held-chip-icon" />
                    {t('hosted.documentsDue.held.chip', { count: held.length })}
                  </button>
                )}
                {writable && !elsewhere && view === 'to-issue' && issuable > 0 && groupConfirm !== gKey && (
                  <Button size="sm" onClick={() => setGroupConfirm(gKey)} data-testid={`due-issue-all-${gKey}`}>
                    {issuable < g.items.length ? `${t('hosted.documentsDue.issueAll')} · ${issuable}` : t('hosted.documentsDue.issueAll')}
                  </Button>
                )}
              </div>
              {groupConfirm === gKey && (
                <IssueAllConfirm
                  profileId={profile.id}
                  customer={missingNumber(g)}
                  message={tp('hosted.documentsDue.issueAllConfirm', issuable, { client: groupName(g) })}
                  count={issuable}
                  busy={issueAll.isPending}
                  onCancel={() => setGroupConfirm(null)}
                  onConfirm={() => runIssueAll(g)}
                />
              )}
              <ul className="hp-due-rows">
                {g.items.filter((item) => !skipped.has(repeatKey(item))).map((item) => item.origin === 'REPEAT' ? (
                  <RepeatDueRow key={keyOf(item.entry) + repeatKey(item)} item={item} today={today} writable={writable} busy={repeatBusy === repeatKey(item)} onIssue={() => void openRepeatIssue(item)} onSkip={() => skipRepeat(item)} />
                ) : (
                  <li key={keyOf(item.entry)} className="hp-due-row" data-testid={`due-row-${item.entry.id}`}>
                    {writable && <input type="checkbox" className="hp-due-check" checked={selected.has(keyOf(item.entry))} onChange={() => toggle(item)} aria-label={`${item.entry.number}`} />}
                    <div className="hp-due-what">
                      {item.kind ? <Badge variant={item.kind === 'PAYMENT_REQUEST' ? 'warning' : 'accent'}>{t(`hosted.documentsDue.kinds.${item.kind}`)}</Badge> : <Badge variant="neutral">{t('hosted.documentsDue.notForInvoice')}</Badge>}
                      <span className="hp-due-meta">
                        {t(item.entry.kind === 'owed' ? 'hosted.documentsDue.forOwed' : 'hosted.documentsDue.forReceived', { number: item.entry.number })} · {formatDay(item.date, language)}
                        {/* MUT-2077: the second fact of the backing line (the badge is the first): where the money stands. */}
                        {businessTerms && view === 'to-issue' && stateOf(item) && <span data-testid={`due-state-${item.entry.id}`}> · {stateOf(item)}</span>}
                      </span>
                      {view === 'to-issue' && item.action !== 'ATTACH' && item.reason && item.reason !== 'NEEDS_CUSTOMER' && <span className="hp-due-why">{t(`hosted.documentsDue.reasons.${item.reason}`)}</span>}
                    </div>
                    <bdi className="hp-due-amount hp-num">{formatDecimal(item.amount, item.currency as Currency, language)}</bdi>
                    {writable && (
                      <div className="hp-due-actions">
                        {view === 'not-for-invoice' ? (
                          <button type="button" className="hp-link-button press" onClick={() => markOne(item, false)} data-testid={`due-back-${item.entry.id}`}>
                            {t('hosted.documentsDue.back')}
                          </button>
                        ) : item.action === 'ATTACH' ? (
                          <>
                            <Button size="sm" variant="secondary" onClick={() => openAttach(item)} data-testid={`due-attach-${item.entry.id}`}>
                              {t('hosted.documentFirst.attachInvoice')}
                            </Button>
                            <button type="button" className="hp-link-button press" onClick={() => markOne(item, true)} data-testid={`due-nfi-${item.entry.id}`}>
                              {t('hosted.documentsDue.notForInvoice')}
                            </button>
                          </>
                        ) : item.hold ? (
                          <button type="button" className="hp-link-button hp-held-row press" onClick={() => openHeld(g, Math.max(0, heldOf(g).indexOf(item)), 'row')} data-testid={`due-held-${item.entry.id}`}>
                            <PendingIcon className="hp-held-chip-icon" />
                            {t('hosted.documentsDue.held.title')}
                          </button>
                        ) : item.issuable ? (
                          <Button size="sm" variant="secondary" onClick={() => openIssue(item)} data-testid={`due-issue-${item.entry.id}`}>
                            {t('hosted.documentsDue.issue')}
                          </Button>
                        ) : item.reason === 'NEEDS_CUSTOMER' ? (
                          // MUT-1956 (S3a): a Received with no client opens the issue drawer on its customer step.
                          <>
                            <Button size="sm" variant="secondary" onClick={() => openIssue(item)} data-testid={`due-choose-client-${item.entry.id}`}>
                              {t('hosted.income.clientPlaceholder')}
                            </Button>
                            <button type="button" className="hp-link-button press" onClick={() => markOne(item, true)} data-testid={`due-nfi-${item.entry.id}`}>
                              {t('hosted.documentsDue.notForInvoice')}
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="hp-link-button press" onClick={() => openAttach(item)}>
                              {t('hosted.documentsDue.attach')}
                            </button>
                            <button type="button" className="hp-link-button press" onClick={() => markOne(item, true)} data-testid={`due-nfi-${item.entry.id}`}>
                              {t('hosted.documentsDue.notForInvoice')}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}

      {writable && chosen.length > 0 && (
        <div className="hp-due-bulk" data-testid="due-bulk">
          {bulkConfirm ? (
            <InPlaceConfirm
              variant="primary"
              message={view === 'to-issue' ? tp('hosted.documentsDue.markConfirm', chosen.length) : tp('hosted.documentsDue.backConfirm', chosen.length)}
              cancelLabel={t('hosted.documentsDue.cancel')}
              confirmLabel={view === 'to-issue' ? tp('hosted.documentsDue.markN', chosen.length) : tp('hosted.documentsDue.backN', chosen.length)}
              busy={mark.isPending}
              onCancel={() => setBulkConfirm(false)}
              onConfirm={runBulk}
            >
              {view === 'to-issue' && <p className="hp-muted">{t('hosted.documentsDue.markConfirmBody')}</p>}
            </InPlaceConfirm>
          ) : (
            <>
              <span className="hp-due-bulk-count">{tp('hosted.documentsDue.selected', chosen.length)}</span>
              <button type="button" className="hp-link-button press" onClick={resetSelection}>
                {t('hosted.documentsDue.clear')}
              </button>
              <Button size="sm" onClick={() => setBulkConfirm(true)} data-testid="due-bulk-action">
                {view === 'to-issue' ? t('hosted.documentsDue.notForInvoice') : t('hosted.documentsDue.back')}
              </Button>
            </>
          )}
        </div>
      )}

      {drawer && (
        <IssueDocumentDrawer
          profile={profile}
          start={drawer}
          onClose={() => setDrawer(null)}
          onIssued={(doc) => {
            setDrawer(null);
            toast(t('hosted.documentsDue.issuedOne', { document: `${t(`hosted.issue.types.${doc.docType}`)} ${doc.number}` }), { tone: 'info' });
          }}
        />
      )}
      {heldPanel &&
        (() => {
          const g = groups.find((x) => groupKeyOf(x) === heldPanel.gid);
          const items = g ? heldOf(g) : [];
          if (!g || items.length === 0) return null;
          return (
            <HeldItemsPanel
              profileId={profile.id}
              items={items}
              clientName={groupName(g)}
              at={heldPanel.at}
              onAt={(at) => setHeldPanel({ ...heldPanel, at })}
              onClose={() => setHeldPanel(null)}
              onManual={(item) => {
                setHeldPanel(null);
                openIssue(item);
              }}
              onIssueWithout={(item) => issueApproved(g, item)}
              onCancelled={() => refreshAfterDue(queryClient, profile.id)}
            />
          );
        })()}
      {attach && <AttachExternalInvoiceDrawer profile={profile} entry={attach} existing={[]} onClose={() => setAttach(null)} />}
    </section>
  );
}

/** Issue all's toast: what was issued, and what was held or refused, in one sentence. */
function issueSummary(result: IssueDueResult, tp: ReturnType<typeof useTp>, client: string): string {
  const held = result.results.filter((r) => r.status === 'held').length;
  const refused = result.results.filter((r) => r.status === 'refused').length;
  const parts = [tp('hosted.documentsDue.issuedN', result.issued, { client })];
  // MUT-1957: the server's `next` says where each one that did not issue waits; the toast counts them (To issue).
  const waits = result.results.filter((r) => r.next?.state === 'WAITS' && r.next.place === 'TO_ISSUE').length;
  if (waits) parts.push(tp('hosted.nextStep.issueAllWaits', waits));
  else {
    if (held) parts.push(tp('hosted.documentsDue.heldN', held));
    if (refused) parts.push(tp('hosted.documentsDue.refusedN', refused));
  }
  return parts.join(' ');
}

/**
 * MUT-1855 (MUT-1853 A): Issue all's in-place confirm. For a business client without its number it holds the number field;
 * Issue saves the number first (PATCH with If-Match), then issues the group. Errors sit on the field.
 */
function IssueAllConfirm({ profileId, customer, message, count, busy, onCancel, onConfirm }: { profileId: string; customer: Customer | null; message: string; count: number; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const { t } = useLanguage();
  const tp = useTp();
  const update = useUpdateCustomer(profileId, customer?.id ?? '');
  const [number, setNumber] = useState('');
  const [empty, setEmpty] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (customer) void trackPortal('customer_tax_id_required_shown', { place: 'issue_all', reason: 'tax_document' });
  }, [customer?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per confirm opened
  const reason = update.error instanceof ApiError ? apiErrorReason(update.error) : undefined;
  const conflict = update.error instanceof ApiError && update.error.status === 409;
  const error = empty || reason === 'TAX_ID_REQUIRED' ? t('hosted.client.business.taxIdRequired') : reason === 'TAX_ID_INVALID' ? t('hosted.client.business.invalid') : undefined;
  const confirm = () => {
    if (!customer) return onConfirm();
    if (!number.trim()) {
      setEmpty(true);
      return ref.current?.focus();
    }
    update.mutate(
      { version: customer.version, body: { taxId: number.trim() } },
      {
        onSuccess: () => {
          trackCustomerSaved({ kind: 'BUSINESS', created: false, hasContact: !!customer.contactName, hasEmail: !!customer.email, where: 'issue_all', numberAdded: true });
          onConfirm();
        },
        onError: () => ref.current?.focus(),
      },
    );
  };
  return (
    <InPlaceConfirm variant="primary" message={message} cancelLabel={t('hosted.documentsDue.cancel')} confirmLabel={tp('hosted.documentsDue.issueN', count)} busy={busy || update.isPending} onCancel={onCancel} onConfirm={confirm}>
      {customer && (
        <>
          <Input
            ref={ref}
            label={t('hosted.client.business.taxId')}
            id={`hp-due-number-${customer.id}`}
            value={number}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            autoFocus
            onChange={(e) => {
              setNumber(e.target.value);
              setEmpty(false);
              update.reset();
            }}
            error={error}
            data-testid="due-number"
          />
          {conflict && <p className="input-error-message" role="alert">{t('hosted.client.business.changedElsewhere')}</p>}
          {update.isError && !conflict && !error && <p className="input-error-message" role="alert">{t('hosted.client.business.saveFailed')}</p>}
        </>
      )}
    </InPlaceConfirm>
  );
}
