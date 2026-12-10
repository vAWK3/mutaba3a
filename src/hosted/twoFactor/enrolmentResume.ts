import type { Schemas } from '../api/client';
import { CODE_STEP_WINDOW_MS, keptStep } from '../session/keptStep';

/**
 * Two-step sign-in setup survives leaving the portal for the authenticator app (MUT-710): the step in progress is kept
 * in this tab for ten minutes after the page was last left (MUT-1627, as every code step), for the same person, while
 * the server's own enrolment is live (`expiresAt`).
 */

const KEY = 'mtb3a.twoFactor.enrolment';
export const ENROLMENT_RESUME_WINDOW_MS = CODE_STEP_WINDOW_MS;

type Enrolment = Schemas['TwoFactorEnrolment'];
interface Kept {
  userId: string;
  enrolment: Enrolment;
}

function isKept(value: unknown): value is Kept {
  const kept = value as Partial<Kept> | null;
  return typeof kept?.userId === 'string' && typeof kept.enrolment?.enrolmentToken === 'string' && typeof kept.enrolment.expiresAt === 'string';
}

const store = keptStep(KEY, isKept, (kept, now) => Date.parse(kept.enrolment.expiresAt) > now);

/** Keeps the step for `userId`, from `now` (called on each step's start and again when the page is left). */
export function keepEnrolment(userId: string, enrolment: Enrolment, now = Date.now()): void {
  store.keep({ userId, enrolment }, now);
}

export function dropEnrolment(): void {
  store.drop();
}

/** The step kept for this person, if it was left less than ten minutes ago and the server's enrolment is still live. */
export function keptEnrolment(userId: string, now = Date.now()): Enrolment | null {
  const kept = store.kept(now);
  if (!kept) return null;
  if (kept.userId !== userId) {
    store.drop();
    return null;
  }
  return kept.enrolment;
}
