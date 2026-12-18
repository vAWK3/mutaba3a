import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { remindedMark } from '../../data/reminderRules';
import './remind.css';

/** MUT-2212: «ذُكّر قبل ٣ أيام» under a late row, a customer or a card name; nothing when never reminded. */
export function RemindedMark({ at }: { at: string | null | undefined }) {
  const { t } = useLanguage();
  const tp = useTp();
  const mark = remindedMark(at, new Date());
  if (!mark) return null;
  return (
    <span className="hp-reminded-mark" data-testid="reminded-mark">
      {mark.kind === 'today' ? t('hosted.remind.remindedToday') : tp('hosted.remind.remindedAgo', mark.days)}
    </span>
  );
}
