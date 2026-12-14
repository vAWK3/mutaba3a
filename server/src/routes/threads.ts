import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { readableBooksOf, type ResolverDeps } from '../accountant-messages/recipients.js';
import type { AppEnv } from '../auth/middleware.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { identityIdempotent } from '../idempotency.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { clientSideOf } from '../support/kinds/accountant.js';
import type { ThreadLimiters } from '../support/kinds/accountant-rules.js';
import type { ThreadEvents } from '../support/kinds/events.js';
import type { ThreadAccess } from '../support/kinds/policy.js';
import type { ConversationThreadRecord, SupportChannel, SupportMessageRecord } from '../support/records.js';
import { clientOpensThread, conversationAccess, findPairThread, markThreadSeen, openPairThread, ownedOrganizationsOf, setAccountantBlock, startableOf, writeInThread, type ThreadDeps } from '../support/threads.js';
import { PERSON } from './security.js';
import {
  AccountantBlockParamSchema,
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
 *   POST|DELETE /v1/me/accountant-message-blocks/{accountantUserId}   block / unblock one accountant (Idempotency-Key)
 * The accountant (under /v1/clients, ADR-343; an ACTIVE grant and the book readable, else 404):
 *   GET  /v1/clients/threads                    the inbox over every client: unread first, then latest
 *   GET  /v1/clients/{profileId}/threads        the pair's thread with its messages (404 when none yet)
 *   POST /v1/clients/{profileId}/threads        open it (or get it) (Idempotency-Key)
 *   POST /v1/clients/{profileId}/threads/{id}/messages   write (Idempotency-Key); 403 THREAD_BLOCKED, 429 cadence or rate
 *   POST /v1/clients/{profileId}/threads/{id}/seen       read up to now
 * Someone else's thread is 404, never 403 (ADR-470 d2). Every route answers 404 while ACCOUNTANT_THREADS is off (app.ts's
 * dark-launch table, before auth), and in the portal's local mode, which registers none of them.
 */
