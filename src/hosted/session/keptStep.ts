import { useEffect, useRef } from 'react';

/**
 * A step that asks for a code survives the page being left (MUT-1627, MUT-710). A phone browser, or a desktop one
 * saving memory, may reload a tab while the person is in their mail or authenticator app, and the step would then start
 * again. So the step in progress (never the digits typed) is kept in this tab's sessionStorage, for ten minutes after
 * the page was last left. A browser-storage convenience: without it the step starts again.
 */
export const CODE_STEP_WINDOW_MS = 10 * 60_000;

export interface KeptStep<T> {
  /** Keeps `value` from `now` (on the step's start, and again each time the page is left). */
  keep(value: T, now?: number): void;
  drop(): void;
  /** The value kept less than ten minutes ago and still live; anything else is dropped. */
  kept(now?: number): T | null;
}

interface Stored {
  at: number;
  value: unknown;
}

/**
 * One kept step under `key`. `isValue` checks what storage holds (it may be from an older build or tampered with);
 * `stillLive` drops a value whose own server window has closed.
 */
export function keptStep<T>(key: string, isValue: (value: unknown) => value is T, stillLive: (value: T, now: number) => boolean = () => true): KeptStep<T> {
  function write(stored: Stored | null): void {
    try {
      if (stored) sessionStorage.setItem(key, JSON.stringify(stored));
      else sessionStorage.removeItem(key);
    } catch {
      // Storage blocked or full: the step starts again.
    }
  }

  function read(): Stored | null {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Partial<Stored> | null;
      if (!parsed || typeof parsed.at !== 'number') return null;
      return parsed as Stored;
    } catch {
      return null;
    }
  }

  return {
    keep: (value, now = Date.now()) => write({ at: now, value }),
    drop: () => write(null),
    kept(now = Date.now()) {
      const stored = read();
      if (!stored) return null;
      const live = now - stored.at < CODE_STEP_WINDOW_MS && isValue(stored.value) && stillLive(stored.value, now);
      if (!live) {
        write(null);
        return null;
      }
      return stored.value as T;
    },
  };
}

/** While `value` is set, keeps it again each time the page is hidden or unloaded, so the window counts from leaving. */
export function useKeepWhileAway<T>(store: KeptStep<T>, value: T | null): void {
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  const active = value !== null;
  useEffect(() => {
    if (!active) return;
    const keepWhileAway = () => {
      if (document.visibilityState === 'hidden' && latest.current !== null) store.keep(latest.current);
    };
    document.addEventListener('visibilitychange', keepWhileAway);
    window.addEventListener('pagehide', keepWhileAway);
    return () => {
      document.removeEventListener('visibilitychange', keepWhileAway);
      window.removeEventListener('pagehide', keepWhileAway);
    };
  }, [store, active]);
}
