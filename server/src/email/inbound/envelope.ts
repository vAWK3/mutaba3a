import crypto from 'node:crypto';

/**
 * MUT-1073 (spike MUT-1068 §4.4): the Cloudflare Email Worker → API signature. The Worker signs the envelope, not the
 * body (hashing 25 MiB busts the Worker's CPU budget): `ts`, envelope MAIL FROM, RCPT TO, the raw size and the
 * Message-ID's SHA-256, joined by "\n", HMAC-SHA-256 with INBOUND_HMAC_SECRET, base64url. TLS carries the body's
 * integrity; the API checks the size it read against the signed size, and Message-ID idempotency covers a replay
 * inside the 5-minute window. Everything here runs before a byte of the body is parsed.
 *
 * The Worker (server/infrastructure/inbound-mail-worker/worker.js) builds the same string; keep the two in step.
 */

export const INBOUND_HEADERS = {
  ts: 'x-mtb3a-ts',
  from: 'x-mtb3a-envelope-from',
  to: 'x-mtb3a-envelope-to',
  size: 'x-mtb3a-size',
  messageIdHash: 'x-mtb3a-mid',
  signature: 'x-mtb3a-signature',
} as const;

/** `|now − ts|` may be at most this. */
export const INBOUND_MAX_SKEW_MS = 5 * 60_000;

/** Cloudflare Email Routing's own limit (spike §5): a bigger message is refused at SMTP, so it never reaches us. */
export const INBOUND_MAX_BYTES = 25 * 1024 * 1024;

export interface InboundEnvelope {
  ts: string;
  from: string;
  to: string;
  size: string;
  messageIdHash: string;
}

export function envelopeBase(env: InboundEnvelope): string {
  return [env.ts, env.from, env.to, env.size, env.messageIdHash].join('\n');
}

export function signEnvelope(secret: string, env: InboundEnvelope): string {
  return crypto.createHmac('sha256', secret).update(envelopeBase(env)).digest('base64url');
}

export type EnvelopeCheck = 'ok' | 'missing' | 'bad-signature' | 'stale' | 'size-mismatch' | 'too-large';

/** The envelope from the request headers, or null when any field is missing or malformed. */
export function envelopeFromHeaders(header: (name: string) => string | undefined): { envelope: InboundEnvelope; signature: string } | null {
  const get = (k: keyof typeof INBOUND_HEADERS) => header(INBOUND_HEADERS[k]);
  const ts = get('ts');
  const from = get('from');
  const to = get('to');
  const size = get('size');
  const messageIdHash = get('messageIdHash');
  const signature = get('signature');
  if (!ts || from === undefined || !to || !size || !messageIdHash || !signature) return null;
  if (!/^\d{1,15}$/.test(ts) || !/^\d{1,12}$/.test(size) || !/^[0-9a-f]{64}$/.test(messageIdHash)) return null;
  if (from.length > 512 || to.length > 512 || signature.length > 128) return null;
  return { envelope: { ts, from, to, size, messageIdHash }, signature };
}

/** The signature (constant time), the clock, and the size: before anything is parsed. `actualSize` once the body is read. */
export function checkEnvelope(secret: string, env: InboundEnvelope, signature: string, now: number, actualSize?: number): EnvelopeCheck {
  const good = Buffer.from(signEnvelope(secret, env));
  const sent = Buffer.from(signature);
  if (sent.length !== good.length || !crypto.timingSafeEqual(sent, good)) return 'bad-signature';
  if (Math.abs(now - Number(env.ts)) > INBOUND_MAX_SKEW_MS) return 'stale';
  if (Number(env.size) > INBOUND_MAX_BYTES) return 'too-large';
  if (actualSize !== undefined && Number(env.size) !== actualSize) return 'size-mismatch';
  return 'ok';
}

/** SHA-256 hex of a Message-ID as the Worker hashes it (the header's value as given, '' when absent). */
export function messageIdHashOf(messageId: string | null): string {
  return crypto.createHash('sha256').update(messageId ?? '').digest('hex');
}
