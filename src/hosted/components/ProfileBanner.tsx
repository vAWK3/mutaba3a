import { useTp } from '../../lib/i18n/plural';
import { ErrorIcon, InfoIcon } from '../../components/icons/generated';
import type { ProfileBanner as Banner } from './profileApiErrors';
import { useRefusalText } from './pausedRefusal';

/**
 * The top-of-drawer message slot in the profile drawers (design review
 * Issue 5): it stays until the next submit or until it is resolved, never a
 * toast. Errors are announced (`role="alert"`); the cap is a quiet note.
 */
export function ProfileBanner({ banner, children }: { banner: Banner; children?: React.ReactNode }) {
  const refusalText = useRefusalText();
  const tp = useTp();
  const text = banner.count === undefined ? refusalText(banner.key, banner.vars) : tp(banner.key, banner.count, banner.vars);
  const error = banner.tone === 'error';
  return (
    <div className={`hp-banner ${error ? 'hp-banner-error' : 'hp-banner-info'}`} role={error ? 'alert' : 'note'}>
      {error ? <ErrorIcon className="hp-banner-icon" /> : <InfoIcon className="hp-banner-icon" />}
      <span>
        {text}
        {children}
      </span>
    </div>
  );
}
