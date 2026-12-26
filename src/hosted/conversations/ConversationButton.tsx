import { MessagesIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { useDotPhase } from '../support/useSupport';
import { useMe } from '../session/me';
import { hasTopBarConversation } from './conversationRules';
import { useConversationDoor } from './useConversationDoor';
import { useUnreadByProfile } from './useConversations';

/**
 * MUT-2617: Conversation beside the bell, on every page, only for someone who has one. It opens over the page they are
 * on. The dot says unread, never a count, as the bell's. On Reports across businesses it is the business with the unread
 * message, and nothing when there is none; the accountant's desk keeps Messages in its sidebar.
 */
export function ConversationButton({ profile, glance, desk }: { profile: HostedProfile | null; glance: boolean; desk: boolean }) {
  const t = useT();
  const me = useMe();
  const unread = useUnreadByProfile();
  const unreadOf = (p: HostedProfile) => (unread.get(p.id) ?? 0) > 0;
  const candidate = glance ? me.profiles.find((p) => hasTopBarConversation(p) && unreadOf(p)) : profile && hasTopBarConversation(profile) ? profile : undefined;
  const target = desk ? undefined : candidate;
  const open = useConversationDoor(target?.id ?? null, 'topbar');
  const dot = useDotPhase(Boolean(open && target && unreadOf(target)));
  if (!open || !target) return null;
  const label = t('hosted.conv.open');
  return (
    <button type="button" className="hp-topbar-button hp-topbar-talk press" aria-label={unreadOf(target) ? `${label}, ${t('hosted.msg.client.unread')}` : label} onClick={open}>
      <span aria-hidden="true" className="hp-corner-icon">
        <MessagesIcon size={20} />
      </span>
      {dot && <span className={`hp-bell-dot hp-bell-dot-${dot}`} data-testid="conversation-dot" aria-hidden="true" />}
    </button>
  );
}
