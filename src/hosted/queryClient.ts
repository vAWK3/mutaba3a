import { MutationCache, QueryCache, QueryClient, type DefaultOptions } from '@tanstack/react-query';
import { ApiError, apiErrorReason } from './api/client';
import { WAITING_KEY } from './data/waitingQueries';
import { useLostAccess } from './session/lostAccess';
import { ME_KEY } from './session/me';

/**
 * The portal's query client. The cache lives in memory only: no persister, no
 * service worker (hosted-portal.md §7.5), so closing the tab leaves no figure.
 */

const STALE_MS = 30_000;
const TRANSIENT_RETRIES = 1;

/** Retry once when the server was unreachable or failed; never on an answer (4xx). */
function retryTransient(failureCount: number, error: unknown): boolean {
  const transient = error instanceof ApiError && (error.status === 0 || error.status >= 500);
  return transient && failureCount < TRANSIENT_RETRIES;
}

/**
 * MUT-361 (ADR-181): a refusal from the lapse gate means the profile's plan changed under the page (the trial ran out,
 * a payment lapsed). `/v1/me` is read again, so its banner, its disabled actions or the locked screen take over.
 */
export function isLapseRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'SUBSCRIPTION_LAPSED';
}

/** MUT-333: the account is closing (another tab or the phone closed it): `/v1/me` shows the closing page instead. */
export function isClosingRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'ACCOUNT_CLOSING';
}

/** The Barmajiyat rule was switched on under the page: `/v1/me` puts the door in its place. */
export function isBarmajiyatRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'BARMAJIYAT_LINK_REQUIRED';
}

/** MUT-305: the member's firm role changed under the page (an operator or owner changed it): `/v1/me` follows. */
export function isRoleRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'ROLE_NOT_PERMITTED';
}

/**
 * BAR-69: the person is no longer on the profile this page asked for (removed from its team, a co-owner taken off).
 * `/v1/me` is read again, so the removed-from-team screen takes over; the refusal is remembered for its analytics.
 */
export function isProfileGoneRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'NOT_FOUND' && apiErrorReason(error) === 'PROFILE_NOT_FOUND';
}

/** `defaultOptions` replaces the portal's own (tests: no retries, no stale time); the lapse handling stays. */
export function createPortalQueryClient(defaultOptions?: DefaultOptions): QueryClient {
  const rereadMe = (error: unknown) => {
    // cancelRefetch false: a page of refused reads re-reads /v1/me once, not once per query (review).
    const gone = isProfileGoneRefusal(error);
    if (gone) useLostAccess.getState().refused();
    if (gone || isLapseRefusal(error) || isClosingRefusal(error) || isBarmajiyatRefusal(error) || isRoleRefusal(error)) void client.invalidateQueries({ queryKey: ME_KEY }, { cancelRefetch: false });
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: rereadMe }),
    // MUT-2542: a write that went through may have finished something that waited, whichever page it was on
    mutationCache: new MutationCache({ onError: rereadMe, onSuccess: () => void client.invalidateQueries({ predicate: (query) => query.queryKey.includes(WAITING_KEY) }) }),
    defaultOptions: defaultOptions ?? {
      queries: { staleTime: STALE_MS, retry: retryTransient },
      mutations: { retry: false },
    },
  });
  return client;
}
