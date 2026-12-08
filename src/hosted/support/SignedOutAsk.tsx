import { useSearch } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import { parseProfileDrawer } from '../data/filters';
import { useSignedOutSupport } from './useSignedOutSupport';
import { SupportDrawers } from './SupportDrawers';
import { useSupportDrawers } from './useSupportDrawers';

/** The sign-in page's door and its drawer (the page has no shell to mount the drawer). */
export function SignInAskDoor() {
  const on = useSignedOutSupport();
  if (!on) return null;
  return <SignInAsk />;
}

function SignInAsk() {
  const t = useT();
  const drawers = useSupportDrawers();
  const state = parseProfileDrawer(useSearch({ strict: false }) as Record<string, unknown>);
  return (
    <>
      <p className="hp-help">
        <button type="button" className="hp-link-button press" onClick={() => drawers.openAsk({ door: 'help' })}>
          {t('hosted.support.ask.title')}
        </button>
      </p>
      <SupportDrawers state={state} signedOutAsk />
    </>
  );
}
