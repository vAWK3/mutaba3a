import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Schemas } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { profileKey } from '../session/me';

/**
 * MUT-604 (MUT-601, MUT-603): the owner's period status, the rhythm, and the person's reminder switches. The status answers
 * `null` where the server has no route (404), the profile is not the person's to read (403) or reminders are off, so Home
 * draws nothing, never an error.
 */
export type PeriodStatus = Schemas['PeriodStatusResponse'];
export type ReminderPrefs = Schemas['ReminderPrefs'];
export const REMINDER_PREFS_KEY = ['reminder-prefs'] as const;
const periodStatusKey = (profileId: string) => profileKey(profileId, 'periodStatus');

export function usePeriodStatus(profileId: string, enabled: boolean) {
  return useQuery({
    queryKey: periodStatusKey(profileId),
    enabled,
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }): Promise<PeriodStatus | null> => {
      try {
        const status = await api.periodStatus(profileId, signal);
        return status.rhythm && status.reminderDefaults.flags.reminders ? status : null;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
        throw error;
      }
    },
  });
}

/** Save the rhythm (the owner's); the status is read again so the card, the drawer and the settings agree. */
export function useSetRhythm(profileId: string, place: 'portal_card' | 'portal_settings') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas['SetReportingRhythmRequest']) => {
      const rhythm = await api.setReportingRhythm(profileId, body);
      // The ask ends with the answer, whichever the kind (Not sure included).
      await api.answerProfilePrompt(profileId, 'rhythm', 'accept').catch(() => undefined);
      void trackPortal('reporting_rhythm_set', { cadence: (body.kind ?? 'UNSURE').toLowerCase() as 'monthly' | 'bimonthly' | 'yearly' | 'unsure', place });
      return rhythm;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: periodStatusKey(profileId) }),
  });
}

export function useAnswerProfilePrompt(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, answer }: { key: 'rhythm' | 'inviteAccountant'; answer: 'later' | 'accept' | 'stop' }) => api.answerProfilePrompt(profileId, key, answer),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: periodStatusKey(profileId) }),
  });
}

/** Send to my accountant = the existing Done, in the period's own words. */
export function useSendPeriod(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (periodKey: string) => api.markVatPeriodDone(profileId, periodKey),
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: periodStatusKey(profileId) }), queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'vatPeriod') })]),
  });
}

export function useReminderPrefs(enabled: boolean) {
  return useQuery({ queryKey: REMINDER_PREFS_KEY, enabled, retry: false, queryFn: ({ signal }) => api.reminderPrefs(signal) });
}

export function useUpdateReminderPrefs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Schemas['UpdateReminderPrefsRequest']) => api.updateReminderPrefs(patch),
    onSuccess: (prefs) => queryClient.setQueryData(REMINDER_PREFS_KEY, prefs),
    onError: () => queryClient.invalidateQueries({ queryKey: REMINDER_PREFS_KEY }),
  });
}

/**
 * MUT-1323: the latest ended VAT period whose detailed VAT report (PCN874) the owner may download, or null: not offered
 * (VAT_DETAILED_REPORT off, not a licensed dealer or company issuing here), or not the owner's to read. Read whatever the
 * reminders' switch, so its own key.
 */
export function useOwnerVatDetailed(profileId: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'vatDetailed'),
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }): Promise<Schemas['VatDetailedPeriod'] | null> => {
      try {
        return (await api.periodStatus(profileId, signal)).vatDetailed ?? null;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
        throw error;
      }
    },
  });
}
