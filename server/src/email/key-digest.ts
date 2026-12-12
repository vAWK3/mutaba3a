import { createHash } from 'node:crypto';

/** sha256 hex of a send's idempotency key: what the send log stores and Resend receives as its Idempotency-Key. */
export const keyDigestOf = (key: string): string => createHash('sha256').update(key).digest('hex');

/**
 * MUT-865: a FAILED send-log row whose error starts with this is final: the provider refused this one mail (a 4xx other
 * than 429 and the account-level 401/403), so no job claims its key again. Written by the mailer, read by the store.
 */
export const FINAL_REJECTION_PREFIX = 'rejected:';

/** MUT-865: the error of a provider refusal that is about our account or domain (401/403): retryable, and what mail health (MUT-889) reads. */
export const ACCOUNT_REFUSAL_PREFIX = 'refused:';
