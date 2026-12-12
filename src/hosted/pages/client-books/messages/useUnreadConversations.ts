import { useMemo } from 'react';
import { inboxCounts } from '../../../conversations/conversationRules';
import { useConversationInbox, useConversationsOn } from '../../../conversations/useConversations';

/**
 * MUT-1818: how many conversations hold a client's message the accountant has not read, for the desk pill's Messages
 * entry and the Conversations subtab. One query (the inbox, unread first, shared cache) for both, so they never disagree.
 * 0 while ACCOUNTANT_THREADS is off or the inbox has not answered.
 */
export function useUnreadConversations(enabled: boolean): number {
  const conversationsOn = useConversationsOn();
  const inbox = useConversationInbox(enabled && conversationsOn);
  return useMemo(() => inboxCounts(inbox.data?.pages.flatMap((page) => page.threads) ?? []).unread, [inbox.data]);
}
