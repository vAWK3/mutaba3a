import { deskGrantsOf } from '../accountants/office.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { RequestForOffice } from './records.js';

/**
 * MUT-2694 (epic MUT-1840): the requests that wait for an accountant's office, on Waiting for you across its clients. The
 * page runs on the guarded store and gets this and nothing else of them: only of the clients it names, and only of the
 * office the person's live grant on each goes through.
 */
export type OfficeRequestsReader = (userId: string, clientIds: readonly string[], limit: number) => Promise<RequestForOffice[]>;
export const officeRequestsReader = (store: LedgerStore, officeOn: boolean): OfficeRequestsReader => async (userId, clientIds, limit) => {
  const mine = new Set(clientIds);
  const grants = await deskGrantsOf(store, userId, officeOn);
  const clients = grants.flatMap((g) => (g.status === 'ACTIVE' && g.officeOrganizationId && mine.has(g.organizationId) ? [{ organizationId: g.organizationId, askingOrganizationId: g.officeOrganizationId }] : []));
  // Two grants of one office on one client are one pair.
  return store.documentRequests.waitingForOffice([...new Map(clients.map((c) => [`${c.organizationId}:${c.askingOrganizationId}`, c])).values()], limit);
};

export type OfficeReason = 'DECLINED' | 'TO_REVIEW' | 'NOT_DELIVERED';
/** One row a request, so one reason: the end of it first, then what came, then what did not go out. */
export function officeReasonOf({ request, toReview }: RequestForOffice): OfficeReason {
  if (request.status === 'DECLINED' && request.declineSeenAt === null) return 'DECLINED';
  return toReview > 0 ? 'TO_REVIEW' : 'NOT_DELIVERED';
}
