import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { trackWaitingItemOpened, trackWaitingNext, trackWaitingOpened } from '../../analytics/waitingAnalytics';
import type { HostedProfile } from '../../api/client';
import { ToConfirmGroup } from '../../components/cheques/ToConfirmGroup';
import { Empty, Unreachable } from '../../components/QueryView';
import { useConversationDrawers } from '../../conversations/useConversationDrawers';
import { WAITING_FILTER_KEYS, clearOverlay, type WaitingFilterKey, type WaitingPageSearch } from '../../data/filters';
import { usePeriodStatus } from '../../data/periodStatusQueries';
import { isSubmitter, mayApproveExpenses, roleLandingPath } from '../../data/roleAccess';
import { useCurrentVatPeriod } from '../../data/vatPeriodQueries';
import { useWaitingList, useWaitingOn, type WaitingGroup, type WaitingItem } from '../../data/waitingQueries';
import { todayInZone } from '../../format/dates';
import { useBellOn, useNotifications } from '../../notifications/notificationQueries';
import { isNews, type NotificationItem } from '../../notifications/notificationRules';
import { useNotificationTitle } from '../../notifications/useNotificationTitle';
import { useOpenNotification } from '../../notifications/useOpenNotification';
import { useProfile, useWriteGate } from '../../session/me';
import { clientVatVisible } from '../client-books/vatPeriodRules';
import { PeriodCard } from '../home/PeriodCard';
import { VatPeriodGroup } from '../home/VatPeriodGroup';
import { periodCardOf } from '../home/periodCardRules';
import { ReviewPart } from '../review/ReviewPage';
import { ApprovalQueue } from '../views/ApprovalQueue';
import { PageHeader } from '../views/shared';
import { WaitingItemHost } from './WaitingItemHost';
import { MoneyQuestions } from '../../components/moneyIn/Questions';
import { ReceiptEmailEmptyAddress } from '../../components/ReceiptEmailEmptyAddress';
import { useMoneyQuestions } from '../../data/moneyInQueries';
import { NextOffer, WaitingFilters, WaitingGroupList, WaitingRow, WaitingStates } from './WaitingParts';
import { clearOpened, noteOpened, useOffer } from './nextOffer';
import { OWN_PART, chipsOf, doorOf, filterKeyOf, groupPageOf, groupsOf } from './waitingRules';
import { offers } from '../../data/jurisdiction';

type Raw = Record<string, unknown>;
const REVIEW = 'review:';
/** MUT-2523: invoice copies are their own group; they open in To review's part like the rest. */
const COPY = 'invoice_copy:';
const APPROVAL = 'expense_approval:';
const INTAKE = 'cheque_intake:';
/** A To review item keeps its own id in the address (`receipt:<uuid>`), as its old links have it. */
const itemKeyOf = (item: string | undefined) => (item?.startsWith('invoice:') ? `${COPY}${item.slice('invoice:'.length)}` : item && /^(receipt|statement|inbox|claude|expense):/.test(item) ? `${REVIEW}${item}` : item);

export interface WaitingPageProps {
  search?: WaitingPageSearch;
  setSearch?: (next: WaitingPageSearch) => void;
}

/**
 * MUT-2542 (epic MUT-2445, ADR-758): Waiting for you, the one place for everything waiting on the person in the open
 * profile. To review is its Check; approvals, documents, payments and messages have their own filters; News holds what
 * needs no answer. A row opens in the drawer or page that already finishes it, and finishing one offers the next.
 */
export function WaitingPage({ search = {}, setSearch = () => undefined }: WaitingPageProps) {
  const profile = useProfile();
  // Without the sidebar To review is still the page, and a submitter has only their expenses
  return useWaitingOn() ? <WaitingBody profile={profile} search={search} setSearch={setSearch} /> : <Navigate to={isSubmitter(profile) ? roleLandingPath(profile) : `/p/${profile.id}/review`} replace />;
}

