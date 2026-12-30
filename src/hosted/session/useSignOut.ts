import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { useLanguage, useT } from '../../lib/i18n/core';
import { announceSignedOut } from './channel';
import { endSession } from './endSession';
import { landingUrl } from './landingUrl';

/**
 * Sign out (mut-43-auth-states.md E2, S13). The cookie is httpOnly, so only the
 * server can end the session: if `DELETE` fails, the person is told and stays
 * signed in rather than being shown a sign-out that didn't happen. Once it did,
 * the tab leaves for the website in the person's language (MUT-2548).
 */
export function useSignOut(options: { onFailed?: () => void; next?: string; to?: '/recover' } = {}): { signOut: () => Promise<void>; signingOut: boolean } {
  // MUT-562: `next` signs the next person in back to a page (the accountant invite's "use another account")
  // `to` leaves for another signed-out page (the Barmajiyat door's "Forgot your password?")
  const { onFailed, next, to } = options;
  const queryClient = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const { language } = useLanguage();
  const [signingOut, setSigningOut] = useState(false);

  const signOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await api.signOut();
    } catch {
      setSigningOut(false);
      // MUT-346: a caller above the inert app (the Updated-terms dialog) says it where it can be seen
      if (onFailed) onFailed();
      else toast(t('hosted.auth.signOutFailed'));
      return;
    }
    announceSignedOut();
    endSession(queryClient, router, { reason: 'signed_out' }, next || to ? null : landingUrl(language));
    if (to) void router.navigate({ to, replace: true });
    else if (next) void router.navigate({ to: '/sign-in', search: { next }, replace: true });
  }, [queryClient, router, toast, t, language, onFailed, next, to]);

  return { signOut, signingOut };
}
