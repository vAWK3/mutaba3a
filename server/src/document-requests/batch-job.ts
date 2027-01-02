import { officeClientGrant } from '../accountants/office.js';
import { readOnlyAmong } from '../auth/billing-gate.js';
import type { BackgroundJob } from '../background/records.js';
import type { JobHandler } from '../background/runner.js';
import { makhzanOn } from '../business-papers/custom-types.js';
import { MakhzanRefused, MakhzanUnavailable } from '../makhzan/client.js';
import type { NewRequestItem, UploadDocumentType } from '../makhzan/contract.js';
import type { LedgerStore, UserRecord } from '../repositories/ports.js';
import { auditAsk, clientContact, nameFor, officeLook } from './asking.js';
import type { AskedDocument, BatchClientRecord, BatchRecord, HeldReason, NotSentReason } from './batches.js';
import type { DocumentRequests } from './service.js';

/**
 * MUT-2689 (ADR-802): sends a batch, one client a step, through the same `send` as a single request. A request's id comes
 * from the batch and the client, so a step that runs twice asks once. The address is read when the client is asked: the
 * job, the batch and its clients hold none. A link and code made for a client without an email are not even read here; the
 * office makes them again on that client's request.
 */
export const BATCH_JOB = 'document_request_batch' as const;
export const batchJobInput = (batchId: string) => ({ batchId });

/** Makhzan silent this many times in a row (a minute, two, four between) holds the rest back, before the runner gives the job up. */
const TRIES = 4;

export interface BatchJobDeps {
  store: LedgerStore;
  requests: DocumentRequests;
  /** ACCOUNTANT_OFFICE and ACCOUNTANT_WRITE, as the routes read them. */
  accountantOffice: boolean;
  accountantWrite: boolean;
  /** BILLING_GATE. */
  billingGate: boolean;
}

export const itemOf = ({ documentType, typeId, name }: AskedDocument): NewRequestItem =>
  documentType !== 'custom' ? { kind: 'UPLOAD', documentType: documentType as UploadDocumentType } : typeId ? { kind: 'UPLOAD', documentType: 'custom', typeId } : { kind: 'UPLOAD', documentType: 'custom', name: name! };

type Outcome = { asked: true } | { notSent: NotSentReason } | { held: HeldReason };

export function batchHandler({ store, requests, accountantOffice, accountantWrite, billingGate }: BatchJobDeps): JobHandler {
  const { logger, now } = requests.deps;

  /** Whoever asks still works this client, and may write there. */
  async function senderOf(batch: BatchRecord, client: BatchClientRecord): Promise<UserRecord | null> {
    if (!client.userId || !accountantWrite) return null;
    const [user, grant] = await Promise.all([store.users.getById(client.userId), accountantOffice ? officeClientGrant(store, client.userId, client.organizationId) : store.accountantGrants.findActive(client.userId, client.organizationId)]);
    return user && grant?.canWrite && grant.officeOrganizationId === batch.organizationId ? user : null;
  }

  async function ask(batch: BatchRecord, client: BatchClientRecord, job: BackgroundJob): Promise<Outcome> {
    const officeId = batch.organizationId;
    const [user, organization, business] = await Promise.all([senderOf(batch, client), store.organizations.getById(client.organizationId), officeLook(store, officeId, client.language)]);
    if (!user || !organization || !business) return { notSent: 'ACCESS_ENDED' };
    const contact = await clientContact(store, organization);
    try {
      const result = await requests.send({
        id: client.requestId,
        organizationId: organization.id,
        officeId,
        userId: user.id,
        request: {
          sentBy: { id: user.id, name: nameFor(user.displayName, 'MTB3A') },
          business,
          language: client.language,
          recipient: { name: nameFor(contact.name, nameFor(organization.name, 'MTB3A')), ...(contact.email ? { email: contact.email } : {}) },
          ...(batch.dueOn ? { dueOn: batch.dueOn } : {}),
          items: batch.documents.map(itemOf),
        },
      });
      if (result.kind === 'conflict') return { notSent: 'NOT_CONFIRMED' };
      await auditAsk(store.audit, { organizationId: organization.id, officeId, userId: user.id, officeOn: accountantOffice, action: 'sent', documentRequestId: result.request.id, metadata: { documents: batch.documents.length, delivery: result.request.byEmail ? 'EMAIL' : 'LINK', batchId: batch.id }, requestId: null, once: true });
      return { asked: true };
    } catch (err) {
      const code = err instanceof MakhzanRefused ? err.code : null;
      if (code === 'MONTHLY_LIMIT') return { held: 'MONTHLY_LIMIT' };
      if (code === 'NOT_ENTITLED') return { held: 'REQUESTS_OFF' };
      if (err instanceof MakhzanUnavailable || code === 'RATE_LIMITED' || code === 'IDEMPOTENCY_IN_FLIGHT') {
        if (job.attempts + 1 < TRIES) throw err;
        return { held: 'MAKHZAN_UNAVAILABLE' };
      }
      if (!code) throw err;
      logger.warn({ event: 'document_request_batch_refused', batchId: batch.id, documentRequestId: client.requestId, code }, 'makhzan refused a request of a batch');
      if (code === 'TYPE_NOT_OFFERED') return { notSent: 'TYPE_NOT_OFFERED' };
      // Makhzan holds a request under this id that differs from this one (an address changed between two tries). Its
      // event brings it here, and the next try finds it.
      return { notSent: code.startsWith('IDEMPOTENCY_') ? 'NOT_CONFIRMED' : 'REFUSED' };
    }
  }

  return {
    concurrency: 2,
    async step(job) {
      const finished = { done: true, cursor: null, progress: null };
      const { batchId } = job.input as ReturnType<typeof batchJobInput>;
      const batches = store.documentRequestBatches;
      const batch = await batches.get(job.organizationId, batchId);
      const client = batch && !batch.heldReason ? await batches.nextWaiting(batchId) : null;
      if (!batch || !client) return finished;
      // MUT-2869: the office asks, so its bill decides and never the client's. Unpaid, the rest waits for a retry.
      if ((await readOnlyAmong(store, [batch.organizationId], { now: now(), enforced: billingGate })).size > 0) return finished;
      const outcome: Outcome = (await makhzanOn(store, batch.organizationId, now())) ? await ask(batch, client, job) : { held: 'REQUESTS_OFF' };
      if ('held' in outcome) {
        await batches.hold(batchId, outcome.held);
        return finished;
      }
      await batches.settle(batchId, client.organizationId, 'asked' in outcome ? { state: 'ASKED' } : { state: 'NOT_SENT', reason: outcome.notSent });
      return { ...finished, done: false };
    },
  };
}
