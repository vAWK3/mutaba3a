import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { trackAiConsentAnswered } from '../analytics/portalAnalytics';
import { clearReceiptAiAsk, setReceiptAiInMe, type ReceiptAiAnswerPlace, type ReceiptAiApproach } from '../data/receiptAi';
import { useMeOrNull } from '../session/me';
import { acceptedNow, RECEIPT_AI_AGREEMENT } from './catalog';
import { writeConsentInMe } from './useReceiptAiAgreement';

/**
 * MUT-1647 (brief §4.2): the answers to an AI reading ask whose drawer is the `receipt_ai` agreement itself (the signup
 * step, the start screen, the Home drawer). The agreement's text is the ask: no second sheet.
 *
 *   yes    records the agreement (PUT /v1/me/consents/receipt_ai, source prompt) unless already agreed, then turns reading
 *          on (PUT /v1/me/receipt-ai {on, at, approach}; the server spends the ask), then `ai_consent_answered {yes}`
 *   later  Not now on the ask (POST /v1/me/prompts/receiptAi/answer), then `ai_consent_answered {later}`
 *
 * Both clear the ask in the cached /v1/me first thing after the server took it. The callers carry on whatever happens:
 * onboarding is never blocked, and a failed answer spends nothing (the same ask can come back).
 */
export function useReceiptAiAnswers({ approach, at }: { approach: ReceiptAiApproach; at: ReceiptAiAnswerPlace }) {
  const queryClient = useQueryClient();
  const agreed = acceptedNow(RECEIPT_AI_AGREEMENT, useMeOrNull()?.consents);

  const yes = useMutation({
    mutationFn: async () => {
      if (!agreed) writeConsentInMe(queryClient, await api.answerConsent(RECEIPT_AI_AGREEMENT.id, { version: RECEIPT_AI_AGREEMENT.version, choice: 'yes', source: 'prompt', surface: 'portal' }));
      return api.setReceiptAi({ on: true, at, approach });
    },
    onSuccess: (answer) => {
      setReceiptAiInMe(queryClient, answer);
      trackAiConsentAnswered('yes', at, approach);
    },
  });

  const later = useMutation({
    mutationFn: () => api.answerReceiptAiAsk('later', approach),
    onSuccess: () => {
      clearReceiptAiAsk(queryClient);
      trackAiConsentAnswered('later', at, approach);
    },
  });

  return { yes, later, busy: yes.isPending || later.isPending };
}
