import type { TwoFactorChallenge } from '../../api/client';
import { keptStep } from '../../session/keptStep';
import { challengeLive, isChallenge } from '../../twoFactor/twoFactor';

/**
 * The sign-in's code steps survive leaving the page to read the code (MUT-1627): the emailed-code step (the address and
 * when the code was sent, so returning asks for no second code) and the second step (its challenge, while live) are
 * kept in this tab for ten minutes after the page was last left. Never the digits typed.
 */

export type KeptSignIn = { kind: 'code'; email: string; sentAt: number } | { kind: 'twoFactor'; challenge: TwoFactorChallenge };

function isKeptSignIn(value: unknown): value is KeptSignIn {
  const kept = value as Partial<{ kind: string; email: unknown; sentAt: unknown; challenge: unknown }> | null;
  if (kept?.kind === 'code') return typeof kept.email === 'string' && kept.email !== '' && typeof kept.sentAt === 'number';
  if (kept?.kind === 'twoFactor') return isChallenge(kept.challenge);
  return false;
}

export const keptSignIn = keptStep('mtb3a.signIn.step', isKeptSignIn, (kept, now) => kept.kind !== 'twoFactor' || challengeLive(kept.challenge, now));
