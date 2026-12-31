import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { trackWaitingItemOpened, trackWaitingNext, trackWaitingOpened } from '../../analytics/waitingAnalytics';
import { Empty } from '../../components/QueryView';
import { useConversationDrawers } from '../../conversations/useConversationDrawers';
import { DESK_WAITING_FILTER_KEYS, type DeskWaitingFilterKey, type DeskWaitingSearch } from '../../data/filters';
import { useDeskWaitingList, useWaitingOn, type WaitingGroup, type WaitingItem } from '../../data/waitingQueries';
import { useWriteGate } from '../../session/me';
import { useDeskOpen } from '../../shell/nav/useNavSections';
import { Form101ReviewDrawer } from '../employees/Form101ReviewDrawer';
import { PageHeader } from '../views/shared';
import { NextOffer, WaitingFilters, WaitingRow, WaitingStates } from './WaitingParts';
import { PlainSection, WaitingSections } from './WaitingSections';
import { clearOpened, noteOpened, useOffer } from './nextOffer';
import { chipsOf, deskDoorOf, filterKeyOf } from './waitingRules';
import { openSection, sectionsOf } from './sectionRules';

const DESK = 'desk';

/**
 * MUT-2542: the accountant's Waiting for you, across their clients: questions and messages to answer, VAT periods ready
 * or missing receipts, invoices the Tax Authority holds, forms to check, and customers who have not signed in.
 */
export function DeskWaitingPage({ search, setSearch }: { search: DeskWaitingSearch; setSearch: (next: DeskWaitingSearch) => void }) {
  const on = useWaitingOn();
  const desk = useDeskOpen();
  if (!on || !desk) return <Navigate to="/client-books" replace />;
  return <DeskWaitingBody search={search} setSearch={setSearch} />;
}

function DeskWaitingBody({ search, setSearch }: { search: DeskWaitingSearch; setSearch: (next: DeskWaitingSearch) => void }) {
  const { t } = useLanguage();
  const { writable } = useWriteGate();
  const navigate = useNavigate();
  const conversations = useConversationDrawers();
  const list = useDeskWaitingList();
  const data = list.data;
  const filter = search.filter;
  const offer = useOffer(DESK, data, list.dataUpdatedAt);
  const [kept, setKept] = useState<WaitingItem | null>(null);

  const counted = useRef(false);
  useEffect(() => {
    if (counted.current || !data) return;
    counted.current = true;
    trackWaitingOpened('desk', filter ?? 'all', data.total);
  }, [data, filter]);

  // Form 101 is the one that opens over this list; the rest open where the desk already does them
  const found = search.item ? data?.groups.flatMap((g) => g.items).find((item) => item.id === search.item) : undefined;
  if (found && kept !== found) setKept(found);
  const open = search.item && kept?.id === search.item && kept.opens.kind === 'FORM_101' && kept.client ? kept : null;

  const here = (source: string | undefined, item?: string) => setSearch({ ...(filter ? { filter } : {}), ...(source ? { section: source } : {}), ...(item ? { item } : {}) });
  const pick = (next: DeskWaitingFilterKey | undefined) => {
    clearOpened();
    setSearch(next ? { filter: next } : {});
  };
  const openItem = (group: WaitingGroup, item: WaitingItem) => {
    trackWaitingItemOpened('desk', group.source);
    noteOpened(DESK, group, item.id);
    const door = deskDoorOf(group.source, item);
    if (door.at === 'here') here(group.source, item.id);
    else if (door.at === 'overlay' && door.search.talk) conversations.openTalk(door.search.talk, 'inbox');
  };
  const openNext = (item: WaitingItem) => {
    const group = data?.groups.find((g) => g.items.includes(item));
    if (!group) return;
    trackWaitingNext('desk', group.source);
    openItem(group, item);
    const door = deskDoorOf(group.source, item);
    if (door.at === 'page') void navigate({ to: door.to, ...(door.search ? { search: door.search } : {}) } as never);
  };

  // Accountant access is off on this server: the desk has nothing of its own to wait
  if (data === null) return <Navigate to="/client-books" replace />;
  const sections = data ? sectionsOf(data, filter) : [];
  const section = openSection(sections, search.section, search.item);
  const failed = (data?.failed ?? []).some((f) => !filter || filterKeyOf(f.filter) === filter);
  return (
    <>
      <PageHeader title={t('hosted.nav.places.waiting')} />
      <WaitingFilters chips={chipsOf(data, DESK_WAITING_FILTER_KEYS, filter)} value={filter} onChange={pick} />
      {offer && !open && <NextOffer offer={offer} onNext={openNext} />}
      <WaitingStates list={list} failed={failed}>
        {() => (
          <>
            {sections.length === 0 && !failed && !(offer && offer.next === null) && <Empty title={t(filter ? 'hosted.waiting.allDone' : 'hosted.waiting.nothing')} />}
            {section && (
              <WaitingSections sections={sections} open={section} onPick={(next) => setSearch({ ...(filter ? { filter } : {}), section: next })}>
                <PlainSection group={section} row={(item) => <WaitingRow key={item.id} source={section.source} item={item} door={deskDoorOf(section.source, item)} onOpen={() => openItem(section, item)} />} />
              </WaitingSections>
            )}
          </>
        )}
      </WaitingStates>
      {open?.client && <Form101ReviewDrawer door={{ kind: 'client', profileId: open.client.profileId }} employeeId={open.opens.params?.employeeId ?? ''} versionId={open.opens.id} writable={writable} onClose={() => here(search.section)} />}
    </>
  );
}
