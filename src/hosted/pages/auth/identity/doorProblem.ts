import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../../../api/client';
import { meQuery } from '../../../session/me';

/** What a try at the Barmajiyat door can end in, short of being linked. Each has one sentence. */
export type DoorProblem = 'taken' | 'barmajiyatDown' | 'unreachable' | 'rateLimited' | 'unverified' | 'state_invalid' | 'failed';

/** What the link route answered: the password is asked, the session is over, this account got linked meanwhile, or a problem to say. */
export type DoorAnswer = 'password' | 'wrongPassword' | 'signedOut' | 'linkedMeanwhile' | DoorProblem;

/** The Barmajiyat address behind a PASSWORD_NEEDED answer: the person says it is theirs before any password is typed. */
export function barmajiyatAddressOf(error: unknown): string {
  const email = error instanceof ApiError ? (error.details as { barmajiyatEmail?: unknown } | null)?.barmajiyatEmail : null;
  return typeof email === 'string' ? email : '';
}

export function doorAnswerOf(error: unknown): DoorAnswer {
  if (!(error instanceof ApiError) || error.status === 0) return 'unreachable';
  const reason = (error.details as { reason?: string } | null)?.reason;
  if (error.code === 'CURRENT_PASSWORD_WRONG') return 'wrongPassword';
  if (error.status === 401) return 'signedOut';
  if (error.status === 429) return 'rateLimited';
  if (reason === 'PASSWORD_NEEDED') return 'password';
  if (reason === 'EMAIL_NOT_VERIFIED') return 'unverified';
  if (reason === 'TOKEN_INVALID' || reason === 'TOKEN_STALE') return 'state_invalid';
  if (reason === 'IDENTITY_UID_TAKEN') return 'taken';
  // The closing page, or the portal itself, takes over once `/v1/me` is read again.
  if (reason === 'ACCOUNT_ALREADY_LINKED' || error.code === 'ACCOUNT_CLOSING') return 'linkedMeanwhile';
  if (error.status === 503) return 'barmajiyatDown';
  return error.status >= 500 ? 'unreachable' : 'failed';
}

/** For the signed-in pages outside AuthGate (the invitations): whether the person known here still owes the link. Asks nothing itself. */
export function useOwesBarmajiyat(): boolean {
  return useQuery({ ...meQuery, enabled: false }).data?.barmajiyatRequired === true;
}
