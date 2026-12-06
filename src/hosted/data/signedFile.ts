import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../api/client';

/**
 * A signed original (MUT-260 D5), wherever it comes from: a receipt, an inbox invoice (MUT-509). Fetched only while
 * `enabled`, used until a minute before it expires, never retried on a 404 or a 422 (removed, or not scanned yet).
 */

/** A signed URL is used until a minute before it expires. */
export const URL_MARGIN_MS = 60_000;
const SIGNED_GC_MS = 30_000;

export function useSignedFile(key: readonly unknown[], fetchUrl: () => Promise<{ url: string; expiresAt: string }>, enabled = true) {
  return useQuery({
    queryKey: key,
    queryFn: fetchUrl,
    enabled,
    staleTime: (query) => {
      const expiresAt = query.state.data?.expiresAt;
      return expiresAt ? Math.max(0, new Date(expiresAt).getTime() - Date.now() - URL_MARGIN_MS) : 0;
    },
    gcTime: SIGNED_GC_MS,
    retry: (failures, error) => !(error instanceof ApiError && (error.status === 404 || error.status === 422)) && failures < 1,
  });
}
