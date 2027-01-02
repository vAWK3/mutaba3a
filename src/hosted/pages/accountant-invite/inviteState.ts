import { ApiError, apiErrorReason, retryMinutes, type AccountantInviteCheck } from '../../api/client';
import { getLocale } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';

/**
 * MUT-562: the accept-invite page's states (layout B), from three answers: the invite's check, whether someone is
 * signed in on this browser, and what an accept or a signup answered. Pure, so every combination is a unit test.
 */

export type InviteView =
  | { kind: 'checking' }
  | { kind: 'unreachable'; minutes?: number }
  /** Used, withdrawn, ended or past its 14 days: ask for a new one. */
  | { kind: 'gone' }
  /** Signed out: Sign in to accept | Create an account. */
  | { kind: 'invite' }
  | { kind: 'signup' }
  /** Signed in: Accept | Not now. */
  | { kind: 'accept' }
  /** 403 INVITE_EMAIL_MISMATCH: the invite's masked address, and the same-domain hint (SL7). */
  | { kind: 'mismatch'; maskedEmail: string }
  /** 409 ALREADY_HAS_ACCESS. */
  | { kind: 'already' }
  /** 409 ACCOUNT_EXISTS from the signup: sign in and accept instead. */
  | { kind: 'exists' }
  /** The account was made, but signing in after failed (a network blip): sign in to continue, never a second signup. */
  | { kind: 'signInToContinue'; profileId: string }
  /** MUT-565 (402 ACCOUNTANT_PLAN_REQUIRED, SL6): the free client books are used; the invite stays open. */
  | { kind: 'needsPlan'; freeLimit: number | null; inviteExpiresAt: string | null }
  /** MUT-565 (409 CLIENT_BOOKS_CEILING): the plan's ceiling; contact us. */
  | { kind: 'ceiling' };

export type InviteOutcome = Exclude<InviteView, { kind: 'checking' | 'invite' | 'signup' | 'accept' | 'unreachable' }> | null;

export interface InviteInputs {
  check: { status: 'pending' } | { status: 'error'; error: unknown } | { status: 'success'; data: AccountantInviteCheck };
  /** null while the session check is still asking. */
  signedIn: boolean | null;
  /** The person pressed Create an account. */
  signingUp: boolean;
  outcome: InviteOutcome;
}

export function inviteView({ check, signedIn, signingUp, outcome }: InviteInputs): InviteView {
  if (outcome) return outcome;
  if (check.status === 'pending' || signedIn === null) return { kind: 'checking' };
  if (check.status === 'error') return checkFailure(check.error);
  if (check.data.expired) return { kind: 'gone' };
  if (signedIn) return { kind: 'accept' };
  return signingUp ? { kind: 'signup' } : { kind: 'invite' };
}

function checkFailure(error: unknown): InviteView {
  if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return { kind: 'gone' };
  if (error instanceof ApiError && error.status === 429) return { kind: 'unreachable', minutes: retryMinutes(error) };
  return { kind: 'unreachable' };
}

/** What a refused accept means; null when it isn't a refusal the page shows as a state (an outage: a banner). */
export function acceptOutcome(error: unknown): InviteOutcome {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 404) return { kind: 'gone' };
  if (error.code === 'INVITE_EMAIL_MISMATCH') {
    const masked = (error.details as { maskedEmail?: unknown } | null)?.maskedEmail;
    return { kind: 'mismatch', maskedEmail: typeof masked === 'string' ? masked : '' };
  }
  if (error.status === 409 && apiErrorReason(error) === 'ALREADY_HAS_ACCESS') return { kind: 'already' };
  if (error.status === 409 && apiErrorReason(error) === 'CLIENT_BOOKS_CEILING') return { kind: 'ceiling' };
  if (error.status === 402 && (error.code as string) === 'ACCOUNTANT_PLAN_REQUIRED') {
    const details = error.details as { freeLimit?: unknown; inviteExpiresAt?: unknown } | null;
    return {
      kind: 'needsPlan',
      freeLimit: typeof details?.freeLimit === 'number' ? details.freeLimit : null,
      inviteExpiresAt: typeof details?.inviteExpiresAt === 'string' ? details.inviteExpiresAt : null,
    };
  }
  return null;
}

/** A refused signup, as the form handles it. */
export type SignupFailure =
  | { kind: 'outcome'; outcome: Exclude<InviteOutcome, null> }
  | { kind: 'termsStale'; current: string | null }
  | { kind: 'checkFailed' }
  | { kind: 'password' }
  | { kind: 'rateLimited'; minutes: number }
  | { kind: 'unreachable' };

export function signupFailure(error: unknown): SignupFailure {
  if (!(error instanceof ApiError)) return { kind: 'unreachable' };
  if (error.status === 404) return { kind: 'outcome', outcome: { kind: 'gone' } };
  if (error.code === 'TERMS_VERSION_STALE') {
    const current = (error.details as { current?: unknown } | null)?.current;
    return { kind: 'termsStale', current: typeof current === 'string' ? current : null };
  }
  if (error.status === 409) return { kind: 'outcome', outcome: { kind: 'exists' } };
  if (error.code === 'CHECK_FAILED') return { kind: 'checkFailed' };
  if (error.status === 422) return { kind: 'password' };
  if (error.status === 429) return { kind: 'rateLimited', minutes: retryMinutes(error) };
  return { kind: 'unreachable' };
}

/** "17 Nov": when the invite ends, in the person's language with Western digits. */
export function inviteEnds(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'short' }).format(new Date(iso));
}

// ---- The token ---------------------------------------------------------------------------------------------------

/** Kept for this tab so it survives the sign-in round trip (`/sign-in?next=/accountant-invite`); never localStorage. */
const TAB_KEY = 'mtb3a-accountant-invite';
/** MUT-2892: the one kept was opened for the person's Barmajiyat account, so only that account takes it up. Holds the invitation's id, when the link named one. */
const BARMAJIYAT_KEY = `${TAB_KEY}-barmajiyat`;

/** MUT-2892: where the setup page and its mail send an invited accountant, with the invitation's id. */
export const WAITING_INVITE_PATH = '/waiting-invite';

/** `barmajiyat`: opened for their Barmajiyat account, from the invitation with this id (when the link named one). */
export function rememberInviteForTab(token: string, barmajiyat?: { inviteId: string | undefined }): void {
  try {
    sessionStorage.setItem(TAB_KEY, token);
    if (barmajiyat) sessionStorage.setItem(BARMAJIYAT_KEY, barmajiyat.inviteId ?? '');
    else sessionStorage.removeItem(BARMAJIYAT_KEY);
  } catch {
    // The page keeps it in state regardless
  }
}

export function inviteForTab(): string | null {
  try {
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}

export function inviteIsBarmajiyats(): boolean {
  return barmajiyatInviteId() !== null;
}

/** null: the one kept isn't from Barmajiyat. Empty: it is, and nothing said which. */
export function barmajiyatInviteId(): string | null {
  try {
    return sessionStorage.getItem(BARMAJIYAT_KEY);
  } catch {
    return null;
  }
}

/** Accepted (or made the account): the token has done its job. */
export function forgetInviteForTab(): void {
  try {
    sessionStorage.removeItem(TAB_KEY);
    sessionStorage.removeItem(BARMAJIYAT_KEY);
  } catch {
    // Nothing stored
  }
}

