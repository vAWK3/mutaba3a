import { useLanguage, useT } from '../../lib/i18n/core';
import { lapseNoticeOf } from '../data/trialPrompt';
import { formatInstant } from '../format/dates';
import { useMeOrNull, useOptionalProfile } from '../session/me';

/**
 * MUT-896: `t` for a key an API error mapped to. A paused plan's write refusal says until when, never "Subscribe";
 * every other key is translated as it is.
 */
export function useRefusalText(): (key: string, vars?: Record<string, string>) => string {
  const t = useT();
  const { language } = useLanguage();
  const me = useMeOrNull();
  const profile = useOptionalProfile();
  const notice = me && profile ? lapseNoticeOf(me, profile) : null;
  const until = notice?.kind === 'paused' ? notice.until : null;
  return (key, vars) =>
    until && key === 'hosted.billing.gate.refused' ? t('hosted.billing.gate.refusedPaused', { date: formatInstant(until, language) }) : t(key, vars);
}
