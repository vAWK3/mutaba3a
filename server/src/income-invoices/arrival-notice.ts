import { refOfId } from '../expenses/approval-notices.js';
import type { Logger } from '../logger.js';
import type { EventPush } from '../push/event-push.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2523 (epic MUT-2509, ADR-781): the owners are told once when invoice copies arrive by email, not for each file. As
 * questions about a document are grouped (MUT-1563): the count is the emailed copies of the last 15 minutes still to
 * review, the phone's notification is replaced (the kind and profile), and the bell keeps one row. A file the person adds
 * themselves never comes here. No supplier, number or amount leaves: the profile's id and a count.
 */
export const ARRIVAL_WINDOW_MS = 15 * 60_000;
/** The most copies one window counts. */
const COUNTED = 200;

export interface ArrivalNoticeDeps {
  store: Pick<LedgerStore, 'incomeInvoices' | 'memberships' | 'notifications'>;
  eventPush: EventPush;
  logger: Pick<Logger, 'warn'>;
}

/** Copies were filed from an email at `at`. Never fails the filing. */
export type ArrivalNotice = (organizationId: string, at: Date) => Promise<void>;

export function createArrivalNotice({ store, eventPush, logger }: ArrivalNoticeDeps): ArrivalNotice {
  return async (organizationId, at) => {
    try {
      const since = new Date(at.getTime() - ARRIVAL_WINDOW_MS);
      const { items } = await store.incomeInvoices.list(organizationId, { status: 'TO_REVIEW' }, { cursor: null, limit: COUNTED });
      const count = items.filter((i) => i.source === 'EMAIL' && i.createdAt > since).length;
      if (count === 0) return;
      for (const owner of await store.memberships.listOwnersOf([organizationId])) {
        const open = (await store.notifications.recentOf(owner.userId, since, 50)).find((r) => r.kind === 'invoices_arrived' && r.profileId === organizationId);
        const eventKey = open?.eventKey ?? `invoices:${refOfId(organizationId)}:${Math.floor(at.getTime() / ARRIVAL_WINDOW_MS)}`;
        await eventPush.send(owner.userId, 'invoices_arrived', { eventKey, data: { profileId: organizationId }, vars: { count }, subjectRef: String(count), replaceBell: true }, at);
      }
    } catch (err) {
      logger.warn({ err, event: 'arrival_notice_failed' }, 'arrival notice not sent');
    }
  };
}
