import { useSearch } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import { parseProfileDrawer } from '../data/filters';
import { useQuery } from '@tanstack/react-query';
import { selfServiceQuery } from '../session/selfServiceDoors';
import { SupportDrawers } from './SupportDrawers';
import { useSupportDrawers } from './useSupportDrawers';

/**
 * MUT-1384 (AC16): Ask for help with nobody signed in (the sign-in page, this device's You › Help). The server says
 * whether its desk takes signed-out questions through the self-service doors (`support`); a server that doesn't name it
 * shows no door, so an ask that could only fail is never offered.
 */
export function useSignedOutSupport(enabled = true): boolean {
  const doors = useQuery({ ...selfServiceQuery, enabled }).data as { support?: boolean } | undefined;
  return enabled && doors?.support === true;
}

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
