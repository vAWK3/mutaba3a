import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { api, type ReceiptDetail } from '../api/client';
import { trackAiConsentAnswered } from '../analytics/portalAnalytics';
import { isAgreementRefusal, useReceiptAiAgreement } from '../consent/useReceiptAiAgreement';
import { invalidateReceipts } from '../data/receiptQueries';
import { clearReceiptAiAsk, receiptAiAskIs, setReceiptAiInMe } from '../data/receiptAi';
import { aiReadGap } from '../lib/receiptSuggestion';
import { useMe } from '../session/me';
import { useToast } from './Toast';

/**
 * The review's one-line ask (MUT-1011, ux §3.1), since MUT-1647 approach (b) of the AI reading ask (option C's place):
 * shown only while the server says review is the ask due (`receiptAi.ask === 'review'`: a plan with AI reads, reading
 * off, the person's reads not used up, 3 days after the start ask) and OCR is done and left a gap the AI would fill.
 * "Read" asks the agreement first unless already agreed, turns reading on (`at: prompt`, `approach: review`) and reads
 * this receipt first. "Not now" spends the ask. Either answer collapses the line, in place.
 */
export function ReceiptAiOffer({ profileId, receipt }: { profileId: string; receipt: ReceiptDetail }) {
  const { t } = useLanguage();
  const me = useMe();
  const queryClient = useQueryClient();
  if (!receiptAiAskIs(me, 'review') || receipt.reading === 'pending' || !aiReadGap(receipt.suggested)) return null;
  // The receipt is asked for now: refetch it so its "reading" state shows and the poll starts.
  const onRead = (turnOn: ReviewTurnOn) => turnOn({ readFirst: receipt.id }).then(() => invalidateReceipts(queryClient, profileId));
  return <ReceiptAiReviewLine onRead={onRead} label={t('hosted.receiptAi.offer')} />;
}

export type ReviewTurnOn = (extra?: { readFirst?: string }) => Promise<unknown>;

/**
 * MUT-1647 (b): the review line itself, shared by the receipt review and the cheque line. `onRead` gets the turn-on
 * call (after the agreement) and does the document's own read: the receipt asks for itself first, a cheque reads its
 * photo again.
 */
export function ReceiptAiReviewLine({ onRead, label }: { onRead: (turnOn: ReviewTurnOn) => Promise<unknown>; label: string }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const onError = () => showToast(t('hosted.receiptAi.saveFailed'));
  const agreement = useReceiptAiAgreement({ source: 'prompt', onError });
  const turnOn: ReviewTurnOn = async (extra) => {
    const answer = await api.setReceiptAi({ on: true, at: 'prompt', approach: 'review', ...(extra?.readFirst ? { readFirst: extra.readFirst } : {}) });
    setReceiptAiInMe(queryClient, answer);
    trackAiConsentAnswered('yes', 'prompt', 'review');
    return answer;
  };
  const read = useMutation({
    mutationFn: () => onRead(turnOn),
    onError: (error) => (isAgreementRefusal(error) ? agreement.refused(() => read.mutate()) : onError()),
  });
  const notNow = useMutation({
    mutationFn: () => api.answerReceiptAiAsk('later', 'review'),
    onError,
    onSuccess: () => {
      clearReceiptAiAsk(queryClient);
      trackAiConsentAnswered('later', 'prompt', 'review');
    },
  });
  const busy = read.isPending || notNow.isPending;
  return (
    <div className="hp-receipt-ai-offer" role="group" aria-label={label} data-testid="receipt-ai-review-line">
      <p className="hp-receipt-ai-offer-line">{label}</p>
      <div className="hp-receipt-ai-offer-actions">
        <Button size="sm" disabled={busy} onClick={() => agreement.request(() => read.mutate())}>
          {t('hosted.receiptAi.offerRead')}
        </Button>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => notNow.mutate()}>
          {t('hosted.receiptAi.offerNotNow')}
        </Button>
      </div>
      {agreement.sheet}
    </div>
  );
}
