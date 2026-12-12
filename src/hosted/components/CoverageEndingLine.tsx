import { useEffect } from 'react';
import { useLanguage, useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import { offerDay } from '../data/billingView';
import { useOptionalProfile } from '../session/me';

/**
 * MUT-846: on a shared profile its creator's plan is ending (they close their account, cancel, or the plan lapses):
 * one quiet butter line with the day, until it is covered again. Status only when wrong (Basel, 2026-12-11): nothing
 * shows while the creator's plan continues. Only a co-owner is told; `/v1/me` sends `coverageEnding` to no one else.
 */
export function CoverageEndingLine() {
  const t = useT();
  const { language } = useLanguage();
  const ending = useOptionalProfile()?.coverageEnding;
  const reason = ending?.reason;
  useEffect(() => {
    if (reason) void trackPortal('coverage_ending_viewed', { reason });
  }, [reason]);
  if (!ending) return null;
  return (
    <section className="hp-trial-line hp-pilot-line" data-tone="butter" aria-label={t('hosted.coverageEnding.label')} data-testid="coverage-ending-line">
      <p>{t(`hosted.coverageEnding.${ending.reason}`, { date: offerDay(ending.endsAt, language) })}</p>
    </section>
  );
}
