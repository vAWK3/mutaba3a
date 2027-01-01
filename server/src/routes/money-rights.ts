import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { actsThroughMalafat } from '../auth/delegation.js';
import { heldMoneyRight, MONEY_RIGHT_CHANGED_ACTION, MONEY_RIGHTS, raisesMoneyRight } from '../auth/money-rights.js';
import { keyAuth, requireCapability, requireScope, sessionAuth, type AppEnv, type SessionAuth } from '../auth/middleware.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { ApiError } from '../errors.js';
import type { TeamRoster } from '../identity/team-roster.js';
import { invitedAgain, withAuditMetadata } from '../invited-again.js';
import { ownsProfile } from '../personal-profile.js';
import type { AuditEventInput, LedgerStore, SetMoneyRightResult } from '../repositories/ports.js';
import { staffSeatsFor } from './firm-members.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-2856 (ADR-841, MALAFAT_MONEY_RIGHTS): a person's money right on a Malafat firm, MTB3A's half of Malafat's roles screen.
 *
 *   PUT /v1/members/money-rights/{uid}              a Partner, through Malafat (delegated): gives or takes any right
 *   PUT /v1/integration/members/{uid}/money-right   the firm's key (Malafat's hourly job): only ever takes
 *
 * Two doors, and two store methods under them, so the key has no way to give. The person is named by their Barmajiyat
 * account. Nothing in the request says who gives it: that is the signed-in Partner, an owner here by MTB3A's own record.
 */
export const MONEY_RIGHT_ENDPOINTS: ReadonlySet<string> = new Set(['PUT /v1/members/money-rights/:uid', 'PUT /v1/integration/members/:uid/money-right']);

/** Whether rights are given on this business: connected to Malafat, and its team kept by the Team service. Any other firm keeps its roles. */
export async function takesMoneyRights(store: Pick<LedgerStore, 'integrations' | 'businessTeams'>, organizationId: string): Promise<boolean> {
  const integration = await store.integrations.findByOrganizationAndProvider(organizationId, 'MALAFAT');
  if (integration?.status !== 'CONNECTED') return false;
  return (await store.businessTeams.get(organizationId))?.source === 'TEAM';
}

const UidParamSchema = z.object({ uid: z.string().min(1).max(128).openapi({ param: { name: 'uid', in: 'path' }, description: 'The person’s Barmajiyat account' }) });
const MoneyRightSchema = z.enum(MONEY_RIGHTS).openapi('MoneyRight', { description: 'NONE: their own expenses; SEE: reads the firm’s money; RECORD: a Bookkeeper; MANAGE: a Bookkeeper, and fee agreements, owed amounts and money settings' });
const MoneyRightRequestSchema = z.object({ right: MoneyRightSchema }).strict().openapi('MoneyRightRequest');
const MoneyRightResponseSchema = z.object({ uid: z.string(), right: MoneyRightSchema }).openapi('MemberMoneyRight');
const body = { required: true as const, content: { 'application/json': { schema: MoneyRightRequestSchema } } };
const answer = { description: 'The person’s right now', content: { 'application/json': { schema: MoneyRightResponseSchema } } };

const notHere = () => new ApiError('CONFLICT', 'Money rights are not given on this business', { reason: 'RIGHTS_NOT_GIVEN_HERE' });
const notOnTeam = () => new ApiError('NOT_FOUND', 'Not on this business’s team');

/** The Partner giving it, through Malafat on its own firm. */
function partnerOf(c: Context<AppEnv>): SessionAuth {
  const auth = sessionAuth(c);
  if (!actsThroughMalafat(auth.via, auth.malafatConnected === true)) throw notHere();
  const owner = auth.access === 'member' && auth.membershipRole === 'OWNER' && (auth.firmRole === 'OWNER' || ownsProfile(auth.organization, auth.user.id, auth.membershipRole));
  if (!owner) throw new ApiError('ROLE_NOT_PERMITTED', 'Only the firm’s owners give money rights', { domain: 'members', role: auth.membershipRole });
  return auth;
}

function refused(kind: Exclude<SetMoneyRightResult['kind'], 'set' | 'unchanged' | 'seat_limit'>): ApiError {
  switch (kind) {
    case 'not_found':
      return notOnTeam();
    case 'owner':
      return new ApiError('CONFLICT', 'An owner’s rights come with owning the business', { reason: 'OWNER' });
    case 'raise_refused':
      return new ApiError('CONFLICT', 'This would give more than the person has now', { reason: 'RAISE_REFUSED' });
  }
}