function WaitingBody({ profile, search, setSearch }: { profile: HostedProfile; search: WaitingPageSearch; setSearch: (next: WaitingPageSearch) => void }) {
  const { t } = useLanguage();
  const { writable } = useWriteGate();
  const navigate = useNavigate();
  const conversations = useConversationDrawers();
  const list = useWaitingList(profile.id);
  const data = list.data;
  const filter = search.filter;
  const itemKey = itemKeyOf(search.item);
  const offer = useOffer(profile.id, data, list.dataUpdatedAt);
  const news = useNotifications(useBellOn()).data?.items.filter((item) => isNews(item, profile.id)) ?? [];

  const counted = useRef(false);
  useEffect(() => {
    if (counted.current || !data) return;
    counted.current = true;
    trackWaitingOpened('profile', filter ?? 'all', data.total);
  }, [data, filter]);

  // The open row, kept while it is open: finishing it takes it off the list before its drawer closes
  const at = itemKey ? groupHolding(data?.groups, itemKey) : null;
  const [kept, setKept] = useState<{ group: WaitingGroup; item: WaitingItem } | null>(null);
  const atGroup = at?.group;
  const atItem = at?.item;
  if (at && kept?.item !== at.item) setKept(at);
  const open = itemKey && kept?.item.id === itemKey ? kept : null;
  useEffect(() => {
    if (atGroup && atItem) noteOpened(profile.id, atGroup, atItem.id);
  }, [atGroup, atItem, profile.id]);

  const go = (next: WaitingPageSearch) => setSearch(next);
  const here = (item: string | undefined) => go({ ...(filter ? { filter } : {}), ...(search.view ? { view: search.view } : {}), ...(item ? { item } : {}) });
  const pick = (next: WaitingFilterKey | undefined) => {
    clearOpened();
    go(next ? { filter: next } : {});
  };

  const openItem = (group: WaitingGroup, item: WaitingItem) => {
    trackWaitingItemOpened('profile', group.source);
    noteOpened(profile.id, group, item.id);
    if (OWN_PART.has(group.source)) {
      const own = filterKeyOf(group.filter) as WaitingFilterKey;
      const id = group.source === 'review' || group.source === 'invoice_copy' ? item.opens.id : group.source === 'expense_approval' ? item.id : undefined;
      return go({ filter: own, ...(id ? { item: id } : {}) });
    }
    const door = doorOf(group.source, item, profile.id);
    if (door.at === 'page') return;
    if (door.at === 'here') return here(item.id);
    if (door.search.thread) return conversations.openThread(door.search.thread, 'list');
    void navigate({ to: '.', search: (prev: Raw) => ({ ...clearOverlay(prev), ...door.search }) } as never);
  };
  const openNext = (item: WaitingItem) => {
    const group = data?.groups.find((g) => g.items.includes(item));
    if (!group) return;
    trackWaitingNext('profile', group.source);
    const door = OWN_PART.has(group.source) ? null : doorOf(group.source, item, profile.id);
    openItem(group, item);
    if (door?.at === 'page') void navigate({ to: door.to, ...(door.search ? { search: door.search } : {}) } as never);
  };

  const failed = (data?.failed ?? []).some((f) => !filter || filterKeyOf(f.filter) === filter);
  const groups = data ? groupsOf(data, filter) : [];
  const count = (source: WaitingGroup['source']) => data?.groups.find((g) => g.source === source)?.count ?? 0;
  const reviewing = filter === 'check' && (count('review') + count('invoice_copy') > 0 || search.view !== undefined);
  const approving = filter === 'approve' && mayApproveExpenses(profile) && count('expense_approval') > 0;
  const confirming = filter === 'check' && writable && profile.access.capture === 'read-write' && count('cheque_intake') > 0;
  const period = filter === 'documents' && (count('vat_period') > 0 || count('period_request') > 0);
  /** Drawn by the part above the list, so not as plain rows too. */
  const drawn = (source: WaitingGroup['source']) =>
    (reviewing && (source === 'review' || source === 'invoice_copy')) || (approving && source === 'expense_approval') || (confirming && source === 'cheque_intake') || (period && (source === 'vat_period' || source === 'period_request'));
  const plain = groups.filter((group) => !drawn(group.source));
  // MUT-2622: a month's money still asked about waits here too.
  const money = useMoneyQuestions(profile);
  const asked = filter === undefined || filter === 'check' ? money.questions.length : 0;
  const nothing = groups.length === 0 && !reviewing && !failed && asked === 0;

  return (
    <>
      <PageHeader title={t('hosted.nav.places.waiting')} />
      <WaitingFilters chips={chipsOf(data, WAITING_FILTER_KEYS, filter, news.length > 0)} value={filter} onChange={pick} />
      {offer && !open && <NextOffer offer={offer} onNext={openNext} />}
      {filter === 'news' ? (
        <News items={news} />
      ) : (
        <WaitingStates list={list} failed={failed}>
          {() => (
            <>
              {asked > 0 && <MoneyQuestions profile={profile} />}
              {nothing && !(offer && offer.next === null) && <Empty title={t(filter ? 'hosted.waiting.allDone' : 'hosted.waiting.nothing')} action={filter === 'check' ? <ReceiptEmailEmptyAddress /> : undefined} />}
              {reviewing && (
                <ReviewPart
                  view={search.view ?? 'all'}
                  open={itemKey?.startsWith(REVIEW) || itemKey?.startsWith(COPY) ? search.item : undefined}
                  setView={(view) => go({ filter: 'check', ...(view !== 'all' ? { view } : {}) })}
                  setOpen={here}
                />
              )}
              {approving && <ApprovalQueue profile={profile} embedded open={itemKey?.startsWith(APPROVAL) ? itemKey.slice(APPROVAL.length) : undefined} setOpen={(id) => here(id && `${APPROVAL}${id}`)} />}
              {confirming && <ToConfirmGroup profile={profile} writable={writable} opened={{ id: itemKey?.startsWith(INTAKE) ? itemKey.slice(INTAKE.length) : undefined, set: (id) => here(id && `${INTAKE}${id}`) }} />}
              {period && <PeriodPart profile={profile} groups={groups} />}
              {plain.map((group) => (
                <WaitingGroupList
                  key={group.source}
                  group={group}
                  page={groupPageOf(group.source, profile.id)}
                  brief={!filter}
                  onAll={() => pick(filterKeyOf(group.filter) as WaitingFilterKey)}
                  row={(item) => <WaitingRow key={item.id} source={group.source} item={item} door={doorOf(group.source, item, profile.id)} onOpen={() => openItem(group, item)} />}
                />
              ))}
            </>
          )}
        </WaitingStates>
      )}
      {open && !drawn(open.group.source) && !OWN_PART.has(open.group.source) && <WaitingItemHost key={open.item.id} profile={profile} source={open.group.source} item={open.item} writable={writable} onClose={() => here(undefined)} />}
    </>
  );
}

