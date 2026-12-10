import type { TwoFactorChallenge } from '../api/client';
import { keptStep } from '../session/keptStep';
import { challengeLive, isChallenge } from './twoFactor';

/**
 * A change to two-step sign-in (new codes, switching method, turning it off) asks for the current second step
 * (MUT-710 D8). Leaving the portal to read that code no longer loses the step (MUT-1627): the change and its
 * challenge are kept in this tab for ten minutes after the page was last left, for the same person, while the
 * challenge is live. The emailed method then doesn't mail a second code on return.
 */

export type ConfirmAction = 'renew' | 'switch' | 'off';
export interface KeptConfirm {
  userId: string;
  action: ConfirmAction;
  challenge: TwoFactorChallenge;
}

const ACTIONS: readonly string[] = ['renew', 'switch', 'off'];

function isKeptConfirm(value: unknown): value is KeptConfirm {
  const kept = value as Partial<KeptConfirm> | null;
  return typeof kept?.userId === 'string' && typeof kept.action === 'string' && ACTIONS.includes(kept.action) && isChallenge(kept.challenge);
}

export const keptConfirm = keptStep('mtb3a.twoFactor.confirm', isKeptConfirm, (kept, now) => challengeLive(kept.challenge, now));

/** The change kept for this person, if any. */
export function keptConfirmFor(userId: string, now = Date.now()): KeptConfirm | null {
  const kept = keptConfirm.kept(now);
  if (!kept) return null;
  if (kept.userId !== userId) {
    keptConfirm.drop();
    return null;
  }
  return kept;
}
