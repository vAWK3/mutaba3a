import { isSignInWithin, type IdentityClaims } from '../../identity/token.js';

/** MUT-2505 (Basel, 2026-12-27): sensitive changes are confirmed with a passkey or an emailed code, this recently. */
export const CONFIRM_WINDOW_SECONDS = 600;
export const CONFIRM_METHODS = ['passkey', 'email'] as const;
/** What asks for it. `idNumber` is seeing an employee's full number; `ownerId` changing the owner's own; `signatureAndStamp` saving or removing either (MUT-2790). */
export const CONFIRM_GROUPS = ['legal', 'bank', 'accountant', 'idNumber', 'ownerId', 'signatureAndStamp'] as const;

/**
 * Only a passkey or an emailed code. An authenticator app is not enough: someone holding the password can set one up
 * (engineering review, 2026-12-27), so `strengthOf` is deliberately not used here.
 */
export function confirmedStrongly(claims: IdentityClaims, now: Date): boolean {
  return (claims.authMethod === 'passkey' || claims.secondFactor === 'email') && isSignInWithin(claims, now, CONFIRM_WINDOW_SECONDS * 1000);
}
