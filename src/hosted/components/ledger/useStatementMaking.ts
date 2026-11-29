import { useCallback, useEffect, useRef, useState } from 'react';
import { LOADER_DELAY_MS, LOADER_SLOW_MS } from '../../../components/brand/BrandLoader';

/**
 * MUT-665 (`docs/design/motion/2026-11-29/statement-making`, portal bar): the wait while the server makes the PDF.
 * Nothing for `LOADER_DELAY_MS` (the button is busy); then the status line and the thin bar; at `LOADER_SLOW_MS` after
 * the tap the "still making it" line. On ready the bar fills to full width (120 ms, `MMotion.press`) and holds a frame
 * before the tab opens. A file ready before the delay animates nothing at all.
 */

export type StatementMakingPhase = 'making' | 'slow' | 'ready';

/** The bar's fill on ready (120 ms) plus one frame held. */
export const STATEMENT_READY_HOLD_MS = 140;

export interface StatementMaking {
  phase: StatementMakingPhase | null;
  /** The tap: arms the delay and the slow line. */
  start: () => void;
  /** The file is ready: resolves when the page may hand over (at once when the wait never showed). */
  finish: () => Promise<void>;
  /** A failure or a cancel: the wait goes, quietly. */
  stop: () => void;
}

export function useStatementMaking(): StatementMaking {
  const [phase, setPhase] = useState<StatementMakingPhase | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const shown = useRef(false);

  const clear = useCallback(() => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  }, []);

  useEffect(() => clear, [clear]);

  const start = useCallback(() => {
    clear();
    shown.current = false;
    setPhase(null);
    timers.current = [
      setTimeout(() => {
        shown.current = true;
        setPhase('making');
      }, LOADER_DELAY_MS),
      setTimeout(() => setPhase('slow'), LOADER_SLOW_MS),
    ];
  }, [clear]);

  const stop = useCallback(() => {
    clear();
    shown.current = false;
    setPhase(null);
  }, [clear]);

  const finish = useCallback(() => {
    clear();
    if (!shown.current) {
      setPhase(null);
      return Promise.resolve();
    }
    setPhase('ready');
    return new Promise<void>((resolve) => {
      timers.current = [setTimeout(resolve, STATEMENT_READY_HOLD_MS)];
    });
  }, [clear]);

  return { phase, start, finish, stop };
}
