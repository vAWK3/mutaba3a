import { decodeProtectedHeader, importJWK, jwtVerify, type JWK } from 'jose';
import { ApiError } from '../errors.js';
import type { StepUpKeyRecord } from '../repositories/ports.js';
import type { DelegatedVia } from './delegation.js';

/**
 * MUT-1738 (epic MUT-713, ADR-513 d3): Malafat proves a fresh two-step on each delegated issuing call with
 * `X-Malafat-Step-Up`, a compact JWS (ES256) signed with the key it registered (PUT /v1/integration/step-up-key).
 * A claim on the long-lived access token could not prove freshness; a per-call assertion can, and needs no secret here.
 */
export const STEP_UP_HEADER = 'x-malafat-step-up';
export const STEP_UP_AUDIENCE = 'mtb3a-issuing';
/** An assertion lives at most 5 minutes (`exp - iat`). */
export const STEP_UP_MAX_LIFETIME_S = 300;
/** The two-step behind it is at most 12 hours old, the window an MTB3A session's `twoFactorAt` has. */
export const STEP_UP_AUTH_WINDOW_S = 12 * 3600;
/** Clock skew between Malafat and the API, on `exp`, `iat` and `auth_time` only. */
export const STEP_UP_LEEWAY_S = 30;
/** A spent id is kept this long (longer than any assertion lives), so a replay is caught. */
export const STEP_UP_JTI_TTL_MS = 10 * 60_000;
/** A retired key verifies this long after the next one is registered. */
export const STEP_UP_KEY_OVERLAP_MS = 24 * 3600_000;
const AMR_VALUES: ReadonlySet<string> = new Set(['otp', 'webauthn']);

export interface StepUpProof {
  amr: string[];
  jti: string;
  /** When the spent id may be forgotten. */
  forgetAt: Date;
}

/** 403 TWO_FACTOR_SETUP_REQUIRED `details.reason: TWO_STEP_REQUIRED`: what Malafat maps to "Turn on two-step verification". */
export function stepUpRefused(why: string): ApiError {
  return new ApiError('TWO_FACTOR_SETUP_REQUIRED', 'Confirm two-step verification in Malafat to do this', { reason: 'TWO_STEP_REQUIRED', stepUp: why });
}

/**
 * Pure check of one assertion against the integration's usable keys (`keys`). Throws `stepUpRefused` on any miss; the
 * caller then spends `jti` (single use). `now` is the server clock.
 */
export async function verifyMalafatStepUp(header: string | undefined, context: { via: DelegatedVia; userId: string; now: Date; keys: readonly StepUpKeyRecord[] }): Promise<StepUpProof> {
  if (!header) throw stepUpRefused('missing');
  let kid: string | undefined;
  try {
    const protectedHeader = decodeProtectedHeader(header);
    if (protectedHeader.alg !== 'ES256') throw stepUpRefused('alg');
    kid = protectedHeader.kid;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw stepUpRefused('malformed');
  }
  const key = context.keys.find((k) => k.kid === kid);
  if (!kid || !key) throw stepUpRefused('unknown_key');
  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(header, await importJWK(key.jwk as JWK, 'ES256'), {
      algorithms: ['ES256'],
      audience: STEP_UP_AUDIENCE,
      issuer: context.via.clientId,
      subject: context.userId,
      currentDate: context.now,
      clockTolerance: STEP_UP_LEEWAY_S,
      requiredClaims: ['iat', 'exp', 'jti'],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw stepUpRefused('invalid');
  }
  const nowS = Math.floor(context.now.getTime() / 1000);
  const { tid, iat, exp, auth_time: authTime, amr, jti } = payload;
  if (tid !== context.via.tenantId) throw stepUpRefused('tenant');
  if (typeof iat !== 'number' || typeof exp !== 'number' || exp - iat > STEP_UP_MAX_LIFETIME_S || iat > nowS + STEP_UP_LEEWAY_S) throw stepUpRefused('lifetime');
  if (typeof authTime !== 'number' || authTime > nowS + STEP_UP_LEEWAY_S || nowS - authTime > STEP_UP_AUTH_WINDOW_S + STEP_UP_LEEWAY_S) throw stepUpRefused('auth_time');
  if (!Array.isArray(amr) || amr.length === 0 || !amr.every((m) => typeof m === 'string' && AMR_VALUES.has(m))) throw stepUpRefused('amr');
  if (typeof jti !== 'string' || jti.length === 0 || jti.length > 128) throw stepUpRefused('jti');
  return { amr: amr as string[], jti, forgetAt: new Date(Math.max((exp + STEP_UP_LEEWAY_S) * 1000, context.now.getTime() + STEP_UP_JTI_TTL_MS)) };
}

/** A public EC P-256 signing key, as Malafat registers it: `kty EC`, `crv P-256`, `x`, `y`, a `kid`, and no private part. */
export function publicStepUpJwk(jwk: Record<string, unknown>): { kid: string; jwk: Record<string, string> } | null {
  const { kty, crv, x, y, kid, d } = jwk;
  if (kty !== 'EC' || crv !== 'P-256' || d !== undefined) return null;
  if (typeof x !== 'string' || typeof y !== 'string' || typeof kid !== 'string' || kid.length === 0 || kid.length > 128) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(x) || !/^[A-Za-z0-9_-]{43}$/.test(y)) return null;
  return { kid, jwk: { kty, crv, x, y, kid } };
}
