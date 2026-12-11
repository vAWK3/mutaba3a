import type { SupportThreadRecord } from '../records.js';
import type { ThreadKindPolicy } from './policy.js';

/**
 * MUT-1711 (ADR-508): the desk's own kind, today's rule moved here unchanged (ADR-470 d2): a support thread is its
 * requester's alone. A signed-out ask (no user) is no one's in the app. The operator's side is the desk's console, which
 * reads `kind = support` only (prisma-support.ts `deskWhere`).
 */
export const SUPPORT_POLICY: ThreadKindPolicy<Pick<SupportThreadRecord, 'userId'>, unknown> = {
  kind: 'support',
  access: async (_deps, thread, userId) => (thread.userId !== null && thread.userId === userId ? { side: 'client', write: 'open' } : null),
};

/** The person's own thread, the way support routes ask it (synchronous: no read needed). */
export function isRequester(thread: Pick<SupportThreadRecord, 'userId'>, userId: string): boolean {
  return thread.userId !== null && thread.userId === userId;
}
