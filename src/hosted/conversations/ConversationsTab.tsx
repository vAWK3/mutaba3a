import { QuestionLabel } from '../inquiries/QuestionLabel';
import { useMemo } from 'react';
import { useT } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import { QueryView, Skeleton } from '../components/QueryView';
import { useWhenText } from '../support/useWhenText';
import { INBOX_FILTERS, inboxCounts, matchesInboxFilter, type InboxFilter } from './conversationRules';
import { useConversationInbox } from './useConversations';
import { useConversationDrawers } from './useConversationDrawers';
import { useDeskPlace } from '../pages/client-books/deskPlace';
import { useShownClientName } from '../data/clientBooksQueries';

/**
 * MUT-1712 (alternative A): the accountant's Conversations, the first subtab of the desk's Messages: every client's
 * conversation, unread first then latest, filters الكل · غير مقروءة · بانتظار العميل with counts, a row opens the
 * conversation in the drawer (`?talk=<profileId>`). No status column: a dot for unread, bold name; nothing else.
 */
export function ConversationsTab() {
  const shownClient = useShownClientName();
  const t = useT();
  const when = useWhenText();
  const drawers = useConversationDrawers();
  const inbox = useConversationInbox(true);
  // MUT-2543: kept with the desk's place
  const { place, setPlace } = useDeskPlace();
  const filter: InboxFilter = place.inbox ?? 'all';
  const items = useMemo(() => inbox.data?.pages.flatMap((page) => page.threads) ?? [], [inbox.data]);
  const counts = inboxCounts(items);
  const shown = items.filter((item) => matchesInboxFilter(item, filter));
  return (
    <div data-testid="conversations-tab">
      <QueryView queries={[inbox]} data={inbox.data ? items : undefined} loading={<Skeleton rows={4} />} isEmpty={(all) => all.length === 0} empty={<p className="hp-muted">{t('hosted.conv.emptyAccountant')}</p>}>
        {() => (
          <>
            <div className="hp-desk-chips" role="group" aria-label={t('hosted.msg.tabs.conversations')}>
              {INBOX_FILTERS.map((key) => (
                <button key={key} type="button" className="hp-chip" aria-pressed={filter === key} onClick={() => setPlace({ inbox: key === 'all' ? undefined : key })} data-testid={`conversations-filter-${key}`}>
                  {t(key === 'all' ? 'hosted.filters.all' : key === 'unread' ? 'hosted.msg.client.unread' : 'hosted.conv.waiting')} <span className="hp-chip-count">{counts[key]}</span>
                </button>
              ))}
            </div>
            <ul className="hp-msg-list">
              {shown.map((item) => (
                <li key={item.id} className="hp-msg-row" data-testid="conversation-row">
                  <button type="button" className="hp-msg-row-main" onClick={() => (item.inquiry ? drawers.openInquiry(item.profileId, item.id, 'accountant') : drawers.openTalk(item.profileId, 'inbox'))}>
                    <span className="hp-msg-row-name" dir="auto">
                      {item.unread && <span className="hp-msg-dot" role="img" aria-label={t('hosted.msg.client.unread')} data-testid="conversation-unread-dot" />}
                      {shownClient(item.profileId, item.profileName)}
                      {item.inquiry && <QuestionLabel inquiry={item.inquiry} side="accountant" threadId={item.id} />}
                    </span>
                    <span className="hp-muted">{when.listed(item.lastMessageAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {inbox.hasNextPage && (
              <Button variant="secondary" onClick={() => void inbox.fetchNextPage()} isLoading={inbox.isFetchingNextPage}>
                {t('hosted.msg.client.more')}
              </Button>
            )}
          </>
        )}
      </QueryView>
    </div>
  );
}
