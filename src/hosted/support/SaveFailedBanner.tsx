import { ErrorIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { AskHelpAction } from './AskHelpAction';
import type { SaveFailure } from './saveFailure';
import './support.css';

/** MUT-1384 (AC10c): «لم يُحفظ.» with Ask for help, carrying the failed request's id (see `saveFailure.ts`). */
export function SaveFailedBanner({ failure }: { failure: SaveFailure | null }) {
  const t = useT();
  if (!failure) return null;
  return (
    <div className="hp-banner hp-banner-error drawer-footer-banner" role="alert">
      <ErrorIcon className="hp-banner-icon" />
      <span>{t('hosted.support.banner.saveFailed')}</span>
      <AskHelpAction requestId={failure.requestId} />
    </div>
  );
}
