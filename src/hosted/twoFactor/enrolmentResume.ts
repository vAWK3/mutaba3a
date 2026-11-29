import type { Schemas } from '../api/client';

/**
 * Two-step sign-in setup survives leaving the portal for the authenticator app (MUT-710). On a phone the browser can
 * reload the page while the person is in the app that shows the code, and the drawer would then open on its first
 * step. So the step in progress is kept in this tab's sessionStorage, for three minutes after the page was last left.
 * A browser-storage convenience: without it the setup starts again from the choice. The server's own enrolment ends
 * at its `expiresAt`, and a kept step past that is not restored.
 */

const KEY = 'mtb3a.twoFactor.enrolment';
export const ENROLMENT_RESUME_WINDOW_MS = 3 * 60_000;

type Enrolment = Schemas['TwoFactorEnrolment'];
interface Kept {
  userId: string;
  at: number;
  enrolment: Enrolment;
}

function read(): Kept | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    if (!parsed || typeof parsed.userId !== 'string' || typeof parsed.at !== 'number') return null;
    if (typeof parsed.enrolment?.enrolmentToken !== 'string') return null;
    return parsed as Kept;
  } catch {
    return null;
  }
}

function write(kept: Kept | null): void {
  try {
    if (kept) sessionStorage.setItem(KEY, JSON.stringify(kept));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked or full: the setup starts again from the choice.
  }
}

/** Keeps the step for `userId`, from `now` (called on each step's start and again when the page is left). */
export function keepEnrolment(userId: string, enrolment: Enrolment, now = Date.now()): void {
  write({ userId, at: now, enrolment });
}

export function dropEnrolment(): void {
  write(null);
}

/** The step kept for this person, if it was left less than three minutes ago and the server's enrolment is still live. */
export function keptEnrolment(userId: string, now = Date.now()): Enrolment | null {
  const kept = read();
  if (!kept) return null;
  if (kept.userId !== userId || now - kept.at >= ENROLMENT_RESUME_WINDOW_MS) {
    dropEnrolment();
    return null;
  }
  return Date.parse(kept.enrolment.expiresAt) > now ? kept.enrolment : null;
}
