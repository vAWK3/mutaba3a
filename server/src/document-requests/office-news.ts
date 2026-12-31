import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor } from '../client-records/service.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { EventPush } from '../push/event-push.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import type { DocumentRequestRecord, OfficeNews } from './records.js';

/**
 * MUT-2696 (ADR-817): a request is answered: everything arrived, or it was declined. The person who asked hears it once in
 * the request's life, while they may still open it. The client's name and ids only: never a document's name or the reason.
 */
export interface OfficeAccess {
  /** Beneath the guard. */
  store: LedgerStore;
  plan: AccountantPlanConfig;
  officeOn: boolean;
}

/** The client, while this person opens the request by the rule its page asks (`requestDoor`); else null. */
async function clientOf({ store, plan, officeOn }: OfficeAccess, userId: string, request: DocumentRequestRecord, now: Date): Promise<Organization | null> {
  try {
    const grant = await clientDoor(store, store, plan, userId, request.organizationId, now, officeOn);
    return grant.officeOrganizationId === request.askingOrganizationId ? await store.organizations.getById(request.organizationId) : null;
  } catch (err) {
    if (err instanceof ApiError) return null;
    throw err;
  }
}

/** The bell's row: the client's name while the person may still open the request, else null and no row. */
export type AnsweredRequestReader = (userId: string, profileId: string, requestId: string, now: Date) => Promise<string | null>;
export const answeredRequestReader = (access: OfficeAccess): AnsweredRequestReader => async (userId, profileId, requestId, now) => {
  const request = await access.store.documentRequests.getForClient(profileId, requestId);
  return request ? ((await clientOf(access, userId, request, now))?.name ?? null) : null;
};

const answeredKey = (requestId: string, userId: string) => `document-answered:${requestId}:${userId}`;
/** The request a bell row came from. */
export const answeredRequestIdOf = (eventKey: string): string | null => {
  const [prefix, requestId] = eventKey.split(':');
  return prefix === 'document-answered' && requestId ? requestId : null;
};

export interface OfficeTeller {
  /** The person who asked, once. Never throws. */
  tell(request: DocumentRequestRecord, news: OfficeNews): Promise<void>;
}

export function createOfficeTeller(deps: OfficeAccess & { eventPush: EventPush; logger: Pick<Logger, 'warn'>; now: () => Date }): OfficeTeller {
  return {
    async tell(request, news) {
      const userId = request.createdByUserId;
      if (!userId) return;
      try {
        const at = deps.now();
        const client = await clientOf(deps, userId, request, at);
        if (!client) return;
        await deps.eventPush.send(
          userId,
          'document_request_answered',
          {
            eventKey: answeredKey(request.id, userId),
            data: { requestId: request.id, profileId: request.organizationId },
            names: { client: client.name },
            vars: { declined: news === 'DECLINED' ? 1 : 0 },
            subjectRef: news,
            collapseKey: `document_request_answered:${request.id}`,
            once: true,
          },
          at,
        );
      } catch (err) {
        deps.logger.warn({ err, event: 'document_request_office_not_told', documentRequestId: request.id }, 'document request: the person who asked was not told');
      }
    },
  };
}
