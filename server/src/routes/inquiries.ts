import { createRoute, type z, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { gateAnswer } from '../auth/billing-gate.js';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { identityIdempotent } from '../idempotency.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { askAboutRecord, closeInquiry, type InquiryDeps } from '../support/inquiries.js';
import { inquirySideOf } from '../support/kinds/document-inquiry.js';
import type { ThreadAccess } from '../support/kinds/policy.js';
import { inquiryKey, type ConversationThreadRecord, type InquirySubject, type SupportChannel } from '../support/records.js';
import { conversationAccess, ownedOrganizationsOf } from '../support/threads.js';
import { PERSON } from './security.js';
import { AskInquiryRequestSchema, ClientThreadMessageParamSchema, ClientThreadParamSchema, InquiryListSchema, InquirySubjectQuerySchema, ProfileInquiryQuerySchema, ThreadDetailSchema, ThreadWriteResponseSchema } from './thread-schemas.js';

/**
 * MUT-1563 (epic MUT-1561, ADR-747): questions about one record.
 *   POST /v1/clients/{profileId}/inquiries               ask, or add a reason to the open question (Idempotency-Key)
 *   GET  /v1/clients/{profileId}/inquiries?subjectType=&subjectId=   the record's questions, newest first
 *   POST /v1/clients/{profileId}/inquiries/{id}/close    close it
 *   GET  /v1/inquiries?profileId=&subjectType=&subjectId=            the same for an owner
 * Answers, files and reads go through the thread routes. All 404 while DOCUMENT_INQUIRIES is off (app.ts).
 */
export const INQUIRY_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/clients/:profileId/inquiries', 'GET /v1/clients/:profileId/inquiries', 'POST /v1/clients/:profileId/inquiries/:id/close', 'GET /v1/inquiries']);

export interface InquiryRouteTools {
  store: LedgerStore;
  baseStore: LedgerStore;
  deps: InquiryDeps;
  dispatchSoon: (now: Date) => void;
  accountantId: (c: Context<AppEnv>) => Promise<string>;
  channelOf: (c: Context<AppEnv>) => SupportChannel;
  detailOf: (thread: ConversationThreadRecord, access: ThreadAccess, userId: string) => Promise<z.infer<typeof ThreadDetailSchema>>;
}

const SINCE = 'Since 1.562.0-mut1563.';
const error = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ok = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const personErrors = { 401: error('No valid session'), 404: error('Not found') };
const notFound = () => new ApiError('NOT_FOUND', 'Not found');

export function registerInquiryRoutes(app: OpenAPIHono<AppEnv>, tools: InquiryRouteTools): void {
  const { store, baseStore, deps } = tools;

  async function listOf(c: Context<AppEnv>, organizationId: string, subject: InquirySubject, side: ThreadAccess['side']) {
    const { user } = c.get('identity');
    const now = c.get('now')();
    const threads = await store.support.inquiriesOf(organizationId, subject);
    return Promise.all(
      threads.map(async (t) => {
        const { thread, access } = await conversationAccess(deps, t.id, user.id, now);
        if (access.side !== side) throw notFound();
        return tools.detailOf(thread, access, user.id);
      }),
    );
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/inquiries',
      tags: ['Accountant threads'],
      summary: 'Ask a client about one record (MUT-1563)',
      description:
        `An expense, an issued document, an invoice issued elsewhere or a Received the accountant can read; otherwise 404. At least one reason or a line. One open question per record: 201 when it was opened now, 200 when this was added to the open one (nothing counted). A new one counts 1 of the month's messages with the sends (409 PLAN_LIMIT) and is exempt from the starter cadence; 60 an hour (429 INQUIRY_RATE). A client with an unpaid bill is asked too (since 1.709.0-mut2869); a locked one is 402 SUBSCRIPTION_LAPSED. ${SINCE}`,
      security: PERSON,
      middleware: [identityIdempotent(store, 'clients.inquiries.ask')] as const,
      request: { params: ClientThreadParamSchema, body: { required: true, content: { 'application/json': { schema: AskInquiryRequestSchema } } } },
      responses: { 200: ok('Added to the open question', ThreadWriteResponseSchema), 201: ok('Asked', ThreadWriteResponseSchema), ...personErrors, 403: error('THREAD_BLOCKED'), 409: error('PLAN_LIMIT or INQUIRY_CLOSED'), 422: error('VALIDATION_FAILED'), 429: error('RATE_LIMITED') },
    }),
    async (c) => {
      const accountantUserId = await tools.accountantId(c);
      const { user } = c.get('identity');
      const now = c.get('now')();
      const { subjectType, subjectId, reasons, text } = c.req.valid('json');
      const { profileId } = c.req.valid('param');
      if ((await inquirySideOf(deps.resolver, profileId, now)).has(accountantUserId)) await gateAnswer(c, baseStore, profileId);
      const asked = await askAboutRecord(deps, {
        accountantUserId,
        organizationId: profileId,
        subject: { type: subjectType, id: subjectId },
        reasons,
        text,
        locale: user.locale as UserLocale,
        channel: tools.channelOf(c),
        now,
        requestId: c.get('requestId'),
        canUpgrade: c.get('planCheckout') ?? false,
        retryAfter: (seconds) => c.header('Retry-After', String(seconds)),
      });
      tools.dispatchSoon(now);
      const detail = await tools.detailOf(asked.thread, { side: 'accountant', write: 'open' }, user.id);
      return c.json({ message: detail.messages.find((m) => m.id === asked.message.id)!, deferredUntil: asked.deferredUntil?.toISOString() ?? null, thread: detail }, asked.created ? 201 : 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/inquiries',
      tags: ['Accountant threads'],
      summary: "One record's questions, for its accountant (MUT-1563)",
      description: `Newest first, each with its messages. 404 off the client's accountant side. ${SINCE}`,
      security: PERSON,
      request: { params: ClientThreadParamSchema, query: InquirySubjectQuerySchema },
      responses: { 200: ok('The questions', InquiryListSchema), ...personErrors, 422: error('VALIDATION_FAILED') },
    }),
    async (c) => {
      const accountantUserId = await tools.accountantId(c);
      const { profileId } = c.req.valid('param');
      const { subjectType, subjectId } = c.req.valid('query');
      if (!(await inquirySideOf(deps.resolver, profileId, c.get('now')())).has(accountantUserId)) throw notFound();
      return c.json({ inquiries: await listOf(c, profileId, { type: subjectType, id: subjectId }, 'accountant') }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/inquiries/{id}/close',
      tags: ['Accountant threads'],
      summary: 'Close a question (MUT-1563)',
      description: `The accountant side only; nothing is pushed. A write afterwards answers 409 INQUIRY_CLOSED, as closing it twice does; asking about the record again opens a new one. ${SINCE}`,
      security: PERSON,
      request: { params: ClientThreadMessageParamSchema },
      responses: { 200: ok('Closed', ThreadDetailSchema), ...personErrors, 409: error('INQUIRY_CLOSED') },
    }),
    async (c) => {
      const userId = await tools.accountantId(c);
      const { profileId, id } = c.req.valid('param');
      const now = c.get('now')();
      const { thread, access } = await conversationAccess(deps, id, userId, now);
      if (access.side !== 'accountant' || thread.kind !== 'document_inquiry' || thread.organizationId !== profileId) throw notFound();
      await gateAnswer(c, baseStore, profileId);
      const closed = await closeInquiry(deps, thread, { userId, now, requestId: c.get('requestId') });
      return c.json(await tools.detailOf(closed, access, userId), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/inquiries',
      tags: ['Accountant threads'],
      summary: "One record's questions, for its owner (MUT-1563)",
      description: `Newest first, each with its messages. An owner of the profile; anyone else gets 404. ${SINCE}`,
      security: PERSON,
      request: { query: ProfileInquiryQuerySchema },
      responses: { 200: ok('The questions', InquiryListSchema), ...personErrors, 422: error('VALIDATION_FAILED') },
    }),
    async (c) => {
      const { profileId, subjectType, subjectId } = c.req.valid('query');
      if (!(await ownedOrganizationsOf(baseStore, c.get('identity').user.id)).includes(profileId)) throw notFound();
      return c.json({ inquiries: await listOf(c, profileId, { type: subjectType, id: subjectId }, 'client') }, 200);
    },
  );
}

/**
 * A page's rows with their open question (`openInquiry`), in one query for the page; the rows as they are while the
 * feature is off. `subjectOf` names the record a row is about, or null when nothing can be asked about it.
 */
export async function withOpenInquiries<T extends object>(c: Context<AppEnv>, store: Pick<LedgerStore, 'support'>, organizationId: string, rows: readonly T[], subjectOf: (row: T) => InquirySubject | null): Promise<Array<T & { openInquiry?: { threadId: string; state: 'open' | 'answered' } }>> {
  const auth = c.get('auth');
  if (!c.get('documentInquiries') || auth?.kind !== 'session') return [...rows];
  const open = await store.support.openInquiriesFor(organizationId, rows.flatMap((r) => subjectOf(r) ?? []));
  return rows.map((row) => {
    const subject = subjectOf(row);
    const openInquiry = subject ? open.get(inquiryKey(subject)) : undefined;
    return openInquiry ? { ...row, openInquiry } : row;
  });
}
