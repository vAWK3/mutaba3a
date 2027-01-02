import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { EarlierAccessSchema } from '../schemas.js';
import { gateBusinessWrite } from '../auth/billing-gate.js';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { ChangeCheck, TeamConfirm } from '../identity/team-confirm.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * BAR-85 (decision A): team changes from MTB3A, confirmed on the Barmajiyat page first. Session-only (cookie or the
 * phone's device session), never a delegated token. See identity/team-confirm.ts for the flow; the person's Identity
 * token is held in memory for its 10 minutes and is never returned or logged.
 *
 *   POST /v1/team/confirm/start      the page URL for a pending change (mode=confirm)
 *   POST /v1/team/confirm/complete   the page's answer: verifies, makes the pending change, opens the 10-minute window
 *   POST /v1/team/changes            a change inside the window; 401 reason CONFIRM_REQUIRED + confirmUrl outside it
 *   POST /v1/team/invites/{id}/accept  the person's own invitation (BAR-46 G4); no confirm, it changes only their own row
 */
export const TEAM_CONFIRM_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['POST /v1/team/confirm/start', 'POST /v1/team/confirm/complete', 'POST /v1/team/changes', 'POST /v1/team/invites/:id/accept']);
/** Dark (404) while the Team service is not configured. */
export const TEAM_CONFIRM_ENDPOINTS: ReadonlySet<string> = TEAM_CONFIRM_ORGANIZATION_INDEPENDENT_ROUTES;

const OWN = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const Role = z.enum(['ADMIN', 'MEMBER']);
const ChangeSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('add'), id: z.string().min(1).max(128), role: Role, status: z.enum(['INVITED', 'ACTIVE']).optional() }).strict(),
    z.object({ kind: z.literal('invite'), email: z.string().min(3).max(254), role: Role, earlierAccess: EarlierAccessSchema.optional() }).strict(),
    z.object({ kind: z.literal('role'), id: z.string().min(1).max(128), role: Role }).strict(),
    z.object({ kind: z.literal('remove'), id: z.string().min(1).max(128) }).strict(),
    z.object({ kind: z.literal('approve'), requestId: z.string().min(1).max(128) }).strict(),
    z.object({ kind: z.literal('deny'), requestId: z.string().min(1).max(128) }).strict(),
    z.object({ kind: z.literal('cancel_invite'), inviteId: z.string().min(1).max(128) }).strict(),
    z.object({ kind: z.literal('resend_invite'), inviteId: z.string().min(1).max(128) }).strict(),
  ])
  .openapi('TeamChange');
const LocaleSchema = z.enum(['ar', 'en', 'he']).default('ar');
const ChangeRequestSchema = z.object({ orgId: z.string().uuid(), change: ChangeSchema, locale: LocaleSchema }).openapi('TeamChangeRequest');
const CompleteSchema = z
  .object({ state: z.string().min(16).max(128), idToken: z.string().min(20).max(8192).optional(), error: z.enum(['cancelled', 'failed']).optional() })
  .openapi('TeamConfirmComplete');
const StartedSchema = z.object({ url: z.string().url(), state: z.string(), expiresAt: z.string() }).openapi('TeamConfirmStarted');
const AppliedSchema = z.object({ state: z.literal('applied'), status: z.number().int(), result: z.record(z.string(), z.unknown()), grantExpiresAt: z.string().optional() }).openapi('TeamChangeApplied');
const AcceptedInviteSchema = z.object({ orgId: z.string(), role: Role, status: z.literal('ACTIVE') }).openapi('TeamInviteAccepted');

