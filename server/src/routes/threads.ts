import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { readableBooksOf, type ResolverDeps } from '../accountant-messages/recipients.js';
import { gateBusinessWrite } from '../auth/billing-gate.js';
import type { AppEnv } from '../auth/middleware.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { identityIdempotent } from '../idempotency.js';
import type { Logger } from '../logger.js';
import type { FileSourceRegistry } from '../support/file-sources.js';
import type { PushService } from '../push/service.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import type { RateLimiter } from '../rate-limit.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { clientSideOf } from '../support/kinds/accountant.js';
import type { ThreadLimiters } from '../support/kinds/accountant-rules.js';
import type { ThreadEvents } from '../support/kinds/events.js';
import type { ThreadAccess } from '../support/kinds/policy.js';
import type { ConversationKind, ConversationThreadRecord, InquirySubjectType, SupportChannel, SupportMessageRecord } from '../support/records.js';
import { attachFromSource, completeThreadFile, downloadThreadFile, FILE_SOURCE_PAGE_DEFAULT, listThreadFileSources, startThreadFile, threadFileView, type ThreadFileDeps, type ThreadFileView } from '../support/thread-files.js';
import { clientOpensThread, conversationAccess, findPairThread, markThreadSeen, openPairThread, ownedOrganizationsOf, setAccountantBlock, startableOf, writeInThread } from '../support/threads.js';
import { registerInquiryRoutes, INQUIRY_ENDPOINTS } from './inquiries.js';
import { fileAnswerAsReceipt, type AnswerReceiptOptions } from '../support/inquiry-receipt.js';
import { subjectExists, type InquirySubjectDeps } from '../support/inquiry-subjects.js';
import type { InquiryDeps } from '../support/inquiries.js';
import { inquiryStateOf } from '../support/kinds/document-inquiry.js';
import { PERSON } from './security.js';
import {
  AccountantBlockParamSchema,
  ClientThreadFileParamSchema,
  FileSourcePageSchema,
  FileSourceQuerySchema,
  ThreadFileFromSourceRequestSchema,
  ThreadFileDownloadQuerySchema,
  ThreadFileDownloadSchema,
  ThreadFileParamSchema,
  ThreadFileSchema,
  ThreadFileUploadRequestSchema,
  ThreadFileUploadResponseSchema,
  AccountantBlockSchema,
  AccountantInboxQuerySchema,
  AccountantInboxSchema,
  ClientThreadMessageParamSchema,
  ClientThreadParamSchema,
  StartThreadRequestSchema,
  ThreadDetailSchema,
  ThreadIdParamSchema,
  ThreadListQuerySchema,
  ThreadListSchema,
  ClientThreadMessageRequestSchema,
  ThreadMessageRequestSchema,
  ThreadWriteResponseSchema,
} from './thread-schemas.js';

/**
 * MUT-1711 (MUT-1427 S1, epic MUT-1403, ADR-508): accountant-client conversations, on the support thread model.
 *
 * The client (an owner of the profile; a person's session):
 *   GET  /v1/threads?profileId=&cursor=        the profile's conversations, latest first, and the accountants to start one with
 *   POST /v1/threads                            start (or get) the conversation with one accountant, by grant (MUT-1732)
 *   GET  /v1/threads/{id}                       one, with its messages
 *   POST /v1/threads/{id}/messages              write (Idempotency-Key); 409 THREAD_ENDED once the accountant's access ended
 *   POST /v1/threads/{id}/seen                  read up to now (idempotent)
 *   POST /v1/threads/{id}/files                 MUT-1714: start a file upload (pdf, jpeg, png, 10 MB): a signed PUT URL
 *   POST /v1/threads/{id}/files/{fileId}/complete   verify the upload (READY); then send it with `fileId` on a message
 *   GET  /v1/threads/{id}/files/{fileId}/download   a signed URL, only once the scan says clean
 *   GET  /v1/threads/{id}/file-sources          MUT-1999: documents already in MTB3A the person can send (scan-clean)
 *   POST /v1/threads/{id}/files/from-source     MUT-1999: one of them as a READY thread file, to send as `fileId`
 *   POST|DELETE /v1/me/accountant-message-blocks/{accountantUserId}   block / unblock one accountant (Idempotency-Key)
 * The accountant (under /v1/clients, ADR-343; an ACTIVE grant and the book readable, else 404):
 *   GET  /v1/clients/threads                    the inbox over every client: unread first, then latest
 *   GET  /v1/clients/{profileId}/threads        the pair's thread with its messages (404 when none yet)
 *   POST /v1/clients/{profileId}/threads        open it (or get it) (Idempotency-Key)
 *   POST /v1/clients/{profileId}/threads/{id}/messages   write (Idempotency-Key); 403 THREAD_BLOCKED, 429 cadence or rate
 *   POST /v1/clients/{profileId}/threads/{id}/seen       read up to now
 *   POST /v1/clients/{profileId}/threads/{id}/files, …/files/{fileId}/complete, …/files/{fileId}/download   MUT-1714: as the client's
 * Someone else's thread is 404, never 403 (ADR-470 d2). Every route answers 404 while ACCOUNTANT_THREADS is off (app.ts's
 * dark-launch table, before auth), and in the portal's local mode, which registers none of them.
 */
