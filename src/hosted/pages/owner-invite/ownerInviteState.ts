import { ApiError, apiErrorReason, retryMinutes, type OwnerInviteCheck } from '../../api/client';

/**
 * MUT-1099 (ux.md F-3): the `/owner-invite` page's states, from the invite's check, whether someone is signed in on this
 * browser, and what an accept, a decline or a signup answered. Pure, so every combination is a unit test. The same page
 * serves a co-owner invitation and a handover request (check `kind: HANDOVER`, MUT-834); only the copy differs.
 */

export type OwnerInviteView =
  | { kind: 'checking' }
  | { kind: 'unreachable'; minutes?: number }
  /** Past its 14 days. */
  | { kind: 'ended' }
  /** Cancelled, declined or used. */
  | { kind: 'gone' }
  /** Signed out: Sign in to accept | Create an account (an invitation only; a handover's receiver has an account). */
  | { kind: 'invite' }
  | { kind: 'signup' }
  /** Signed in: Accept | Decline. */
  | { kind: 'accept' }
  /** 403 INVITE_EMAIL_MISMATCH: sign out and use another account. */
  | { kind: 'mismatch'; maskedEmail: string }
  /** 409 ALREADY_OWNER. */
  | { kind: 'already' }
  /** Decline pressed and answered. */
  | { kind: 'declined' }
  /** 409 ACCOUNT_EXISTS from the signup: sign in and accept instead. */
  | { kind: 'exists' }
  /** The account was made but signing in after failed: sign in to continue, never a second signup. */
  | { kind: 'signInToContinue'; profileId: string };

export type OwnerInviteOutcome = Exclude<OwnerInviteView, { kind: 'checking' | 'invite' | 'signup' | 'accept' | 'unreachable' }> | null;

export interface OwnerInviteInputs {
  check: { status: 'pending' } | { status: 'error'; error: unknown } | { status: 'success'; data: OwnerInviteCheck };
  /** null while the session check is still asking. */
  signedIn: boolean | null;
  signingUp: boolean;
  outcome: OwnerInviteOutcome;
}

export function ownerInviteView({ check, signedIn, signingUp, outcome }: OwnerInviteInputs): OwnerInviteView {
  if (outcome) return outcome;
  if (check.status === 'pending' || signedIn === null) return { kind: 'checking' };
  if (check.status === 'error') return checkFailure(check.error);
  if (check.data.state === 'expired') return { kind: 'ended' };
  if (signedIn) return { kind: 'accept' };
  // A handover request is for someone who already has an account: sign in only.
  return signingUp && check.data.kind === 'CO_OWNER' ? { kind: 'signup' } : { kind: 'invite' };
}

function unusable(error: ApiError): OwnerInviteView {
  return apiErrorReason(error) === 'INVITE_EXPIRED' ? { kind: 'ended' } : { kind: 'gone' };
}

function checkFailure(error: unknown): OwnerInviteView {
  if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return unusable(error);
  if (error instanceof ApiError && error.status === 429) return { kind: 'unreachable', minutes: retryMinutes(error) };
  return { kind: 'unreachable' };
}

/** A refused accept: a page state, or a line in the accept card (`inline`), or null for an outage (a banner). */
export type AcceptRefusal = { kind: 'outcome'; outcome: Exclude<OwnerInviteOutcome, null> } | { kind: 'inline'; key: string; vars?: Record<string, string> } | null;

export function acceptRefusal(error: unknown): AcceptRefusal {
  if (!(error instanceof ApiError) || error.code === 'NETWORK') return null;
  if (error.status === 404) return { kind: 'outcome', outcome: unusable(error) as Exclude<OwnerInviteOutcome, null> };
  if (error.code === 'INVITE_EMAIL_MISMATCH') {
    const masked = (error.details as { maskedEmail?: unknown } | null)?.maskedEmail;
    return { kind: 'outcome', outcome: { kind: 'mismatch', maskedEmail: typeof masked === 'string' ? masked : '' } };
  }
  if (apiErrorReason(error) === 'ALREADY_OWNER') return { kind: 'outcome', outcome: { kind: 'already' } };
  // MUT-834: a handover's caps; the request stays open while the receiver makes room.
  if ((error.code as string) === 'PLAN_LIMIT') {
    const cap = (error.details as { cap?: unknown } | null)?.cap;
    return { kind: 'inline', key: 'hosted.ownerInvite.planLimit', vars: { n: String(typeof cap === 'number' ? cap : 0) } };
  }
  if (apiErrorReason(error) === 'PROFILE_LIMIT') return { kind: 'inline', key: 'hosted.ownerInvite.profileLimit' };
  if (apiErrorReason(error) === 'OWNER_LIMIT') return { kind: 'outcome', outcome: { kind: 'gone' } };
  return null;
}

/** A refused signup, as the form handles it. */
export type OwnerSignupFailure =
  | { kind: 'outcome'; outcome: Exclude<OwnerInviteOutcome, null> }
  | { kind: 'termsStale'; current: string | null }
  | { kind: 'checkFailed' }
  | { kind: 'password' }
  | { kind: 'rateLimited'; minutes: number }
  | { kind: 'unreachable' };

export function ownerSignupFailure(error: unknown): OwnerSignupFailure {
  if (!(error instanceof ApiError)) return { kind: 'unreachable' };
  if (error.status === 404) return { kind: 'outcome', outcome: unusable(error) as Exclude<OwnerInviteOutcome, null> };
  if (error.code === 'TERMS_VERSION_STALE') {
    const current = (error.details as { current?: unknown } | null)?.current;
    return { kind: 'termsStale', current: typeof current === 'string' ? current : null };
  }
  if (error.status === 409) return { kind: 'outcome', outcome: apiErrorReason(error) === 'OWNER_LIMIT' ? { kind: 'gone' } : { kind: 'exists' } };
  if (error.code === 'CHECK_FAILED') return { kind: 'checkFailed' };
  if (error.status === 422) return { kind: 'password' };
  if (error.status === 429) return { kind: 'rateLimited', minutes: retryMinutes(error) };
  return { kind: 'unreachable' };
}

// ---- The token: kept for this tab so it survives the sign-in round trip (`/sign-in?next=/owner-invite`) ----

const TAB_KEY = 'mtb3a-owner-invite';

export function rememberOwnerInviteForTab(token: string): void {
  try {
    sessionStorage.setItem(TAB_KEY, token);
  } catch {
    // The page keeps it in state regardless
  }
}

export function ownerInviteForTab(): string | null {
  try {
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}

export function forgetOwnerInviteForTab(): void {
  try {
    sessionStorage.removeItem(TAB_KEY);
  } catch {
    // Nothing stored
  }
}
