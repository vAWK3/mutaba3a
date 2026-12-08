import { isGuideId } from '../../content/guides';
import { useT } from '../../lib/i18n/core';
import { trackPrompt } from '../analytics/portalAnalytics';
import { useToast } from '../components/Toast';
import { useAccountDrawers } from '../shell/AccountDrawers';
import { answerMoment, undoMoment } from './momentLedger';
import { useMomentStore } from './momentStore';

/** How long "Fewer like this" offers its Undo (ux.md F4). The server takes an undo for 10 s. */
export const FEWER_TOAST_MS = 5000;

/** The guide a tip opens, only when the server named one this portal has. */
export function guideOf(guideId: string | null): string | null {
  return guideId !== null && isGuideId(guideId) ? guideId : null;
}

/**
 * MUT-1248 (ux.md F3, F4): what a tip card or notice does with each button. Every answer goes through the moments ledger
 * (the server applies it to the prompt). Fewer like this closes the tip with no dialog and offers Undo in a toast; a
 * failed save keeps the tip up and says so.
 */
export function useTipAnswers({ tipId, momentId, guide }: { tipId: string; momentId: string; guide: string | null }) {
  const t = useT();
  const toast = useToast();
  const { openGuide } = useAccountDrawers();
  return {
    showMe: () => {
      trackPrompt('prompt_answered', tipId, 'show_me');
      void answerMoment(momentId, 'accept');
      if (guide) openGuide(guide);
    },
    notNow: () => {
      trackPrompt('prompt_answered', tipId, 'not_now');
      void answerMoment(momentId, 'stop');
    },
    /** Closed with Esc or ✕: seen, not touched. */
    close: () => void answerMoment(momentId, 'ignored'),
    fewer: async () => {
      const slot = useMomentStore.getState().chosen?.slot ?? 'idle';
      const result = await answerMoment(momentId, 'fewer_like_this', { keepOnFailure: true });
      if (result === 'failed') {
        toast(t('hosted.reminders.settings.saveFailed'));
        return;
      }
      toast(t('hosted.tips.fewerDone'), { tone: 'info', ms: FEWER_TOAST_MS, action: { label: t('hosted.tips.undo'), onAction: () => void undoMoment(momentId, slot) } });
    },
  };
}
