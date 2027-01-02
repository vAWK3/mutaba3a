import { createHash, randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { channelPlanFor, channelsUsed, retryable } from '../accountant-messages/channels.js';
import { deliverTest, runDispatch } from '../accountant-messages/dispatch.js';
import { verifyMuteToken } from '../accountant-messages/mute-token.js';
import { readableBooksOf, resolveBooks, resolveRecipients, type ResolverDeps } from '../accountant-messages/recipients.js';
import { CADENCE_PER_DAY, CADENCE_PER_WEEK, DAILY_SEND_CAP, dayWindow, isSchedulable, monthWindow, nextSendableAt, PAST_GRACE_MS, weekWindow } from '../accountant-messages/rules.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp } from '../auth/sessions.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import type { Mailer } from '../email/ports.js';
import { mailWanted } from '../email/unsubscribe.js';
import { ApiError } from '../errors.js';
import { identityIdempotent, IDEMPOTENCY_HEADER } from '../idempotency.js';
import type { Logger } from '../logger.js';
import { ownedOrCoOwnedProfilesOf } from '../personal-profile.js';
import type { PushService } from '../push/service.js';
import type { RateLimiter } from '../rate-limit.js';
import type { AccountantMessageBodies, AccountantMessageSendRecord, LedgerStore } from '../repositories/ports.js';
import type {
  MessageContentSchema} from '../schemas.js';
import {
  AccountantMessageDispatchSummarySchema,
  CreateMessageSendRequestSchema,
  ErrorEnvelopeSchema,
  MessageMuteByLinkRequestSchema,
  MessageMuteByLinkSchema,
  MessageMuteListSchema,
  MessageMuteParamSchema,
  MessageMuteSchema,
  MessageRecipientsRequestSchema,
  MessageRecipientsResponseSchema,
  MessageRetryParamSchema,
  MessageSendDetailSchema,
  MessageSendIdParamSchema,
  MessageSendListQuerySchema,
  MessageSendListSchema,
  MessageSendSchema,
  MessageTestRequestSchema,
  MessageTestResponseSchema,
  MessageUnsubscribeQuerySchema,
  ReceivedMessageIdParamSchema,
  ReceivedMessageListQuerySchema,
  ReceivedMessageListSchema,
  ReceivedMessageSchema,
  SetMessageMuteRequestSchema,
} from '../schemas.js';
import { hardCapOf } from '../usage/caps.js';
import { resetsOn } from '../usage/month.js';
import { personPlanOf } from '../usage/plan-of.js';
import { usageEvent } from '../usage/event.js';
import { doorOf } from '../usage/kinds.js';
import { userSubjectKey } from '../usage/subject.js';
import { checkedBodies } from './accountant-message-templates.js';
import { getReceivedFromThreads, listReceivedFromThreads, markReadFromThreads, unreadFromThreads } from '../accountant-messages/received-from-threads.js';
import type { ThreadEvents } from '../support/kinds/events.js';

/**
 * MUT-981 (epic MUT-977, plan §Send, §Dispatch, §Client side API): sending accountant messages, and receiving them.
 *
 * The accountant (session-only, under /v1/clients, an ACTIVE grant needed; anyone else gets 404):
 *   POST /v1/clients/messages/recipients               Check: the one resolver's list, cadence and the monthly cap
 *   POST /v1/clients/messages/test                     MUT-1189: the filled message pushed or mailed to the accountant at once (20 a day, no cap use; MUT-1715: stored nowhere)
 *   POST /v1/clients/messages                          Send now or schedule (Idempotency-Key)
 *   GET  /v1/clients/messages?state=scheduled|sent     Scheduled and Sent
 *   GET  /v1/clients/messages/{id}                     one send, a row per client book with its channels
 *   POST /v1/clients/messages/{id}/cancel              a scheduled send, until it goes
 *   POST /v1/clients/messages/{id}/messages/{messageId}/retry   one client's failed deliveries again
 * The client (person-level, independent of any profile):
 *   GET  /v1/me/accountant-messages, GET …/{id}, POST …/{id}/read
 *   GET  /v1/me/accountant-message-mutes, PUT …/{accountantUserId}    email (and WhatsApp) per accountant; the app always gets it
 * Public (the signed token is the credential): the mail's mute page and its one-click List-Unsubscribe.
 * The job: POST /jobs/v1/accountant-messages/dispatch, every minute.
 *
 * Message text is never logged: this file logs ids and counts only.
 */

export const ACCOUNTANT_MESSAGE_SEND_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'POST /v1/clients/messages/recipients',
  'POST /v1/clients/messages/test',
  'POST /v1/clients/messages',
  'GET /v1/clients/messages',
  'GET /v1/clients/messages/:id',
  'POST /v1/clients/messages/:id/cancel',
  'POST /v1/clients/messages/:id/messages/:messageId/retry',
  'GET /v1/me/accountant-messages',
  'GET /v1/me/accountant-messages/:id',
  'POST /v1/me/accountant-messages/:id/read',
  'GET /v1/me/accountant-message-mutes',
  'PUT /v1/me/accountant-message-mutes/:accountantUserId',
]);

