import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Schemas } from '../api/client';
import { useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';

/**
 * MUT-676 (ADR-345): the Get started state. One person-level read (MUT-675's `GET /v1/me/get-started`), shared by the
 * card on Home and the hub under You. A step completes on another page, so the read is never served from an old visit:
 * every mount refetches (focus too), one small answer. Signed out on this device there is no account to set up, so
 * nothing is asked.
 */
export const GET_STARTED_KEY = ['get-started'] as const;

export function useGetStarted() {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  const signedIn = me !== null && !local;
  return useQuery({ queryKey: GET_STARTED_KEY, queryFn: ({ signal }) => api.getStarted(signal), enabled: signedIn, staleTime: 0, refetchOnMount: 'always' });
}

/**
 * Hide: the card is gone at once (the cache says dismissed), then the server's answer replaces it. A refusal rolls the
 * cache back, so a dismissal that did not save never looks saved and the card returns.
 */
export function useDismissGetStarted() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.dismissGetStarted(),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: GET_STARTED_KEY });
      const previous = queryClient.getQueryData<Schemas['GetStarted']>(GET_STARTED_KEY);
      queryClient.setQueryData<Schemas['GetStarted']>(GET_STARTED_KEY, (current) => (current ? { ...current, dismissed: true } : current));
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(GET_STARTED_KEY, context.previous);
    },
    onSuccess: (stored) => queryClient.setQueryData(GET_STARTED_KEY, stored),
  });
}
