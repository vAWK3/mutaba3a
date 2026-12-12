import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { request, type Schemas } from '../api/client';

/**
 * MUT-1385 (S1d, epic MUT-1238, ADR-470): the operator console's support desk, over the MUT-1240 routes. Every write is
 * under `/v1/operator/support/`, so none asks for the passkey step-up (D3); each is audited by the server. Message text
 * only ever travels in a request body and is rendered as text: nothing here logs it.
 */
export type SupportQueueRow = Schemas['OperatorSupportQueue']['threads'][number];
export type OperatorSupportThread = Schemas['OperatorSupportThread'];
export type SupportSavedReply = Schemas['SupportSavedReply'];
export type SupportSettings = Schemas['SupportSettings'];
export type SupportDraft = Schemas['SupportDraft'];
export type SupportDraftRefusal = NonNullable<SupportDraft['refused']>;
export type OperatorSupportCall = Schemas['OperatorSupportCall'];
export type SupportCallOffer = Schemas['OperatorSupportCallOfferRequest'];
export type SupportCallOutcome = Schemas['OperatorSupportCallOutcomeRequest']['outcome'];
export type SupportSettingsInput = Omit<SupportSettings, 'updatedAt'>;
export type SupportQueueFilter = 'all' | 'mine' | 'unassigned' | 'p1';
export type SupportQueueStatus = 'active' | 'closed';
export type SupportOutcome = NonNullable<OperatorSupportThread['outcome']>;
export type SupportPriority = OperatorSupportThread['priority'];

export const SUPPORT_QUEUE_FILTERS = ['all', 'mine', 'unassigned', 'p1'] as const satisfies readonly SupportQueueFilter[];
export const SUPPORT_OUTCOMES = ['product_fix', 'guide', 'answer'] as const satisfies readonly SupportOutcome[];
export const SUPPORT_CALL_OUTCOMES = ['held', 'no_show', 'cancelled'] as const satisfies readonly SupportCallOutcome[];
export const SUPPORT_CALL_PLANS = ['starter', 'solo', 'business', 'firm'] as const satisfies readonly (keyof SupportSettings['callAllowance'])[];
export const SUPPORT_PRIORITIES = ['P1', 'P2', 'P3'] as const satisfies readonly SupportPriority[];

/** The queue is read again this often while the page is open, so a thread's clock state moves on its own. */
export const SUPPORT_REFRESH_MS = 60_000;
const QUEUE_LIMIT = 100;

const BASE = '/v1/operator/support';
const threadPath = (id: string) => `${BASE}/threads/${encodeURIComponent(id)}`;

export const supportDeskApi = {
  queue: (filter: SupportQueueFilter, status: SupportQueueStatus, signal?: AbortSignal) =>
    request<Schemas['OperatorSupportQueue']>('GET', `${BASE}/threads`, { query: { filter, status, limit: QUEUE_LIMIT }, signal }),
  thread: (id: string, signal?: AbortSignal) => request<OperatorSupportThread>('GET', threadPath(id), { signal }),
  write: (id: string, kind: 'reply' | 'note', body: string, draftUsed = false) =>
    request<OperatorSupportThread>('POST', `${threadPath(id)}/messages`, { body: draftUsed && kind === 'reply' ? { kind, body, draftUsed } : { kind, body } }),
  /** MUT-1386 (MUT-1244, ADR-471): an AI draft to edit; never sent by itself. 404 while SUPPORT_AI_DRAFTS_ENABLED is off. */
  draft: (id: string) => request<SupportDraft>('POST', `${threadPath(id)}/draft`),
  assign: (id: string, ownerId: string | null) => request<OperatorSupportThread>('POST', `${threadPath(id)}/assign`, { body: { ownerId } }),
  status: (id: string, status: OperatorSupportThread['status'], outcome?: SupportOutcome) =>
    request<OperatorSupportThread>('POST', `${threadPath(id)}/status`, { body: outcome ? { status, outcome } : { status } }),
  priority: (id: string, priority: SupportPriority) => request<OperatorSupportThread>('POST', `${threadPath(id)}/priority`, { body: { priority } }),
  /** MUT-1245 (ADR-498): offer a call (online link, callback times, or an on-site quote note). 409 CALL_NOT_IN_PLAN past the plan's allowance. */
  offerCall: (id: string, offer: SupportCallOffer) => request<OperatorSupportThread>('POST', `${threadPath(id)}/calls`, { body: offer }),
  callBooked: (callId: string, slotAt: string) => request<OperatorSupportThread>('POST', `${BASE}/calls/${encodeURIComponent(callId)}/booked`, { body: { slotAt } }),
  callOutcome: (callId: string, outcome: SupportCallOutcome, note: string | null) =>
    request<OperatorSupportThread>('POST', `${BASE}/calls/${encodeURIComponent(callId)}/outcome`, { body: note ? { outcome, note } : { outcome } }),
  savedReplies: (signal?: AbortSignal) => request<Schemas['SupportSavedReplyList']>('GET', `${BASE}/saved-replies`, { signal }),
  addSavedReply: (input: Schemas['CreateSupportSavedReplyRequest']) => request<SupportSavedReply>('POST', `${BASE}/saved-replies`, { body: input }),
  removeSavedReply: (id: string) => request<void>('DELETE', `${BASE}/saved-replies/${encodeURIComponent(id)}`),
  settings: (signal?: AbortSignal) => request<SupportSettings>('GET', `${BASE}/settings`, { signal }),
  saveSettings: (input: SupportSettingsInput) => request<SupportSettings>('PUT', `${BASE}/settings`, { body: input }),
  name: (signal?: AbortSignal) => request<Schemas['SupportName']>('GET', `${BASE}/name`, { signal }),
  saveName: (supportName: string | null) => request<Schemas['SupportName']>('PUT', `${BASE}/name`, { body: { supportName } }),
};

