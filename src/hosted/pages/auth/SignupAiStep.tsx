import { useLanguage } from '../../../lib/i18n/core';
import { useToast } from '../../components/Toast';
import { RECEIPT_AI_AGREEMENT } from '../../consent/catalog';
import { ConsentAsk } from '../../consent/ConsentAsk';
import { useReceiptAiAnswers } from '../../consent/useReceiptAiAsk';

/**
 * MUT-1647 approach (a), option A (brief §4.2 P1): the last step of both signup paths, while the server says the start
 * ask is due (`receiptAi.ask === 'start'`). The existing `receipt_ai` agreement as a card in the setup page, nothing
 * before its title (no new legal text). Agree and turn on records the yes and turns reading on (`at: onboarding`); Not
 * now spends the ask. Either way the path goes on where it was going; a failed save says so and still goes on.
 */
export function SignupAiStep({ onDone }: { onDone: () => void }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const { yes, later, busy } = useReceiptAiAnswers({ approach: 'start', at: 'onboarding' });
  const answer = (accepted: boolean) =>
    (accepted ? yes : later).mutate(undefined, {
      onError: () => {
        if (accepted) showToast(t('hosted.receiptAi.saveFailed'));
      },
      onSettled: onDone,
    });
  return (
    <section className="hp-signup-ai" data-testid="signup-ai-step">
      <ConsentAsk entry={RECEIPT_AI_AGREEMENT} onAnswer={answer} busy={busy} inline />
    </section>
  );
}
