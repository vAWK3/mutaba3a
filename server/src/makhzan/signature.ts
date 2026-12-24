import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * MUT-2398: Makhzan's webhook signature, `Makhzan-Signature: t=<unix seconds>,v1=<hex>[,v1=<hex>]`, where v1 is the
 * HMAC-SHA256 of `<t>.<raw body>`. Two v1 come while the secret is being changed; one match is enough. The body is
 * checked as received, before it is parsed, and refused when `t` is more than five minutes off either way.
 */
export const MAKHZAN_SIGNATURE_TOLERANCE_SECONDS = 300;
/** More entries than a change of secret ever needs, so a long header costs nothing. */
const MAX_ENTRIES = 8;

export function verifyMakhzanSignature({ secret, header, body, now }: { secret: string; header: string | undefined; body: string; now: Date }): boolean {
  if (!secret || !header || header.length > 1024) return false;
  const entries = header.split(',', MAX_ENTRIES).map((e) => e.trim());
  const times = entries.filter((e) => e.startsWith('t='));
  const t = times[0]?.slice(2);
  if (times.length !== 1 || !t || !/^\d{1,12}$/.test(t)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(t)) > MAKHZAN_SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${body}`).digest();
  let matched = false;
  for (const entry of entries) {
    if (!/^v1=[0-9a-f]{64}$/i.test(entry)) continue;
    // Every entry is compared: the time taken doesn't say which one matched.
    if (timingSafeEqual(Buffer.from(entry.slice(3), 'hex'), expected)) matched = true;
  }
  return matched;
}
