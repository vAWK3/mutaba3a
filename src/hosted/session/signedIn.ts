import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { onSignedOutElsewhere } from './channel';
import { ME_KEY } from './me';

/**
 * Whether someone is signed in, for code outside React (the crash-reporting gate, ADR-097 §10): `unknown` until
 * `/v1/me` first answers. The session cookie is httpOnly, so that answer is all the page can know. Every sign-in writes
 * `/v1/me` into the query cache; a sign-out says so itself (endSession.ts). An expired session stays `in`: it is the
 * same person in the same tab, on the sign-in page they were sent to (Basel, 2026-10-23, ADR-091 am.11).
 */
export type SignedIn = 'unknown' | 'in' | 'out';

let current: SignedIn = 'unknown';
const listeners = new Set<() => void>();

export function signedIn(): SignedIn {
  return current;
}

export function setSignedIn(next: SignedIn): void {
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
}

export function subscribeSignedIn(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called once by `main.tsx`; returns the unsubscribe function. */
export function watchSignedIn(queryClient: QueryClient): () => void {
  const stopCache = queryClient.getQueryCache().subscribe(({ type, query }) => {
    if (type === 'removed') return;
    if (query.queryKey.length !== ME_KEY.length || query.queryKey[0] !== ME_KEY[0]) return;
    const { data, error } = query.state;
    if (data !== undefined) setSignedIn('in');
    else if (current === 'unknown' && error instanceof ApiError && error.status === 401) setSignedIn('out');
  });
  // Said here too: a crash screen may have replaced the router whose bridge listens for another tab's sign-out.
  const stopChannel = onSignedOutElsewhere(() => setSignedIn('out'));
  return () => {
    stopCache();
    stopChannel();
  };
}
