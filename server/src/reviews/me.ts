import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { featureOn } from '../feature-grants.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * /v1/me: the reviewer's open count while the desk is on for them; undefined otherwise. Not in routes/reviews.ts: /v1/me
 * also runs in the signed-out portal's bundle, and that file brings the server's passkey library.
 */
export async function reviewerOfMe(c: Context<AppEnv>, store: LedgerStore, userId: string): Promise<{ open: number } | undefined> {
  if (!(await featureOn(c, store, 'review_desk'))) return undefined;
  if ((await store.reviewDesk.reviewerAt(userId)) === null) return undefined;
  const counts = await store.reviewDesk.countByStatus(userId);
  return { open: (counts.open ?? 0) + (counts.to_confirm ?? 0) };
}
