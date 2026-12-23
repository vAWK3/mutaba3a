import type { ReviewItemRecord, ReviewRepository } from '../../reviews/records.js';
import type { ThreadAccess, ThreadKindPolicy } from './policy.js';

/**
 * MUT-2257 (ADR-661 §6, ADR-508 §4): who reads and writes a review thread.
 *
 *   - The item's assigned reviewer, while their reviewer role (`users.reviewerAt`) is set: reads, and writes while the
 *     item is open. A closed item stays readable (`write: 'ended'`, 409 on a write).
 *   - Everyone else: null (404), the accountant who is not the assignee and a client of the same office included.
 *
 * Operators reach review items through their own routes (/v1/operator/reviews, behind operatorGate) and agents through
 * the admin token (/admin/reviews), never through this policy. The desk's support queries read `kind = support` only
 * (prisma-support.ts `deskWhere`), and the profile conversations exclude `review` (`conversationWhere`).
 */
export interface ReviewPolicyDeps {
  reviewDesk: Pick<ReviewRepository, 'reviewerAt'>;
}

export const REVIEW_POLICY: ThreadKindPolicy<Pick<ReviewItemRecord, 'reviewerUserId' | 'closedAt'>, ReviewPolicyDeps> = {
  kind: 'review',
  access: async (deps, item, userId): Promise<ThreadAccess | null> => {
    if (item.reviewerUserId === null || item.reviewerUserId !== userId) return null;
    if ((await deps.reviewDesk.reviewerAt(userId)) === null) return null;
    return { side: 'accountant', write: item.closedAt === null ? 'open' : 'ended' };
  },
};
