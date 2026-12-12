import { createHash } from 'node:crypto';

/** sha256 hex of a send's idempotency key: what the send log stores and Resend receives as its Idempotency-Key. */
export const keyDigestOf = (key: string): string => createHash('sha256').update(key).digest('hex');
