import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../api/client';
import { setReporterUser } from '../../observability/errorReporting';
import { ME_KEY } from '../../session/me';

/** MUT-562 (moved here for MUT-665): what a public page opened by a link does while it is open. */

/**
 * `noindex` (the portal's own, hosted.html; added here only if missing) and `no-referrer` while the page is open, in
 * place of the portal's `same-origin`, so a receipt opened from it never names the page. Put back on leaving.
 */
export function usePrivatePageMeta() {
  useEffect(() => {
    const restore = [setMeta('robots', 'noindex, nofollow', false), setMeta('referrer', 'no-referrer', true)];
    return () => restore.forEach((undo) => undo());
  }, []);
}

/**
 * Review fix 4: a crash on a stranger's page is never tied to whoever is signed in on this browser. The reporter's
 * user is cleared while the page is open and put back (the signed-in person, if any) on leaving.
 */
export function useNoReporterUser() {
  const queryClient = useQueryClient();
  useEffect(() => {
    setReporterUser(null);
    return () => setReporterUser(queryClient.getQueryData<Me>(ME_KEY)?.user.id ?? null);
  }, [queryClient]);
}

/** Sets a `<meta name>`: an existing one is changed when `override`, kept otherwise; returns how to undo it. */
function setMeta(name: string, content: string, override: boolean): () => void {
  const existing = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (existing) {
    if (!override) return () => undefined;
    const before = existing.content;
    existing.content = content;
    return () => {
      existing.content = before;
    };
  }
  const meta = document.createElement('meta');
  meta.name = name;
  meta.content = content;
  document.head.appendChild(meta);
  return () => meta.remove();
}
