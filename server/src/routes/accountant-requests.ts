import { isForThisAccount } from '../accountants/team-invites.js';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import { autoLinkClient, type ClientLinker } from '../client-records/customer-link.js';
import { capName } from '../accountant-messages/sender-name.js';
import { assertNotYou, clientOf, grantAudit, withWriteLevel } from '../accountants/grants.js';
import {
  ACCOUNTANT_REQUEST_HISTORY_MS,
  ACCOUNTANT_REQUEST_LIMITS,
  ACCOUNTANT_REQUEST_NOTE_MAX,
  ACCOUNTANT_REQUEST_TTL_MS,
  accountantRequestStatusAt,
  byNewest,
} from '../accountants/requests.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { gateBusinessWrite, gateNow, readOnlyAmong } from '../auth/billing-gate.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { sessionDigest } from '../auth/sessions.js';
import { normalizeEmail } from '../auth/users.js';
import { domainOf } from '../email/domains/screen.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import { IDEMPOTENCY_HEADER, requestFingerprint, requireKey, runIdempotent } from '../idempotency.js';
import type { Logger } from '../logger.js';
import { ownedProfileOf, ownedProfilesOf } from '../personal-profile.js';
import { NO_EVENT_PUSH, type EventPush } from '../push/event-push.js';
import type { AccountantClientRequestRecord, AccountantGrantRecord, AccountantRequestCursor, AuditEventInput, LedgerStore, UserRecord } from '../repositories/ports.js';
import { AccountantClientSchema, ErrorEnvelopeSchema } from '../schemas.js';
import { isRefusedInviteDomain } from './accountants.js';
import { calendarDayOf } from './invite-shared.js';
import { PERSON } from './security.js';

/**
 * MUT-2001 (MUT-1425 R1, ADR-626): an approved accountant asks any address to share profiles with them; the person
 * accepts per profile or declines; the desk reads one list of both directions (its requests and owners' invites to it).
 *
 *   Accountant (session; approved to create customers, else 403 ACCOUNTANT_NOT_APPROVED):
 *     POST /v1/clients/requests                    send (always 202, whether or not the address has an account)
 *     GET  /v1/clients/requests                    the Invites list: outgoing requests and incoming owner invites
 *     POST /v1/clients/requests/{id}/cancel        cancel a pending request
 *     POST /v1/clients/requests/{id}/resend        a new expiry and a new notice (counted in the limits)
 *     POST /v1/clients/invites/{grantId}/accept    accept an owner's invite to the verified address (as the token accept)
 *     POST /v1/clients/invites/{grantId}/decline   decline it (the owner's Sharing shows it declined)
 *   The person (session; the whole account, not one profile):
 *     GET  /v1/me/accountant-requests              requests addressed to them
 *     POST /v1/me/accountant-requests/{id}/accept  {profileIds}: one ACTIVE grant per owned profile
 *     POST /v1/me/accountant-requests/{id}/decline
 *
 * 404 for every path while ACCOUNTANT_REQUESTS is off.
 */
export const ACCOUNTANT_REQUEST_ENDPOINTS: ReadonlySet<string> = new Set([
  'POST /v1/clients/requests',
  'GET /v1/clients/requests',
  'POST /v1/clients/requests/:id/cancel',
  'POST /v1/clients/requests/:id/resend',
  'POST /v1/clients/invites/:grantId/accept',
  'POST /v1/clients/invites/:grantId/decline',
  'GET /v1/me/accountant-requests',
  'POST /v1/me/accountant-requests/:id/accept',
  'POST /v1/me/accountant-requests/:id/decline',
]);

/** They act on the person, like GET /v1/me: no X-Mutaba3a-Profile. */
export const ACCOUNTANT_REQUEST_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = ACCOUNTANT_REQUEST_ENDPOINTS;

const SEND_OPERATION = 'accountant-request.send';

/** The note written as the first message of the pair's conversation (MUT-1427), best effort. */
export type RequestNoteWriter = (input: { accountantUserId: string; organizationId: string; body: string; now: Date; requestId: string | null }) => Promise<void>;

