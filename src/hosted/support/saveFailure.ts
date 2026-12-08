import { useCallback, useState } from 'react';
import { ApiError } from '../api/client';
import { useSupportEnabled } from './useSupport';

/**
 * MUT-1384 (AC10c): a record's save that failed for no reason the person can fix (offline, a server error, an unknown
 * answer) is shown in place with Ask for help (`SaveFailedBanner`), instead of its toast, where the desk is on. A field
 * error, a conflict, a lapse or a role refusal keeps the record's own wording. With the desk off nothing changes.
 */
export function isUnexplainedSaveFailure(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.code === 'NETWORK' || error.code === 'UNKNOWN' || error.status >= 500;
}

export interface SaveFailure {
  requestId: string | null;
}

/** `capture(error)` answers true when the banner took the failure (the caller then skips its toast). */
export function useSaveFailure() {
  const enabled = useSupportEnabled();
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const capture = useCallback(
    (error: unknown): boolean => {
      if (!enabled || !isUnexplainedSaveFailure(error)) return false;
      setFailure({ requestId: error instanceof ApiError ? error.requestId : null });
      return true;
    },
    [enabled],
  );
  const clear = useCallback(() => setFailure(null), []);
  return { failure, capture, clear };
}
