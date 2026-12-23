import type { Logger } from '../logger.js';
import type { EventPush } from '../push/event-push.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1391 (epic MUT-432, ux.md 11.2): the one push of an agent's review, only when nobody opened it for 15 minutes.
 * Runs with the statements' sweep (every 5 minutes), on the unguarded store. Quiet hours (21:00 to 08:30 in the person's
 * zone) hold it: it is given back and the first sweep after them sends it, if it is still unopened. Every other refusal
 * (reminders off, the push budget spent, no phone) ends it: Home and To review carry the review. A count, nothing else.
 */
export const AGENT_PUSH_AFTER_MS = 15 * 60_000;
const BATCH = 200;

export interface AgentReviewPush {
  /** Never throws. */
  run(now: Date): Promise<{ sent: number; held: number; dropped: number }>;
}

export function createAgentReviewPush(deps: { store: LedgerStore; eventPush: EventPush; logger: Pick<Logger, 'info' | 'warn'> }): AgentReviewPush {
  const reads = deps.store.bankStatementReads;
  return {
    async run(now) {
      const summary = { sent: 0, held: 0, dropped: 0 };
      try {
        for (const review of await reads.listAgentPushDue(new Date(now.getTime() - AGENT_PUSH_AFTER_MS), now, BATCH)) {
          // Claimed before it is sent, so two sweeps at once push once.
          if (!(await reads.claimAgentPush(review.id, now))) continue;
          const result = await deps.eventPush.send(
            review.uploadedByUserId!,
            'claude_review',
            { eventKey: review.id, vars: { count: review.result?.transactions.length ?? 0 }, data: { reviewId: review.id, profileId: review.organizationId, route: `/p/${review.organizationId}/review?item=claude:${review.id}` } },
            now,
          );
          if (result.status === 'sent') summary.sent += 1;
          else if (result.status === 'skipped' && result.reason === 'quiet_hours') {
            await reads.releaseAgentPush(review.id);
            summary.held += 1;
          } else summary.dropped += 1;
        }
      } catch (err) {
        deps.logger.warn({ err, event: 'agent_review_push_failed' }, 'agent review push run failed');
      }
      if (summary.sent + summary.held + summary.dropped > 0) deps.logger.info({ event: 'agent_review_push', ...summary }, 'agent review push run');
      return summary;
    },
  };
}
