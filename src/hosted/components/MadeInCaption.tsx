import { useLanguage } from '../../lib/i18n/core';
import type { MadeIn } from '../api/client';

/** MUT-964: a plain second line on a record Malafat made ("From Malafat"); a record made in MTB3A carries nothing. No colour on the web. */
export function MadeInCaption({ madeIn }: { madeIn: MadeIn | undefined }) {
  const { t } = useLanguage();
  if (madeIn !== 'MALAFAT') return null;
  return (
    <span className="hp-option-sub" data-testid="made-in-malafat">
      {t('hosted.madeIn.malafat')}
    </span>
  );
}
