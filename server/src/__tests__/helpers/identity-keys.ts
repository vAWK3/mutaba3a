import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createIdentityVerifier } from '../../identity/token.js';

/** MUT-1753: a key set made here and tokens signed with it, checked by the real verifier (the portal's QA flows: qa/support/identityWorld.ts). */
export async function localIdentity(projectId: string) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'qa', alg: 'RS256' }] });
  return {
    verifier: createIdentityVerifier({ projectId, keys }),
    /** Signed in at Barmajiyat just now, its address not verified there. */
    tokenFor: (uid: string, claims: { email?: string; email_verified?: boolean } = {}): Promise<string> => {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT({ auth_time: now, email_verified: false, ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'qa' }).setSubject(uid).setIssuer(`https://securetoken.google.com/${projectId}`).setAudience(projectId).setIssuedAt(now).setExpirationTime(now + 3600).sign(privateKey);
    },
  };
}