export const THREAD_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/threads',
  'POST /v1/threads',
  'GET /v1/threads/:id',
  'POST /v1/threads/:id/messages',
  'POST /v1/threads/:id/seen',
  'POST /v1/threads/:id/files',
  'POST /v1/threads/:id/files/:fileId/complete',
  'GET /v1/threads/:id/files/:fileId/download',
  'GET /v1/threads/:id/file-sources',
  'POST /v1/threads/:id/files/from-source',
  'POST /v1/me/accountant-message-blocks/:accountantUserId',
  'DELETE /v1/me/accountant-message-blocks/:accountantUserId',
  'GET /v1/clients/threads',
  'GET /v1/clients/:profileId/threads',
  'POST /v1/clients/:profileId/threads',
  'POST /v1/clients/:profileId/threads/:id/messages',
  'POST /v1/clients/:profileId/threads/:id/seen',
  'POST /v1/clients/:profileId/threads/:id/files',
  'POST /v1/clients/:profileId/threads/:id/files/:fileId/complete',
  'GET /v1/clients/:profileId/threads/:id/files/:fileId/download',
  'GET /v1/clients/:profileId/threads/:id/file-sources',
  'POST /v1/clients/:profileId/threads/:id/files/from-source',
  ...INQUIRY_ENDPOINTS,
]);

/** Every endpoint here (the dark-launch switch answers 404 for each while ACCOUNTANT_THREADS is off). */
export const ACCOUNTANT_THREAD_ENDPOINTS: ReadonlySet<string> = THREAD_ORGANIZATION_INDEPENDENT_ROUTES;

export interface ThreadRouteOptions {
  /** The caller's guarded store. */
  store: LedgerStore;
  /** Beneath every guard: owners, grants, devices and mutes of the other side. */
  baseStore: LedgerStore;
  accountantPlan?: AccountantPlanConfig;
  push: PushService;
  limiters: ThreadLimiters;
  events: ThreadEvents;
  logger: Logger;
  /** A write starts a delivery run at once (fire and forget); the minute job is the backstop. */
  dispatchSoon: (now: Date) => void;
  /** MUT-1714: where the files' bytes live; null (no bucket) answers 503 on the file routes. */
  storage: AttachmentStorage | null;
  urlTtlSeconds: number;
  /** MUT-56: false while ATTACHMENT_SCAN is off. */
  scanning: boolean;
  /** MUT-1999: the documents a message can carry besides an upload (the providers of `file-sources`). */
  sources: FileSourceRegistry;
  sourceLimiter: RateLimiter;
  /** MUT-1563 (DOCUMENT_INQUIRIES, ADR-747): questions about a record. `on: false` = 404, and no list names one. */
  inquiries: { on: boolean; limiter: RateLimiter; subjects: Omit<InquirySubjectDeps, 'store'>; receipts: AnswerReceiptOptions };
}

const LIST_DEFAULT = 20;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonBody = <T extends z.ZodTypeAny>(schema: T) => ({ required: true, content: { 'application/json': { schema } } });
const NOT_FOUND = () => new ApiError('NOT_FOUND', 'Not found');

function encodeCursor(parts: readonly (string | number | boolean)[]): string {
  return Buffer.from(JSON.stringify(parts)).toString('base64url');
}
function decodeCursor(cursor: string | undefined, arity: number): unknown[] | null {
  if (!cursor) return null;
  try {
    const parts = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    if (!Array.isArray(parts) || parts.length !== arity) throw new Error('bad');
    return parts;
  } catch {
    throw new ApiError('VALIDATION_FAILED', 'Invalid cursor');
  }
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function dateOf(value: unknown): Date {
  const date = typeof value === 'string' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw new ApiError('VALIDATION_FAILED', 'Invalid cursor');
  return date;
}
function idOf(value: unknown): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw new ApiError('VALIDATION_FAILED', 'Invalid cursor');
  return value;
}

function channelOf(c: Context<AppEnv>): SupportChannel {
  return c.get('identity').session?.kind === 'device' ? 'ios' : 'web';
}