export interface AccountantRequestRouteOptions {
  /** The caller's guarded store. */
  store: LedgerStore;
  /** Beneath the guard: the other side's account, profiles and blocks, and the notices. */
  baseStore: LedgerStore;
  settings: SessionSettings;
  mailer: Mailer;
  logger: Logger;
  eventPush?: EventPush;
  /** ACCOUNTANTS_PER_PROFILE_MAX. */
  maxPerProfile: number;
  /** ACCOUNTANT_REQUEST_NOTE_TO_THREAD with the conversations on: the note becomes the first message. Absent: it doesn't. */
  noteToThread?: RequestNoteWriter;
  /** MUT-1726: links a client the office takes on to a customer on its books. */
  clientLinker?: ClientLinker;
  /**
   * Runs the notices (mail, push) after the answer is decided, so the send's timing doesn't depend on whether the address
   * has an account. Default: fire and forget. Tests pass one that collects the promises.
   */
  defer?: (work: () => Promise<void>) => void;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });

export const AccountantRequestSendSchema = z
  .object({
    email: z.string().trim().email().max(254),
    note: z.string().trim().max(ACCOUNTANT_REQUEST_NOTE_MAX).optional(),
  })
  .openapi('AccountantRequestSend');

export const AccountantRequestSentSchema = z.object({ id: z.string().uuid(), status: z.literal('pending') }).openapi('AccountantRequestSent');

const STATUS = z.enum(['pending', 'accepted', 'declined', 'cancelled', 'expired']);

export const AccountantInviteRowSchema = z
  .object({
    id: z.string().uuid().openapi({ description: 'The request id (outgoing) or the owner invite’s grant id (incoming)' }),
    direction: z.enum(['outgoing', 'incoming']),
    name: z.string().openapi({ description: 'The client’s name when known to you (incoming invites, accepted requests); otherwise the address' }),
    email: z.string(),
    profileNames: z.array(z.string()).openapi({ description: 'Incoming only: the profile the owner shares; empty for outgoing' }),
    status: STATUS,
    createdAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    respondedAt: z.string().datetime().nullable(),
  })
  .openapi('AccountantInviteRow');

export const AccountantInviteListSchema = z
  .object({ items: z.array(AccountantInviteRowSchema), nextCursor: z.string().nullable() })
  .openapi('AccountantInviteList');

export const AccountantInviteListQuerySchema = z.object({
  cursor: z.string().max(200).optional().openapi({ param: { name: 'cursor', in: 'query' } }),
  limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ param: { name: 'limit', in: 'query' } }),
});

const RequestIdParamSchema = z.object({ id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }) });
const InviteGrantParamSchema = z.object({ grantId: z.string().uuid().openapi({ param: { name: 'grantId', in: 'path' } }) });

export const ReceivedAccountantRequestSchema = z
  .object({
    id: z.string().uuid(),
    accountant: z.object({ name: z.string().openapi({ description: 'The office, or the name the accountant set, or their own name' }), email: z.string() }),
    note: z.string().nullable(),
    createdAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
  })
  .openapi('ReceivedAccountantRequest');

export const ReceivedAccountantRequestListSchema = z.object({ items: z.array(ReceivedAccountantRequestSchema) }).openapi('ReceivedAccountantRequestList');

export const AcceptAccountantRequestSchema = z.object({ profileIds: z.array(z.string().uuid()).min(1).max(50) }).openapi('AcceptAccountantRequest');

export const AcceptedAccountantRequestSchema = z
  .object({
    granted: z.array(z.object({ profileId: z.string().uuid() })),
    skipped: z.array(z.object({ profileId: z.string().uuid(), reason: z.enum(['already', 'limit']) })),
  })
  .openapi('AcceptedAccountantRequest');

/** `<ISO createdAt>|<id>` in base64url: the keyset position. */
function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString('base64url');
}

function decodeCursor(raw: string | undefined): AccountantRequestCursor | null {
  if (!raw) return null;
  const [iso, id] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  const createdAt = new Date(iso ?? '');
  if (!id || Number.isNaN(createdAt.getTime())) throw new ApiError('VALIDATION_FAILED', 'Invalid cursor');
  return { createdAt, id };
}

function requestAudit(request: Pick<AccountantClientRequestRecord, 'id'>, organizationId: string, action: string, actorId: string, requestId: string | null): AuditEventInput {
  return { organizationId, actorType: 'USER', actorId, action, entityType: 'accountant_client_request', entityId: request.id, metadata: {}, requestId };
}

