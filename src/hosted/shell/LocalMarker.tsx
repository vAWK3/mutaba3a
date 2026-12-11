import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import { CloseIcon, InfoIcon } from '../../components/icons/generated';
import { getAppUrl } from '../components/waysRules';
import { RowButton } from '../components/YouRows';
import { useIsLocalMode } from '../session/mode';
import { LOCAL_MARKER_DISMISSED_KEY, countLocalMarker } from './localMarkerCount';

function readDismissed(): boolean {
  try {
    return sessionStorage.getItem(LOCAL_MARKER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(): void {
  try {
    sessionStorage.setItem(LOCAL_MARKER_DISMISSED_KEY, '1');
  } catch {
    // Storage blocked: hidden for this page only
  }
}

/**
 * MUT-289: on every signed-out screen (the portal on this device, after the welcome's "Try it on this device"), one
 * slim bar under the top bar says the records are on this device only and offers what an account adds: Create an
 * account, the phone app, Sign in. Nothing is fetched until a person follows one. Dismissing it lasts this session.
 * Never rendered signed in. Settings keeps the same three as rows (`LocalOfferRows`), so a dismissed bar is no dead end.
 */
export function LocalMarker() {
  const local = useIsLocalMode();
  const [dismissed, setDismissed] = useState(readDismissed);
  if (!local || dismissed) return null;
  return <MarkerBar onDismiss={() => setDismissed(true)} />;
}

function MarkerBar({ onDismiss }: { onDismiss: () => void }) {
  const t = useT();
  const app = getAppUrl();
  const dismiss = () => {
    countLocalMarker('dismiss', 'bar');
    writeDismissed();
    onDismiss();
  };
  return (
    <section className="hp-local-marker" aria-label={t('hosted.localMarker.text')} data-testid="local-marker">
      <InfoIcon size={16} className="hp-local-marker-icon" />
      <p className="hp-local-marker-text">{t('hosted.localMarker.text')}</p>
      <div className="hp-local-marker-actions">
        <Link to="/signup" className="btn btn-primary btn-sm" onClick={() => countLocalMarker('signup', 'bar')}>
          {t('hosted.localMarker.create')}
        </Link>
        {app && (
          <a href={app} className="btn btn-ghost btn-sm" target="_blank" rel="noopener noreferrer" onClick={() => countLocalMarker('app', 'bar')}>
            {t('hosted.localMarker.app')}
          </a>
        )}
        <Link to="/sign-in" className="btn btn-ghost btn-sm" onClick={() => countLocalMarker('sign_in', 'bar')}>
          {t('hosted.localMarker.signIn')}
        </Link>
      </div>
      <button type="button" className="hp-local-marker-close press" aria-label={t('hosted.localMarker.dismiss')} onClick={dismiss}>
        <CloseIcon size={18} />
      </button>
    </section>
  );
}

/** MUT-289: the bar's three offers as Settings rows, always there while signed out. Replaces the lone Sign in row. */
export function LocalOfferRows() {
  const t = useT();
  const navigate = useNavigate();
  const app = getAppUrl();
  const go = (action: 'signup' | 'sign_in', to: '/signup' | '/sign-in') => () => {
    countLocalMarker(action, 'settings');
    void navigate({ to });
  };
  return (
    <>
      <RowButton tone="action" label={t('hosted.localMarker.create')} onClick={go('signup', '/signup')} />
      {app && (
        <RowButton
          label={t('hosted.localMarker.app')}
          onClick={() => {
            countLocalMarker('app', 'settings');
            window.open(app, '_blank', 'noopener,noreferrer');
          }}
        />
      )}
      <RowButton label={t('hosted.localMarker.signIn')} onClick={go('sign_in', '/sign-in')} />
    </>
  );
}