export const THREAD_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/threads',
  'POST /v1/threads',
  'GET /v1/threads/:id',
  'POST /v1/threads/:id/messages',
  'POST /v1/threads/:id/seen',
  'POST /v1/me/accountant-message-blocks/:accountantUserId',
  'DELETE /v1/me/accountant-message-blocks/:accountantUserId',
  'GET /v1/clients/threads',
  'GET /v1/clients/:profileId/threads',
  'POST /v1/clients/:profileId/threads',
  'POST /v1/clients/:profileId/threads/:id/messages',
  'POST /v1/clients/:profileId/threads/:id/seen',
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
  const deps: ThreadDeps = { store, resolver, limiters: options.limiters, events: options.events, logger: options.logger };

  const messageView = (m: SupportMessageRecord, userId: string) => ({
    id: m.id,
    from: m.authorKind === 'accountant' ? ('accountant' as const) : ('client' as const),
    mine: m.authorUserId === userId,
    authorName: m.authorKind === 'accountant' ? m.authorName : null,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
    ...(m.authorKind === 'accountant' && m.authorUserId === userId && m.sendId !== null ? { broadcast: true } : {}),
  });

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
      kind: 'accountant' as const,
      profileId: thread.organizationId,
      accountantUserId: thread.counterpartyUserId,
      accountantName: accountant?.displayName ?? (list.findLast((m) => m.authorKind === 'accountant')?.authorName ?? null),
      state: access.write,
      lastMessageAt: thread.lastMessageAt.toISOString(),
      unread: list.some((m) => m.authorKind === other && (!seen || m.createdAt.getTime() > seen.getTime())),
    };
  }

  async function detailOf(thread: ConversationThreadRecord, access: ThreadAccess, userId: string) {
    const messages = await store.support.messages(thread.id, { includeNotes: false });
    const youBlocked = access.side === 'client' && thread.counterpartyUserId ? (await baseStore.accountantMessages.blockedAmong(thread.counterpartyUserId, [userId])).has(userId) : undefined;
    const blocked = access.side === 'accountant' ? (await baseStore.accountantMessages.blockedAmong(userId, await clientSideOf(resolver, thread.organizationId))).size > 0 : undefined;
    // MUT-1732: the client's own mute of this accountant (push and email), for the phone's switch.
    const muted = access.side === 'client' && thread.counterpartyUserId ? (await baseStore.accountantMessages.mutedAmong(thread.counterpartyUserId, [userId])).has(userId) : undefined;
    return { ...(await summaryOf(thread, access, userId, messages)), ...(blocked === undefined ? {} : { blocked }), ...(youBlocked === undefined ? {} : { youBlocked }), ...(muted === undefined ? {} : { muted }), messages: messages.filter((m) => m.kind === 'message').map((m) => messageView(m, userId)) };
  }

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
      const { profileId, cursor, limit = LIST_DEFAULT } = c.req.valid('query');
      if (!(await ownedOrganizationsOf(baseStore, user.id)).includes(profileId)) throw NOT_FOUND();
      const parts = decodeCursor(cursor, 2);
      const after = parts ? { lastMessageAt: dateOf(parts[0]), id: idOf(parts[1]) } : null;
      const now = c.get('now')();
      const rows = (await store.support.listForProfile({ organizationId: profileId, limit: limit + 1, after })).filter((t) => t.kind === 'accountant');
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
        'In the accountant\'s app at once; their push goes at once for every message (MUT-1984: no 15-minute cadence; quick follow-ups collapse into one notification per conversation on their phone), held only in quiet hours (`deferredUntil`), and their email at most once per 15 minutes per conversation (since 1.382.0-mut1732). `help` marks an Ask for help on a refused or held issue: the push ignores quiet hours (MUT-1952, ADR-559). Needs an Idempotency-Key. 409 THREAD_ENDED once the accountant\'s access ended (the conversation stays, read-only). 429 RATE_LIMITED (reason THREAD_RATE, Retry-After) past 20 an hour in a conversation. Since 1.381.0-mut1711.',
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
      const { thread, access } = await clientThread(c, c.req.valid('param').id);
      const { user } = c.get('identity');
      const now = c.get('now')();
      const { body, help } = c.req.valid('json');
      const written = await writeInThread(deps, thread, access, { userId: user.id, body, now, requestId: c.get('requestId'), retryAfter: retryAfterOf(c), ...(help ? { help: { code: help.code, requestId: help.requestId ?? null } } : {}) });
      // MUT-1732: the accountant's push and mail go at once (outside quiet hours). MUT-1984: the push always does, with no 15-minute cadence; an Ask for help ignores quiet hours too.
      options.dispatchSoon(now);
      return c.json({ message: messageView(written.message, user.id), deferredUntil: written.deferredUntil?.toISOString() ?? null }, 201);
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
      const { thread, access } = await clientThread(c, c.req.valid('param').id);
      await markThreadSeen(deps, thread, access, c.get('identity').user.id, c.get('now')());
      return c.body(null, 204);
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
      const { cursor, limit = LIST_DEFAULT } = c.req.valid('query');
      const parts = decodeCursor(cursor, 3);
      const after = parts ? { unread: parts[0] === true, lastMessageAt: dateOf(parts[1]), id: idOf(parts[2]) } : null;
      const books = await readableBooksOf(resolver, userId, c.get('now')());
      const rows = await store.support.listForAccountant({ accountantUserId: userId, organizationIds: books, limit: limit + 1, after });
      const page = rows.slice(0, limit);
      // MUT-1732: the name and the last author come with the rows: no read per row, whatever the page size.
      const threads = page.map((r) => ({ id: r.thread.id, profileId: r.thread.organizationId, profileName: r.profileName, lastMessageAt: r.thread.lastMessageAt.toISOString(), unread: r.unread, lastFrom: r.lastFrom }));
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
      const { thread, access } = await accountantThread(c, profileId, id);
      const { user } = c.get('identity');
      const now = c.get('now')();
      const written = await writeInThread(deps, thread, access, { userId: user.id, body: c.req.valid('json').body, now, requestId: c.get('requestId'), retryAfter: retryAfterOf(c) });
      options.dispatchSoon(now);
      return c.json({ message: messageView(written.message, user.id), deferredUntil: written.deferredUntil?.toISOString() ?? null }, 201);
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
      const { thread, access } = await accountantThread(c, profileId, id);
      await markThreadSeen(deps, thread, access, c.get('identity').user.id, c.get('now')());
      return c.body(null, 204);
    },
  );

  return app;
}