/** Every endpoint here under /v1 (the dark-launch switch answers 404 for each while ACCOUNTANT_MESSAGES is off). */
export const ACCOUNTANT_MESSAGE_SEND_ENDPOINTS: ReadonlySet<string> = new Set([
  ...ACCOUNTANT_MESSAGE_SEND_ORGANIZATION_INDEPENDENT_ROUTES,
  'POST /v1/mail-preferences/accountant-messages',
  'POST /v1/mail-preferences/accountant-messages/unsubscribe',
]);

export interface AccountantMessageRouteOptions {
  /** The store beneath the principal guard (the caller's own reads and writes). */
  store: LedgerStore;
  /** The store beneath every guard: the resolver, the dispatcher and the token doors. */
  baseStore: LedgerStore;
  accountantPlan?: AccountantPlanConfig;
  push: PushService;
  mailer: Mailer;
  logger: Logger;
  settings: SessionSettings;
  /** The public mute doors share the sign-in IP budget under their own key. */
  ipLimiter: RateLimiter;
  enabled: boolean;
  /** MUT-1711: the server event `accountant_thread_message` for each client book a send writes to. */
  threadEvents?: ThreadEvents;
}

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const NOT_FOUND = () => new ApiError('NOT_FOUND', 'Not found');

type SendView = z.infer<typeof MessageSendSchema>;

/** When push and email wait for the morning: the next 08:30 for a time in quiet hours, else null. */
const holdOf = (at: Date): string | null => {
  const sendable = nextSendableAt(at);
  return sendable.getTime() > at.getTime() ? sendable.toISOString() : null;
};

const sendView = (s: AccountantMessageSendRecord): SendView => ({
  id: s.id,
  status: s.status,
  failedReason: s.failedReason,
  templateId: s.templateId,
  templateVersion: s.templateVersion,
  bodies: { ...s.bodies },
  filter: s.filter,
  scheduledFor: s.scheduledFor.toISOString(),
  whatsapp: s.whatsapp,
  recipientCount: s.recipientCount,
  createdAt: s.createdAt.toISOString(),
  sentAt: s.sentAt?.toISOString() ?? null,
  cancelledAt: s.cancelledAt?.toISOString() ?? null,
  holdUntil: holdOf(s.scheduledFor),
});

/** The reader's view: a closed set of keys, nothing about any other recipient (pinned by a test). */
const receivedView = (m: { id: string; accountantName: string; body: string; createdAt: Date; readAt: Date | null }) => ({
  id: m.id,
  accountantName: m.accountantName,
  body: m.body,
  createdAt: m.createdAt.toISOString(),
  readAt: m.readAt?.toISOString() ?? null,
});

const cursorOf = (m: { createdAt: Date; id: string }) => Buffer.from(`${m.createdAt.toISOString()}|${m.id}`, 'utf8').toString('base64url');
function parseCursor(cursor: string | undefined): { createdAt: Date; id: string } | null {
  if (!cursor) return null;
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const createdAt = new Date(at ?? '');
  if (!id || Number.isNaN(createdAt.getTime()) || !/^[0-9a-f-]{36}$/.test(id)) throw new ApiError('VALIDATION_FAILED', 'The cursor is not valid');
  return { createdAt, id };
}

