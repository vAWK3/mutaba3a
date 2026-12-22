import { api } from '../../api/client';
import { ME_TIMEOUT_MS } from '../../session/me';

/**
 * MUT-2378 (MUT-2381): the calls of the sign-up's marketing ask. Nothing here holds the page: the consent and ask events
 * are the server's.
 */

const send = (step: 'shown' | 'accept' | 'decline') => api.marketingEmailAskStep(step, AbortSignal.timeout(ME_TIMEOUT_MS));

export function markMarketingAskShown(): void {
  void send('shown').catch(() => undefined);
}

/** The person's answer, tried twice. `false`: it wasn't saved. */
export async function answerMarketingAsk(step: 'accept' | 'decline'): Promise<boolean> {
  try {
    await send(step).catch(() => send(step));
    return true;
  } catch {
    return false;
  }
}
