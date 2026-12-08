import { useEffect, useId, useRef } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api } from '../../api/client';
import { attemptOf, useAnswerCheckinPrompt, useCheckinPrompt, useDailyCheckin, useUpdateDailyCheckin } from '../../data/dailyCheckinQueries';
import { useMomentGate, useMomentRendered } from '../../moments/momentGate';
import { useIsLocalMode } from '../../session/mode';

/**
 * MUT-1004 (MUT-601, MUT-1002): one calm card on Home offering the daily check-in by email. The server decides when it is due
 * (`offerDue`: after the 3rd day with an expense, 14 days between shows, at most 3, and never once either channel is on), so
 * the phone and the portal follow the same rules. Turn on puts the email on at the default time and days (changed in You ›
 * Notifications); Not now hides it. No totals, no explainer; never on this device's local portal.
 * MUT-1226: with the moments arbiter on, it draws only when the arbiter chose `ask.daily_checkin` (the rules above still apply).
 */
export function CheckinOfferCard() {
  const { t } = useLanguage();
  const id = useId();
  const local = useIsLocalMode();
  const state = useDailyCheckin(!local);
  const due = !local && state.data?.enabled !== false && state.data?.offerDue === true;
  const prompt = useCheckinPrompt(due);
  const update = useUpdateDailyCheckin('portal_card');
  const answer = useAnswerCheckinPrompt();
  const attempt = attemptOf(prompt.data?.timesShown);
  const shown = useRef(false);
  const chosen = useMomentGate('ask.daily_checkin');
  const ready = due && prompt.isSuccess && chosen;
  useMomentRendered('ask.daily_checkin', ready);
  useEffect(() => {
    if (ready && !shown.current) {
      shown.current = true;
      void trackPortal('daily_checkin_prompt_shown', { attempt, place: 'portal_card' });
    }
  }, [ready, attempt]);
  if (!ready) return null;
  const turnOn = async () => {
    try {
      await api.setMailPref('dailyCheckin', true);
      await update.mutateAsync({ email: true });
      await answer.mutateAsync('accept');
      void trackPortal('daily_checkin_prompt_answered', { answer: 'turn_on', place: 'portal_card', attempt });
    } catch {
      // the card stays; the buttons are there again
    }
  };
  const notNow = async () => {
    try {
      await answer.mutateAsync('later');
      void trackPortal('daily_checkin_prompt_answered', { answer: 'not_now', place: 'portal_card', attempt });
    } catch {
      // the card stays
    }
  };
  const busy = update.isPending || answer.isPending;
  return (
    <section className="hp-getstarted hp-checkin-offer" aria-labelledby={id}>
      <h2 id={id} className="hp-getstarted-title">
        {t('hosted.checkin.portal.title')}
      </h2>
      <p>{t('hosted.checkin.portal.body')}</p>
      <div className="hp-checkin-offer-actions">
        <Button type="button" onClick={() => void turnOn()} isLoading={busy} keepLabelWhileLoading>
          {t('hosted.checkin.portal.on')}
        </Button>
        <Button type="button" variant="secondary" onClick={() => void notNow()} disabled={busy}>
          {t('hosted.checkin.portal.notNow')}
        </Button>
      </div>
    </section>
  );
}
