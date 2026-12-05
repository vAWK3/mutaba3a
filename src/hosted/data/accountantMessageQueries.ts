import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type MessageBodies, type MessageSendDetail, type Schemas } from '../api/client';
import { ME_KEY } from '../session/me';

/**
 * MUT-982/983/984 (epic MUT-977): accountant messages. The server answers 404 on every route while ACCOUNTANT_MESSAGES
 * is off, so the entry (the desk's Messages tab, the You row) shows only when a read answers.
 */
export const MESSAGES_KEY = ['accountantMessages'] as const;
const STALE_MS = 60_000;

/** The accountant's side is on: the office-name read answers (404 = the switch is off, 402/403 = not an accountant with a plan). */
export function useAccountantMessagesOn(enabled = true) {
  return useQuery({
    queryKey: [...MESSAGES_KEY, 'settings'],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }): Promise<Schemas['MessageSettings'] | null> => {
      try {
        return await api.messageSettings(signal);
      } catch (error) {
        if (error instanceof ApiError && [402, 403, 404].includes(error.status)) return null;
        throw error;
      }
    },
  });
}

export function useMessageTemplates() {
  return useQuery({ queryKey: [...MESSAGES_KEY, 'templates'], staleTime: STALE_MS, queryFn: ({ signal }) => api.messageTemplates(signal) });
}

export function useMessageStarters() {
  return useQuery({ queryKey: [...MESSAGES_KEY, 'starters'], staleTime: 10 * 60_000, queryFn: ({ signal }) => api.messageStarters(signal) });
}

export function useSaveMessageTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, name, bodies }: { id: string | null; version: number; name: string; bodies: MessageBodies }) =>
      id ? api.updateMessageTemplate(id, version, { name, bodies }) : api.createMessageTemplate({ name, bodies }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'templates'] }),
  });
}

export function useCopyMessageStarter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, name }: { key: string; name?: string }) => api.copyMessageStarter(key, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'templates'] }),
  });
}

export function useArchiveMessageTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.archiveMessageTemplate(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'templates'] }),
  });
}

/** The message as one client would read it. Off until a client is chosen and the text is not empty. */
export function useMessagePreview(request: Schemas['PreviewMessageRequest'] | null) {
  return useQuery<Schemas['PreviewMessageResponse']>({
    queryKey: [...MESSAGES_KEY, 'preview', request],
    enabled: request !== null,
    staleTime: STALE_MS,
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) => api.previewMessage(request!, signal),
  });
}

/** MUT-1198: the message filled for one client, sent to the accountant only. */
export function useSendMessageTest() {
  return useMutation({ mutationFn: (body: Schemas['MessageTestRequest']) => api.testMessage(body) });
}

/** Who a message would go to: one resolver, the same one the send calls. */
export function useMessageRecipients(body: Schemas['MessageRecipientsRequest'] | null) {
  return useQuery({
    queryKey: [...MESSAGES_KEY, 'recipients', body],
    enabled: body !== null,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) => api.messageRecipients(body!, signal),
  });
}

export function useMessageSends(state: 'scheduled' | 'sent') {
  return useQuery({ queryKey: [...MESSAGES_KEY, 'sends', state], staleTime: 15_000, queryFn: ({ signal }) => api.messageSends(state, signal) });
}

/** One send, polled every 10 s while any row still has a PENDING delivery. */
export function useMessageSend(id: string | null) {
  return useQuery({
    queryKey: [...MESSAGES_KEY, 'send', id],
    enabled: id !== null,
    queryFn: ({ signal }) => api.messageSend(id!, signal),
    refetchInterval: (query) => (hasPending(query.state.data) ? 10_000 : false),
  });
}

export const hasPending = (detail: MessageSendDetail | undefined): boolean => detail?.rows.some((row) => row.deliveries.some((delivery) => delivery.status === 'PENDING')) === true;

export function useSendMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, key }: { body: Schemas['CreateMessageSendRequest']; key: string }) => api.sendMessage(body, key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'sends'] }),
  });
}

export function useCancelMessageSend() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cancelMessageSend(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'sends'] }),
  });
}

export function useRetryMessage(sendId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) => api.retryMessage(sendId, messageId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'send', sendId] }),
  });
}

/**
 * MUT-984: what the signed-in person reads from their accountants. One page of the newest (the list is short); a 404 means
 * the switch is off, and then the You row and the page show nothing.
 */
export function useReceivedMessages() {
  return useQuery({
    queryKey: [...MESSAGES_KEY, 'received'],
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<Schemas['ReceivedMessageList'] | null> => {
      try {
        return await api.receivedMessages(undefined, signal);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
}

export function useReceivedMessage(id: string | null) {
  return useQuery({ queryKey: [...MESSAGES_KEY, 'received', id], enabled: id !== null, queryFn: ({ signal }) => api.receivedMessage(id!, signal) });
}

/** Opening a message marks it read; the list and the unread count in /v1/me follow. */
export function useMarkMessageRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.markMessageRead(id),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: [...MESSAGES_KEY, 'received'] }), queryClient.invalidateQueries({ queryKey: ME_KEY })]),
  });
}

export function useMessageMutes() {
  return useQuery({
    queryKey: [...MESSAGES_KEY, 'mutes'],
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<Schemas['MessageMuteList'] | null> => {
      try {
        return await api.messageMutes(signal);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
}

export function useSetMessageMute() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ accountantUserId, muted }: { accountantUserId: string; muted: boolean }) => api.setMessageMute(accountantUserId, muted),
    onSuccess: (answer) =>
      queryClient.setQueryData<Schemas['MessageMuteList'] | null>([...MESSAGES_KEY, 'mutes'], (old) => (old ? { items: old.items.map((item) => (item.accountantUserId === answer.accountantUserId ? answer : item)) } : old)),
  });
}
