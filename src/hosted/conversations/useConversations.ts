import { useMemo } from 'react';
import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { trackPortal, type AccountantThreadEvent } from '../analytics/portalAnalytics';
import { MESSAGES_KEY } from '../data/accountantMessageQueries';
import { useMeOrNull, ME_KEY } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { conversationsApi, type Conversation, type ConversationList } from './conversationsApi';
import { useConversationDrawers } from './useConversationDrawers';

/**
 * MUT-1712 (MUT-1427 S2, ADR-508): the portal's conversation queries and the flag. `accountant_threads` is in the
 * person's `/v1/me` features only while ACCOUNTANT_THREADS is on, so with it off nothing here fetches and every door
 * is absent: the portal looks as it did before.
 */
export const CONVERSATIONS_KEY = ['conversations'] as const;
export const conversationKey = (id: string) => [...CONVERSATIONS_KEY, 'one', id] as const;
export const profileConversationsKey = (profileId: string) => [...CONVERSATIONS_KEY, 'profile', profileId] as const;
export const accountantConversationKey = (profileId: string) => [...CONVERSATIONS_KEY, 'with', profileId] as const;
export const INBOX_KEY = [...CONVERSATIONS_KEY, 'inbox'] as const;

/** An open conversation asks again this often (and on focus), as the support thread does. */
export const CONVERSATION_POLL_MS = 60_000;

/** MUT-1564: `document_inquiries` in the person's features (DOCUMENT_INQUIRIES): the lists then hold questions too. */
function useQuestionsListed(): boolean {
  return (useMeOrNull()?.user.features as readonly string[] | undefined)?.includes('document_inquiries') === true;
}

export function trackConversation(event: AccountantThreadEvent, properties: Record<string, string | boolean>): void {
  void trackPortal(event, properties);
}

export function useConversationsOn(): boolean {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  return !local && !!me && (me.user.features as readonly string[]).includes('accountant_threads');
}

/** `/v1/me` `accountantUnread`: the accountants' messages the person has not read, per profile (absent while the flag is off). */
export function useUnreadByProfile(): ReadonlyMap<string, number> {
  const me = useMeOrNull();
  const on = useConversationsOn();
  const rows = (me as { accountantUnread?: { profileId: string; count: number }[] } | null)?.accountantUnread;
  return useMemo(() => new Map(on ? (rows ?? []).map((r) => [r.profileId, r.count]) : []), [on, rows]);
}

/** A profile's conversations (the sheet's row, the profile page's row, the list drawer). Off while the flag is. */
export function useProfileConversations(profileId: string | null) {
  const on = useConversationsOn();
  const questions = useQuestionsListed();
  return useQuery({
    queryKey: profileConversationsKey(profileId ?? ''),
    enabled: on && profileId !== null,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }): Promise<ConversationList> => {
      try {
        return await conversationsApi.list(profileId!, signal, questions);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return { threads: [], nextCursor: null, startable: [] };
        throw error;
      }
    },
  });
}

export const inboxQuery = infiniteQueryOptions({
  queryKey: INBOX_KEY,
  queryFn: ({ pageParam, signal }) => conversationsApi.inbox(pageParam, signal),
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.nextCursor,
  retry: false,
});

export function useConversationInbox(enabled: boolean) {
  const questions = useQuestionsListed();
  return useInfiniteQuery({ ...inboxQuery, queryFn: ({ pageParam, signal }) => conversationsApi.inbox(pageParam, signal, questions), enabled, refetchInterval: CONVERSATION_POLL_MS });
}

/** Block or unblock one accountant (the client). The unread dot and the lists follow. */
export function useBlockAccountant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ accountantUserId, blocked }: { accountantUserId: string; blocked: boolean }) => conversationsApi.block(accountantUserId, blocked, crypto.randomUUID()),
    onSuccess: (answer) => {
      trackConversation('accountant_thread_blocked', { on: answer.blocked });
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
      void queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'mutes'] });
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

/** MUT-1732: where a client started a conversation (`accountant_thread_started`). */
export type StartPlace = 'chip' | 'profile' | 'list';

/**
 * MUT-1732: the client starts the conversation with one accountant (by grant) and it opens, empty, with the composer.
 * The server answers the one conversation of the pair, so a second tap opens the same.
 */
export function useStartConversation() {
  const queryClient = useQueryClient();
  const drawers = useConversationDrawers();
  return useMutation({
    mutationFn: ({ profileId, grantId }: { profileId: string; grantId: string; place: StartPlace }) => conversationsApi.start(profileId, grantId, crypto.randomUUID()),
    onSuccess: (conversation: Conversation, { profileId, place }) => {
      if (conversation.messages.length === 0) trackConversation('accountant_thread_started', { place });
      queryClient.setQueryData(conversationKey(conversation.id), conversation);
      void queryClient.invalidateQueries({ queryKey: profileConversationsKey(profileId) });
      drawers.openThread(conversation.id, 'list');
    },
  });
}