function groupHolding(groups: readonly WaitingGroup[] | undefined, id: string): { group: WaitingGroup; item: WaitingItem } | null {
  for (const group of groups ?? []) {
    const item = group.items.find((row) => row.id === id);
    if (item) return { group, item };
  }
  return null;
}

/** The VAT period, or what the accountant asked for: Home's own card, with its own buttons. */
function PeriodPart({ profile, groups }: { profile: HostedProfile; groups: readonly WaitingGroup[] }) {
  const { language } = useLanguage();
  const status = usePeriodStatus(profile.id, profile.type === 'BUSINESS' && profile.owned === true && offers(profile, 'VAT_PERIODS'));
  const vat = useCurrentVatPeriod(profile.id, offers(profile, 'VAT_PERIODS'));
  const card = periodCardOf(status.data ?? null, todayInZone(profile.timezone), new Date(), language);
  if (card && status.data) return <PeriodCard profileId={profile.id} view={card} accountant={status.data.accountant.state} firm={profile.managedInMalafat === true} />;
  if (vat.data && clientVatVisible(vat.data, new Date())) return <VatPeriodGroup profileId={profile.id} period={vat.data} />;
  if (status.isLoading || vat.isLoading) return null;
  // Neither card here: Home has the period's own page of facts
  return (
    <ul className="hp-wait-list">
      {groups
        .filter((group) => group.source === 'vat_period' || group.source === 'period_request')
        .flatMap((group) => group.items.map((item) => <WaitingRow key={item.id} source={group.source} item={item} door={{ at: 'page', to: `/p/${profile.id}` }} onOpen={() => trackWaitingItemOpened('profile', group.source)} />))}
    </ul>
  );
}

function News({ items }: { items: readonly NotificationItem[] }) {
  const { t } = useLanguage();
  const titleOf = useNotificationTitle();
  const openNews = useOpenNotification();
  const list = useNotifications(useBellOn());
  if (list.isError) return <Unreachable onRetry={() => void list.refetch()} />;
  if (items.length === 0) return list.isLoading ? null : <Empty title={t('hosted.waiting.allDone')} />;
  return (
    <ul className="hp-wait-list">
      {items.map((item) => (
        <li key={item.id}>
          <button type="button" className="hp-wait-row press" data-source="news" onClick={() => openNews(item)}>
            <span className="hp-wait-main">
              <span className="hp-wait-name" dir="auto">
                {titleOf(item)}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
