import { useLanguage } from '../../../lib/i18n/core';
import { useCheque } from '../../data/chequeQueries';
import { returnFactsText } from './returnFacts';
import './cheques.css';

/** MUT-2216: under an Owed raised for a bounced cheque: the bank's reason, the day and the fee recorded with the bounce. Nothing while loading or when none was recorded. */
export function BouncedChequeFacts({ profileId, chequeId }: { profileId: string; chequeId: string }) {
  const { t, language } = useLanguage();
  const cheque = useCheque(profileId, chequeId);
  if (!cheque.data) return null;
  const text = returnFactsText(cheque.data, language, (amount) => t('hosted.cheques.bounce.feeShown', { amount }));
  return text ? (
    <div className="hp-cheque-detail" data-testid="owed-bounce-facts">
      {text}
    </div>
  ) : null;
}
