import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { requestClientIp } from '../auth/sessions.js';
import type { TurnstileVerifier } from '../auth/turnstile.js';
import { ApiError } from '../errors.js';
import { identityIdempotent } from '../idempotency.js';
import { MAX_LIMIT } from '../pagination.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { personPlanOf } from '../usage/plan-of.js';
import type { SupportChannel, SupportThreadRecord } from '../support/records.js';
import type { SupportNotifier } from '../support/notify.js';
import { mayOpenThread, type SupportLimiters } from '../support/limits.js';
import { openThread, personWrites, type SupportEvents } from '../support/service.js';
import { callOn, pickCall } from '../support/calls.js';
import { namesById, personListItem, personThreadView, staffIdsOf } from '../support/views.js';
import { isRequester } from '../support/kinds/support.js';
import { publicInviteGuard } from './invite-shared.js';
import { PERSON } from './security.js';
import {
  CreateSupportThreadRequestSchema,
  PersonSupportThreadListSchema,
  PersonSupportCallParamSchema,
  PersonSupportCallPickRequestSchema,
  PersonSupportThreadSchema,
  PublicSupportRequestSchema,
  PublicSupportResponseSchema,
  SupportMessageRequestSchema,
  SupportThreadIdParamSchema,
} from './support-schemas.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): a person's support threads, and the signed-out Ask.
 *
 *   POST /v1/support/threads                 open a thread (Idempotency-Key)
 *   GET  /v1/support/threads                 mine, latest message first
 *   GET  /v1/support/threads/{id}            one of mine, with its messages (never a staff note)
 *   POST /v1/support/threads/{id}/messages   write on it (reopens it with a new reply-by when it was not open)
 *   POST /v1/support/threads/{id}/seen       I read the latest reply
 *   POST /v1/support/public                  signed out: email + Turnstile + ip limit; answers only "received"
 *   POST /v1/support/threads/{id}/calls/{callId}/pick   MUT-1245: pick one of the offered callback times and confirm a phone
 *
 * Someone else's thread answers 404, never 403. All of it answers 404 while SUPPORT_DESK_ENABLED is off (the default);
 * the operator's routes stay on (operator-support.ts). The portal's local mode registers none of these: its Ask calls
 * the public endpoint over the network (S1c).
 */
export const SUPPORT_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'POST /v1/support/threads',
  'GET /v1/support/threads',
  'GET /v1/support/threads/:id',
  'POST /v1/support/threads/:id/messages',
  'POST /v1/support/threads/:id/seen',
  'POST /v1/support/public',
  'POST /v1/support/threads/:id/calls/:callId/pick',
]);

/** At most this many signed-out asks per ip per hour. */
export const SUPPORT_PUBLIC_PER_IP_PER_HOUR = 5;
export const SUPPORT_PUBLIC_WINDOW_MS = 3_600_000;
const PERSON_LIST_DEFAULT = 20;

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonBody = <T extends z.ZodTypeAny>(schema: T) => ({ required: true, content: { 'application/json': { schema } } });

export interface SupportRouteOptions {
  /** The request-scoped (guarded) store: a person's own threads are `sessionOnly`. */
  store: LedgerStore;
  /** The unguarded store, for the signed-out ask (no principal) only. */
  baseStore: LedgerStore;
  /** SUPPORT_DESK_ENABLED. */
  enabled: boolean;
  settings: SessionSettings;
  turnstile: TurnstileVerifier;
  publicLimiter: RateLimiter;
  events: SupportEvents;
  /** MUT-1374: the acknowledgement mail and the P1 alert, after a thread opens. MUT-1245: and the operators' alert when the person books a call. */
  notifier: SupportNotifier;

  /** MUT-1511: the person's new-thread cap (shared with mail). */
  limits: Pick<SupportLimiters, 'personHour' | 'personDay'>;
}

export function encodeSupportCursor(at: Date, id: string): string {
  return Buffer.from(JSON.stringify([at.toISOString(), id])).toString('base64url');
}

export function decodeSupportCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as [unknown, unknown];
    const date = typeof at === 'string' ? new Date(at) : null;
    if (!date || Number.isNaN(date.getTime()) || typeof id !== 'string' || !z.string().uuid().safeParse(id).success) throw new Error('bad');
    return { at: date, id };
  } catch {
    throw new ApiError('VALIDATION_FAILED', 'Invalid cursor');
  }
}

/** The switch: off → every route here is a path that doesn't exist. */
function deskOn(enabled: boolean): MiddlewareHandler<AppEnv> {
  return async (_c, next) => {
    if (!enabled) throw new ApiError('NOT_FOUND', 'Not found');
    await next();
  };
}

function channelOf(c: Context<AppEnv>, asked: 'ios' | 'android' | undefined): SupportChannel {
  return c.get('identity').session?.kind === 'device' ? (asked ?? 'ios') : 'web';
}