export function accountantMessageSendRoutes(options: AccountantMessageRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, settings } = options;
  const app = new OpenAPIHono<AppEnv>();
  const resolverDeps: ResolverDeps = { store: baseStore, ...(options.accountantPlan ? { accountantPlan: options.accountantPlan } : {}), pushEnabled: options.push.enabled };
  const threadDispatch = options.threadEvents ? { threadEvents: options.threadEvents } : {};

  /** The caller must be an accountant: at least one ACTIVE grant. Anyone else gets one 404, as if the routes did not exist. */
  async function accountantId(c: Context<AppEnv>): Promise<string> {
    const { user } = c.get('identity');
    const grants = await store.accountantGrants.listForAccountant(user.id);
    if (!grants.some((g) => g.status === 'ACTIVE')) throw NOT_FOUND();
    return user.id;
  }

  /** The message's bodies: one of the accountant's templates (at a version) or a one-off text, checked as save checks it. */
  async function bodiesOf(userId: string, message: z.infer<typeof MessageContentSchema>): Promise<{ bodies: AccountantMessageBodies; templateId: string | null; templateVersion: number | null }> {
    if ((message.bodies === undefined) === (message.templateId === undefined)) throw new ApiError('VALIDATION_FAILED', 'Give bodies or templateId, not both and not neither');
    if (message.templateId !== undefined) {
      const found = await store.accountantMessageTemplates.get(userId, message.templateId, message.version);
      if (!found) throw NOT_FOUND();
      return { bodies: checkedBodies(found.bodies, { amounts: true }), templateId: found.id, templateVersion: found.version };
    }
    return { bodies: checkedBodies(message.bodies ?? {}, { amounts: true }), templateId: null, templateVersion: null };
  }

  /** When the send goes out: now, or a scheduled time 08:30 to 20:30 in Jerusalem that is not past. */
  function sendAtOf(scheduledFor: string | undefined, now: Date): Date {
    if (scheduledFor === undefined) return now;
    const at = new Date(scheduledFor);
    if (at.getTime() < now.getTime() - PAST_GRACE_MS) throw new ApiError('PAST', 'That time has passed');
    if (!isSchedulable(at)) throw new ApiError('QUIET_HOURS', 'Messages are scheduled between 08:30 and 20:30');
    return at.getTime() > now.getTime() ? at : now;
  }

  /** The monthly cap at `sendAt`: what the counter holds, what scheduled sends will take, and the plan's limit. */
  async function capOf(accountantUserId: string, sendAt: Date, now: Date) {
    const month = monthWindow(sendAt);
    const [plan, table] = await Promise.all([personPlanOf(baseStore, accountantUserId, now), limitsOf(baseStore, now)]);
    const [counters, pending] = await Promise.all([
      baseStore.usage.countersFor(userSubjectKey(accountantUserId), [month.month]),
      store.accountantMessages.pendingOf(accountantUserId, { monthFrom: month.from, monthTo: month.to, ...dayBounds(now) }),
    ]);
    const used = counters.find((x) => x.meter === 'ACCT_MESSAGES')?.count ?? 0;
    return { month, plan, limits: table, cap: hardCapOf(plan, 'ACCT_MESSAGES', null, table), used, scheduledThisMonth: pending.scheduledThisMonth };
  }

  const dayBounds = (at: Date) => {
    const d = dayWindow(at);
    return { dayFrom: d.from, dayTo: d.to };
  };

  /** Send-now and a retry start a dispatch at once; the minute job is the backstop. Never awaited, never thrown. */
  function dispatchSoon(c: Context<AppEnv>): void {
    const now = c.get('now')();
    void runDispatch({ store: baseStore, push: options.push, mailer: options.mailer, logger: options.logger, origin: setupLinkOrigin(settings.portalOrigin, c.req.url), pepper: settings.pepper, ...(options.accountantPlan ? { accountantPlan: options.accountantPlan } : {}), ...threadDispatch, now }).catch((err) =>
      options.logger.error({ err, event: 'accountant_message_dispatch_failed' }, 'accountant message dispatch failed'),
    );
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/messages/recipients',
      tags: ['Accountant messages'],
      summary: 'Who a message would go to (the Check step)',
      description:
        'MUT-981. The one recipient list the send uses: your readable client books through the filter, each with its language, the variables it has no value for (with `message`), the channels its owner gets, and whether cadence leaves it out (one message a client book a day, 3 a week). `count` is the rows not left out; `cap` is this month\'s use of your plan\'s limit. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: MessageRecipientsRequestSchema } } } },
      responses: {
        200: { description: 'The recipients', content: { 'application/json': { schema: MessageRecipientsResponseSchema } } },
        404: errorResponse('Not an accountant with an active client, not your template, or accountant messages are off on this server'),
        422: errorResponse('VALIDATION_FAILED, EMPTY_BODY, UNKNOWN_VARIABLE, AMOUNT_NOT_ALLOWED, QUIET_HOURS or PAST'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const input = c.req.valid('json');
      const now = c.get('now')();
      const sendAt = sendAtOf(input.scheduledFor, now);
      const bodies = input.message ? (await bodiesOf(userId, input.message)).bodies : null;
      const books = await resolveRecipients(resolverDeps, input.filter, { accountantUserId: userId, bodies, sendAt, now });
      const count = books.filter((b) => b.excluded === null).length;
      const cap = await capOf(userId, sendAt, now);
      return c.json(
        {
          count,
          recipients: books.map((b) => ({ profileId: b.profileId, name: b.name, locale: b.locale, missing: b.missing, channels: b.channels, excluded: b.excluded })),
          cap: { used: cap.used, scheduledThisMonth: cap.scheduledThisMonth, limit: cap.cap, after: cap.used + cap.scheduledThisMonth + count },
          holdUntil: holdOf(sendAt),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/messages',
      tags: ['Accountant messages'],
      summary: 'Send a message to client books, now or at a time',
      description:
        'MUT-981. Needs `Idempotency-Key`. The recipients are resolved again: if they are not exactly `confirmedIds`, 409 RECIPIENTS_CHANGED (`details.count`); check again. Client books missing a variable go only when in `sendAnyway`. ' +
        'Over your plan\'s monthly limit (used + scheduled this month + these): 409 PLAN_LIMIT (`limit: accountantMessages`). More than 20 sends a day: 429 RATE_LIMITED. ' +
        'A scheduled time must be 08:30 to 20:30 in Jerusalem (422 QUIET_HOURS) and not past (422 PAST); without one it goes now: in the app at once, push and email at 08:30 when it is night. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      middleware: [identityIdempotent(options.store, 'accountantMessages.send')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: CreateMessageSendRequestSchema } } } },
      responses: {
        201: { description: 'The send (SCHEDULED; a send-now goes out within moments)', content: { 'application/json': { schema: MessageSendSchema } } },
        404: errorResponse('Not an accountant with an active client, not your template, or accountant messages are off on this server'),
        409: errorResponse('RECIPIENTS_CHANGED, PLAN_LIMIT, IDEMPOTENCY or OPERATION_IN_PROGRESS'),
        422: errorResponse('VALIDATION_FAILED (nothing to send to), EMPTY_BODY, UNKNOWN_VARIABLE, AMOUNT_NOT_ALLOWED, QUIET_HOURS, PAST or IDEMPOTENCY_KEY_REQUIRED'),
        429: errorResponse('RATE_LIMITED: 20 sends a day'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const input = c.req.valid('json');
      const now = c.get('now')();
      const sendAt = sendAtOf(input.scheduledFor, now);
      const content = await bodiesOf(userId, input.message);
      const books = (await resolveRecipients(resolverDeps, input.filter, { accountantUserId: userId, bodies: content.bodies, sendAt, now })).filter((b) => b.excluded === null);
      const confirmed = new Set(input.confirmedIds);
      if (books.length !== confirmed.size || books.some((b) => !confirmed.has(b.profileId))) throw new ApiError('RECIPIENTS_CHANGED', 'The recipients changed; check again', { count: books.length });
      const anyway = new Set(input.sendAnyway);
      const ids = books.filter((b) => b.missing.length === 0 || anyway.has(b.profileId)).map((b) => b.profileId);
      if (ids.length === 0) throw new ApiError('VALIDATION_FAILED', 'No client book to send to');
      const cap = await capOf(userId, sendAt, now);
      const cadence = { dayFrom: dayWindow(sendAt).from, dayTo: dayWindow(sendAt).to, weekFrom: weekWindow(sendAt).from, weekTo: weekWindow(sendAt).to };
      const key = c.req.header(IDEMPOTENCY_HEADER) ?? randomUUID();
      const result = await store.accountantMessages.createSend(
        {
          id: randomUUID(),
          accountantUserId: userId,
          templateId: content.templateId,
          templateVersion: content.templateVersion,
          bodies: content.bodies,
          filter: input.filter,
          scheduledFor: sendAt,
          whatsapp: input.whatsapp,
          recipientProfileIds: ids,
          idempotencyKeyDigest: createHash('sha256').update(`${userId}\n${key}`).digest('hex'),
          at: now,
        },
        {
          subjectKey: userSubjectKey(userId),
          month: cap.month.month,
          monthFrom: cap.month.from,
          monthTo: cap.month.to,
          cap: cap.cap,
          dailySends: DAILY_SEND_CAP,
          ...dayBounds(now),
          cadence: { perDay: CADENCE_PER_DAY, perWeek: CADENCE_PER_WEEK, ...cadence },
        },
      );
      switch (result.kind) {
        case 'daily_cap':
          throw new ApiError('RATE_LIMITED', 'You can send 20 messages a day', { reason: 'DAILY_SENDS', max: DAILY_SEND_CAP });
        case 'cadence':
          throw new ApiError('RECIPIENTS_CHANGED', 'The recipients changed; check again', { count: books.length - result.profileIds.length });
        case 'over_cap':
          throw planLimitError({ limit: 'accountantMessages', plan: cap.plan, nextPlan: nextPlanFor(cap.plan), canUpgrade: c.get('planCheckout') ?? false, used: result.used + result.scheduled, cap: result.cap, resetsOn: resetsOn(cap.month.month) });
        case 'duplicate':
        case 'created':
          if (result.kind === 'created') options.logger.info({ event: 'accountant_message_send_created', sendId: result.send.id, recipients: result.send.recipientCount, scheduled: input.scheduledFor !== undefined }, 'accountant message send created');
          if (result.send.status === 'SCHEDULED' && result.send.scheduledFor.getTime() <= now.getTime()) dispatchSoon(c);
          return c.json(sendView(result.send), 201);
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/messages/test',
      tags: ['Accountant messages'],
      summary: 'Send yourself a test of a message',
      description:
        'MUT-1189. The message filled for one of your readable client books, delivered to you only, at once: push with a phone, else email (unless you turned accountant mail off). MUT-1715: it is stored nowhere (no list shows it). It is not a send: no recipient rows, no client is messaged, nothing counts against your plan\'s monthly limit. More than 20 tests a day: 429 RATE_LIMITED. Additive since 1.296.0-mut1189.',
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: MessageTestRequestSchema } } } },
      responses: {
        201: { description: 'The test was pushed or mailed', content: { 'application/json': { schema: MessageTestResponseSchema } } },
        404: errorResponse('Not an accountant with an active client, not your template, not your client book, or accountant messages are off on this server'),
        422: errorResponse('VALIDATION_FAILED, EMPTY_BODY, UNKNOWN_VARIABLE or AMOUNT_NOT_ALLOWED'),
        429: errorResponse('RATE_LIMITED: 20 tests a day'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const input = c.req.valid('json');
      const now = c.get('now')();
      const content = await bodiesOf(userId, input.templateId !== undefined ? { templateId: input.templateId, ...(input.version !== undefined ? { version: input.version } : {}) } : input.bodies !== undefined ? { bodies: input.bodies } : {});
      if (!(await readableBooksOf(resolverDeps, userId, now)).includes(input.profileId)) throw NOT_FOUND();
      const [book] = await resolveBooks(resolverDeps, [input.profileId], { accountantUserId: userId, bodies: content.bodies, sendAt: now, now, ...(input.locale ? { locale: input.locale } : {}) });
      const owner = book?.owners[0];
      if (!book || !owner || owner.text === null || owner.text.length === 0) throw new ApiError('VALIDATION_FAILED', 'Nothing to send in that language');
      // The channels are the accountant's own, not the client's: a phone gets push, else email, and the test never waits for the morning.
      const me = await baseStore.users.getById(userId);
      if (!me) throw NOT_FOUND();
      const hasPush = options.push.enabled && (await baseStore.pushDevices.countLive(userId, now)) > 0;
      const channels = channelPlanFor({ active: me.status === 'ACTIVE', hasPush, claimed: true, muted: false, mailWanted: mailWanted(me.mailPrefs, 'accountantNotices'), hasEmail: me.email.length > 0 }, now, now);
      const messageId = randomUUID();
      // MUT-1715: the test is its usage event (the daily cap counts those) and the push or mail; nothing else is stored.
      const { session, via } = c.get('identity');
      const door = doorOf({ kind: 'session', sessionKind: session?.kind ?? null, delegated: via != null });
      const event = usageEvent({ subjectKey: userSubjectKey(userId), plan: await personPlanOf(baseStore, userId, now), door, actorUserId: userId }, { kind: 'ACCOUNTANT_MESSAGE_TEST', detail: null, entityKey: messageId, organizationId: book.profileId }, now);
      const written = await store.accountantMessages.recordTest({ accountantUserId: userId, event, dailyTests: DAILY_SEND_CAP, ...dayBounds(now) });
      if (written.kind === 'daily_cap') throw new ApiError('RATE_LIMITED', 'You can send 20 tests a day', { reason: 'DAILY_TESTS', max: DAILY_SEND_CAP });
      const test = { contentId: messageId, organizationId: book.profileId, recipientUserId: userId, accountantUserId: userId, accountantName: (me.displayName ?? '').slice(0, 120), locale: owner.locale, body: owner.text.slice(0, 1200) };
      const deps = { store: baseStore, push: options.push, mailer: options.mailer, logger: options.logger, origin: setupLinkOrigin(settings.portalOrigin, c.req.url), pepper: settings.pepper, now };
      for (const ch of channels) if (ch.status === 'PENDING' && ch.channel !== 'APP') await deliverTest(deps, { ...test, messageId, channel: ch.channel === 'PUSH' ? 'PUSH' : 'EMAIL' });
      await store.audit.append({ organizationId: book.profileId, actorType: 'USER', actorId: userId, action: 'accountant_message.test_sent', entityType: 'accountant_message', entityId: messageId, metadata: { channels: channelsUsed(channels).filter((ch) => ch !== 'app').join(',') }, requestId: c.get('requestId') });
      options.logger.info({ event: 'accountant_message_test_sent', messageId }, 'accountant message test sent');
      // MUT-1715: no list shows a test any more, so `app` is never among its channels.
      return c.json({ messageId, locale: owner.locale, missing: owner.missing, channels: channelsUsed(channels).filter((ch) => ch !== 'app') }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/messages',
      tags: ['Accountant messages'],
      summary: 'Your scheduled or sent messages',
      description: 'MUT-981. `state=scheduled`: what waits to go, soonest first; `state=sent` (default): everything else, newest first. Pages with `after` = `nextAfter`. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { query: MessageSendListQuerySchema },
      responses: {
        200: { description: 'The sends', content: { 'application/json': { schema: MessageSendListSchema } } },
        404: errorResponse('Not an accountant with an active client, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const q = c.req.valid('query');
      const page = await store.accountantMessages.listSends({ accountantUserId: userId, state: q.state, limit: q.limit, after: q.after ?? null });
      return c.json({ items: page.items.map(sendView), nextAfter: page.nextAfter }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/messages/{id}',
      tags: ['Accountant messages'],
      summary: 'One send, a row per client book',
      description: 'MUT-981. Each row: the client book, its language, the variables it had no value for, whether it was read, and each channel\'s state (PENDING, SENT, FAILED, SKIPPED with a reason). A FAILED row may be retried. Someone else\'s send is 404. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { params: MessageSendIdParamSchema },
      responses: {
        200: { description: 'The send', content: { 'application/json': { schema: MessageSendDetailSchema } } },
        404: errorResponse('Not your send, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const send = await store.accountantMessages.getSend(userId, c.req.valid('param').id);
      if (!send) throw NOT_FOUND();
      const rows = await store.accountantMessages.rowsOf(send.id);
      const organizations = await Promise.all([...new Set(rows.map((r) => r.organizationId))].map((id) => baseStore.organizations.getById(id)));
      const nameOf = new Map(organizations.filter((o) => o !== null).map((o) => [o.id, o.name]));
      return c.json(
        {
          ...sendView(send),
          rows: rows.map((r) => ({
            messageId: r.messageId,
            profileId: r.organizationId,
            name: nameOf.get(r.organizationId) ?? '',
            locale: r.locale,
            missing: r.missingVars as ('clientName' | 'businessName' | 'accountantName' | 'officeName' | 'vatPeriod' | 'vatDueDate')[],
            read: r.readAt !== null,
            deliveries: r.deliveries.map((d) => ({ channel: d.channel.toLowerCase() as 'app' | 'push' | 'email' | 'whatsapp', status: d.status, reason: d.reason, notBefore: d.notBefore?.toISOString() ?? null })),
            retryable: r.deliveries.some((d) => d.status === 'FAILED' && retryable(d.reason)),
          })),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/messages/{id}/cancel',
      tags: ['Accountant messages'],
      summary: 'Cancel a scheduled send',
      description: 'MUT-981. Only while it is SCHEDULED; once it is going out, 409 CONFLICT (`details.reason` NOT_SCHEDULED). A cancelled send never goes. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { params: MessageSendIdParamSchema },
      responses: {
        200: { description: 'The send, CANCELLED', content: { 'application/json': { schema: MessageSendSchema } } },
        404: errorResponse('Not your send, or accountant messages are off on this server'),
        409: errorResponse('CONFLICT: not scheduled any more'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const id = c.req.valid('param').id;
      const outcome = await store.accountantMessages.cancel({ accountantUserId: userId, id, at: c.get('now')() });
      if (outcome === 'not_found') throw NOT_FOUND();
      if (outcome === 'not_scheduled') throw new ApiError('CONFLICT', 'This message is already going out', { reason: 'NOT_SCHEDULED' });
      return c.json(sendView((await store.accountantMessages.getSend(userId, id))!), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/messages/{id}/messages/{messageId}/retry',
      tags: ['Accountant messages'],
      summary: 'Send one client\'s failed deliveries again',
      description: 'MUT-981. Only that client\'s FAILED push or email goes again (at 08:30 when it is night); every other row is untouched. A suppressed address can\'t be retried. Nothing to retry: 409 CONFLICT (`details.reason` NOTHING_TO_RETRY). Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { params: MessageRetryParamSchema },
      responses: {
        204: { description: 'Queued again' },
        404: errorResponse('Not your send or row, or accountant messages are off on this server'),
        409: errorResponse('CONFLICT: nothing to retry'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const { id, messageId } = c.req.valid('param');
      const now = c.get('now')();
      const sendable = nextSendableAt(now);
      const outcome = await store.accountantMessages.retry({ accountantUserId: userId, sendId: id, messageId, notBefore: sendable.getTime() > now.getTime() ? sendable : null, at: now });
      if (outcome === 'not_found') throw NOT_FOUND();
      if (outcome === 'nothing_to_retry') throw new ApiError('CONFLICT', 'Nothing failed here', { reason: 'NOTHING_TO_RETRY' });
      dispatchSoon(c);
      return c.body(null, 204);
    },
  );

  // ---- the client: their own messages and mutes ----

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/accountant-messages',
      tags: ['Accountant messages'],
      summary: 'Messages from your accountants',
      description: 'MUT-981. Yours only, newest first; pages with `cursor` = `nextCursor`. `unread` counts the unread ones. Nothing here names anyone else who got the same message. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { query: ReceivedMessageListQuerySchema },
      responses: {
        200: { description: 'Your messages', content: { 'application/json': { schema: ReceivedMessageListSchema } } },
        404: errorResponse('Accountant messages are off on this server'),
        422: errorResponse('VALIDATION_FAILED: a cursor that is not one'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const q = c.req.valid('query');
      const before = parseCursor(q.cursor);
      // MUT-1711, MUT-1715: from the threads only (same shape; the installed phone builds 31-39 read it until MUT-1997).
      const [items, unread] = await Promise.all([listReceivedFromThreads(store, { userId: user.id, limit: q.limit + 1, before }), unreadFromThreads(store, user.id).then((u) => u.total)]);
      const page = items.slice(0, q.limit);
      return c.json({ items: page.map(receivedView), nextCursor: items.length > q.limit && page.length > 0 ? cursorOf(page.at(-1)!) : null, unread }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/accountant-messages/{id}',
      tags: ['Accountant messages'],
      summary: 'One message from your accountant',
      description: 'MUT-981. Yours only; anyone else\'s is 404. Reading it does not mark it read (POST …/read does). Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { params: ReceivedMessageIdParamSchema },
      responses: {
        200: { description: 'The message', content: { 'application/json': { schema: ReceivedMessageSchema } } },
        404: errorResponse('Not your message, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = c.get('identity').user.id;
      const { id } = c.req.valid('param');
      const found = await getReceivedFromThreads(store, userId, id);
      if (!found) throw NOT_FOUND();
      return c.json(receivedView(found), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/accountant-messages/{id}/read',
      tags: ['Accountant messages'],
      summary: 'Mark a message read',
      description: 'MUT-981. The first read is kept; a repeat answers 204 too. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { params: ReceivedMessageIdParamSchema },
      responses: {
        204: { description: 'Read' },
        404: errorResponse('Not your message, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const input = { userId: c.get('identity').user.id, id: c.req.valid('param').id, at: c.get('now')() };
      const marked = await markReadFromThreads(store, input);
      if (!marked) throw NOT_FOUND();
      return c.body(null, 204);
    },
  );

  /** The accountants who read a profile the person owns or co-owns (who their messages go to, MUT-2916), and any they muted: the rows of Settings › Accountant. */
  async function mutesOf(userId: string) {
    const owned = await ownedOrCoOwnedProfilesOf(baseStore, userId);
    const grants = (await Promise.all(owned.map((o) => baseStore.accountantGrants.listByOrganization(o.id)))).flat();
    const active = grants.filter((g) => g.status === 'ACTIVE' && g.accountantUserId !== null).map((g) => g.accountantUserId!);
    const mutes = await store.accountantMessages.listMutes(userId);
    const ids = [...new Set([...active, ...mutes.map((m) => m.accountantUserId)])];
    const people = await Promise.all(ids.map((id) => baseStore.users.getById(id)));
    // MUT-1711: a row a block made alone is not a mute the person chose (email still stops while blocked).
    const muted = new Set(mutes.filter((m) => m.source !== 'BLOCK').map((m) => m.accountantUserId));
    return ids.map((id, i) => ({ accountantUserId: id, accountantName: people[i]?.displayName ?? '', muted: muted.has(id) }));
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/accountant-message-mutes',
      tags: ['Accountant messages'],
      summary: 'Your accountants and whether their messages reach you by email',
      description: 'MUT-981. One row per accountant who reads one of your profiles, and any you muted. `muted`: their messages don\'t come by email (or WhatsApp); they still arrive in the app. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The accountants', content: { 'application/json': { schema: MessageMuteListSchema } } },
        404: errorResponse('Accountant messages are off on this server'),
      },
    }),
    async (c) => c.json({ items: await mutesOf(c.get('identity').user.id) }, 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/accountant-message-mutes/{accountantUserId}',
      tags: ['Accountant messages'],
      summary: 'Mute or unmute one accountant\'s messages by email',
      description: 'MUT-981. Only for an accountant on your list (GET …/accountant-message-mutes); anyone else is 404. Idempotent, so no Idempotency-Key. Additive since 1.266.0-mut981.',
      security: SESSION_ONLY,
      request: { params: MessageMuteParamSchema, body: { required: true, content: { 'application/json': { schema: SetMessageMuteRequestSchema } } } },
      responses: {
        200: { description: 'The row now', content: { 'application/json': { schema: MessageMuteSchema } } },
        404: errorResponse('Not one of your accountants, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { accountantUserId } = c.req.valid('param');
      const row = (await mutesOf(user.id)).find((r) => r.accountantUserId === accountantUserId);
      if (!row) throw NOT_FOUND();
      const { muted } = c.req.valid('json');
      await store.accountantMessages.setMute({ recipientUserId: user.id, accountantUserId, muted, source: 'SETTINGS', at: c.get('now')() });
      options.logger.info({ event: 'accountant_message_mute', muted, source: 'SETTINGS' }, 'accountant message mute changed');
      return c.json({ ...row, muted }, 200);
    },
  );

  // ---- public: the mail's way out (the signed token names one person and one accountant) ----

  async function ipBudget(c: Context<AppEnv>): Promise<Date> {
    const now = c.get('now')();
    const ip = await options.ipLimiter.check(`mail-off:${requestClientIp((name) => c.req.header(name), settings)}`, now);
    if (!ip.allowed) {
      c.header('Retry-After', String(ip.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
    }
    return now;
  }

  async function tokenPair(token: string) {
    const pair = verifyMuteToken(settings.pepper, token);
    const [person, accountant] = pair ? await Promise.all([baseStore.users.getById(pair.userId), baseStore.users.getById(pair.accountantUserId)]) : [null, null];
    if (!pair || !person || person.status !== 'ACTIVE' || !accountant) throw new ApiError('NOT_FOUND', 'This link no longer works');
    return { userId: person.id, accountantUserId: accountant.id, accountantName: accountant.displayName };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-preferences/accountant-messages',
      tags: ['Accountant messages'],
      summary: 'The mute page of an accountant\'s message (from its email link)',
      description:
        'MUT-981. The token from the link\'s fragment names you and one accountant. Without `muted`, it only reads: the accountant\'s name and whether they are muted (the page asks first). With it, it mutes or unmutes that accountant by email; messages still arrive in the app. An unknown or voided token answers 404. Additive since 1.266.0-mut981.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: MessageMuteByLinkRequestSchema } } } },
      responses: {
        200: { description: 'The state now', content: { 'application/json': { schema: MessageMuteByLinkSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: the link no longer works, or accountant messages are off on this server'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
      const now = await ipBudget(c);
      const { token, muted } = c.req.valid('json');
      const pair = await tokenPair(token);
      if (muted !== undefined) {
        await baseStore.accountantMessages.setMute({ recipientUserId: pair.userId, accountantUserId: pair.accountantUserId, muted, source: 'EMAIL', at: now });
        options.logger.info({ event: 'accountant_message_mute', muted, source: 'EMAIL' }, 'accountant message mute changed');
        return c.json({ accountantName: pair.accountantName, muted }, 200);
      }
      const isMuted = (await baseStore.accountantMessages.mutedAmong(pair.accountantUserId, [pair.userId])).has(pair.userId);
      return c.json({ accountantName: pair.accountantName, muted: isMuted }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-preferences/accountant-messages/unsubscribe',
      tags: ['Accountant messages'],
      summary: 'One-click mute of one accountant\'s messages by email (RFC 8058)',
      description:
        'MUT-981. The List-Unsubscribe URL of an accountant\'s message. A mail client posts `List-Unsubscribe=One-Click` with no page and no origin, so there is no same-origin check; the token can only mute that one accountant for that one person. The client address\'s budget applies. Additive since 1.266.0-mut981.',
      security: [],
      request: { query: MessageUnsubscribeQuerySchema },
      responses: {
        200: { description: 'Muted', content: { 'application/json': { schema: MessageMuteByLinkSchema } } },
        404: errorResponse('NOT_FOUND: the link no longer works'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await ipBudget(c);
      const pair = await tokenPair(c.req.valid('query').token);
      await baseStore.accountantMessages.setMute({ recipientUserId: pair.userId, accountantUserId: pair.accountantUserId, muted: true, source: 'EMAIL', at: now });
      options.logger.info({ event: 'accountant_message_mute', muted: true, source: 'EMAIL_ONE_CLICK' }, 'accountant message mute changed');
      return c.json({ accountantName: pair.accountantName, muted: true }, 200);
    },
  );

  // ---- the job ----

  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/accountant-messages/dispatch',
      tags: ['Accountant messages'],
      summary: 'Every minute: send what is due and deliver push and email (Cloud Scheduler)',
      description:
        'MUT-981. Takes the scheduled sends whose time has come (and any stuck for 10 minutes), writes each client\'s message once, counts the plan\'s use, and delivers up to 200 waiting push and email rows. Two runs at once never send anything twice. Counts only. 404 while ACCOUNTANT_MESSAGES is off. Additive since 1.266.0-mut981.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run\'s counts', content: { 'application/json': { schema: AccountantMessageDispatchSummarySchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('The feature is off on this server'),
        503: errorResponse('JOBS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      if (!options.enabled) throw NOT_FOUND();
      const summary = await runDispatch({
        store: baseStore,
        push: options.push,
        mailer: options.mailer,
        logger: options.logger,
        origin: setupLinkOrigin(settings.portalOrigin, c.req.url),
        pepper: settings.pepper,
        ...(options.accountantPlan ? { accountantPlan: options.accountantPlan } : {}),
        ...threadDispatch,
        now: c.get('now')(),
      });
      options.logger.info({ job: 'accountant-message-dispatch', ...summary }, 'accountant messages dispatched');
      return c.json(summary, 200);
    },
  );

  return app;
}
