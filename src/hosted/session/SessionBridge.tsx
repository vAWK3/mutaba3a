import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useLanguage } from '../../lib/i18n/core';
import { setUnauthorisedHandler } from '../api/client';
import { onSignedOutElsewhere } from './channel';
import { endSession } from './endSession';
import { ME_KEY } from './me';
import { landingUrl } from './landingUrl';

/**
 * The one place the session ends (mut-43-auth-states.md E1, E3). The query
 * cache is cleared synchronously *before* navigating, so no figure can render
 * on the sign-in route. A 401 while nobody was signed in (first load, or the
 * sign-in page's own check) is left to the route that asked.
 */

// MUT-368: /signup and /recover too: someone there is mid-way through asking for a link, typed email and all.
// MUT-562: an accountant invite and a share link too: a stranger is mid-way through accepting or reading.
// MUT-596: Sign in with Malafat too: the return page holds a single-use code or ticket mid-way through linking.
// MUT-535: the monthly summary's turn-it-off page too: its token is in memory only, once the URL drops it.
// MUT-665: a live statement link's page too: a stranger is reading it. MUT-2224: so is a business paper's /bp.
// MUT-1019: a partner's /join/<code> too: it is the sign-up, with the code held in memory.
// MUT-2052: a campaign mail's /go/<token> too: it is on its way to the page the link names.
// MUT-1045: the phone's /device-check too: it is mid-way through the check for the app's Create an account.
const SIGNED_OUT_PAGES = new Set(['/sign-in', '/setup', '/malafat', '/malafat/return', '/identity/return', '/signup', '/recover', '/accountant-invite', '/waiting-invite', '/owner-invite', '/share', '/mail-off', '/verify-sender', '/s', '/q', '/device-check', '/u', '/101', '/bp']);

export function SessionBridge() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { language } = useLanguage();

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
        endSession(queryClient, router, { reason: 'signed_out' }, landingUrl(language));
      }),
    [queryClient, router, language],
  );

  return null;
}