export function supportRoutes(options: SupportRouteOptions): OpenAPIHono<AppEnv> {
  const { store, events } = options;
  const app = new OpenAPIHono<AppEnv>();
  const on = deskOn(options.enabled);

  /** One of the caller's threads, or 404 (someone else's looks exactly like one that doesn't exist). */
  async function ownThread(c: Context<AppEnv>, id: string): Promise<SupportThreadRecord> {
    // MUT-1711 (ADR-508): the support kind's policy (kinds/support.ts); getThread reads `kind = support` only.
    const thread = await store.support.getThread(id);
    if (!thread || !isRequester(thread, c.get('identity').user.id)) throw new ApiError('NOT_FOUND', 'Not found');
    return thread;
  }

  async function personView(c: Context<AppEnv>, thread: SupportThreadRecord) {
    const [messages, settings, calls] = await Promise.all([store.support.messages(thread.id, { includeNotes: false }), store.support.settings(), store.support.callsOf(thread.id)]);
    const names = settings.replyName === 'team' ? new Map<string, string>() : namesById(await store.support.staffNames(staffIdsOf(messages)), settings);
    return personThreadView(thread, messages, names, settings.replyName, { list: calls, accountPhone: c.get('identity').user.phone ?? null });
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/support/threads',
      tags: ['Support'],
      summary: 'Ask for help: open a support thread (MUT-1240)',
      description:
        'Category gives the priority (signin, money, tax_authority, security: P1; idea: P3; else P2) and the reply-by time in working hours. `profileId` names the profile the person asked from (404 when it is not theirs). ' +
        'The context pack is an allow-list (see the schema). Needs an Idempotency-Key. 404 while the support desk is off. ' +
        'A person opens at most a few threads an hour and a day (by account, counting threads opened by mail): past that, 429 RATE_LIMITED with Retry-After.',
      security: PERSON,
      middleware: [on, identityIdempotent(store, 'support.threads.create')] as const,
      request: { body: jsonBody(CreateSupportThreadRequestSchema) },
      responses: {
        201: { description: 'The thread', content: { 'application/json': { schema: PersonSupportThreadSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('The desk is off, or the profile is not yours'),
        422: errorResponse('VALIDATION_FAILED'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const body = c.req.valid('json');
      if (body.profileId && !(await store.memberships.find(user.id, body.profileId))) throw new ApiError('NOT_FOUND', 'Not found');
      const now = c.get('now')();
      const cap = await mayOpenThread(options.limits, `account:${user.id}`, now);
      if (!cap.allowed) {
        c.header('Retry-After', String(cap.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many questions; try again later', { retryAfterSeconds: cap.retryAfterSeconds });
      }
      const { thread } = await openThread(store, events, {
        userId: user.id,
        requesterEmail: null,
        organizationId: body.profileId ?? null,
        locale: user.locale,
        category: body.category,
        body: body.body,
        channel: channelOf(c, body.channel),
        context: body.context,
        plan: await personPlanOf(store, user.id, now),
        now,
      });
      await options.notifier.opened(thread, { origin: setupLinkOrigin(options.settings.portalOrigin, c.req.url), now });
      return c.json(await personView(c, thread), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/support/threads',
      tags: ['Support'],
      summary: 'My support threads, latest message first (MUT-1240)',
      description: '`unread` = a staff reply came after the person last opened the thread. Keyset-paginated (`cursor` from `nextCursor`). 404 while the support desk is off.',
      security: PERSON,
      middleware: [on] as const,
      request: { query: z.object({ limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(), cursor: z.string().max(200).optional() }) },
      responses: {
        200: { description: 'The threads', content: { 'application/json': { schema: PersonSupportThreadListSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('The desk is off'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { limit = PERSON_LIST_DEFAULT, cursor } = c.req.valid('query');
      const after = decodeSupportCursor(cursor);
      const rows = await store.support.listMine({ userId: c.get('identity').user.id, limit: limit + 1, after: after ? { lastMessageAt: after.at, id: after.id } : null });
      const page = rows.slice(0, limit);
      const threads = await Promise.all(page.map(async (t) => personListItem(t, await store.support.messages(t.id, { includeNotes: false }))));
      const last = page.at(-1);
      return c.json({ threads, nextCursor: rows.length > page.length && last ? encodeSupportCursor(last.lastMessageAt, last.id) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/support/threads/{id}',
      tags: ['Support'],
      summary: 'One of my support threads with its messages (MUT-1240)',
      description: 'Staff notes are never part of it. Someone else’s thread answers 404. 404 while the support desk is off.',
      security: PERSON,
      middleware: [on] as const,
      request: { params: SupportThreadIdParamSchema },
      responses: {
        200: { description: 'The thread', content: { 'application/json': { schema: PersonSupportThreadSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
      },
    }),
    async (c) => c.json(await personView(c, await ownThread(c, c.req.valid('param').id)), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/support/threads/{id}/messages',
      tags: ['Support'],
      summary: 'Write on one of my support threads (MUT-1240)',
      description: 'A message on a thread that is waiting on you or closed opens it again, with a new reply-by. Needs an Idempotency-Key. Someone else’s thread answers 404.',
      security: PERSON,
      middleware: [on, identityIdempotent(store, 'support.threads.message')] as const,
      request: { params: SupportThreadIdParamSchema, body: jsonBody(SupportMessageRequestSchema) },
      responses: {
        201: { description: 'The thread', content: { 'application/json': { schema: PersonSupportThreadSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const thread = await ownThread(c, c.req.valid('param').id);
      const result = await personWrites(store, thread, { userId: c.get('identity').user.id, body: c.req.valid('json').body, now: c.get('now')() });
      return c.json(await personView(c, result.thread), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/support/threads/{id}/seen',
      tags: ['Support'],
      summary: 'Mark my support thread read (MUT-1240)',
      description: 'Clears `unread`. Idempotent. Someone else’s thread answers 404.',
      security: PERSON,
      middleware: [on] as const,
      request: { params: SupportThreadIdParamSchema },
      responses: { 204: { description: 'Marked' }, 401: errorResponse('No valid session'), 404: errorResponse('Not found') },
    }),
    async (c) => {
      const thread = await ownThread(c, c.req.valid('param').id);
      const now = c.get('now')();
      await store.support.updateThread(thread.id, { personSeenAt: now }, now);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/support/threads/{id}/calls/{callId}/pick',
      tags: ['Support'],
      summary: 'Pick a time for the call the team offered, and confirm my number (MUT-1245)',
      description:
        'For a callback offer: `slotAt` must be one of its times, still ahead (409 CONFLICT, details.reason call_not_offered, slot_not_offered or slot_passed otherwise). The pick is the booking; the team is told at once (the time only, never the number). ' +
        '`phone` with its country code (422 otherwise). Someone else’s thread or call answers 404. 404 while the support desk is off. Additive since 1.366.0-mut1245.',
      security: PERSON,
      middleware: [on] as const,
      request: { params: PersonSupportCallParamSchema, body: jsonBody(PersonSupportCallPickRequestSchema) },
      responses: {
        200: { description: 'The thread', content: { 'application/json': { schema: PersonSupportThreadSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('Not found'),
        409: errorResponse('CONFLICT'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { id, callId } = c.req.valid('param');
      const thread = await ownThread(c, id);
      const call = await callOn(store, thread, callId);
      const { slotAt, phone } = c.req.valid('json');
      const now = c.get('now')();
      const booked = await pickCall(store, events, call, { slotAt: new Date(slotAt), phone, now });
      // The notifier works over the unguarded store (app.ts): the operators it tells are never the person's to list.
      await options.notifier.callBooked(thread, booked, { origin: setupLinkOrigin(options.settings.portalOrigin, c.req.url), now });
      return c.json(await personView(c, thread), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/support/public',
      tags: ['Support'],
      summary: 'Ask for help without an account (MUT-1240)',
      description:
        'For a signed-out person. Needs a Turnstile token for the `support` action (403 CHECK_FAILED) and the portal’s own origin (403 CROSS_SITE_REQUEST). ' +
        `At most ${SUPPORT_PUBLIC_PER_IP_PER_HOUR} asks per address per hour (429 RATE_LIMITED, Retry-After). The answer says only that it was received and by when a person replies: nothing of the thread. 404 while the support desk is off.`,
      security: [],
      middleware: [on] as const,
      request: { body: jsonBody(PublicSupportRequestSchema) },
      responses: {
        202: { description: 'Received', content: { 'application/json': { schema: PublicSupportResponseSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST or CHECK_FAILED'),
        404: errorResponse('The desk is off'),
        422: errorResponse('VALIDATION_FAILED'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const now = await publicInviteGuard(c, { settings: options.settings, ipLimiter: options.publicLimiter, keyPrefix: 'support-public' });
      const body = c.req.valid('json');
      const ip = requestClientIp((name) => c.req.header(name), options.settings);
      // Our own idempotency key, never the client's (self-service review #1).
      if (!(await options.turnstile.verify(body.turnstileToken, { ip: ip === 'unknown' ? null : ip, action: 'support', idempotencyKey: randomUUID() }))) {
        throw new ApiError('CHECK_FAILED', 'The check didn’t pass; try again');
      }
      const locale: UserLocale = body.locale ?? 'ar';
      const { thread } = await openThread(options.baseStore, events, {
        userId: null,
        requesterEmail: body.email.toLowerCase(),
        organizationId: null,
        locale,
        category: body.category,
        body: body.body,
        channel: 'web',
        context: body.context,
        plan: null,
        now,
      });
      await options.notifier.opened(thread, { origin: setupLinkOrigin(options.settings.portalOrigin, c.req.url), now });
      return c.json({ received: true as const, replyBy: thread.replyBy.toISOString() }, 202);
    },
  );

  return app;
}
