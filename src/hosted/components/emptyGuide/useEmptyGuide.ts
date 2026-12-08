import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { api, type Schemas } from '../../api/client';
import { useReminderPrefs } from '../../data/periodStatusQueries';
import { tabMomentUsed } from '../../moments/momentSession';
import { useMeOrNull } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { WAYS_WIDE_QUERY } from '../waysRules';
import { answerLocalEmptyGuide, readLocalEmptyGuide } from './localEmptyGuide';
import { emptyGuideKey, guideForPage, type EmptyGuidePage } from './pageGuides';

/**
 * The one product call still open with Basel (`mut-1431-1208095139`): hide the row while Tips are Off. One boolean, so
 * his answer is a one-line change.
 */
export const HIDE_WHEN_TIPS_OFF = true;

/** What the page knows about its list: `empty` (loaded, nothing in it, no filter), `data` (it has records), `unknown` (loading, failed or filtered). */
export type EmptyGuideState = 'unknown' | 'empty' | 'data';

export const EMPTY_GUIDE_PROMPTS_KEY = ['empty-guide-prompts'] as const;
type UserPrompts = Schemas['UserPromptsResponse'];

/**
 * MUT-1432: whether an empty page offers its guide now, and Hide / Undo. It shows only on a desktop-width page whose list
 * is loaded and empty, while the person has not hidden it, no Tip card was drawn in this tab session, Tips are not Off and
 * the server's reads have answered (so it never flashes in and out). A page that has had data answers the same key `stop`
 * once, so the row never comes back on that page for that person (keys are per person, ADR-383). Signed in or on this
 * device alike: local mode serves the same routes.
 */
export function useEmptyGuide(page: EmptyGuidePage, state: EmptyGuideState, facts: { invoicing?: boolean } = {}) {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  const queryClient = useQueryClient();
  const wide = useMediaQuery(WAYS_WIDE_QUERY);
  const key = emptyGuideKey(page);
  const promptsKey = [...EMPTY_GUIDE_PROMPTS_KEY, local ? 'local' : 'account'] as const;
  const guideId = guideForPage(page, { invoicing: facts.invoicing ?? false });
  const active = me !== null && guideId !== null;
  const prompts = useQuery({ queryKey: promptsKey, enabled: active, staleTime: Infinity, refetchOnWindowFocus: false, retry: false, queryFn: ({ signal }) => (local ? Promise.resolve(readLocalEmptyGuide()) : api.userPrompts(signal)) });
  // Signed out there is no account, so no Tips setting to read: the row follows the device alone.
  const needsPrefs = HIDE_WHEN_TIPS_OFF && active && !local && wide && state === 'empty';
  const prefs = useReminderPrefs(needsPrefs);

  const stopped = prompts.data?.prompts?.[key]?.stoppedAt != null;
  const tipsOff = prefs.data ? (prefs.data.tipsLevel ?? (prefs.data.tips ? 'normal' : 'off')) === 'off' : false;
  const prefsSettled = !HIDE_WHEN_TIPS_OFF || local || prefs.isSuccess || prefs.isError;

  const answer = useMutation({
    mutationFn: async (next: 'stop' | 'undo') => {
      if (local) answerLocalEmptyGuide(key, next);
      else await api.answerEmptyGuide(key, next);
    },
    onMutate: (next) => {
      queryClient.setQueryData<UserPrompts>(promptsKey, (current) => {
        const entry = current?.prompts?.[key] ?? { timesShown: 0, hiddenUntil: null, lastAnswer: null, stoppedAt: null, due: true };
        const updated = next === 'stop' ? { ...entry, lastAnswer: 'stop' as const, stoppedAt: new Date().toISOString(), due: false } : { ...entry, lastAnswer: 'undo' as const, stoppedAt: null, due: true };
        return { prompts: { ...(current?.prompts ?? {}), [key]: updated } };
      });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: promptsKey }),
  });

  // The page has had data: the row never returns here. Once per mount; a failed save is retried on the next visit.
  const recordedData = useRef(false);
  const { mutate } = answer;
  useEffect(() => {
    if (state !== 'data' || !prompts.isSuccess || stopped || recordedData.current) return;
    recordedData.current = true;
    mutate('stop');
  }, [state, prompts.isSuccess, stopped, mutate]);

  const show = active && wide && state === 'empty' && prompts.isSuccess && !stopped && !tabMomentUsed() && prefsSettled && !tipsOff;
  return { guideId, show, hide: () => answer.mutate('stop'), undo: () => answer.mutate('undo') };
}
