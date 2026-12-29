import { profileLocked } from '../auth/billing-gate.js';
import type { Logger } from '../logger.js';
import { ownsProfile } from '../personal-profile.js';
import type { EventPush } from '../push/event-push.js';
import type { LedgerStore } from '../repositories/ports.js';
import { isAnswered, type AnsweredOffices } from './client-side.js';
import type { ClientNews, DocumentRequestRecord } from './records.js';

/**
 * MUT-2687: tells a client's owners in MTB3A what an office asks of them, beside Makhzan's email. The office's name and
 * ids only: never a document's name, which may say what the business is asked about on a lock screen.
 */
export interface ClientTeller {
  /** Each owner once. Never throws. */
  tell(request: DocumentRequestRecord, news: ClientNews): Promise<void>;
  /** This office's clients answer in MTB3A, an owner has it on a phone, and the business is not locked. */
  reaches(organizationId: string, officeId: string): Promise<boolean>;
}

export interface ClientTellerDeps {
  store: LedgerStore;
  eventPush: EventPush;
  logger: Pick<Logger, 'warn'>;
  now: () => Date;
  /** BILLING_GATE: a locked business opens nothing, so it is not told and does not count as reached. */
  billingGate: boolean;
  /** MUT-1851: no other office's requests are told, and none counts as reached. */
  offices: AnsweredOffices;
}

export function createClientTeller({ store, eventPush, logger, now, billingGate, offices }: ClientTellerDeps): ClientTeller {
  /** The profile's owners, none while it is locked. */
  async function ownersOf(organizationId: string): Promise<string[]> {
    const organization = await store.organizations.getById(organizationId);
    if (!organization || (await profileLocked(store, organization, now(), billingGate))) return [];
    return (await store.memberships.listOwnersOf([organizationId])).filter((o) => ownsProfile(organization, o.userId, 'OWNER')).map((o) => o.userId);
  }
  return {
    async tell(request, news) {
      if (!isAnswered(offices, request.askingOrganizationId)) return;
      try {
        const [owners, office] = await Promise.all([ownersOf(request.organizationId), store.organizations.getById(request.askingOrganizationId)]);
        if (!office) return;
        const at = now();
        for (const userId of owners) {
          await eventPush.send(
            userId,
            news === 'SENT_BACK' ? 'document_sent_back' : 'document_request',
            {
              eventKey: `${request.id}:${request.snapshot.told?.at ?? at.toISOString()}:${userId}`,
              data: { requestId: request.id, profileId: request.organizationId },
              names: { office: office.name },
              ...(news === 'REMINDED' ? { vars: { reminder: 1 } } : {}),
              collapseKey: `document_request:${request.id}`,
            },
            at,
          );
        }
      } catch (err) {
        logger.warn({ err, event: 'document_request_client_not_told', documentRequestId: request.id }, 'document request: the client was not told in MTB3A');
      }
    },
    async reaches(organizationId, officeId) {
      if (!isAnswered(offices, officeId)) return false;
      const at = now();
      for (const userId of await ownersOf(organizationId)) if ((await store.pushDevices.countLive(userId, at)) > 0) return true;
      return false;
    },
  };
}
