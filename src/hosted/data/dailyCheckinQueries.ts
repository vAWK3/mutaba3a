import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Schemas } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { useMomentsOn } from '../moments/momentGate';
import { answerMoment } from '../moments/momentLedger';

export const DAILY_CHECKIN_KEY = ['daily-checkin'] as const;
export const CHECKIN_PROMPT_KEY = ['daily-checkin-prompt'] as const;
export type DailyCheckin = Schemas['DailyCheckinPrefs'];
export type CheckinPlace = 'portal_card' | 'portal_settings';

/**
 * MUT-1004 (MUT-601): the person's daily check-in (MUT-1002): hidden until the server answers, and on a server without the route
 * or with the check-in off (`enabled` false). The portal offers the email channel; web push is out of scope.
 */
export function useDailyCheckin(enabled = true) {
  return useQuery({ queryKey: DAILY_CHECKIN_KEY, queryFn: ({ signal }) => api.dailyCheckin(signal), retry: false, enabled });
}

/** The soft ask's state, for how many times it was shown (attempt 1..3 in the analytics). */
export function useCheckinPrompt(enabled: boolean) {
  return useQuery({
    queryKey: CHECKIN_PROMPT_KEY,
    queryFn: async ({ signal }) => (await api.userPrompts(signal)).prompts.dailyCheckin ?? null,
    retry: false,
    enabled,
  });
}

const ATTEMPT = ['first', 'second', 'third'] as const;
export const attemptOf = (timesShown: number | undefined) => ATTEMPT[Math.min(timesShown ?? 0, 2)]!;

export function useUpdateDailyCheckin(place: CheckinPlace) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Schemas['UpdateDailyCheckinRequest']) => api.updateDailyCheckin(patch),
    onSuccess: (answer, patch) => {
      queryClient.setQueryData(DAILY_CHECKIN_KEY, answer);
      if (patch.email !== undefined) void trackPortal('daily_checkin_setting_changed', { setting: 'email', state: patch.email ? 'on' : 'off', place });
      if (patch.time !== undefined) void trackPortal('daily_checkin_setting_changed', { setting: 'time', state: 'changed', place });
      if (patch.days !== undefined) void trackPortal('daily_checkin_setting_changed', { setting: 'days', state: 'changed', place });
    },
  });
}

/**
 * MUT-1226 (ADR-443): with the moments arbiter on and this card its chosen moment, the answer goes in through
 * POST /v1/me/moments/events (the server applies it to the ask, and the ledger gets its row in the same call); a failure
 * leaves the card up with its buttons, as before.
 */
export function useAnswerCheckinPrompt() {
  const queryClient = useQueryClient();
  const arbiter = useMomentsOn();
  return useMutation({
    mutationFn: async (answer: 'later' | 'accept' | 'stop') => {
      if (arbiter) {
        const result = await answerMoment('ask.daily_checkin', answer, { keepOnFailure: true });
        if (result === 'done') return;
        if (result === 'failed') throw new Error('The moment answer was not taken');
      }
      await api.answerCheckinPrompt(answer);
    },
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: DAILY_CHECKIN_KEY }), queryClient.invalidateQueries({ queryKey: CHECKIN_PROMPT_KEY })]);
    },
  });
}