export function teamConfirmRoutes(options: { confirm: TeamConfirm; store: LedgerStore }): OpenAPIHono<AppEnv> {
  const { confirm, store } = options;
  const app = new OpenAPIHono<AppEnv>();

  /** The team's id is its business's. Taking somebody off, or refusing them, is never held back, as with accountants; `approve` only ever confirms that an admin is removed or made a member. */
  const check = (c: Context<AppEnv>): ChangeCheck => async (orgId, { kind }) => {
    if (kind !== 'remove' && kind !== 'approve' && kind !== 'deny' && kind !== 'cancel_invite') await gateBusinessWrite(c, store, orgId);
  };

  /** A person's own session only: a delegated token (Malafat acting as the person) has none and never changes a team. */
  const sessionOf = (c: { get: (k: 'identity') => { user: { id: string }; session: { id: string } | null } }): { userId: string; sessionId: string } => {
    const { user, session } = c.get('identity');
    if (!session) throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'Team changes need your own sign-in');
    return { userId: user.id, sessionId: session.id };
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/team/confirm/start',
      tags: ['Team'],
      summary: 'The Barmajiyat confirm page for a pending team change (BAR-85)',
      description: 'Returns the page URL (`mode=confirm`) with a state bound to this session and this change, good for 10 minutes and one use. The caller must be an ACTIVE team ADMIN of a business whose team is authoritative.',
      security: OWN,
      request: { body: { required: true, content: { 'application/json': { schema: ChangeRequestSchema } } } },
      responses: {
        200: { description: 'Open the URL', content: { 'application/json': { schema: StartedSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('ROLE_NOT_PERMITTED reason NOT_LINKED or NOT_TEAM_ADMIN; PRINCIPAL_NOT_ACCEPTED'),
        503: errorResponse('SERVICE_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      return c.json(await confirm.start({ ...sessionOf(c), orgId: body.orgId, change: body.change, locale: body.locale, check: check(c) }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/team/confirm/complete',
      tags: ['Team'],
      summary: 'The confirm page came back: verify the token, make the pending change (BAR-85)',
      description: 'Verifies the Identity token (issuer, audience, the same Barmajiyat account as this session, a sign-in at most 10 minutes old), keeps a confirm window for this session until the token\'s 10 minutes are up and makes the pending change at once. A cancel or failure from the page leaves nothing changed. The token is never stored outside memory, logged or returned.',
      security: OWN,
      request: { body: { required: true, content: { 'application/json': { schema: CompleteSchema } } } },
      responses: {
        200: { description: 'The change was made', content: { 'application/json': { schema: AppliedSchema } } },
        401: errorResponse('UNAUTHENTICATED reason STATE_INVALID, TOKEN_INVALID or CONFIRM_REQUIRED (the sign-in is too old)'),
        403: errorResponse('ROLE_NOT_PERMITTED reason OTHER_ACCOUNT, STRONG_REQUIRED or one the Team service gave'),
        409: errorResponse('CONFLICT reason CANCELLED, FAILED or one the Team service gave'),
        503: errorResponse('SERVICE_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const events = c.get('serverEventSink');
      try {
        const done = await confirm.complete({ ...sessionOf(c), check: check(c), state: body.state, ...(body.idToken ? { idToken: body.idToken } : {}), ...(body.error ? { error: body.error } : {}) });
        const { method, ...out } = done;
        events.emit('team_change_confirmed', { method });
        return c.json(out, 200);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'CONFLICT' && ['CANCELLED', 'FAILED'].includes((e.details as { reason?: string } | undefined)?.reason ?? '')) events.emit('team_change_confirm_cancelled', {});
        throw e;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/team/changes',
      tags: ['Team'],
      summary: 'Make a team change inside the confirm window (BAR-85)',
      description: 'Add, invite, role, remove, approve, deny, cancel or resend an invite, made with the Team service\'s two keys (the service key and the confirmed token). Outside the window: 401 UNAUTHENTICATED reason CONFIRM_REQUIRED with details.confirmUrl for this very change.',
      security: OWN,
      request: { body: { required: true, content: { 'application/json': { schema: ChangeRequestSchema } } } },
      responses: {
        200: { description: 'Made (or a pending request for an admin\'s removal)', content: { 'application/json': { schema: AppliedSchema } } },
        401: errorResponse('UNAUTHENTICATED reason CONFIRM_REQUIRED + confirmUrl, windowSeconds'),
        403: errorResponse('ROLE_NOT_PERMITTED, PRINCIPAL_NOT_ACCEPTED'),
        409: errorResponse('CONFLICT reason: the Team service\'s code (LAST_ADMIN, OWNER_PROTECTED, ALREADY_MEMBER …)'),
        503: errorResponse('SERVICE_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const done = await confirm.write({ ...sessionOf(c), orgId: body.orgId, change: body.change, locale: body.locale, check: check(c) });
      return c.json({ state: 'applied' as const, ...done }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/team/invites/{id}/accept',
      tags: ['Team'],
      summary: 'Accept your own team invitation (BAR-46)',
      description: "Accepts an invitation for the signed-in person's own linked Barmajiyat account, with their own verified address. Neither is taken from the request. The Team service refuses an invitation sent to another address. Joining a team gives no MTB3A role by itself.",
      security: OWN,
      request: { params: z.object({ id: z.string().min(1).max(128) }) },
      responses: {
        200: { description: 'Accepted: the person is an active member of the team', content: { 'application/json': { schema: AcceptedInviteSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('ROLE_NOT_PERMITTED reason NOT_LINKED, EMAIL_NOT_VERIFIED or INVITE_EMAIL_MISMATCH; PRINCIPAL_NOT_ACCEPTED'),
        404: errorResponse('NOT_FOUND reason INVITE_NOT_FOUND'),
        409: errorResponse('CONFLICT reason INVITE_EXPIRED, INVITE_NOT_PENDING or NOT_AUTHORITATIVE'),
        429: errorResponse('RATE_LIMITED'),
        503: errorResponse('SERVICE_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const { userId } = sessionOf(c);
      const accepted = await confirm.acceptInvite({ userId, inviteId: c.req.valid('param').id });
      c.get('serverEventSink').emit('team_invite_accepted', {});
      return c.json(accepted, 200);
    },
  );

  return app;
}
