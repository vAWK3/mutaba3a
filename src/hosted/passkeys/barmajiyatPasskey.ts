import type { AuthenticationResponseJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { assertPasskey } from './webauthn';

/**
 * BAR-58 (ADR-720, ADR-721): the Barmajiyat passkey ceremony run in place on the portal, through Related Origin
 * Requests. A passkey for RP ID `brmajiyat.com` is normally usable only on a page under it; `brmajiyat.com/.well-known/webauthn`
 * lists this portal's origin so the browser allows it here. Where the browser does not support that, the person is
 * sent to the Barmajiyat page instead (the redirect already built).
 *
 * Steps: the passkey service's options, the system sheet, the service's verification (it answers a Firebase custom
 * token), then the Identity Toolkit REST `accounts:signInWithCustomToken` for an ID token with the public API key. The
 * Firebase SDK is not added to the portal for this one call. The ID token then goes the way the page's return takes it
 * (`handOffIdToken`), so the link, start and second-step screens are the same ones.
 */

/** A build-time value read through a typeof guard (ADR-076): the test runner defines none. */
export const passkeyServiceUrl = (): string => (typeof __PASSKEY_SERVICE_URL__ !== 'undefined' ? __PASSKEY_SERVICE_URL__ : '').replace(/\/+$/, '');
export const identityApiKey = (): string => (typeof __IDENTITY_API_KEY__ !== 'undefined' ? __IDENTITY_API_KEY__ : '');
const IDENTITY_TOOLKIT = 'https://identitytoolkit.googleapis.com';

export type RelatedOrigins = 'yes' | 'no' | 'unknown';

interface CapabilityCarrier {
  getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
}

/**
 * Whether this browser lets the portal use a `brmajiyat.com` passkey. `getClientCapabilities()` answers it where it
 * exists; where it does not (older engines), the ceremony is tried and a `SecurityError` sends the person to the page.
 */
export async function relatedOriginsSupport(pkc: CapabilityCarrier | undefined = (globalThis as { PublicKeyCredential?: CapabilityCarrier }).PublicKeyCredential): Promise<RelatedOrigins> {
  if (!pkc?.getClientCapabilities) return 'unknown';
  try {
    const caps = await pkc.getClientCapabilities();
    if (caps.relatedOrigins === true) return 'yes';
    if (caps.relatedOrigins === false) return 'no';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** The in-place door exists in this build and browser. */
export async function inPlaceUsable(support?: () => Promise<RelatedOrigins>): Promise<boolean> {
  if (!passkeyServiceUrl() || !identityApiKey() || !browserSupportsWebAuthn()) return false;
  return (await (support ?? relatedOriginsSupport)()) !== 'no';
}

/** A refusal with a code the page can map to one line; never the raw message. */
export class BarmajiyatPasskeyError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`Barmajiyat passkey: ${code}`);
    this.code = code;
    this.name = 'BarmajiyatPasskeyError';
  }
}

export type BarmajiyatOutcome =
  | { kind: 'ok'; idToken: string }
  /** The sheet was closed, timed out, or no passkey for this site: say nothing. */
  | { kind: 'cancelled' }
  /** The browser refused the origin (related origins not honoured): use the Barmajiyat page. */
  | { kind: 'unsupported' }
  | { kind: 'failed'; code: string };

type Fetch = typeof fetch;

async function postJson<T>(fetcher: Fetch, url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' });
  } catch {
    throw new BarmajiyatPasskeyError('NETWORK');
  }
  const data = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
  if (!res.ok) throw new BarmajiyatPasskeyError(data?.error?.code ?? `HTTP_${res.status}`);
  return data as T;
}

/** The custom token the passkey service minted, exchanged for an Identity ID token (REST, no SDK). */
export async function exchangeCustomToken(customToken: string, apiKey: string, fetcher: Fetch = fetch): Promise<string> {
  const res = await postJson<{ idToken?: string }>(fetcher, `${IDENTITY_TOOLKIT}/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`, { token: customToken, returnSecureToken: true });
  if (!res.idToken) throw new BarmajiyatPasskeyError('NO_ID_TOKEN');
  return res.idToken;
}

export interface CeremonyDeps {
  fetcher?: Fetch;
  /** The system sheet; replaced in tests. */
  assert?: (options: PublicKeyCredentialRequestOptionsJSON) => ReturnType<typeof assertPasskey>;
}

/** One in-place sign-in. */
export async function signInWithBarmajiyatPasskey(deps: CeremonyDeps = {}): Promise<BarmajiyatOutcome> {
  const fetcher = deps.fetcher ?? fetch;
  const assert = deps.assert ?? ((o) => assertPasskey(o));
  const base = passkeyServiceUrl();
  try {
    const opts = await postJson<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>(fetcher, `${base}/v1/passkeys/sign-in/options`, {});
    const outcome = await assert(opts.options);
    if (outcome.kind === 'cancelled') return { kind: 'cancelled' };
    // A browser that does not honour the related-origins file refuses with a SecurityError: use the page.
    if (outcome.kind === 'failed') return outcome.error === 'SecurityError' ? { kind: 'unsupported' } : { kind: 'failed', code: outcome.error };
    const response: AuthenticationResponseJSON = outcome.response;
    const { customToken } = await postJson<{ customToken: string }>(fetcher, `${base}/v1/passkeys/sign-in/verify`, { challengeId: opts.challengeId, response });
    return { kind: 'ok', idToken: await exchangeCustomToken(customToken, identityApiKey(), fetcher) };
  } catch (error) {
    return { kind: 'failed', code: error instanceof BarmajiyatPasskeyError ? error.code : 'Error' };
  }
}

/** The one line for a failure: a refused passkey points back to another way in, anything else says the service is unreachable. */
export const isRefusal = (code: string): boolean => code === 'PASSKEY_REFUSED' || code === 'CHALLENGE_INVALID' || code === 'Timeout' || code === 'InvalidStateError';
