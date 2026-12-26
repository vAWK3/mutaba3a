import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';

/**
 * BAR-38 (ADR-541, ADR-711): what MTB3A reads from a Barmajiyat Identity ID token. Identity is Firebase Auth in its own
 * project; every backend verifies the same token (issuer `https://securetoken.google.com/<project>`, audience `<project>`,
 * Google's JWKS). MTB3A issues no identity tokens.
 */
export interface IdentityClaims {
  /** The Identity uid (`sub`): 1 to 128 characters. */
  uid: string;
  email: string | null;
  /** Identity's own claim: the person proved this mailbox to Identity. */
  emailVerified: boolean;
  /** When the person last signed in to Identity (`auth_time`); null when the token carries none. */
  authTime: Date | null;
  /** BAR-77: `passkey` when the token's `auth_method` claim says the person signed in with a Barmajiyat passkey; analytics only. */
  authMethod?: 'passkey' | 'other';
  /** BAR-51, BAR-221: the second step the person passed, when it is one Barmajiyat has: the page's `second_factor` claim (`totp` | `email`), or an authenticator app checked by Firebase itself (`firebase.sign_in_second_factor`, MUT-1753), read as `totp`. Any other value (a text message, an unknown word) is none. */
  secondFactor?: 'totp' | 'email';
}

/** BAR-221: a passkey or a second step. The same answers as the Team service, checked against `strong-sign-in.vectors.json`. */
export function strengthOf(claims: Pick<IdentityClaims, 'authMethod' | 'secondFactor'>): 'passkey' | 'second_factor' | 'none' {
  return claims.authMethod === 'passkey' ? 'passkey' : claims.secondFactor ? 'second_factor' : 'none';
}

export interface IdentityVerifier {
  /** Null for a token that was checked and is expired, forged, for another project, or malformed. Throws IdentityUnavailable when it could not be checked. */
  verify(token: string): Promise<IdentityClaims | null>;
}

/** MUT-1753: Google's keys could not be read, so the token is neither good nor bad: 503 "try again", never "not valid". */
export class IdentityUnavailable extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Barmajiyat Identity keys could not be read', options);
    this.name = 'IdentityUnavailable';
  }
}

/** The key set failed, not the token: a network error, a timeout, an answer other than 200 or one that is not a key set. */
function isKeyFailure(err: unknown): boolean {
  if (err instanceof errors.JWKSTimeout || err instanceof errors.JWKSInvalid) return true;
  // jose throws its base error, with the generic code, when the key address answers anything but a JSON 200.
  if (err instanceof errors.JOSEError) return err.code === 'ERR_JOSE_GENERIC';
  return true;
}

export const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export function createIdentityVerifier(config: { projectId: string; keys?: JWTVerifyGetKey }): IdentityVerifier {
  const keys = config.keys ?? createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, keys, { issuer: `https://securetoken.google.com/${config.projectId}`, audience: config.projectId, algorithms: ['RS256'] });
        const uid = payload.sub;
        if (typeof uid !== 'string' || uid.length < 1 || uid.length > 128) return null;
        return {
          uid,
          email: typeof payload.email === 'string' ? payload.email : null,
          emailVerified: payload.email_verified === true,
          authTime: typeof payload.auth_time === 'number' ? new Date(payload.auth_time * 1000) : null,
          authMethod: payload.auth_method === 'passkey' ? 'passkey' : 'other',
          ...secondFactorOf(payload),
        };
      } catch (err) {
        if (isKeyFailure(err)) throw new IdentityUnavailable({ cause: err });
        return null;
      }
    },
  };
}

function secondFactorOf(payload: Record<string, unknown>): { secondFactor?: 'totp' | 'email' } {
  if (payload.second_factor === 'totp' || payload.second_factor === 'email') return { secondFactor: payload.second_factor };
  const firebase = payload.firebase as { sign_in_second_factor?: unknown } | null | undefined;
  return firebase?.sign_in_second_factor === 'totp' ? { secondFactor: 'totp' } : {};
}

/** ADR-711 d5, MUT-1753: signing in, starting an account and a mailbox link with no code need a Barmajiyat sign-in this recent. */
export const FRESH_SIGN_IN_MS = 10 * 60_000;
/** MUT-1753: connecting carries its own proof, and people look for a password. */
export const LINK_SIGN_IN_MS = 30 * 60_000;
const CLOCK_SKEW_MS = 60_000;

/** Whether the person really signed in to Barmajiyat (`auth_time`, not the token's own age) within `ms`; an undated or future sign-in is not. */
export function isSignInWithin(claims: IdentityClaims, now: Date, ms: number): boolean {
  if (claims.authTime === null) return false;
  const age = now.getTime() - claims.authTime.getTime();
  return age <= ms && age >= -CLOCK_SKEW_MS;
}
