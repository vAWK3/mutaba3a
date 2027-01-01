import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import type { SignInAudit } from '../auth/sign-in.js';
import { clientSurfaceOf } from '../consent/marketing-email.js';

/**
 * BAR-77 (ADR-720, ADR-721; docs/analytics/events.json `serverEvents`): what the API says about how people sign in, sent
 * where the session is made so no sign-in path can forget it. Enums and flags only: never an email, a uid, an account or
 * an address. The R3 gate "no legacy sign-in for 30 days" counts `signed_in`.
 */
export const SIGNED_IN_METHODS = ['password', 'passkey_legacy', 'barmajiyat', 'barmajiyat_passkey', 'malafat', 'email_code'] as const;
export type SignedInMethod = (typeof SIGNED_IN_METHODS)[number];

export function signedInMethodOf(audit: Pick<SignInAudit, 'method' | 'identityPasskey'>): SignedInMethod {
  switch (audit.method) {
    case 'password': return 'password';
    case 'passkey': return 'passkey_legacy';
    case 'malafat': return 'malafat';
    case 'email-code': return 'email_code';
    case 'identity': return audit.identityPasskey ? 'barmajiyat_passkey' : 'barmajiyat';
  }
}

export const BROWSER_FAMILIES = ['chrome', 'safari', 'firefox', 'edge', 'samsung', 'other'] as const;
export type BrowserFamily = (typeof BROWSER_FAMILIES)[number];

/** A coarse family from the User-Agent, nothing finer (no version, no OS). Order matters: Edge and Samsung also say Chrome. */
export function browserFamilyOf(userAgent: string | undefined): BrowserFamily {
  const ua = userAgent ?? '';
  if (/\b(Edg|EdgA|EdgiOS)\//.test(ua)) return 'edge';
  if (/SamsungBrowser\//.test(ua)) return 'samsung';
  if (/\b(Firefox|FxiOS)\//.test(ua)) return 'firefox';
  if (/\b(Chrome|CriOS)\//.test(ua)) return 'chrome';
  if (/\bSafari\//.test(ua) && /\bVersion\//.test(ua)) return 'safari';
  return 'other';
}

/** What a passkey report carries: a coarse browser family, and from the phone (BAR-55) the platform and which phone. */
export function passkeyReportFrom(c: Context<AppEnv>, client: 'web' | 'app') {
  const browser_family = browserFamilyOf(c.req.header('user-agent'));
  if (client !== 'app') return { browser_family };
  const surface = clientSurfaceOf(c.req.header('x-app-platform'));
  return { browser_family, platform: client, ...(surface !== 'portal' ? { os: surface } : {}) };
}

/** One `signed_in` per session made, and `passkey_sign_in_success` when a passkey was the way in. Never throws. */
export function emitSignedIn(c: Context<AppEnv>, audit: SignInAudit): void {
  try {
    const events = c.get('serverEventSink');
    const method = signedInMethodOf(audit);
    const client = audit.sessionKind === 'device' ? 'app' : 'web';
    // MUT-1918: which phone, from the X-App-Platform header every phone request carries (MUT-293); none on the web.
    const surface = clientSurfaceOf(c.req.header('x-app-platform'));
    const os = client === 'app' && surface !== 'portal' ? { os: surface } : {};
    events.emit('signed_in', { method, platform: client, ...os });
    if (method === 'passkey_legacy' || method === 'barmajiyat_passkey') events.emit('passkey_sign_in_success', { method, platform: client, ...os, browser_family: browserFamilyOf(c.req.header('user-agent')) });
  } catch {
    // Analytics never fails a sign-in.
  }
}
