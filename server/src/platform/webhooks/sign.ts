import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * MUT-1783 (ADR-519 d7): how a change notice proves it came from MTB3A.
 *
 *   MTB3A-Signature: t=<unix seconds>,v1=<hex hmac-sha256(secret, t + "." + body)>
 *
 * Two `v1` while a secret is being replaced: one with each. The app accepts the notice when any matches and `t` is within
 * five minutes. `verifySignature` is what the contract tells an app to do; the tests hold the two together.
 */
export const SIGNATURE_HEADER = 'MTB3A-Signature';
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export const generateWebhookSecret = () => `whs_${randomBytes(32).toString('base64url')}`;

const macOf = (secret: string, t: number, body: string) => createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

export function signatureOf(secrets: readonly string[], body: string, at: Date): string {
  const t = Math.floor(at.getTime() / 1000);
  return [`t=${t}`, ...secrets.map((secret) => `v1=${macOf(secret, t, body)}`)].join(',');
}

export function verifySignature(header: string, secret: string, body: string, now: Date): boolean {
  const parts = header.split(',').map((p) => p.split('=') as [string, string | undefined]);
  const t = Number(parts.find(([name]) => name === 't')?.[1]);
  if (!Number.isInteger(t) || Math.abs(now.getTime() / 1000 - t) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(macOf(secret, t, body));
  return parts.some(([name, value]) => name === 'v1' && value !== undefined && value.length === expected.length && timingSafeEqual(Buffer.from(value), expected));
}
