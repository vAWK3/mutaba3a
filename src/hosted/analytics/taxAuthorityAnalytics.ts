import { useEffect } from 'react';
import { trackPortal, usePortalUsage } from './portalAnalytics';

/**
 * MUT-2415 (contract 2.238.0, epic MUT-2343): the Tax Authority connection from the portal. Never a name, a number or an id
 * in an event; the profile id below stays in this tab.
 */

/** Set as the browser leaves for the Tax Authority, taken when it comes back: a reload or a re-render doesn't count twice. */
const ATTEMPT_KEY = 'mutaba3a-portal-tax-connect';
const OUTCOMES = ['connected', 'refused', 'failed', 'plan'];

export function trackTaxConnectStarted(profileId: string): void {
  try {
    sessionStorage.setItem(ATTEMPT_KEY, profileId);
  } catch {
    // Storage refused: the return goes uncounted
  }
  void trackPortal('tax_authority_connect_started', { place: 'setup' });
}

export function trackTaxDisconnected(): void {
  void trackPortal('tax_authority_disconnected', {});
}

/** `returned` is the callback's `?taxAuthority=`. Waits for the usage choice, which a fresh page load reads late. */
export function useTaxConnectFinished(profileId: string, returned: string | null): void {
  const sharing = usePortalUsage((state) => state.choice === 'on' && state.owner !== null);
  useEffect(() => {
    if (!sharing || !returned || !OUTCOMES.includes(returned)) return;
    try {
      if (sessionStorage.getItem(ATTEMPT_KEY) !== profileId) return;
      sessionStorage.removeItem(ATTEMPT_KEY);
    } catch {
      return;
    }
    void trackPortal('tax_authority_connect_finished', { outcome: returned });
  }, [sharing, profileId, returned]);
}
