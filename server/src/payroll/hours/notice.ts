import { routedAccountantsOf } from '../../accountants/alert-routing.js';
import type { ServerEvents } from '../../analytics/server-events.js';
import type { Logger } from '../../logger.js';
import type { EventPush } from '../../push/event-push.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { mayReadHours, readersThrough } from './readers.js';
import { businessName } from '../../business-brand/names.js';

/**
 * MUT-2575 (ADR-780): the hours for a month are in. A push and a bell row with the client's name and the month, never an
 * employee, a figure or what changed. It goes to whoever the client's alerts go to (their manager, else the office's owners)
 * when they may read the hours; when none of them may, to everyone who may, so a month never arrives unheard.
 */
const KIND = 'payroll_hours_filed';
/** A later version, or the rest of a large month, inside this time tells the same person nothing more. */
const QUIET_MS = 24 * 3_600_000;
/** More bell rows than anybody gets in a day. */
const DAY_ROWS = 1_000;

export interface HoursNoticeDeps {
  /** Beneath the guard. */
  store: LedgerStore;
  eventPush: EventPush;
  officeOn: boolean;
  events: ServerEvents;
  logger: Pick<Logger, 'warn'>;
}

export type HoursNotice = (filed: { organization: Organization; month: string; grantId: string }, now: Date) => Promise<void>;

export function createHoursNotice({ store, eventPush, officeOn, events, logger }: HoursNoticeDeps): HoursNotice {
  async function recipients(organization: Organization, grantId: string): Promise<string[]> {
    const routed: string[] = [];
    for (const { userId } of await routedAccountantsOf(store, organization.id)) if (await mayReadHours(store, userId, organization, grantId, officeOn)) routed.push(userId);
    return routed.length > 0 ? routed : readersThrough(store, organization, grantId, officeOn);
  }

  async function tell(userId: string, organization: Organization, month: string, now: Date): Promise<void> {
    const today = await store.notifications.recentOf(userId, new Date(now.getTime() - QUIET_MS), DAY_ROWS);
    if (today.some((r) => r.kind === KIND && r.profileId === organization.id && r.subjectRef === month)) return;
    const result = await eventPush.send(
      userId,
      KIND,
      {
        // Two calls at once ask for the same key, and only one of them gets it (`once`).
        eventKey: `payroll-hours:${organization.id}:${month}:${Math.floor(now.getTime() / QUIET_MS)}:${userId}`,
        data: { profileId: organization.id, month },
        names: { client: await businessName(store, organization, (await store.users.getById(userId))?.locale ?? 'ar') },
        vars: { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) },
        subjectRef: month,
        // Two months of one client are two notifications.
        collapseKey: `${KIND}:${organization.id}:${month}`,
        once: true,
      },
      now,
    );
    if (result.status === 'skipped' && result.reason === 'repeat') return;
    events.emit('payroll_hours_notice_sent', { channel: 'bell' });
    if (result.status === 'sent') events.emit('payroll_hours_notice_sent', { channel: 'push' });
  }

  /** After the filing is stored, which stands whatever happens here: Waiting for you has the month either way. */
  return async ({ organization, month, grantId }, now) => {
    try {
      for (const userId of await recipients(organization, grantId)) await tell(userId, organization, month, now);
    } catch (err) {
      logger.warn({ err, organizationId: organization.id }, 'payroll hours: the accountant was not told');
    }
  };
}