export function accountantRequestRoutes(options: AccountantRequestRouteOptions): OpenAPIHono<AppEnv> {
  return accountantRequestKit(options).routes;
}

/** The routes and the send itself, which Add client calls on an address that has an account (Basel 2026-12-15, A). */
export function accountantRequestKit(options: AccountantRequestRouteOptions): { routes: OpenAPIHono<AppEnv>; send: AccountantRequestSender } {
  const { store, baseStore, settings, mailer, logger, maxPerProfile } = options;
  const eventPush = options.eventPush ?? NO_EVENT_PUSH;
  const defer =
    options.defer ??
    ((work: () => Promise<void>) => {
      void work().catch((err: unknown) => logger.error({ err, event: 'accountant_request_notice_failed' }, 'accountant request notice failed'));
    });
  const app = new OpenAPIHono<AppEnv>();

  /** Audit rows live on a profile: the accountant's personal (or first owned) one. */
  async function auditHomeOf(userId: string): Promise<string> {
    const owned = await ownedProfilesOf(baseStore, userId);
    const personal = owned.find((o) => o.personalOwnerUserId === userId) ?? owned[0];
    if (!personal) throw new ApiError('NOT_FOUND', 'Not found');
    return personal.id;
  }

  /** The approval gate Add client uses (POST /v1/accountant/customers). */
  async function requireApproved(user: UserRecord): Promise<void> {
    const approval = await baseStore.provision.approvalOf(user.id);
    if (!approval?.enabled) throw new ApiError('ACCOUNTANT_NOT_APPROVED', 'The operator has not approved you to add clients');
  }

  /** What the client reads: the accountant's office, else the office name they set, else their own name. */
  async function senderNameOf(accountantUserId: string): Promise<string> {
    const officeId = await baseStore.accountantGrants.officeOf(accountantUserId);
    const office = officeId ? capName((await baseStore.organizations.getById(officeId))?.name) : '';
    if (office) return office;
    const set = capName(await baseStore.accountantMessageTemplates.getOfficeName(accountantUserId));
    if (set) return set;
    return capName((await baseStore.users.getById(accountantUserId))?.displayName);
  }

  /** The mail (both cases) and, for a verified account that hasn't blocked the accountant, the push. Never throws. */
  async function notify(c: Context<AppEnv>, request: AccountantClientRequestRecord, now: Date): Promise<void> {
    const to = request.targetEmail;
    if (!to) return;
    const target = request.targetUserId ? await baseStore.users.getById(request.targetUserId) : null;
    if (target && (await baseStore.accountantMessages.blockedAmong(request.accountantUserId, [target.id])).has(target.id)) return;
    const officeName = await senderNameOf(request.accountantUserId);
    const origin = setupLinkOrigin(settings.portalOrigin, c.req.url);
    const link = target ? `${origin}/?request=${request.id}` : `${origin}/signup?request=${request.id}`;
    try {
      const sent = await mailer.send({
        to,
        template: 'accountant-request',
        locale: target?.locale ?? request.locale,
        vars: { officeName, link, expiresOn: calendarDayOf(request.expiresAt, 'Asia/Jerusalem'), newAccount: !target },
        idempotencyKey: `accountant-request:${request.id}:${(request.resentAt ?? request.createdAt).getTime()}`,
      });
      if (sent.status !== 'sent') logger.info({ template: 'accountant-request', outcome: sent.status }, 'accountant request mail not sent');
    } catch (err) {
      logger.error({ err, template: 'accountant-request' }, 'accountant request mail failed');
    }
    if (target) {
      await eventPush.send(target.id, 'accountant_request', { eventKey: `accountant-request:${request.id}:${(request.resentAt ?? request.createdAt).getTime()}`, data: { requestId: request.id }, names: { office: officeName } }, now);
    }
  }

  /** The address's verified account, if any (an unverified one is treated as no account: it can't prove the address). */
  async function verifiedAccountOf(email: string): Promise<UserRecord | null> {
    const found = await baseStore.users.findByEmail(email);
    return found && found.emailVerifiedAt !== null ? found : null;
  }

  /**
   * The send, shared with Add client on an address that has an account (Basel 2026-12-15, option A). The answer is the
   * same `pending` whatever happened: created, already open, or every profile already shared (nothing new written).
   * Only the limits answer otherwise (429, the same shape for the cool-off).
   */
  async function send(c: Context<AppEnv>, user: UserRecord, rawEmail: string, note: string | null, now: Date): Promise<{ id: string }> {
    const email = normalizeEmail(rawEmail);
    if (isRefusedInviteDomain(domainOf(email))) throw new ApiError('VALIDATION_FAILED', 'Use the client’s own address, not a throwaway or forwarding one', { reason: 'ADDRESS_REFUSED' });
    const target = await verifiedAccountOf(email);
    if (target) {
      const owned = await ownedProfilesOf(baseStore, target.id);
      const shared = await Promise.all(owned.map((o) => baseStore.accountantGrants.findActive(user.id, o.id)));
      if (target.id === user.id || (owned.length > 0 && shared.every(Boolean))) return { id: randomUUID() };
    }
    const requestId = c.get('requestId');
    const home = await auditHomeOf(user.id);
    const result = await store.accountantRequests.create({
      id: randomUUID(),
      accountantUserId: user.id,
      targetEmail: email,
      targetEmailDigest: sessionDigest(settings.pepper, email),
      targetUserId: target?.id ?? null,
      note: note && note.length > 0 ? note : null,
      locale: user.locale,
      at: now,
      expiresAt: new Date(now.getTime() + ACCOUNTANT_REQUEST_TTL_MS),
      limits: ACCOUNTANT_REQUEST_LIMITS,
      auditFor: (r) => [requestAudit(r, home, 'accountant.request.sent', user.id, requestId)],
    });
    if (result.kind === 'limited') throw limited(c, result.retryAfterSeconds);
    if (result.kind === 'created') {
      const created = result.request;
      defer(() => notify(c, created, now));
    }
    return { id: result.request.id };
  }

  function limited(c: Context<AppEnv>, retryAfterSeconds: number): ApiError {
    c.header('Retry-After', String(retryAfterSeconds));
    return new ApiError('RATE_LIMITED', 'Too many requests; try again later', { retryAfterSeconds });
  }

  async function outgoingRow(r: AccountantClientRequestRecord, now: Date) {
    const status = accountantRequestStatusAt(r, now);
    const client = status === 'accepted' && r.targetUserId ? await baseStore.users.getById(r.targetUserId) : null;
    const email = r.targetEmail ?? '';
    return {
      id: r.id,
      direction: 'outgoing' as const,
      name: client?.displayName ?? email,
      email,
      profileNames: [],
      status,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      respondedAt: r.respondedAt?.toISOString() ?? null,
    };
  }

  async function incomingRow(g: AccountantGrantRecord) {
    const owner = g.invitedByUserId ? await baseStore.users.getById(g.invitedByUserId) : null;
    const profile = await baseStore.organizations.getById(g.organizationId);
    return {
      id: g.id,
      direction: 'incoming' as const,
      name: owner?.displayName ?? owner?.email ?? '',
      email: owner?.email ?? '',
      profileNames: profile ? [profile.name] : [],
      status: g.status === 'DECLINED' ? ('declined' as const) : ('pending' as const),
      createdAt: g.createdAt.toISOString(),
      expiresAt: (g.teamInviteExpiresAt ?? g.inviteExpiresAt).toISOString(),
      respondedAt: g.status === 'DECLINED' ? (g.revokedAt?.toISOString() ?? null) : null,
    };
  }

  // ---- The accountant's desk --------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/requests',
      tags: ['Accountants'],
      summary: 'Ask an address to share their books with you',
      description: `MUT-2001 (ADR-626). Approved accountants only (403 ACCOUNTANT_NOT_APPROVED). Always 202 \`{id, status: "pending"}\`, whether or not the address has an account: an account gets the request in the app, a push and a mail; an unknown address gets a mail with a sign-up link. The same 202 when a live request to the address is open (its id) or when the address already shares every profile with you (nothing written). Limits: 30 sends a day, 5 to one address a week, none for 7 days after the address declined: 429 RATE_LIMITED with details.retryAfterSeconds and Retry-After. Requires ${IDEMPOTENCY_HEADER}. 404 while ACCOUNTANT_REQUESTS is off.`,
      security: PERSON,
      request: { body: jsonBody(AccountantRequestSendSchema) },
      responses: {
        202: { description: 'Sent (or nothing new was needed)', content: { 'application/json': { schema: AccountantRequestSentSchema } } },
        403: errorResponse('ACCOUNTANT_NOT_APPROVED'),
        404: errorResponse('The feature is off on this server'),
        422: errorResponse('IDEMPOTENCY_KEY_REQUIRED, IDEMPOTENCY_KEY_REUSED, or VALIDATION_FAILED (details.reason ADDRESS_REFUSED: a disposable or relay address)'),
        429: errorResponse('RATE_LIMITED: details.retryAfterSeconds'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireApproved(user);
      const key = requireKey(c, SEND_OPERATION);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const outcome = await runIdempotent(
        {
          claim: (a) => store.userIdempotency.claim({ userId: user.id, ...a }),
          complete: (a) => store.userIdempotency.complete({ userId: user.id, ...a }),
          fail: (a) => store.userIdempotency.fail({ userId: user.id, ...a }),
        },
        { key, operation: SEND_OPERATION, fingerprints: [requestFingerprint('POST', c.req.path, JSON.stringify(body))], now },
        async () => ({ status: 202, body: { id: (await send(c, user, body.email, body.note ?? null, now)).id, status: 'pending' } }),
      );
      if (outcome.replayed) c.header('Idempotent-Replayed', 'true');
      return c.json(outcome.body as { id: string; status: 'pending' }, 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/requests',
      tags: ['Accountants'],
      summary: 'The Invites list: your requests and owners’ invites to you',
      description:
        'MUT-2001 (ADR-626). Newest first, keyset paged (`cursor` from `nextCursor`). Outgoing: your requests of the last 90 days in every state (expired is computed). Incoming: owners’ live invites addressed exactly to your verified address, and the ones you declined in the last 90 days. 404 while ACCOUNTANT_REQUESTS is off.',
      security: PERSON,
      request: { query: AccountantInviteListQuerySchema },
      responses: {
        200: { description: 'The rows', content: { 'application/json': { schema: AccountantInviteListSchema } } },
        404: errorResponse('The feature is off on this server'),
        422: errorResponse('VALIDATION_FAILED: a malformed cursor'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const { cursor: raw, limit } = c.req.valid('query');
      const cursor = decodeCursor(raw);
      const since = new Date(now.getTime() - ACCOUNTANT_REQUEST_HISTORY_MS);
      const [outgoing, incoming] = await Promise.all([
        store.accountantRequests.listForAccountant({ accountantUserId: user.id, since, cursor, limit: limit + 1 }),
        user.emailVerifiedAt ? store.accountantGrants.listInvitesToEmail({ inviteEmail: normalizeEmail(user.email), at: now, since, cursor, limit: limit + 1 }) : Promise.resolve([]),
      ]);
      const merged = [...outgoing.map((r) => ({ kind: 'out' as const, r, createdAt: r.createdAt, id: r.id })), ...incoming.map((g) => ({ kind: 'in' as const, g, createdAt: g.createdAt, id: g.id }))].sort(byNewest);
      const page = merged.slice(0, limit);
      // MUT-2892: one opened for a Barmajiyat account is that account's alone, whoever has the address here.
      const theirs = await Promise.all(page.map((m) => m.kind === 'out' || isForThisAccount(baseStore, m.g, user)));
      const items = await Promise.all(page.filter((_m, i) => theirs[i]).map((m) => (m.kind === 'out' ? outgoingRow(m.r, now) : incomingRow(m.g))));
      const last = page[page.length - 1];
      return c.json({ items, nextCursor: merged.length > limit && last ? encodeCursor(last) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/requests/{id}/cancel',
      tags: ['Accountants'],
      summary: 'Cancel a pending request',
      description: 'MUT-2001 (ADR-626). Only your own pending request; anything else is 404.',
      security: PERSON,
      request: { params: RequestIdParamSchema },
      responses: {
        200: { description: 'Cancelled', content: { 'application/json': { schema: AccountantInviteRowSchema } } },
        404: errorResponse('No such pending request of yours, or the feature is off'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const home = await auditHomeOf(user.id);
      const done = await store.accountantRequests.cancel({ accountantUserId: user.id, id: c.req.valid('param').id, at: now, auditFor: (r) => [requestAudit(r, home, 'accountant.request.cancelled', user.id, requestId)] });
      if (!done) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json(await outgoingRow(done, now), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/requests/{id}/resend',
      tags: ['Accountants'],
      summary: 'Send a pending or expired request again',
      description: 'MUT-2001 (ADR-626). A new 14-day expiry and a new notice. At most once a day per request, and counted in the send limits: 429 RATE_LIMITED with details.retryAfterSeconds. Answered or cancelled requests, and other people’s, are 404.',
      security: PERSON,
      request: { params: RequestIdParamSchema },
      responses: {
        200: { description: 'Sent again', content: { 'application/json': { schema: AccountantInviteRowSchema } } },
        403: errorResponse('ACCOUNTANT_NOT_APPROVED'),
        404: errorResponse('No such request of yours that can be sent again, or the feature is off'),
        429: errorResponse('RATE_LIMITED: details.retryAfterSeconds'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireApproved(user);
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const home = await auditHomeOf(user.id);
      const result = await store.accountantRequests.resend({
        accountantUserId: user.id,
        id: c.req.valid('param').id,
        at: now,
        expiresAt: new Date(now.getTime() + ACCOUNTANT_REQUEST_TTL_MS),
        limits: ACCOUNTANT_REQUEST_LIMITS,
        auditFor: (r) => [requestAudit(r, home, 'accountant.request.resent', user.id, requestId)],
      });
      if (!result) throw new ApiError('NOT_FOUND', 'Not found');
      if ('kind' in result) throw limited(c, result.retryAfterSeconds);
      // A target who verified an account since the send hears it in the app too.
      const target = result.targetUserId ?? (result.targetEmail ? ((await verifiedAccountOf(result.targetEmail))?.id ?? null) : null);
      const resent = { ...result, targetUserId: target };
      defer(() => notify(c, resent, now));
      return c.json(await outgoingRow(result, now), 200);
    },
  );

  /** An owner's live invite addressed exactly to the signed-in accountant's verified address; else the one 404. */
  async function inviteToMe(user: UserRecord, grantId: string, now: Date): Promise<AccountantGrantRecord> {
    const grant = user.emailVerifiedAt ? await store.accountantGrants.findInviteTo({ grantId, inviteEmail: normalizeEmail(user.email), at: now }) : null;
    if (!grant || !(await isForThisAccount(store, grant, user))) throw new ApiError('NOT_FOUND', 'Not found');
    return grant;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/invites/{grantId}/accept',
      tags: ['Accountants'],
      summary: 'Accept an owner’s invite from the desk',
      description:
        'MUT-2001 (ADR-626). The rules of POST /v1/accountant-invites/accept without the token: only an invite addressed exactly to your verified address (a colleague on the same domain still uses the mailed link). 409 CONFLICT reason ALREADY_HAS_ACCESS when you already open the profile. Of two accepts, one wins; the other is 404.',
      security: PERSON,
      request: { params: InviteGrantParamSchema },
      responses: {
        200: { description: 'Accepted: the profile is now among your clients', content: { 'application/json': { schema: AccountantClientSchema } } },
        404: errorResponse('No such live invite to your address, or the feature is off'),
        409: errorResponse('CONFLICT, details.reason ALREADY_HAS_ACCESS or PERSONAL_PROFILE (MUT-2449)'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const grant = await inviteToMe(user, c.req.valid('param').grantId, now);
      assertNotYou(c.get('personalYou'), await baseStore.organizations.getById(grant.organizationId));
      const alreadyIn = (await baseStore.memberships.find(user.id, grant.organizationId)) ?? (await store.accountantGrants.findActive(user.id, grant.organizationId));
      if (alreadyIn) throw new ApiError('CONFLICT', 'You can already open this profile', { reason: 'ALREADY_HAS_ACCESS' });
      const accepted = grant.tokenDigest
        ? await store.accountantGrants.accept({ tokenDigest: grant.tokenDigest, accountantUserId: user.id, at: now, maxActive: null, auditFor: (g) => [grantAudit(g, 'accountant.invite.accepted_on_desk', user.id, requestId)] })
        : null;
      if (!accepted || accepted.kind !== 'accepted') throw new ApiError('NOT_FOUND', 'Not found');
      await afterGrantActivated(c, accepted.grant, user, now);
      if (accepted.grant.invitedByUserId) {
        await eventPush.send(accepted.grant.invitedByUserId, 'accountant_accepted', { eventKey: `grant-accepted:${accepted.grant.id}`, data: { profileId: accepted.grant.organizationId } }, now);
      }
      const client = await clientOf(store, accepted.grant);
      if (!client) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json(withWriteLevel([client], c.get('accountantWrite'))[0]!, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/invites/{grantId}/decline',
      tags: ['Accountants'],
      summary: 'Decline an owner’s invite from the desk',
      description: 'MUT-2001 (ADR-626). The invite ends (its link stops working) and the owner’s Sharing shows it declined for 30 days.',
      security: PERSON,
      request: { params: InviteGrantParamSchema },
      responses: {
        204: { description: 'Declined' },
        404: errorResponse('No such live invite to your address, or the feature is off'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const grant = await inviteToMe(user, c.req.valid('param').grantId, now);
      const done = await store.accountantGrants.declineInvite({ grantId: grant.id, inviteEmail: grant.inviteEmail, at: now, auditFor: (g) => [grantAudit(g, 'accountant.invite.declined_on_desk', user.id, requestId)] });
      if (!done) throw new ApiError('NOT_FOUND', 'Not found');
      return c.body(null, 204);
    },
  );

  /** MUT-1726: a client the office takes on is billed as a customer on the office's books; not while the office's bill is unpaid (MUT-2869). */
  async function afterGrantActivated(c: Context<AppEnv>, grant: AccountantGrantRecord, accountant: Pick<UserRecord, 'id'>, now: Date): Promise<void> {
    const officeId = grant.officeOrganizationId;
    if (officeId && c.get('accountantOffice') && options.clientLinker && !(await readOnlyAmong(baseStore, [officeId], gateNow(c))).has(officeId)) {
      await autoLinkClient(options.clientLinker, { officeId, accountantUserId: accountant.id, clientId: grant.organizationId, at: now, requestId: c.get('requestId') });
    }
  }

  // ---- The person ---------------------------------------------------------------------------------------------------

  /** The person's verified address, or null: an unverified account sees no requests. */
  const myEmail = (user: UserRecord): string | null => (user.emailVerifiedAt ? normalizeEmail(user.email) : null);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/accountant-requests',
      tags: ['Sessions'],
      summary: 'Accountants asking you to share your books',
      description: 'MUT-2001 (ADR-626). Live requests addressed to you (your verified address), newest first; requests from an accountant you blocked are not listed. For the whole account, not one profile.',
      security: PERSON,
      responses: {
        200: { description: 'The requests', content: { 'application/json': { schema: ReceivedAccountantRequestListSchema } } },
        404: errorResponse('The feature is off on this server'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const email = myEmail(user);
      if (!email) return c.json({ items: [] }, 200);
      const requests = await store.accountantRequests.listPendingForTarget({ userId: user.id, email, at: now });
      const items = [];
      for (const r of requests) {
        if ((await baseStore.accountantMessages.blockedAmong(r.accountantUserId, [user.id])).has(user.id)) continue;
        const accountant = await baseStore.users.getById(r.accountantUserId);
        items.push({
          id: r.id,
          accountant: { name: await senderNameOf(r.accountantUserId), email: accountant?.email ?? '' },
          note: r.note,
          createdAt: r.createdAt.toISOString(),
          expiresAt: r.expiresAt.toISOString(),
        });
      }
      return c.json({ items }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/accountant-requests/{id}/accept',
      tags: ['Sessions'],
      summary: 'Share chosen profiles with the accountant who asked',
      description:
        'MUT-2001 (ADR-626). Each profile must be yours (404 when you can’t see it, 403 READ_ONLY_PROFILE reason NOT_OWNER when you only belong to it). Each gets the accountant’s ACTIVE grant at the owner invite’s default access; a profile already shared with them, or holding the most accountants, is skipped and listed. An invite you sent the same accountant is used instead of a new grant. Someone else’s request, or one answered, cancelled or expired, is 404.',
      security: PERSON,
      request: { params: RequestIdParamSchema, body: jsonBody(AcceptAccountantRequestSchema) },
      responses: {
        200: { description: 'Accepted', content: { 'application/json': { schema: AcceptedAccountantRequestSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such live request to you, a profile you can’t see, or the feature is off'),
        409: errorResponse('CONFLICT, details.reason PERSONAL_PROFILE (MUT-2449): You is not shared; nothing was granted'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const email = myEmail(user);
      if (!email) throw new ApiError('NOT_FOUND', 'Not found');
      const { id } = c.req.valid('param');
      const profileIds = [...new Set(c.req.valid('json').profileIds)];
      for (const profileId of profileIds) assertNotYou(c.get('personalYou'), await ownedProfileOf(baseStore, user.id, profileId));
      const pending = (await store.accountantRequests.listPendingForTarget({ userId: user.id, email, at: now })).find((r) => r.id === id);
      if (!pending) throw new ApiError('NOT_FOUND', 'Not found');
      const accountant = await baseStore.users.getById(pending.accountantUserId);
      if (!accountant) throw new ApiError('NOT_FOUND', 'Not found');
      // As inviting an accountant: giving access is a write on each business chosen.
      for (const profileId of profileIds) await gateBusinessWrite(c, baseStore, profileId);
      const home = await auditHomeOf(user.id);
      const result = await store.accountantRequests.accept({
        requestId: id,
        userId: user.id,
        email,
        organizationIds: profileIds,
        accountantEmail: normalizeEmail(accountant.email),
        at: now,
        maxPerProfile,
        maxActive: null,
        auditFor: (r, grants) => [requestAudit(r, home, 'accountant.request.accepted', user.id, requestId), ...grants.map((g) => grantAudit(g, 'accountant.accepted', user.id, requestId))],
      });
      if (!result || result.kind !== 'accepted') throw new ApiError('NOT_FOUND', 'Not found');
      for (const grant of result.granted) await afterGrantActivated(c, grant, accountant, now);
      const first = result.granted[0];
      if (first) {
        await eventPush.send(accountant.id, 'accountant_request_accepted', { eventKey: `accountant-request-accepted:${id}`, data: { profileId: first.organizationId }, names: { client: capName(user.displayName) } }, now);
        const note = pending.note;
        if (note && options.noteToThread) {
          for (const grant of result.granted) {
            await options.noteToThread({ accountantUserId: accountant.id, organizationId: grant.organizationId, body: note, now, requestId }).catch((err: unknown) =>
              logger.info({ event: 'accountant_request_note_failed', error: err instanceof Error ? err.name : 'unknown' }, 'accountant request note not written'),
            );
          }
        }
      }
      return c.json(
        {
          granted: result.granted.map((g) => ({ profileId: g.organizationId })),
          skipped: result.skipped.map((s) => ({ profileId: s.organizationId, reason: s.reason })),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/accountant-requests/{id}/decline',
      tags: ['Sessions'],
      summary: 'Decline an accountant’s request',
      description: 'MUT-2001 (ADR-626). The accountant sees it declined and can’t ask your address again for 7 days. Someone else’s request, or one answered, cancelled or expired, is 404.',
      security: PERSON,
      request: { params: RequestIdParamSchema },
      responses: {
        204: { description: 'Declined' },
        404: errorResponse('No such live request to you, or the feature is off'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const email = myEmail(user);
      if (!email) throw new ApiError('NOT_FOUND', 'Not found');
      const home = await auditHomeOf(user.id);
      const done = await store.accountantRequests.decline({ requestId: c.req.valid('param').id, userId: user.id, email, at: now, auditFor: (r) => [requestAudit(r, home, 'accountant.request.declined', user.id, requestId)] });
      if (!done) throw new ApiError('NOT_FOUND', 'Not found');
      return c.body(null, 204);
    },
  );

  return { routes: app, send: (c, user, email, now) => send(c, user, email, null, now) };
}

/** Add client's existing-address branch (Basel 2026-12-15, option A) calls the same send. */
export type AccountantRequestSender = (c: Context<AppEnv>, user: UserRecord, email: string, now: Date) => Promise<{ id: string }>;
