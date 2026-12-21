import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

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
  /** BAR-51: the Barmajiyat page's `second_factor` claim (`totp` | `email`) when the person passed one on the page. */
  secondFactor?: string;
}

export interface IdentityVerifier {
  /** Null for a token that is expired, forged, for another project, or malformed. Never throws. */
  verify(token: string): Promise<IdentityClaims | null>;
}

export const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export function createIdentityVerifier(config: { projectId: string; keys?: JWTVerifyGetKey }): IdentityVerifier {
  const keys = config.keys ?? createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, keys, { issuer: `https://securetoken.google.com/${config.projectId}`, audience: config.projectId });
        const uid = payload.sub;
        if (typeof uid !== 'string' || uid.length < 1 || uid.length > 128) return null;
        return {
          uid,
          email: typeof payload.email === 'string' ? payload.email : null,
          emailVerified: payload.email_verified === true,
          authTime: typeof payload.auth_time === 'number' ? new Date(payload.auth_time * 1000) : null,
          authMethod: payload.auth_method === 'passkey' ? 'passkey' : 'other',
          ...(typeof payload.second_factor === 'string' && payload.second_factor.length <= 16 ? { secondFactor: payload.second_factor } : {}),
        };
      } catch {
        return null;
      }
    },
  };
}

/** ADR-711 d5: a mailbox link is proof only while the person's Identity sign-in is this recent. */
export const FRESH_SIGN_IN_MS = 10 * 60_000;

export function isFreshSignIn(claims: IdentityClaims, now: Date): boolean {
  return claims.authTime !== null && now.getTime() - claims.authTime.getTime() <= FRESH_SIGN_IN_MS && claims.authTime.getTime() <= now.getTime() + 60_000;
}
