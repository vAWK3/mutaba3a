import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The provider's delivery receipt: a JSON body `{ id, status }` with `x-sms-signature` = hex HMAC-SHA256 of the raw body under
 * SMS_DLR_SECRET. `delivered` -> DELIVERED; `failed`, `undelivered`, `rejected`, `expired` -> BOUNCED; anything else is ignored.
 */
export function dlrSignature(secret: string, rawBody: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifyDlrSignature(secret: string, rawBody: string, given: string | undefined): boolean {
  if (!given) return false;
  const expected = Buffer.from(dlrSignature(secret, rawBody));
  const got = Buffer.from(given);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export interface SmsDeliveryIntent {
  messageId: string;
  state: 'DELIVERED' | 'BOUNCED';
}

const BOUNCED = new Set(['failed', 'undelivered', 'rejected', 'expired']);

export function smsDeliveryIntentFrom(event: unknown): SmsDeliveryIntent | null {
  if (typeof event !== 'object' || event === null) return null;
  const { id, status } = event as { id?: unknown; status?: unknown };
  const messageId = typeof id === 'string' || typeof id === 'number' ? String(id) : '';
  if (messageId.length === 0 || messageId.length > 128 || typeof status !== 'string') return null;
  const s = status.toLowerCase();
  if (s === 'delivered') return { messageId, state: 'DELIVERED' };
  return BOUNCED.has(s) ? { messageId, state: 'BOUNCED' } : null;
}
