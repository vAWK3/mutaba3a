import { useEffect } from 'react';
import { useSearch } from '@tanstack/react-router';
import { pickShellOverlay } from '../data/filters';
import { trialWelcomeDue } from '../data/trialPrompt';
import { useMomentGate } from '../moments/momentGate';
import { useMe } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { takeTrialWelcomeOffer } from '../session/trialWelcomeOffer';
import { useAccountDrawers } from './AccountDrawers';

/**
 * MUT-418 (D6): opens the first-run trial step for a first sign-in that never passed through /setup's `firstRunPath`
 * (an operator-approved signup signs in on /sign-in; another device before the person answered). It waits for no
 * other drawer to be open, then replaces the URL with `?billing=true&step=welcome`, so Back never lands on it.
 * MUT-1226: with the moments arbiter on, it opens only when the arbiter chose `notice.trial` for this visit.
 */
export function TrialWelcomeOpener() {
  const me = useMe();
  const local = useIsLocalMode();
  const drawers = useAccountDrawers();
  const overlayOpen = Object.keys(pickShellOverlay(useSearch({ strict: false }) as Record<string, unknown>)).length > 0;
  const chosen = useMomentGate('notice.trial');
  const due = !local && !overlayOpen && chosen && trialWelcomeDue(me, new Date());
  useEffect(() => {
    if (due && takeTrialWelcomeOffer()) drawers.openBilling('welcome', true);
  }, [due, drawers]);
  return null;
}
