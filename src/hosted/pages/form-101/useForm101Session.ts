import { useCallback, useRef } from 'react';
import { ApiError } from '../../api/client';
import { problemOf, type Answer } from './form101Api';

/**
 * MUT-1904: the employee's session lives in memory only (never browser storage, ADR-396). Every answer renews it; a
 * call the server refuses as a session problem ends it and sends the person back to sign in (the draft is on the server).
 */
export function useForm101Session(onEnded: () => void) {
  const current = useRef<string | null>(null);
  const set = useCallback((session: string | null) => {
    current.current = session;
  }, []);
  const run = useCallback(
    async <T,>(call: (session: string) => Promise<Answer<T>>): Promise<T> => {
      const session = current.current;
      if (!session) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in again', { reason: 'F101_SESSION' });
      try {
        const answer = await call(session);
        if (answer.session) current.current = answer.session;
        return answer.data;
      } catch (failure) {
        if (problemOf(failure).problem === 'session') {
          current.current = null;
          onEnded();
        }
        throw failure;
      }
    },
    [onEnded],
  );
  return { set, run };
}
