import { ApiError, apiErrorReason, retryMinutes, type FirmRole } from '../../api/client';

/**
 * MUT-1130 (MUT-306's contract, MUT-298 ux §3.1): the "Join {firm}?" page's pure rules, from what the checks, the
 * redeem and the accept answer. Every combination is a unit test.
 */

/** Why a link can't be used (410 SETUP_LINK_UNUSABLE `details.state`; anything unknown reads as invalid). */
export type DeadState = 'expired' | 'used' | 'revoked' | 'invalid';

/** What stops the page showing the invitation, or the refusal an Accept met. */
export type FirmInviteOutcome =
  | { kind: 'gone'; state: DeadState }
  /** 403 INVITE_EMAIL_MISMATCH: signed in as another address. */
  | { kind: 'wrongEmail'; maskedEmail: string }
  /** 409 PLAN_LIMIT on accept: the firm filled up meanwhile. */
  | { kind: 'full'; firm?: string; inviter?: string | null }
  | { kind: 'unreachable'; minutes?: number };

const DEAD: readonly DeadState[] = ['expired', 'used', 'revoked', 'invalid'];

function deadState(error: ApiError): DeadState {
  const state = (error.details as { state?: unknown } | null)?.state;
  return DEAD.find((dead) => dead === state) ?? 'invalid';
}

/** A refused check, accept or redeem as the page shows it; null for something the caller handles itself. */
export function inviteOutcome(error: unknown): FirmInviteOutcome | null {
  if (!(error instanceof ApiError)) return { kind: 'unreachable' };
  if (error.status === 410 || error.code === 'SETUP_LINK_UNUSABLE') return { kind: 'gone', state: deadState(error) };
  if (error.status === 404 || error.status === 422) return { kind: 'gone', state: 'invalid' };
  if (error.code === 'INVITE_EMAIL_MISMATCH') {
    const masked = (error.details as { maskedEmail?: unknown } | null)?.maskedEmail;
    return { kind: 'wrongEmail', maskedEmail: typeof masked === 'string' ? masked : '' };
  }
  if (error.code === 'PLAN_LIMIT') return { kind: 'full' };
  if (error.status === 429) return { kind: 'unreachable', minutes: retryMinutes(error) };
  return { kind: 'unreachable' };
}

export type RedeemFailure =
  | { kind: 'outcome'; outcome: FirmInviteOutcome }
  /** 409 ACCOUNT_EXISTS: the address has an account; sign in with it. */
  | { kind: 'accountExists' }
  /** 409 TERMS_VERSION_STALE: the terms changed while the form was open. */
  | { kind: 'termsStale'; current: string | null }
  | { kind: 'password' }
  | { kind: 'rateLimited'; minutes: number }
  | { kind: 'unreachable' };

export function redeemFailure(error: unknown): RedeemFailure {
  if (!(error instanceof ApiError)) return { kind: 'unreachable' };
  if (error.status === 410) return { kind: 'outcome', outcome: { kind: 'gone', state: deadState(error) } };
  if (error.status === 409 && apiErrorReason(error) === 'ACCOUNT_EXISTS') return { kind: 'accountExists' };
  if (error.code === 'TERMS_VERSION_STALE') {
    const current = (error.details as { current?: unknown } | null)?.current;
    return { kind: 'termsStale', current: typeof current === 'string' ? current : null };
  }
  if (error.status === 422) return { kind: 'password' };
  if (error.status === 429) return { kind: 'rateLimited', minutes: retryMinutes(error) };
  return { kind: 'unreachable' };
}

const DAY_MS = 86_400_000;
/** A link works for 7 days from its last send (MUT-306). */
const LINK_DAYS = 7;

/** Whole days from the invitation's last send to now, 0 to 7 (`invite_accepted`'s `days_to_accept`). */
export function daysToAccept(expiresAt: string, now: number): number {
  const sentAt = new Date(expiresAt).getTime() - LINK_DAYS * DAY_MS;
  return Math.min(LINK_DAYS, Math.max(0, Math.floor((now - sentAt) / DAY_MS)));
}

/** Where an accepted invitation lands: a submitter on Expenses (DR2), anyone else on the firm's home. */
export function landingPath(profileId: string, role: FirmRole): string {
  return role === 'SUBMITTER' ? `/p/${profileId}/expenses` : `/p/${profileId}`;
}

// ---- The token ---------------------------------------------------------------------------------------------------

/** Kept for this tab so it survives the sign-in round trip (`/sign-in?next=/firm-invite`); never localStorage. */
const TAB_KEY = 'mtb3a-firm-invite';

export function rememberInviteForTab(token: string): void {
  try {
    sessionStorage.setItem(TAB_KEY, token);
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

export function forgetInviteForTab(): void {
  try {
    sessionStorage.removeItem(TAB_KEY);
  } catch {
    // Nothing stored
  }
}
