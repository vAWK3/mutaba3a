import { useLanguage } from '../../../../lib/i18n/core';
import type { DeskSearch } from '../../../data/filters';
import { useMessageSends } from '../../../data/accountantMessageQueries';
import { ConversationsTab } from '../../../conversations/ConversationsTab';
import { unreadBadge } from './messageRules';
import { ScheduledList, SentList } from './SendLists';
import { TemplatesPanel } from './TemplatesPanel';
import { useUnreadConversations } from './useUnreadConversations';

/**
 * MUT-982/983 (design A): Messages: Scheduled · Sent · Templates (`?view=messages&tab=`). MUT-1818 (MUT-1817 option B):
 * the desk's own Messages page carries these subtabs, with the unread conversations on Conversations and the scheduled
 * sends on Scheduled.
 */
export type MessagesTabKey = NonNullable<DeskSearch['tab']>;
const TABS = ['scheduled', 'sent', 'templates'] as const;
const TABS_WITH_CONVERSATIONS = ['conversations', ...TABS] as const;

export function MessagesTab({ tab, goTo, conversations = false }: { tab: MessagesTabKey; goTo: (next: DeskSearch, replace?: boolean) => void; conversations?: boolean }) {
  const { t } = useLanguage();
  const keys: readonly MessagesTabKey[] = conversations ? TABS_WITH_CONVERSATIONS : TABS;
  const unread = useUnreadConversations(conversations);
  const scheduled = useMessageSends('scheduled').data?.items.length ?? 0;
  const counts: Partial<Record<MessagesTabKey, number>> = { conversations: unread, scheduled };
  return (
    <div className="hp-msg" data-testid="messages-tab">
      <div className="hp-tabs hp-msg-subtabs" role="tablist" aria-label={t('hosted.msg.title')}>
        {keys.map((key) => {
          const badge = unreadBadge(counts[key] ?? 0);
          const label = t(`hosted.msg.tabs.${key}`);
          return (
            <button key={key} type="button" role="tab" className="hp-tab press" aria-selected={tab === key} aria-label={badge ? `${label}, ${badge}${key === 'conversations' ? ` ${t('hosted.msg.client.unread')}` : ''}` : undefined} onClick={() => goTo({ view: 'messages', tab: key })} data-testid={`msg-tab-${key}`}>
              {label}
              {badge && <span className="hp-count-badge">{badge}</span>}
            </button>
          );
        })}
      </div>
      {tab === 'conversations' && <ConversationsTab />}
      {tab === 'scheduled' && <ScheduledList />}
      {tab === 'sent' && <SentList onOpen={(id) => goTo({ view: 'messages', tab: 'sent', msg: id })} />}
      {tab === 'templates' && (
        <TemplatesPanel
          onEdit={(id) => goTo({ view: 'messages', tab: 'templates', template: id })}
          onNew={() => goTo({ view: 'messages', tab: 'templates', template: 'new' })}
          onUse={(ref) => goTo({ view: 'messages', tab: 'templates', send: true, tpl: ref })}
        />
      )}
    </div>
  );
}
