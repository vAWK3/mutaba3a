import { useLocation, useSearch } from '@tanstack/react-router';
import { usePortalUsage } from '../analytics/portalAnalytics';
import { pickShellOverlay } from '../data/filters';
import { useIsLocalMode } from '../session/mode';
import { destinationOf } from '../shell/destinations';

/**
 * MUT-1115 (ux.md §2): whether the usage ask shows now. Only when the server's copy says to ask (`ask`), on Home
 * (a share link, an invite or a deep-linked page never carries it: it waits until the person is next on Home), with no
 * drawer or dialog open over the page (the trial reminder goes first), and never in local mode.
 */
export function useUsageAsk(): boolean {
  const local = useIsLocalMode();
  const ask = usePortalUsage((state) => state.ask && state.owner !== null && state.choice !== 'unavailable');
  const pathname = useLocation({ select: (location) => location.pathname });
  const overlayOpen = Object.keys(pickShellOverlay(useSearch({ strict: false }) as Record<string, unknown>)).length > 0;
  return !local && ask && destinationOf(pathname) === 'home' && !overlayOpen;
}
