import type { PlanLimitRow } from './plan-limits.js';

/** MUT-950 (AC7): how long a process trusts the rows it read. A change shows on every instance within this. */
export const PLAN_LIMITS_CACHE_MS = 60_000;

export interface CachedRows {
  (options?: { fresh?: boolean }): Promise<PlanLimitRow[]>;
  /** Drop the cache: the next read goes to the database (a process's own change shows at once). */
  invalidate(): void;
}

/**
 * The rows, read at most once per PLAN_LIMITS_CACHE_MS and shared between concurrent callers. A failed read keeps serving
 * the last good rows; with none yet it serves no rows, so every limit is the code value (never a refusal because the
 * database blinked). `fresh` skips the cache and reports a failure (the operator's own view).
 */
export function cachedRows(read: () => Promise<PlanLimitRow[]>, options: { now?: () => number; onError?: (error: unknown) => void } = {}): CachedRows {
  const now = options.now ?? Date.now;
  let rows: PlanLimitRow[] | null = null;
  let readAt = -Infinity;
  let inFlight: Promise<PlanLimitRow[]> | null = null;

  const load = (): Promise<PlanLimitRow[]> => {
    inFlight ??= read()
      .then((fresh) => {
        rows = fresh;
        readAt = now();
        return fresh;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };

  const get = (async (opts?: { fresh?: boolean }) => {
    if (opts?.fresh) return load();
    if (rows !== null && now() - readAt < PLAN_LIMITS_CACHE_MS) return rows;
    try {
      return await load();
    } catch (error) {
      options.onError?.(error);
      return rows ?? [];
    }
  }) as CachedRows;
  get.invalidate = () => {
    // The stale rows stay for a failed read to fall back on; only their age is reset.
    readAt = -Infinity;
  };
  return get;
}
