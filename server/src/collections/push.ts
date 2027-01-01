import type { ServerEvents } from '../analytics/server-events.js';
import { todayIn } from '../dates.js';
import { featureOnFor } from '../features.js';
import type { PushService } from '../push/service.js';
import { localClock } from '../reminders/local-time.js';
import { resolveReminderPrefs } from '../reminders/prefs.js';
import type { LedgerStore } from '../repositories/ports.js';
import { collectionsDueToday } from './due.js';
import { isReviewerEmail, silentFor } from '../reviewers.js';

/**
 * MUT-2339 (epic MUT-2321): the one daily "steps are due" push (09:00 Asia/Jerusalem, Cloud Scheduler with the job
 * token), on the unguarded store. One per person per day across their business profiles, a count and nothing else.
 * Nothing is sent on a profile in the pack's quiet hours, and nothing is queued for later.
 */
export interface CollectionPushLogRepository {
  /** True once per person and day: the caller then sends. */
  claim(userId: string, day: string, at: Date): Promise<boolean>;
}

export interface CollectionsPushSummary {
  people: number;
  sent: number;
  failed: number;
}

const PAGE = 200;

const countBucket = (n: number) => (n === 1 ? 'one' : n <= 5 ? 'two_to_five' : n <= 20 ? 'six_to_twenty' : 'over_twenty');

export async function runCollectionsPush(deps: { store: LedgerStore; push: PushService; events: ServerEvents; now: Date; customerReminders: boolean; onError?: (err: unknown) => void }): Promise<CollectionsPushSummary> {
  const { store, push, events, now } = deps;
  const summary: CollectionsPushSummary = { people: 0, sent: 0, failed: 0 };
  if (!push.enabled) return summary;

  const profileIds = new Set<string>();
  let cursor = null;
  do {
    const page = await store.collectionSequences.listOpen({ limit: PAGE, cursor });
    for (const sequence of page.items) if (sequence.state === 'ACTIVE') profileIds.add(sequence.organizationId);
    cursor = page.nextCursor;
  } while (cursor);
  const userIds = new Set<string>();
  for (const profileId of profileIds) for (const member of await store.memberships.listByOrganization(profileId)) userIds.add(member.userId);

  for (const userId of userIds) {
    try {
      const user = await store.users.getById(userId);
      if (!user || user.status !== 'ACTIVE') continue;
      // Collections sends its steps through Remind: the person needs customer reminders (flag or their grant).
      if (!(await featureOnFor(store, userId, 'customer_reminders', deps.customerReminders === true))) continue;
      // The person's reminder switch for money owed to them, and their days off.
      const prefs = resolveReminderPrefs(await store.reminders.prefsOf(userId));
      if (!prefs.kinds.owed) continue;
      if ((await store.pushDevices.listLive(userId, now)).length === 0) continue;
      const due = await collectionsDueToday(store, userId, now, { skipQuiet: true });
      const top = due.profiles[0];
      if (!top) continue;
      const organization = await store.organizations.getById(top.organizationId);
      if (!organization || prefs.daysOff.includes(localClock(organization.timezone, now).weekday)) continue;
      if (!(await store.collectionPushLog.claim(userId, todayIn(organization.timezone, now), now))) continue;
      summary.people += 1;
      const route = `/p/${top.organizationId}/home?item=collection_steps_due`;
      const result = await push.notifyUser(userId, { kind: 'collections_due', vars: { count: due.count }, data: { profileId: top.organizationId, route } }, now);
      if (result.sent > 0) {
        summary.sent += 1;
        // MUT-2860: a push to the store reviewers, or about their business, is not counted.
        if (!isReviewerEmail(user.email)) silentFor(top.organizationId, () => events.emit('collection_push_sent', { count_bucket: countBucket(due.count) }));
      } else if (result.failed > 0) summary.failed += 1;
    } catch (err) {
      summary.failed += 1;
      deps.onError?.(err);
    }
  }
  return summary;
}