const SUPPORT_KEY = ['operator', 'support'] as const;
const QUEUE_KEY = [...SUPPORT_KEY, 'queue'] as const;
export const supportQueueKey = (filter: SupportQueueFilter, status: SupportQueueStatus) => [...QUEUE_KEY, filter, status] as const;
export const supportThreadKey = (id: string) => [...SUPPORT_KEY, 'thread', id] as const;
const SAVED_REPLIES_KEY = [...SUPPORT_KEY, 'saved-replies'] as const;
const SETTINGS_KEY = [...SUPPORT_KEY, 'settings'] as const;
const NAME_KEY = [...SUPPORT_KEY, 'name'] as const;

export function useSupportQueue(filter: SupportQueueFilter, status: SupportQueueStatus) {
  return useQuery({
    queryKey: supportQueueKey(filter, status),
    queryFn: ({ signal }) => supportDeskApi.queue(filter, status, signal),
    refetchOnWindowFocus: true,
    refetchInterval: SUPPORT_REFRESH_MS,
  });
}

/** The tab's count: every thread waiting for a reply from us (status open: new, a person's follow-up, late), from the whole active queue. A thread waiting on the person is not counted. */
export function useSupportAttention(): number | undefined {
  const queue = useSupportQueue('all', 'active');
  return queue.data?.threads.filter((t) => t.status === 'open').length;
}

export function useSupportThread(id: string) {
  return useQuery({ queryKey: supportThreadKey(id), queryFn: ({ signal }) => supportDeskApi.thread(id, signal), refetchOnWindowFocus: true, refetchInterval: SUPPORT_REFRESH_MS });
}

/**
 * A write on a thread: the server answers with the thread as it now stands, which replaces the cached one; the queue is
 * read again behind it (its order and states follow the reply-by and status).
 */
export function useSupportThreadWrite<V>(id: string, write: (variables: V) => Promise<OperatorSupportThread>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: (thread) => {
      queryClient.setQueryData(supportThreadKey(id), thread);
      void queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
    },
  });
}

export function useSavedReplies() {
  return useQuery({ queryKey: SAVED_REPLIES_KEY, queryFn: ({ signal }) => supportDeskApi.savedReplies(signal) });
}

export function useSavedReplyWrites() {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: SAVED_REPLIES_KEY });
  return {
    add: useMutation({ mutationFn: supportDeskApi.addSavedReply, onSuccess: refresh }),
    remove: useMutation({ mutationFn: supportDeskApi.removeSavedReply, onSuccess: refresh }),
  };
}

export function useSupportSettings() {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: ({ signal }) => supportDeskApi.settings(signal) });
}

export function useSaveSupportSettings() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: supportDeskApi.saveSettings, onSuccess: (saved) => queryClient.setQueryData(SETTINGS_KEY, saved) });
}

export function useSupportName() {
  return useQuery({ queryKey: NAME_KEY, queryFn: ({ signal }) => supportDeskApi.name(signal) });
}

export function useSaveSupportName() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: supportDeskApi.saveName, onSuccess: (saved) => queryClient.setQueryData(NAME_KEY, saved) });
}

/**
 * MUT-1386: drafts answered 404 (the kill switch is off), so the Draft button stays hidden for the session. /v1/me says
 * nothing about drafts, so the first 404 is how the console learns it.
 */
const DRAFTS_OFF_KEY = [...SUPPORT_KEY, 'drafts-off'] as const;

export function useDraftsOff(): [boolean, () => void] {
  const queryClient = useQueryClient();
  const off = useQuery({ queryKey: DRAFTS_OFF_KEY, queryFn: () => false, initialData: false, staleTime: Infinity });
  return [off.data, () => queryClient.setQueryData(DRAFTS_OFF_KEY, true)];
}