export function threadRoutes(options: ThreadRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore } = options;
  const app = new OpenAPIHono<AppEnv>();
  const resolver: ResolverDeps = { store: baseStore, ...(options.accountantPlan ? { accountantPlan: options.accountantPlan } : {}), pushEnabled: options.push.enabled };
  const deps: ThreadFileDeps & InquiryDeps = { inquiries: options.inquiries.on, inquiryLimiter: options.inquiries.limiter, subjects: { store: baseStore, ...options.inquiries.subjects }, store, resolver, limiters: options.limiters, events: options.events, logger: options.logger, storage: options.storage, urlTtlSeconds: options.urlTtlSeconds, scanning: options.scanning, sources: options.sources, sourceLimiter: options.sourceLimiter };

  const messageView = (m: SupportMessageRecord, userId: string, file: ThreadFileView | null) => ({
    id: m.id,
    from: m.authorKind === 'accountant' ? ('accountant' as const) : ('client' as const),
    mine: m.authorUserId === userId,
    authorName: m.authorKind === 'accountant' ? m.authorName : null,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
    file,
    ...(m.reasons?.length ? { reasons: m.reasons } : {}),
    ...(m.answerCode ? { answerCode: m.answerCode } : {}),
    ...(m.filedReceiptId ? { filedAsReceipt: true } : {}),
    ...(m.authorKind === 'accountant' && m.authorUserId === userId && m.sendId !== null ? { broadcast: true } : {}),
  });

  /** MUT-1563: the question itself: its state, its reasons and the record as it was when asked. */
  async function inquiryOf(thread: ConversationThreadRecord, messages: readonly SupportMessageRecord[]) {
    if (thread.kind !== 'document_inquiry' || !thread.subjectLabel) return {};
    const subject = { type: thread.subjectType as InquirySubjectType, id: thread.subjectId! };
    const { hasFile: _hasFile, ...label } = thread.subjectLabel;
    void _hasFile;
    return { inquiry: { state: inquiryStateOf(thread, messages), reasons: thread.reasons, subject: { ...subject, exists: await subjectExists(baseStore, thread.organizationId, subject), ...label }, createdAt: thread.createdAt.toISOString(), closedAt: thread.closedAt?.toISOString() ?? null } };
  }

  /** The thread as the caller sees it: the other side's messages after their read make it unread. */
  async function summaryOf(thread: ConversationThreadRecord, access: ThreadAccess, userId: string, messages?: SupportMessageRecord[]) {
    const [list, reads, accountant] = await Promise.all([
      messages ?? store.support.messages(thread.id, { includeNotes: false }),
      store.support.readsOf(userId, [thread.id]),
      thread.counterpartyUserId ? baseStore.users.getById(thread.counterpartyUserId) : Promise.resolve(null),
    ]);
    const seen = reads.get(thread.id);
    const other = access.side === 'client' ? 'accountant' : 'person';
    return {
      id: thread.id,
      kind: thread.kind === 'document_inquiry' ? ('document_inquiry' as const) : ('accountant' as const),
      ...(await inquiryOf(thread, list)),
      profileId: thread.organizationId,
      accountantUserId: thread.counterpartyUserId,
      accountantName: accountant?.displayName ?? (list.findLast((m) => m.authorKind === 'accountant')?.authorName ?? null),
      state: access.write,
      lastMessageAt: thread.lastMessageAt.toISOString(),
      unread: list.some((m) => m.authorKind === other && (!seen || m.createdAt.getTime() > seen.getTime())),
    };
  }

  async function detailOf(thread: ConversationThreadRecord, access: ThreadAccess, userId: string) {
    const [messages, files] = await Promise.all([store.support.messages(thread.id, { includeNotes: false }), store.support.threadFilesOf(thread.id)]);
    const fileOf = (m: SupportMessageRecord) => {
      const f = files.get(m.id);
      return f ? threadFileView(f, options.scanning) : null;
    };
    const youBlocked = access.side === 'client' && thread.counterpartyUserId ? (await baseStore.accountantMessages.blockedAmong(thread.counterpartyUserId, [userId])).has(userId) : undefined;
    const blocked = access.side === 'accountant' ? (await baseStore.accountantMessages.blockedAmong(userId, await clientSideOf(resolver, thread.organizationId))).size > 0 : undefined;
    // MUT-1732: the client's own mute of this accountant (push and email), for the phone's switch.
    const muted = access.side === 'client' && thread.counterpartyUserId ? (await baseStore.accountantMessages.mutedAmong(thread.counterpartyUserId, [userId])).has(userId) : undefined;
    return { ...(await summaryOf(thread, access, userId, messages)), ...(blocked === undefined ? {} : { blocked }), ...(youBlocked === undefined ? {} : { youBlocked }), ...(muted === undefined ? {} : { muted }), messages: messages.filter((m) => m.kind === 'message').map((m) => messageView(m, userId, fileOf(m))) };
  }

  /** The file just sent with a message, as the message shows it. */
  async function sentFileOf(fileId: string | undefined): Promise<ThreadFileView | null> {
    const file = fileId ? await store.support.getThreadFile(fileId) : null;
    return file ? threadFileView(file, options.scanning) : null;
  }

  /** MUT-1563: questions are listed only when asked for, and never while the feature is off. */
  const listedKinds = (asked: readonly ConversationKind[] = ['accountant']): ConversationKind[] => asked.filter((k) => k !== 'document_inquiry' || options.inquiries.on);

  const retryAfterOf = (c: Context<AppEnv>) => (seconds: number) => c.header('Retry-After', String(seconds));

  // ---- the client ----

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/threads',
      tags: ['Accountant threads'],
      summary: "A profile's conversations with its accountants (MUT-1711)",
      description: 'For an owner of the profile; anyone else gets 404. Latest message first; page with `cursor` = `nextCursor`. 404 while ACCOUNTANT_THREADS is off. Since 1.381.0-mut1711.',
      security: PERSON,
      request: { query: ThreadListQuerySchema },
      responses: { 200: { description: 'The conversations', content: { 'application/json': { schema: ThreadListSchema } } }, 401: errorResponse('No valid session'), 404: errorResponse('Not found'), 422: errorResponse('VALIDATION_FAILED') },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, cursor, limit = LIST_DEFAULT, kinds } = c.req.valid('query');
      if (!(await ownedOrganizationsOf(baseStore, user.id)).includes(profileId)) throw NOT_FOUND();
      const parts = decodeCursor(cursor, 2);
      const after = parts ? { lastMessageAt: dateOf(parts[0]), id: idOf(parts[1]) } : null;
      const now = c.get('now')();
      const rows = await store.support.listForProfile({ organizationId: profileId, kinds: listedKinds(kinds), limit: limit + 1, after });
      const page = rows.slice(0, limit);
      const threads = await Promise.all(page.map(async (t) => summaryOf(t, (await conversationAccess(deps, t.id, user.id, now)).access, user.id)));
      const last = page.at(-1);
      // MUT-1732: on the first page, the accountants the client may start a conversation with (no thread with them yet).
      const startable = after ? [] : await startableOf(deps, { organizationId: profileId, existing: await store.support.listForProfile({ organizationId: profileId, limit: 100, after: null }), now });
      return c.json({ threads, nextCursor: rows.length > page.length && last ? encodeCursor([last.lastMessageAt.toISOString(), last.id]) : null, startable }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/threads',
      tags: ['Accountant threads'],
      summary: 'Start the conversation with one of your accountants (MUT-1732)',
      description:
        'For an owner of the profile, on an ACTIVE accountant grant whose accountant can read the books now (`startable` in GET /v1/threads); otherwise 404. One per profile and accountant: 201 when it was opened now (empty), 200 when it was there. Needs an Idempotency-Key. Since 1.382.0-mut1732.',
      security: PERSON,
      middleware: [identityIdempotent(store, 'threads.start')] as const,
      request: { body: jsonBody(StartThreadRequestSchema) },
      responses: {
        200: { description: 'It was there', content: { 'application/json': { schema: ThreadDetailSchema } } },
        201: { description: 'Opened', content: { 'application/json': { schema: ThreadDetailSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, grantId } = c.req.valid('json');
      const now = c.get('now')();
      if ((await ownedOrganizationsOf(baseStore, user.id)).includes(profileId)) await gateBusinessWrite(c, baseStore, profileId);
      const { thread, created } = await clientOpensThread(deps, { userId: user.id, organizationId: profileId, grantId, locale: user.locale as UserLocale, channel: channelOf(c), now, requestId: c.get('requestId') });
      const { access } = await conversationAccess(deps, thread.id, user.id, now);
      return c.json(await detailOf(thread, access, user.id), created ? 201 : 200);
    },
  );

  async function clientThread(c: Context<AppEnv>, id: string) {
    const found = await conversationAccess(deps, id, c.get('identity').user.id, c.get('now')());
    if (found.access.side !== 'client') throw NOT_FOUND();
    return found;
  }

  /** The same, to write in it: the business's own side is a write of the business (MUT-2869). */
  async function clientThreadToWrite(c: Context<AppEnv>, id: string) {
    const found = await clientThread(c, id);
    await gateBusinessWrite(c, baseStore, found.thread.organizationId);
    return found;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/threads/{id}',
      tags: ['Accountant threads'],
      summary: 'One conversation with its messages (MUT-1711)',
      description: 'For an owner of its profile; anyone else gets 404. Reading it does not mark it read (POST …/seen does). Since 1.381.0-mut1711.',
      security: PERSON,
      request: { params: ThreadIdParamSchema },
      responses: { 200: { description: 'The conversation', content: { 'application/json': { schema: ThreadDetailSchema } } }, 401: errorResponse('No valid session'), 404: errorResponse('Not found') },
    }),
    async (c) => {
      const { thread, access } = await clientThread(c, c.req.valid('param').id);
      return c.json(await detailOf(thread, access, c.get('identity').user.id), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/threads/{id}/messages',
      tags: ['Accountant threads'],
      summary: 'Write to the accountant in a conversation (MUT-1711)',
      description:
        'In the accountant\'s app at once; their push goes at once for every message (MUT-1984: no 15-minute cadence; quick follow-ups collapse into one notification per conversation on their phone), held only in quiet hours (`deferredUntil`), and their email at most once per 15 minutes per conversation (since 1.382.0-mut1732). `help` marks an Ask for help on a refused or held issue: the push ignores quiet hours (MUT-1952, ADR-559). `fileId` sends a READY file you uploaded here (`body` may then be empty; 404 for any other file). Needs an Idempotency-Key. 409 THREAD_ENDED once the accountant\'s access ended (the conversation stays, read-only). 429 RATE_LIMITED (reason THREAD_RATE, Retry-After) past 20 an hour in a conversation. Since 1.381.0-mut1711.',
      security: PERSON,
      middleware: [identityIdempotent(store, 'threads.message')] as const,
      request: { params: ThreadIdParamSchema, body: jsonBody(ClientThreadMessageRequestSchema) },
      responses: {
        201: { description: 'Written', content: { 'application/json': { schema: ThreadWriteResponseSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        409: errorResponse('THREAD_ENDED'),
        422: errorResponse('VALIDATION_FAILED'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const { thread, access } = await clientThreadToWrite(c, c.req.valid('param').id);
      const { user } = c.get('identity');
      const now = c.get('now')();
      const { body, help, fileId, answerCode, fileAsReceipt } = c.req.valid('json');
      if (answerCode && !(thread.kind === 'document_inquiry' && thread.reasons.includes('missing_receipt'))) throw new ApiError('VALIDATION_FAILED', 'This answer is for a missing receipt', { field: 'answerCode', reason: 'ANSWER_NOT_OFFERED' });
      const filed = fileAsReceipt && fileId ? await fileAnswerAsReceipt({ ...options.inquiries.receipts, store, storage: options.storage, urlTtlSeconds: options.urlTtlSeconds }, c, thread, access, fileId) : null;
      const written = await writeInThread(deps, thread, access, { userId: user.id, body, fileId, answerCode, ...(filed ? { filedReceiptId: filed.receiptId } : {}), now, requestId: c.get('requestId'), retryAfter: retryAfterOf(c), ...(help ? { help: { code: help.code, requestId: help.requestId ?? null } } : {}) }).catch(async (err: unknown) => {
        // Nothing was sent (closed meanwhile, past the rate): the receipt goes with it, so a retry never files it twice.
        await filed?.undo();
        throw err;
      });
      // MUT-1732: the accountant's push and mail go at once (outside quiet hours). MUT-1984: the push always does, with no 15-minute cadence; an Ask for help ignores quiet hours too.
      options.dispatchSoon(now);
      return c.json({ message: messageView(written.message, user.id, await sentFileOf(fileId)), deferredUntil: written.deferredUntil?.toISOString() ?? null }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/threads/{id}/seen',
      tags: ['Accountant threads'],
      summary: 'Mark a conversation read (MUT-1711)',
      description: 'Up to now, for the caller only (each co-owner has their own unread). Idempotent. Since 1.381.0-mut1711.',
      security: PERSON,
      request: { params: ThreadIdParamSchema },
      responses: { 204: { description: 'Marked' }, 401: errorResponse('No valid session'), 404: errorResponse('Not found') },
    }),
    async (c) => {
      const { thread } = await clientThread(c, c.req.valid('param').id);
      await markThreadSeen(deps, thread, c.get('identity').user.id, c.get('now')());
      return c.body(null, 204);
    },
  );

  // ---- MUT-1714: the file on a message (the client) ----

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/threads/{id}/files',
      tags: ['Accountant threads'],
      summary: 'Start a file upload in a conversation (MUT-1714)',
      description:
        'PDF, JPEG or PNG up to 10 MB. PUT the bytes to upload.url with upload.headers, then POST …/files/{fileId}/complete, then send it with `fileId` on a message. One file per message; a file never sent is removed after 24 hours. 409 THREAD_ENDED once the accountant\'s access ended. Since 1.436.0-mut1714.',
      security: PERSON,
      request: { params: ThreadIdParamSchema, body: jsonBody(ThreadFileUploadRequestSchema) },
      responses: {
        201: { description: 'Upload started', content: { 'application/json': { schema: ThreadFileUploadResponseSchema } } },
        409: errorResponse('THREAD_ENDED'),
        422: errorResponse('VALIDATION_FAILED'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { thread, access } = await clientThreadToWrite(c, c.req.valid('param').id);
      const { file, upload } = await startThreadFile(deps, thread, access, { userId: c.get('identity').user.id, ...c.req.valid('json'), now: c.get('now')() });
      return c.json({ file: threadFileView(file, options.scanning), upload }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/threads/{id}/files/{fileId}/complete',
      tags: ['Accountant threads'],
      summary: 'Finish a file upload: verify the object and mark the file READY (MUT-1714)',
      description: 'Only the person who started it. 422 UPLOAD_INCOMPLETE when no object exists yet; 422 UPLOAD_MISMATCH when its size or type differ from what was declared. Idempotent once READY. Since 1.436.0-mut1714.',
      security: PERSON,
      request: { params: ThreadFileParamSchema },
      responses: {
        200: { description: 'READY', content: { 'application/json': { schema: ThreadFileSchema } } },
        422: errorResponse('UPLOAD_INCOMPLETE or UPLOAD_MISMATCH'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { id, fileId } = c.req.valid('param');
      const { thread } = await clientThreadToWrite(c, id);
      const file = await completeThreadFile(deps, thread, { userId: c.get('identity').user.id, fileId, now: c.get('now')() });
      return c.json(threadFileView(file, options.scanning), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/threads/{id}/files/{fileId}/download',
      tags: ['Accountant threads'],
      summary: "A short-lived signed download URL for a message's file (MUT-1714)",
      description: 'A participant, and only for a file on a sent message (the uploader may also open their own unsent file) that is READY and scanned clean. 422 ATTACHMENT_NOT_READY with details.state (checking or blocked) otherwise; 404 for anyone who is not a participant. Since 1.436.0-mut1714.',
      security: PERSON,
      request: { params: ThreadFileParamSchema, query: ThreadFileDownloadQuerySchema },
      responses: {
        200: { description: 'Signed URL', content: { 'application/json': { schema: ThreadFileDownloadSchema } } },
        422: errorResponse('ATTACHMENT_NOT_READY'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { id, fileId } = c.req.valid('param');
      const { thread } = await clientThread(c, id);
      const out = await downloadThreadFile(deps, thread, { userId: c.get('identity').user.id, fileId, disposition: c.req.valid('query').disposition, now: c.get('now')() });
      return c.json({ url: out.url, expiresAt: out.expiresAt, filename: out.file.filename, mimeType: out.file.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/threads/{id}/file-sources',
      tags: ['Accountant threads'],
      summary: 'Documents already in MTB3A that can be sent in this conversation (MUT-1999)',
      description:
        "The thread's profile's stored receipts, bills, invoices, credit notes and unread scans (`document`) that are scanned clean (never another profile's; a file still being checked is not listed). Newest first; page with `cursor` = `nextCursor`; `kind` narrows. For someone who may write here: 409 THREAD_ENDED, 403 THREAD_BLOCKED (accountant). Send one with POST …/files/from-source. Since 1.449.0-mut1999.",
      security: PERSON,
      request: { params: ThreadIdParamSchema, query: FileSourceQuerySchema },
      responses: {
        200: { description: 'A page', content: { 'application/json': { schema: FileSourcePageSchema } } },
        409: errorResponse('THREAD_ENDED'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
      },
    }),
    async (c) => {
      const { thread, access } = await clientThread(c, c.req.valid('param').id);
      const { kind, cursor, limit } = c.req.valid('query');
      return c.json(await listThreadFileSources(deps, thread, access, { userId: c.get('identity').user.id, kind, cursor, limit: limit ?? FILE_SOURCE_PAGE_DEFAULT }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/threads/{id}/files/from-source',
      tags: ['Accountant threads'],
      summary: 'A document already in MTB3A as a file ready to send (MUT-1999)',
      description:
        'Copies the stored file inside the bucket to a thread file that is READY and already scanned clean (the verdict is carried; `state` is `ready`), then send it with `fileId` on a message like an upload. 404 for a `sourceId` that is not a clean file of this profile. 429 RATE_LIMITED (reason THREAD_FILE_SOURCE_RATE, Retry-After) past 20 a minute per person. 409 THREAD_ENDED, 403 THREAD_BLOCKED (accountant), 503 ATTACHMENTS_NOT_CONFIGURED. The file is removed after 24 hours if never sent. Since 1.449.0-mut1999.',
      security: PERSON,
      request: { params: ThreadIdParamSchema, body: jsonBody(ThreadFileFromSourceRequestSchema) },
      responses: {
        201: { description: 'READY', content: { 'application/json': { schema: ThreadFileSchema } } },
        409: errorResponse('THREAD_ENDED'),
        429: errorResponse('RATE_LIMITED'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { thread, access } = await clientThreadToWrite(c, c.req.valid('param').id);
      const file = await attachFromSource(deps, thread, access, { userId: c.get('identity').user.id, sourceId: c.req.valid('json').sourceId, now: c.get('now')(), requestId: c.get('requestId'), retryAfter: retryAfterOf(c) });
      return c.json(threadFileView(file, options.scanning), 201);
    },
  );

  for (const method of ['post', 'delete'] as const) {
    const blocked = method === 'post';
    app.openapi(
      createRoute({
        method,
        path: '/v1/me/accountant-message-blocks/{accountantUserId}',
        tags: ['Accountant threads'],
        summary: blocked ? "Block one accountant's messages (MUT-1711)" : "Unblock one accountant's messages (MUT-1711)",
        description: blocked
          ? 'For an accountant on one of your profiles (an ACTIVE grant or a conversation); anyone else is 404. Their writes then answer 403 THREAD_BLOCKED and nothing reaches you outside the app; their access to your books does not change. Needs an Idempotency-Key. Since 1.381.0-mut1711.'
          : 'Undoes a block; a mute you set stays. Needs an Idempotency-Key. Since 1.381.0-mut1711.',
        security: PERSON,
        middleware: [identityIdempotent(store, blocked ? 'threads.block' : 'threads.unblock')] as const,
        request: { params: AccountantBlockParamSchema },
        responses: { 200: { description: 'The block now', content: { 'application/json': { schema: AccountantBlockSchema } } }, 401: errorResponse('No valid session'), 404: errorResponse('Not found') },
      }),
      async (c) => {
        const { accountantUserId } = c.req.valid('param');
        await setAccountantBlock(deps, { userId: c.get('identity').user.id, accountantUserId, blocked, now: c.get('now')(), requestId: c.get('requestId') });
        return c.json({ accountantUserId, blocked }, 200);
      },
    );
  }

  // ---- the accountant ----

  async function accountantId(c: Context<AppEnv>): Promise<string> {
    const { user } = c.get('identity');
    const grants = await baseStore.accountantGrants.listForAccountant(user.id);
    if (!grants.some((g) => g.status === 'ACTIVE')) throw NOT_FOUND();
    return user.id;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/threads',
      tags: ['Accountant threads'],
      summary: 'The accountant\'s conversations with every client (MUT-1711)',
      description: 'Your conversations on the client books you can read now: unread first (a client wrote after your last read), then latest message. Page with `cursor` = `nextCursor`. Not an accountant: 404. Since 1.381.0-mut1711.',
      security: PERSON,
      request: { query: AccountantInboxQuerySchema },
      responses: { 200: { description: 'The inbox', content: { 'application/json': { schema: AccountantInboxSchema } } }, 401: errorResponse('No valid session'), 404: errorResponse('Not found'), 422: errorResponse('VALIDATION_FAILED') },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const { cursor, limit = LIST_DEFAULT, kinds } = c.req.valid('query');
      const parts = decodeCursor(cursor, 3);
      const after = parts ? { unread: parts[0] === true, lastMessageAt: dateOf(parts[1]), id: idOf(parts[2]) } : null;
      const books = await readableBooksOf(resolver, userId, c.get('now')());
      const rows = await store.support.listForAccountant({ accountantUserId: userId, organizationIds: books, kinds: listedKinds(kinds), limit: limit + 1, after });
      const page = rows.slice(0, limit);
      // MUT-1732: the name and the last author come with the rows: no read per row, whatever the page size.
      // MUT-1563: a question's state is the inbox row's own last author; only its record's «deleted» is read per question.
      const threads = await Promise.all(page.map(async (r) => ({ kind: r.thread.kind === 'document_inquiry' ? ('document_inquiry' as const) : ('accountant' as const), ...(await inquiryOf(r.thread, [{ authorKind: r.lastFrom === 'accountant' ? 'accountant' : 'person' } as SupportMessageRecord])), id: r.thread.id, profileId: r.thread.organizationId, profileName: r.profileName, lastMessageAt: r.thread.lastMessageAt.toISOString(), unread: r.unread, lastFrom: r.lastFrom })));
      const last = page.at(-1);
      return c.json({ threads, nextCursor: rows.length > page.length && last ? encodeCursor([last.unread, last.thread.lastMessageAt.toISOString(), last.thread.id]) : null }, 200);
    },
  );

  const accountantAccess: ThreadAccess = { side: 'accountant', write: 'open' };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/threads',
      tags: ['Accountant threads'],
      summary: 'Your conversation with one client, with its messages (MUT-1711)',
      description: 'While your grant on the client is ACTIVE and the book readable; otherwise, or when there is none yet, 404 (POST opens it). Since 1.381.0-mut1711.',
      security: PERSON,
      request: { params: ClientThreadParamSchema },
      responses: { 200: { description: 'The conversation', content: { 'application/json': { schema: ThreadDetailSchema } } }, 401: errorResponse('No valid session'), 404: errorResponse('Not found') },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const thread = await findPairThread(deps, { accountantUserId: userId, organizationId: c.req.valid('param').profileId, now: c.get('now')() });
      return c.json(await detailOf(thread, accountantAccess, userId), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/threads',
      tags: ['Accountant threads'],
      summary: 'Open your conversation with one client (MUT-1711)',
      description: 'One per client and accountant: 201 when it was opened now, 200 when it was there. While your grant is ACTIVE and the book readable; otherwise 404. Needs an Idempotency-Key. Since 1.381.0-mut1711.',
      security: PERSON,
      middleware: [identityIdempotent(store, 'clients.threads.open')] as const,
      request: { params: ClientThreadParamSchema },
      responses: {
        200: { description: 'It was there', content: { 'application/json': { schema: ThreadDetailSchema } } },
        201: { description: 'Opened', content: { 'application/json': { schema: ThreadDetailSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const { user } = c.get('identity');
      const { thread, created } = await openPairThread(deps, { accountantUserId: userId, organizationId: c.req.valid('param').profileId, locale: user.locale as UserLocale, channel: channelOf(c), now: c.get('now')(), requestId: c.get('requestId') });
      return c.json(await detailOf(thread, accountantAccess, userId), created ? 201 : 200);
    },
  );

  async function accountantThread(c: Context<AppEnv>, profileId: string, id: string) {
    await accountantId(c);
    const found = await conversationAccess(deps, id, c.get('identity').user.id, c.get('now')());
    if (found.access.side !== 'accountant' || found.thread.organizationId !== profileId) throw NOT_FOUND();
    return found;
  }

  /** The same, to write in it: a question about the client's document is the client's, as asking it is (MUT-2869). */
  async function accountantThreadToWrite(c: Context<AppEnv>, profileId: string, id: string) {
    const found = await accountantThread(c, profileId, id);
    if (found.thread.kind === 'document_inquiry') await gateBusinessWrite(c, baseStore, profileId);
    return found;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/threads/{id}/messages',
      tags: ['Accountant threads'],
      summary: 'Write to a client in your conversation (MUT-1711)',
      description:
        'In the client\'s app at once; push and email as your sends go (not in quiet hours: `deferredUntil`). Needs an Idempotency-Key. 403 THREAD_BLOCKED when the client blocked you. 429 RATE_LIMITED: THREAD_RATE (30 an hour, Retry-After), or, for a message that starts a conversation (no client message since your last), CADENCE_DAY, CADENCE_WEEK or DAILY_SENDS, counted with your sends. Since 1.381.0-mut1711.',
      security: PERSON,
      middleware: [identityIdempotent(store, 'clients.threads.message')] as const,
      request: { params: ClientThreadMessageParamSchema, body: jsonBody(ThreadMessageRequestSchema) },
      responses: {
        201: { description: 'Written', content: { 'application/json': { schema: ThreadWriteResponseSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('THREAD_BLOCKED'),
        404: errorResponse('Not found'),
        422: errorResponse('VALIDATION_FAILED'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const { profileId, id } = c.req.valid('param');
      const { thread, access } = await accountantThreadToWrite(c, profileId, id);
      const { user } = c.get('identity');
      const now = c.get('now')();
      const { body, fileId } = c.req.valid('json');
      const written = await writeInThread(deps, thread, access, { userId: user.id, body, fileId, now, requestId: c.get('requestId'), retryAfter: retryAfterOf(c) });
      options.dispatchSoon(now);
      return c.json({ message: messageView(written.message, user.id, await sentFileOf(fileId)), deferredUntil: written.deferredUntil?.toISOString() ?? null }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/threads/{id}/seen',
      tags: ['Accountant threads'],
      summary: 'Mark your conversation with a client read (MUT-1711)',
      description: 'Up to now. Idempotent. Since 1.381.0-mut1711.',
      security: PERSON,
      request: { params: ClientThreadMessageParamSchema },
      responses: { 204: { description: 'Marked' }, 401: errorResponse('No valid session'), 404: errorResponse('Not found') },
    }),
    async (c) => {
      const { profileId, id } = c.req.valid('param');
      const { thread } = await accountantThread(c, profileId, id);
      await markThreadSeen(deps, thread, c.get('identity').user.id, c.get('now')());
      return c.body(null, 204);
    },
  );

  // ---- MUT-1714: the file on a message (the accountant) ----

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/threads/{id}/files',
      tags: ['Accountant threads'],
      summary: 'Start a file upload in a conversation (MUT-1714)',
      description:
        'PDF, JPEG or PNG up to 10 MB. PUT the bytes to upload.url with upload.headers, then POST …/files/{fileId}/complete, then send it with `fileId` on a message. One file per message; a file never sent is removed after 24 hours. 409 THREAD_ENDED once your access ended; 403 THREAD_BLOCKED when the client blocked you. Since 1.436.0-mut1714.',
      security: PERSON,
      request: { params: ClientThreadMessageParamSchema, body: jsonBody(ThreadFileUploadRequestSchema) },
      responses: {
        201: { description: 'Upload started', content: { 'application/json': { schema: ThreadFileUploadResponseSchema } } },
        403: errorResponse('THREAD_BLOCKED'),
        409: errorResponse('THREAD_ENDED'),
        422: errorResponse('VALIDATION_FAILED'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { profileId, id } = c.req.valid('param');
      const { thread, access } = await accountantThreadToWrite(c, profileId, id);
      const { file, upload } = await startThreadFile(deps, thread, access, { userId: c.get('identity').user.id, ...c.req.valid('json'), now: c.get('now')() });
      return c.json({ file: threadFileView(file, options.scanning), upload }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/threads/{id}/files/{fileId}/complete',
      tags: ['Accountant threads'],
      summary: 'Finish a file upload: verify the object and mark the file READY (MUT-1714)',
      description: 'Only the person who started it. 422 UPLOAD_INCOMPLETE when no object exists yet; 422 UPLOAD_MISMATCH when its size or type differ from what was declared. Idempotent once READY. Since 1.436.0-mut1714.',
      security: PERSON,
      request: { params: ClientThreadFileParamSchema },
      responses: {
        200: { description: 'READY', content: { 'application/json': { schema: ThreadFileSchema } } },
        422: errorResponse('UPLOAD_INCOMPLETE or UPLOAD_MISMATCH'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { profileId, id, fileId } = c.req.valid('param');
      const { thread } = await accountantThreadToWrite(c, profileId, id);
      const file = await completeThreadFile(deps, thread, { userId: c.get('identity').user.id, fileId, now: c.get('now')() });
      return c.json(threadFileView(file, options.scanning), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/threads/{id}/files/{fileId}/download',
      tags: ['Accountant threads'],
      summary: "A short-lived signed download URL for a message's file (MUT-1714)",
      description: 'A participant, and only for a file on a sent message (the uploader may also open their own unsent file) that is READY and scanned clean. 422 ATTACHMENT_NOT_READY with details.state (checking or blocked) otherwise; 404 for anyone who is not a participant. Since 1.436.0-mut1714.',
      security: PERSON,
      request: { params: ClientThreadFileParamSchema, query: ThreadFileDownloadQuerySchema },
      responses: {
        200: { description: 'Signed URL', content: { 'application/json': { schema: ThreadFileDownloadSchema } } },
        422: errorResponse('ATTACHMENT_NOT_READY'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { profileId, id, fileId } = c.req.valid('param');
      const { thread } = await accountantThread(c, profileId, id);
      const out = await downloadThreadFile(deps, thread, { userId: c.get('identity').user.id, fileId, disposition: c.req.valid('query').disposition, now: c.get('now')() });
      return c.json({ url: out.url, expiresAt: out.expiresAt, filename: out.file.filename, mimeType: out.file.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/threads/{id}/file-sources',
      tags: ['Accountant threads'],
      summary: 'Documents already in MTB3A that can be sent in this conversation (MUT-1999)',
      description:
        "The thread's profile's stored receipts, bills, invoices, credit notes and unread scans (`document`) that are scanned clean (never another profile's; a file still being checked is not listed). Newest first; page with `cursor` = `nextCursor`; `kind` narrows. For someone who may write here: 409 THREAD_ENDED, 403 THREAD_BLOCKED (accountant). Send one with POST …/files/from-source. Since 1.449.0-mut1999.",
      security: PERSON,
      request: { params: ClientThreadMessageParamSchema, query: FileSourceQuerySchema },
      responses: {
        200: { description: 'A page', content: { 'application/json': { schema: FileSourcePageSchema } } },
        403: errorResponse('THREAD_BLOCKED'),
        409: errorResponse('THREAD_ENDED'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
      },
    }),
    async (c) => {
      const { profileId, id } = c.req.valid('param');
      const { thread, access } = await accountantThread(c, profileId, id);
      const { kind, cursor, limit } = c.req.valid('query');
      return c.json(await listThreadFileSources(deps, thread, access, { userId: c.get('identity').user.id, kind, cursor, limit: limit ?? FILE_SOURCE_PAGE_DEFAULT }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/threads/{id}/files/from-source',
      tags: ['Accountant threads'],
      summary: 'A document already in MTB3A as a file ready to send (MUT-1999)',
      description:
        'Copies the stored file inside the bucket to a thread file that is READY and already scanned clean (the verdict is carried; `state` is `ready`), then send it with `fileId` on a message like an upload. 404 for a `sourceId` that is not a clean file of this profile. 429 RATE_LIMITED (reason THREAD_FILE_SOURCE_RATE, Retry-After) past 20 a minute per person. 409 THREAD_ENDED, 403 THREAD_BLOCKED (accountant), 503 ATTACHMENTS_NOT_CONFIGURED. The file is removed after 24 hours if never sent. Since 1.449.0-mut1999.',
      security: PERSON,
      request: { params: ClientThreadMessageParamSchema, body: jsonBody(ThreadFileFromSourceRequestSchema) },
      responses: {
        201: { description: 'READY', content: { 'application/json': { schema: ThreadFileSchema } } },
        403: errorResponse('THREAD_BLOCKED'),
        409: errorResponse('THREAD_ENDED'),
        429: errorResponse('RATE_LIMITED'),
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { profileId, id } = c.req.valid('param');
      const { thread, access } = await accountantThreadToWrite(c, profileId, id);
      const file = await attachFromSource(deps, thread, access, { userId: c.get('identity').user.id, sourceId: c.req.valid('json').sourceId, now: c.get('now')(), requestId: c.get('requestId'), retryAfter: retryAfterOf(c) });
      return c.json(threadFileView(file, options.scanning), 201);
    },
  );

  registerInquiryRoutes(app, { store, baseStore, deps, dispatchSoon: options.dispatchSoon, accountantId, channelOf, detailOf });

  return app;
}
