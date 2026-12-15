import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type AccountantInviteRow, type Me } from '../api/client';
import { ME_KEY, useMe } from '../session/me';
import { ACCOUNTANT_CUSTOMERS_KEY } from './accountantCustomersQueries';
import { CLIENT_BOOKS_KEY } from './clientBooksQueries';
import { accountantsKey } from './sharingQueries';

/**
 * MUT-2002 (MUT-1425 R2, ADR-626): the portal's side of accountant client requests. The accountant's one list of both
 * directions (the desk's Invites tab), the send, and a client's answer to a request addressed to them. Everything
 * shows only while `/v1/me` names the `accountant_requests` feature; the server answers 404 on every route without it.
 */
export const ACCOUNTANT_REQUESTS_FEATURE = 'accountant_requests';
export const ACCOUNTANT_INVITES_KEY = ['accountantInvites'] as const;
export const RECEIVED_REQUESTS_KEY = ['accountantRequestsReceived'] as const;
const STALE_MS = 30_000;

/** The server's switch for this person, read from `/v1/me`. */
export function accountantRequestsOn(me: Pick<Me, 'user'> | null): boolean {
  return me?.user.features.includes(ACCOUNTANT_REQUESTS_FEATURE) === true;
}

export const useAccountantRequestsOn = (): boolean => accountantRequestsOn(useMe());

/** The desk's Invites list, newest first, `nextCursor` paged. */
export function useDeskInvites(enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ACCOUNTANT_INVITES_KEY,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => api.accountantInvites(pageParam, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: STALE_MS,
  });
}

/** The rows loaded so far, every page in order. */
export function invitesOf(pages: ReadonlyArray<{ items: AccountantInviteRow[] }> | undefined): AccountantInviteRow[] {
  return pages?.flatMap((page) => page.items) ?? [];
}

/** Every desk write changes the list, and an accepted invite is also a client book. */
function useRefreshInvites() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ACCOUNTANT_INVITES_KEY });
    void queryClient.invalidateQueries({ queryKey: ACCOUNTANT_CUSTOMERS_KEY });
    void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  };
}

export function useSendRequest() {
  const refresh = useRefreshInvites();
  return useMutation({
    mutationFn: ({ email, note, idempotencyKey }: { email: string; note?: string; idempotencyKey: string }) =>
      api.sendAccountantRequest({ email, ...(note ? { note } : {}) }, idempotencyKey),
    onSuccess: refresh,
  });
}

export function useCancelRequest() {
  const refresh = useRefreshInvites();
  return useMutation({ mutationFn: (id: string) => api.cancelAccountantRequest(id), onSuccess: refresh });
}

export function useResendRequest() {
  const refresh = useRefreshInvites();
  return useMutation({ mutationFn: (id: string) => api.resendAccountantRequest(id), onSuccess: refresh });
}

/** An owner's invite to the accountant's address, answered on the desk. A 404 or 409 means the list is stale: it is read again. */
export function useAnswerOwnerInvite() {
  const refresh = useRefreshInvites();
  return useMutation({
    mutationFn: ({ id, answer }: { id: string; answer: 'accept' | 'decline' }) => api.answerOwnerInvite(id, answer),
    onSettled: refresh,
  });
}

/** The requests addressed to this person (the Home cards, the accept drawer). */
export function useReceivedRequests(enabled: boolean) {
  return useQuery({
    queryKey: RECEIVED_REQUESTS_KEY,
    enabled,
    queryFn: ({ signal }) => api.receivedAccountantRequests(signal),
    staleTime: STALE_MS,
  });
}

/** One grant per ticked profile: each profile's Sharing list changes, and the request is gone. */
export function useAcceptRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, profileIds }: { id: string; profileIds: string[] }) => api.acceptAccountantRequest(id, profileIds),
    onSuccess: (_answer, { profileIds }) => {
      void queryClient.invalidateQueries({ queryKey: RECEIVED_REQUESTS_KEY });
      for (const profileId of profileIds) void queryClient.invalidateQueries({ queryKey: accountantsKey(profileId) });
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

export function useDeclineRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.declineAccountantRequest(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: RECEIVED_REQUESTS_KEY }),
  });
}
