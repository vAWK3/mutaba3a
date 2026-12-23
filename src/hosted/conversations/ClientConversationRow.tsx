import { useT } from '../../lib/i18n/core';
import { RowButton, RowGroup } from '../components/YouRows';
import { useConversationDrawers } from './useConversationDrawers';
import { useConversationInbox, useConversationsOn } from './useConversations';

/**
 * MUT-1712 (alternative A): one «المحادثة» row at the top of the client's drawer on the desk, text only (the drawer's
 * rows carry no icon). A dot when the client wrote and it is unread. It opens the conversation, started if there is none.
 */
export function ClientConversationRow({ profileId }: { profileId: string }) {
  const t = useT();
  const on = useConversationsOn();
  const drawers = useConversationDrawers();
  const inbox = useConversationInbox(on);
  if (!on) return null;
  const unread = inbox.data?.pages.some((page) => page.threads.some((item) => !item.inquiry && item.profileId === profileId && item.unread)) === true;
  return (
    <RowGroup>
      <RowButton
        label={t('hosted.conv.open')}
        tail={unread ? <span className="hp-msg-dot" role="img" aria-label={t('hosted.msg.client.unread')} data-testid="client-conversation-dot" /> : undefined}
        onClick={() => drawers.openTalk(profileId, 'client_books')}
      />
    </RowGroup>
  );
}
