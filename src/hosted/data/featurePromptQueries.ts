import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Schemas } from '../api/client';
import { useMomentsOn } from '../moments/momentGate';
import { useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';

/**
 * MUT-611 (ADR-384): the one well-timed feature prompt. One person-level read (`GET /v1/me/prompts/next?surface=portal`),
 * made once per visit: a prompt is one ask per session (D-6), so it is neither refetched on focus nor on a later mount.
 * Signed out on this device there is no account to ask, so nothing is asked. A failed read is no prompt.
 * MUT-1226: with the moments arbiter on, the arbiter's `tip.*` moment replaces this read (it is not made).
 */
export const FEATURE_PROMPT_KEY = ['feature-prompt'] as const;
type NextPrompt = Schemas['NextPromptResponse'];

export function useFeaturePrompt() {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  const arbiter = useMomentsOn();
  return useQuery({
    queryKey: FEATURE_PROMPT_KEY,
    queryFn: ({ signal }) => api.nextPrompt(signal),
    enabled: me !== null && !local && !arbiter,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** Show me how (`accept`) or Not now (`stop`): the banner goes at once, then the server records it. A failure leaves it gone for this visit. */
export function useAnswerFeaturePrompt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, answer }: { key: string; answer: 'accept' | 'stop' }) => api.answerFeaturePrompt(key, answer),
    onMutate: () => queryClient.setQueryData<NextPrompt>(FEATURE_PROMPT_KEY, { prompt: null }),
  });
}
