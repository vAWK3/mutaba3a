import { useOperatorRun } from '../operator/OperatorStepUp';
import { useReviewerRoster } from './useOperatorReviews';

/**
 * Every operator write steps up with the passkey (operatorGate, ADR-661 §6). The window is the roster's `stepUpUntil`
 * (the page reads it); `write` resolves with the value, or null when the step-up stopped it (its banner says why).
 * Any other refusal stays on the mutation (`isError`), shown by the pane.
 */
export function useReviewWrite() {
  const roster = useReviewerRoster();
  const run = useOperatorRun(roster.data?.stepUpUntil ?? null);
  const write = async <T,>(action: () => Promise<T>): Promise<T | null> => {
    try {
      return await run.run(action);
    } catch {
      return null;
    }
  };
  return { run, write } as const;
}
