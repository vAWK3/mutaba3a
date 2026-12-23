import { useEffect, useRef } from 'react';
import { useParams, useRouter } from '@tanstack/react-router';
import { api } from '../../api/client';
import { CheckingSession } from '../auth/BootScreens';

/**
 * `/go/<token>` (MUT-2052, epic MUT-2048, ADR-745): a campaign mail's link. The server says which page of the portal it
 * names and, for a valid one, records the open; then this address gives way to that page, which asks for a sign-in if it
 * needs one. Never an error: a server that can't be reached leads to `/`. With the app on the phone, the app opens instead.
 */
export function MailLinkPage() {
  const { token } = useParams({ strict: false }) as { token: string };
  const router = useRouter();
  const asked = useRef(false);

  // Once per page load: a second run (StrictMode) would only ask again.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void api
      .openMailLink(token)
      .then(({ path }) => path)
      .catch(() => '/')
      .then((path) => router.history.replace(path));
  }, [token, router]);

  return <CheckingSession />;
}
