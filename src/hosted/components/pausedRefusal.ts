import { useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../lib/i18n/core';
import { billingQuery } from '../data/billingQueries';
import { paymentsClosedOf } from '../data/billingView';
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
  // ADR-811: while payments are closed the refusal doesn't ask for a subscription. Read from what the page already has.
  const closed = paymentsClosedOf(useQueryClient().getQueryData(billingQuery.queryKey));
  return (key, vars) =>
    until && key === 'hosted.billing.gate.refused' ? t('hosted.billing.gate.refusedPaused', { date: formatInstant(until, language) }) : t(closed && key === 'hosted.billing.gate.refused' ? 'hosted.billing.gate.drawerNote' : key, vars);
}