export function moneyRightRoutes(options: { store: LedgerStore; roster: TeamRoster | null }): OpenAPIHono<AppEnv> {
  const { store, roster } = options;
  const app = new OpenAPIHono<AppEnv>();

  const auditOf = (c: Context<AppEnv>, actor: Pick<AuditEventInput, 'organizationId' | 'actorType' | 'actorId'>, userId: string): AuditEventInput => ({
    ...actor,
    action: MONEY_RIGHT_CHANGED_ACTION,
    entityType: 'user',
    entityId: userId,
    requestId: c.get('requestId'),
  });

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/members/money-rights/{uid}',
      tags: ['Profiles'],
      summary: 'Give or take a person’s money right on a Malafat firm (MUT-2856)',
      description:
        'Malafat acting as a Partner, who must own the business in MTB3A. Never yourself (403 reason SELF) and never another owner (409 reason OWNER). For more than the person has now, the Team service is asked at that moment whether they are on the team: 404 for anybody else, 409 reason NO_ACCOUNT for somebody who has not opened MTB3A yet, 503 when it does not answer. Taking never asks. In force from the person’s next request. The same right again changes nothing, so no Idempotency-Key. 404 while rights are off; 409 reason RIGHTS_NOT_GIVEN_HERE on a firm the Team service does not keep. Audited as `member.money_right_changed` { from, to }. Since 1.701.0-mut2856.',
      security: [{ delegated: [] }],
      request: { params: UidParamSchema, body },
      responses: {
        200: answer,
        ...errorResponses,
        ...notFoundResponse,
        ...conflictResponse,
        ...validationResponse,
        503: { description: 'SERVICE_UNAVAILABLE: the team could not be read; nothing was changed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      const { organization, user } = partnerOf(c);
      const { uid } = c.req.valid('param');
      const { right } = c.req.valid('json');
      const now = c.get('now')();
      if (!roster || !(await takesMoneyRights(store, organization.id))) throw notHere();
      const userId = await roster.userIdOf(uid);
      if (userId === user.id) throw new ApiError('ROLE_NOT_PERMITTED', 'Nobody gives themselves a right', { reason: 'SELF' });
      const assertOnTeam = (standing: Awaited<ReturnType<TeamRoster['standing']>>) => {
        if (standing === 'unavailable') throw new ApiError('SERVICE_UNAVAILABLE', 'The business’s team could not be read; try again shortly');
        if (standing !== 'active') throw notOnTeam();
      };
      if (!userId) {
        // Nobody here has nothing already.
        if (right === 'NONE') return c.json({ uid, right }, 200);
        assertOnTeam(await roster.standingOfUid(organization.id, uid));
        throw new ApiError('CONFLICT', 'This person has not opened MTB3A yet', { reason: 'NO_ACCOUNT' });
      }
      let member = await store.memberships.find(userId, organization.id);
      if (!member) {
        // A row the team gate hides: it ended only if they were removed and added again. Hidden by an older answer, it still stands.
        const kept = (await store.memberships.listByOrganization(organization.id)).find((m) => m.userId === userId);
        if (kept) {
          assertOnTeam(await roster.standing(organization.id, userId));
          const ended = await roster.rejoinedAfter(organization.id, userId, kept.createdAt).catch(() => assertOnTeam('unavailable'));
          if (!ended) member = kept;
        }
      }
      if (member?.role === 'OWNER') throw refused('owner');
      const raises = raisesMoneyRight(member ? heldMoneyRight(member) : null, right);
      let audit = auditOf(c, { organizationId: organization.id, actorType: 'USER', actorId: user.id }, userId);
      let seats: Awaited<ReturnType<typeof staffSeatsFor>> | null = null;
      if (raises) {
        assertOnTeam(await roster.standing(organization.id, userId));
        const person = await store.users.getById(userId);
        if (!person || person.status !== 'ACTIVE') throw notOnTeam();
        seats = await staffSeatsFor(store, organization, now);
        // MUT-2781: ends a role left from before they were removed from the team, and says in the log that they were here.
        if (!member) audit = withAuditMetadata(audit, await invitedAgain(store, { organizationId: organization.id, email: person.email, choice: undefined, actorId: user.id, requestId: c.get('requestId'), at: now }));
      }
      const result = await store.memberships.setMoneyRight({ organizationId: organization.id, userId, right, at: now, mayRaise: raises, maxStaff: seats?.cap ?? null, audit });
      if (result.kind === 'seat_limit') throw planLimitError({ limit: 'members', plan: seats!.plan, nextPlan: nextPlanFor(seats!.plan), canUpgrade: c.get('planCheckout') ?? false, used: result.used, cap: result.cap });
      if (result.kind !== 'set' && result.kind !== 'unchanged') throw refused(result.kind);
      if (raises) await roster.forget(organization.id, userId);
      return c.json({ uid, right }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/integration/members/{uid}/money-right',
      tags: ['Integration'],
      summary: 'Lower a person’s money right, with the firm’s key (MUT-2856)',
      description:
        'For Malafat’s hourly check, when a role there no longer gives what the person has here. It only ever lowers: a right above the one held is 409 reason RAISE_REFUSED, somebody with no role here is 404, an owner 409 reason OWNER. 404 while rights are off. Audited as `member.money_right_changed` by the key. Since 1.701.0-mut2856.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write'), requireCapability('member_sync')] as const,
      request: { params: UidParamSchema, body },
      responses: { 200: answer, ...errorResponses, ...notFoundResponse, ...conflictResponse, ...validationResponse },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const { uid } = c.req.valid('param');
      const { right } = c.req.valid('json');
      if (!roster || !(await takesMoneyRights(store, organization.id))) throw notHere();
      const userId = await roster.userIdOf(uid);
      if (!userId) throw notOnTeam();
      const result = await store.memberships.lowerMoneyRight({ organizationId: organization.id, userId, right, at: c.get('now')(), audit: auditOf(c, { organizationId: organization.id, actorType: 'API_KEY', actorId: apiKey.id }, userId) });
      if (result.kind === 'seat_limit') throw refused('raise_refused');
      if (result.kind !== 'set' && result.kind !== 'unchanged') throw refused(result.kind);
      return c.json({ uid, right }, 200);
    },
  );

  return app;
}
