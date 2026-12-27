/**
 * MUT-2598/2599/2600: what a new sign-in is made from. With SIGNUP_BARMAJIYAT_ONLY on, no route makes a person with a
 * password, a mailed code or a passkey of MTB3A's own: an invitation or a first setup link is redeemed with a
 * Barmajiyat ID token whose verified address is the invited one, and the account is connected to it as it is made.
 * Accounts that already sign in are not touched: their password, codes and passkeys stay.
 */
import { randomBytes } from 'node:crypto';
import type { PasswordHasher } from '../auth/users.js';
import { normalizeEmail } from '../auth/users.js';
import { ApiError } from '../errors.js';
import type { LedgerStore, PendingIdentityLink, UserRecord } from '../repositories/ports.js';
import { maskEmail } from '../accountants/grants.js';
import { FRESH_SIGN_IN_MS, IdentityUnavailable, isSignInWithin, type IdentityClaims, type IdentityVerifier } from './token.js';

export interface NewAccountRules {
  /** SIGNUP_BARMAJIYAT_ONLY. */
  barmajiyatOnly: boolean;
  /** Null while Sign in with Barmajiyat is off (no IDENTITY_PROJECT_ID). */
  verifier: IdentityVerifier | null;
}

export const OWN_PASSWORDS: NewAccountRules = { barmajiyatOnly: false, verifier: null };

/** What the new person's row is written with. */
export interface NewCredential {
  passwordHash: string;
  /** False: a random password nobody holds. */
  passwordChosen?: boolean;
  identityLink?: PendingIdentityLink;
}

export function barmajiyatRequired(): ApiError {
  return new ApiError('CONFLICT', 'Continue with Barmajiyat to make this account', { reason: 'BARMAJIYAT_REQUIRED' });
}

/** A person who was made for (by an accountant, the operator) and has never had a way in. */
export function neverClaimed(person: Pick<UserRecord, 'passwordHash' | 'lastSignInAt'>): boolean {
  return person.passwordHash === null && person.lastSignInAt === null;
}

/**
 * The credential for a person about to be made (or claimed) for `email`: their typed password, or a Barmajiyat
 * account proven for that same address. Refused here, before anything is written.
 */
export async function newCredential(
  deps: { rules: NewAccountRules; store: LedgerStore; passwordHasher: PasswordHasher },
  input: { password?: string | undefined; idToken?: string | undefined; email: string; now: Date },
): Promise<NewCredential> {
  const { rules, store, passwordHasher } = deps;
  if (input.idToken === undefined) {
    if (rules.barmajiyatOnly) throw barmajiyatRequired();
    return { passwordHash: await passwordHasher.hash(input.password!) };
  }
  if (!rules.verifier) throw new ApiError('NOT_FOUND', 'Not found');
  let claims: IdentityClaims | null;
  try {
    claims = await rules.verifier.verify(input.idToken);
  } catch (e) {
    if (e instanceof IdentityUnavailable) throw new ApiError('SERVICE_UNAVAILABLE', 'The Barmajiyat sign-in could not be checked; try again shortly');
    throw e;
  }
  if (!claims) throw new ApiError('UNAUTHENTICATED', 'The Barmajiyat sign-in is not valid or has expired', { reason: 'TOKEN_INVALID' });
  if (!isSignInWithin(claims, input.now, FRESH_SIGN_IN_MS)) throw new ApiError('UNAUTHENTICATED', 'The Barmajiyat sign-in is too old; sign in there again', { reason: 'TOKEN_STALE' });
  if (!claims.emailVerified || claims.email === null) throw new ApiError('UNAUTHENTICATED', 'Barmajiyat has not verified this address', { reason: 'EMAIL_NOT_VERIFIED' });
  if (normalizeEmail(claims.email) !== normalizeEmail(input.email)) {
    throw new ApiError('INVITE_EMAIL_MISMATCH', 'This is for another address; continue with it', { maskedEmail: maskEmail(input.email) });
  }
  if (await store.barmajiyatIdentities.findByUid(claims.uid)) throw alreadyLinked();
  return {
    passwordHash: await passwordHasher.hash(randomBytes(32).toString('base64url')),
    passwordChosen: false,
    identityLink: { uid: claims.uid, proof: 'EMAIL' },
  };
}

export function alreadyLinked(): ApiError {
  return new ApiError('CONFLICT', 'This Barmajiyat account is already connected to an MTB3A account', { reason: 'ALREADY_LINKED' });
}
