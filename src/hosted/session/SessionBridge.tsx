import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { localBackend, setUnauthorisedHandler } from '../api/client';
import { onSignedOutElsewhere } from './channel';
import { endSession } from './endSession';
import { ME_KEY } from './me';
import { onModeChangedElsewhere, useIsLocalMode } from './mode';

/**
 * The one place the session ends (mut-43-auth-states.md E1, E3). The query
 * cache is cleared synchronously *before* navigating, so no figure can render
 * on the sign-in route. A 401 while nobody was signed in (first load, or the
 * sign-in page's own check) is left to the route that asked.
 *
 * Signed out (MUT-286), another tab's save refreshes this tab's figures: the
 * local backend already reloads its records before the next request, so
 * invalidating the cache is all it takes (brief §2.5, "two tabs").
 */

// MUT-368: /signup and /recover too: someone there is mid-way through asking for a link, typed email and all.
// MUT-291: the carry-over pages too. The old tab lands on the new address right after `done`, and that tab's mode hint
// would pull the receiver to Overview, losing its done screen or, worse, a summary not saved yet.
// MUT-562: an accountant invite and a share link too: a stranger is mid-way through accepting or reading.
// MUT-596: Sign in with Malafat too: the return page holds a single-use code or ticket mid-way through linking.
// MUT-535: the monthly summary's turn-it-off page too: its token is in memory only, once the URL drops it.
// MUT-665: a live statement link's page too: a stranger is reading it. MUT-2224: so is a business paper's /bp.
// MUT-1019: a partner's /join/<code> too: it is the sign-up, with the code held in memory.
// MUT-2052: a campaign mail's /go/<token> too: it is on its way to the page the link names.
// MUT-1045: the phone's /device-check too: it is mid-way through the check for the app's Create an account.
const SIGNED_OUT_PAGES = new Set(['/sign-in', '/setup', '/malafat', '/malafat/return', '/identity/return', '/signup', '/recover', '/carry-over', '/carry-over/receive', '/accountant-invite', '/owner-invite', '/share', '/mail-off', '/verify-sender', '/s', '/q', '/device-check', '/u', '/101', '/bp']);

export function SessionBridge() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const local = useIsLocalMode();

  // MUT-286 review: another tab signed in, or continued on this device. This tab's next request already goes the
  // new way, so nothing cached from the old one may stay on screen: drop it all and reopen from `/`, where AuthGate
  // asks the right backend. Sign-in and setup are left alone: whoever is there is mid-way through choosing.
  useEffect(
    () =>
      onModeChangedElsewhere(() => {
        const { pathname } = router.state.location;
        if (SIGNED_OUT_PAGES.has(pathname) || pathname.startsWith('/join/') || pathname.startsWith('/go/')) return;
        queryClient.clear();
        void router.navigate({ to: '/', replace: true });
      }),
    [queryClient, router],
  );

  useEffect(() => {
    if (!local) return;
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    localBackend()
      .then((backend) => {
        if (!cancelled) unsubscribe = backend.onRemoteWrite(() => void queryClient.invalidateQueries());
      })
      // A backend that can't boot shows its own error on the first request; there is nothing to listen to.
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [local, queryClient]);

  useEffect(
    () =>
      setUnauthorisedHandler(() => {
        if (queryClient.getQueryData(ME_KEY) === undefined) return;
        endSession(queryClient, router, { reason: 'expired', next: router.state.location.href });
      }),
    [queryClient, router],
  );

  useEffect(
    () =>
      onSignedOutElsewhere(() => {
        // On sign-in there is nothing to clear: whatever brought this tab here already ended its session.
        // On /setup there is no session to end, and leaving would lose the link's token (MUT-236).
        if (SIGNED_OUT_PAGES.has(router.state.location.pathname) || router.state.location.pathname.startsWith('/go/')) return;
        endSession(queryClient, router, { reason: 'signed_out' });
      }),
    [queryClient, router],
  );

  return null;
}
