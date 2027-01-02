import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { actsThroughMalafat } from '../auth/delegation.js';
import { GIVEN_MONEY_RIGHTS, heldMoneyRight, MONEY_RIGHT_CHANGED_ACTION, MONEY_RIGHTS, ownsThroughMalafat, raisesMoneyRight } from '../auth/money-rights.js';
import { keyAuth, requireCapability, requireScope, sessionAuth, type AppEnv, type SessionAuth } from '../auth/middleware.js';
import { ownerCapForPlan } from '../billing/owner-cap.js';
import { nextPlanFor, planLimitError, type PlanLimitKind } from '../billing/plan-limit.js';
import { OWNERS_CEILING } from '../co-owners.js';
import { ApiError } from '../errors.js';
import type { TeamRoster, TeamStanding } from '../identity/team-roster.js';
import { invitedAgain, withAuditMetadata } from '../invited-again.js';
import { ownsProfile } from '../personal-profile.js';
import type { AuditEventInput, LedgerStore, MakeOwnerResult, MembershipRecord, SetMoneyRightResult } from '../repositories/ports.js';
import { isReviewers } from '../reviewers.js';
import type { UsagePlan } from '../usage/kinds.js';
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
 *
 * MUT-2863 (ADR-843): a new Partner becomes an owner here. That is more than they had, so it is the Partner's door too
 * (`right: OWNER`) and the key's has no such value. The key only ends an ownership made there, never another one.
 */
export const MONEY_RIGHT_ENDPOINTS: ReadonlySet<string> = new Set(['PUT /v1/members/money-rights/:uid', 'PUT /v1/integration/members/:uid/money-right']);

/** Whether rights are given on this business: connected to Malafat, and its team kept by the Team service. Any other firm keeps its roles, and so does the store reviewers'. */
export async function takesMoneyRights(store: Pick<LedgerStore, 'integrations' | 'businessTeams'>, organizationId: string): Promise<boolean> {
  if (isReviewers(organizationId)) return false;
  const integration = await store.integrations.findByOrganizationAndProvider(organizationId, 'MALAFAT');
  if (integration?.status !== 'CONNECTED') return false;
  return (await store.businessTeams.get(organizationId))?.source === 'TEAM';
}

const UidParamSchema = z.object({ uid: z.string().min(1).max(128).openapi({ param: { name: 'uid', in: 'path' }, description: 'The person’s Barmajiyat account' }) });
const MoneyRightSchema = z.enum(MONEY_RIGHTS).openapi('MoneyRight', { description: 'NONE: their own expenses; SEE: reads the firm’s money; RECORD: a Bookkeeper; MANAGE: a Bookkeeper, and fee agreements, owed amounts and money settings' });
const GivenMoneyRightSchema = z.enum(GIVEN_MONEY_RIGHTS).openapi('GivenMoneyRight', { description: 'MUT-2863: a MoneyRight, or OWNER: a new Partner owns the business here. Additive since 1.703.0-mut2863' });
const GivenMoneyRightRequestSchema = z.object({ right: GivenMoneyRightSchema }).strict().openapi('GivenMoneyRightRequest');
const GivenMoneyRightResponseSchema = z.object({ uid: z.string(), right: GivenMoneyRightSchema }).openapi('MemberGivenMoneyRight');
const MoneyRightRequestSchema = z.object({ right: MoneyRightSchema }).strict().openapi('MoneyRightRequest');
const MoneyRightResponseSchema = z.object({ uid: z.string(), right: MoneyRightSchema }).openapi('MemberMoneyRight');
const jsonOf = <T>(schema: T) => ({ 'application/json': { schema } });
const teamUnread = { description: 'SERVICE_UNAVAILABLE: the team could not be read; nothing was changed', content: jsonOf(ErrorEnvelopeSchema) };

const notHere = () => new ApiError('CONFLICT', 'Money rights are not given on this business', { reason: 'RIGHTS_NOT_GIVEN_HERE' });
const notOnTeam = () => new ApiError('NOT_FOUND', 'Not on this business’s team');
const noAccount = () => new ApiError('CONFLICT', 'This person has not opened MTB3A yet', { reason: 'NO_ACCOUNT' });
const noTeamAnswer = () => new ApiError('SERVICE_UNAVAILABLE', 'The business’s team could not be read; try again shortly');
const notGivenByThem = (role: SessionAuth['membershipRole']) => new ApiError('ROLE_NOT_PERMITTED', 'Only the firm’s owners give money rights', { domain: 'members', role });

/** The Partner giving it, through Malafat on its own firm. */
function partnerOf(c: Context<AppEnv>): SessionAuth {
  const auth = sessionAuth(c);
  if (!actsThroughMalafat(auth.via, auth.malafatConnected === true)) throw notHere();
  const owner = auth.access === 'member' && auth.membershipRole === 'OWNER' && (auth.firmRole === 'OWNER' || ownsProfile(auth.organization, auth.user.id, auth.membershipRole));
  if (!owner) throw notGivenByThem(auth.membershipRole);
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

const overPlan = (c: Context<AppEnv>, limit: PlanLimitKind, plan: UsagePlan, used: number, cap: number) =>
  planLimitError({ limit, plan, nextPlan: nextPlanFor(plan), canUpgrade: c.get('planCheckout') ?? false, used, cap });

/** Why nobody became an owner. `unchanged` comes here only for a row the team gate hides: not an owner anybody sees. */
function ownerRefused(kind: Exclude<MakeOwnerResult['kind'], 'owner_limit'>, by: SessionAuth): ApiError {
  switch (kind) {
    case 'not_found':
      return notOnTeam();
    case 'not_owner':
      return notGivenByThem(by.membershipRole);
    case 'no_account':
      return noAccount();
    case 'set':
    case 'unchanged':
      return refused('owner');
  }
}

/** Whether this role opens the business now: one from before somebody was removed from the team and added again opens nothing. */
async function standingNow(roster: TeamRoster, { organizationId, userId, createdAt }: MembershipRecord): Promise<TeamStanding> {
  const standing = await roster.standing(organizationId, userId);
  if (standing !== 'active') return standing;
  return roster.rejoinedAfter(organizationId, userId, createdAt).then((ended): TeamStanding => (ended ? 'not_on_team' : 'active'), () => 'unavailable');
}

/**
 * MUT-2863: the other owners who can open the business now, asked only when an ownership made through Malafat is ending,
 * so it keeps one. Throws when the team doesn't answer and nobody is known to be left.
 */
async function otherOwnersOnTeam(store: LedgerStore, roster: TeamRoster, organizationId: string, userId: string): Promise<string[]> {
  const members = await store.memberships.listByOrganization(organizationId);
  if (!ownsThroughMalafat(members.find((m) => m.userId === userId))) return [];
  const others = members.filter((m) => m.role === 'OWNER' && m.userId !== userId);
  const standings = await Promise.all(others.map(async (m) => ({ userId: m.userId, standing: await standingNow(roster, m) })));
  const active = standings.filter((s) => s.standing === 'active').map((s) => s.userId);
  if (active.length === 0 && standings.some((s) => s.standing === 'unavailable')) throw noTeamAnswer();
  return active;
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
        'Malafat acting as a Partner, who must own the business in MTB3A. Never yourself (403 reason SELF) and never another owner (409 reason OWNER). For more than the person has now, the Team service is asked at that moment whether they are on the team: 404 for anybody else, 409 reason NO_ACCOUNT for somebody who has not opened MTB3A yet, 503 when it does not answer. Taking never asks. OWNER (MUT-2863, since 1.703.0-mut2863) makes a new Partner an owner of this business: their MTB3A account must be connected to this Barmajiyat account (else 409 reason NO_ACCOUNT), 409 PLAN_LIMIT where the plan has no more partners, and an owner stays one. This route never ends an ownership. In force from the person’s next request. The same right again changes nothing, so no Idempotency-Key. 404 while rights are off; 409 reason RIGHTS_NOT_GIVEN_HERE on a firm the Team service does not keep. Audited as `member.money_right_changed` { from, to }. Since 1.701.0-mut2856.',
      security: [{ delegated: [] }],
      request: { params: UidParamSchema, body: { required: true as const, content: jsonOf(GivenMoneyRightRequestSchema) } },
      responses: {
        200: { description: 'The person’s right now', content: jsonOf(GivenMoneyRightResponseSchema) },
        ...errorResponses,
        ...notFoundResponse,
        ...conflictResponse,
        ...validationResponse,
        503: teamUnread,
      },
    }),
    async (c) => {
      const auth = partnerOf(c);
      const { organization, user } = auth;
      const { uid } = c.req.valid('param');
      const { right } = c.req.valid('json');
      const now = c.get('now')();
      if (!roster || !(await takesMoneyRights(store, organization.id))) throw notHere();
      const userId = await roster.userIdOf(uid);
      if (userId === user.id) throw new ApiError('ROLE_NOT_PERMITTED', 'Nobody gives themselves a right', { reason: 'SELF' });
      const assertOnTeam = (standing: Awaited<ReturnType<TeamRoster['standing']>>) => {
        if (standing === 'unavailable') throw noTeamAnswer();
        if (standing !== 'active') throw notOnTeam();
      };
      if (!userId) {
        // MUT-2882: off this team it answers as for somebody with an account, so neither says whether there is one.
        assertOnTeam(await roster.standingOfUid(organization.id, uid));
        // Nobody here has nothing already.
        if (right === 'NONE') return c.json({ uid, right }, 200);
        throw noAccount();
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
      if (member?.role === 'OWNER') {
        if (right !== 'OWNER') throw refused('owner');
        return c.json({ uid, right }, 200);
      }
      const raises = right === 'OWNER' || raisesMoneyRight(member ? heldMoneyRight(member) : null, right);
      let audit = auditOf(c, { organizationId: organization.id, actorType: 'USER', actorId: user.id }, userId);
      let seats: Awaited<ReturnType<typeof staffSeatsFor>> | null = null;
      if (raises) {
        assertOnTeam(await roster.standing(organization.id, userId));
        const person = await store.users.getById(userId);
        if (!person || person.status !== 'ACTIVE') throw notOnTeam();
        // Owning the business needs their own Barmajiyat account, connected: a team row kept under an MTB3A id is not one.
        if (right === 'OWNER' && (await store.barmajiyatIdentities.findByUser(userId))?.uid !== uid) throw noAccount();
        if (right === 'OWNER') {
          // Whoever makes an owner is on the team at this moment too, not only when the gate last asked.
          const giver = (await store.memberships.listByOrganization(organization.id)).find((m) => m.userId === user.id);
          const standing = giver ? await standingNow(roster, giver) : 'not_on_team';
          if (standing === 'unavailable') throw noTeamAnswer();
          if (standing !== 'active') throw notGivenByThem(auth.membershipRole);
        }
        seats = await staffSeatsFor(store, organization, now);
        // MUT-2781: ends a role left from before they were removed from the team, and says in the log that they were here.
        if (!member) audit = withAuditMetadata(audit, await invitedAgain(store, { organizationId: organization.id, email: person.email, choice: undefined, actorId: user.id, requestId: c.get('requestId'), at: now }));
      }
      if (right === 'OWNER') {
        const { plan, limits } = seats!;
        const result = await store.memberships.makeOwner({ organizationId: organization.id, userId, uid, byUserId: user.id, at: now, maxOwners: ownerCapForPlan(plan, store.billing.paidBusinessCaps, limits) ?? OWNERS_CEILING, audit });
        if (result.kind === 'owner_limit') throw overPlan(c, 'partners', plan, result.used - 1, result.cap - 1);
        const isOwner = result.kind === 'set' || (result.kind === 'unchanged' && (await store.memberships.find(userId, organization.id)) !== null);
        if (!isOwner) throw ownerRefused(result.kind, auth);
        await roster.forget(organization.id, userId);
        return c.json({ uid, right }, 200);
      }
      const result = await store.memberships.setMoneyRight({ organizationId: organization.id, userId, right, at: now, mayRaise: raises, maxStaff: seats?.cap ?? null, audit });
      if (result.kind === 'seat_limit') throw overPlan(c, 'members', seats!.plan, result.used, result.cap);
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
        'For Malafat’s hourly check, when a role there no longer gives what the person has here. It only ever lowers: a right above the one held is 409 reason RAISE_REFUSED, somebody with no role here is 404, an owner 409 reason OWNER. MUT-2863 (since 1.703.0-mut2863): an owner made through Malafat (PUT /v1/members/money-rights/{uid}, OWNER) may be lowered here when they leave the Partner role; 409 reason OWNER still for anybody who owns it in their own right, for the main owner, and when no other owner on the team would be left; 503 when the team doesn’t answer. 404 while rights are off. Audited as `member.money_right_changed` by the key. Since 1.701.0-mut2856.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write'), requireCapability('member_sync')] as const,
      request: { params: UidParamSchema, body: { required: true as const, content: jsonOf(MoneyRightRequestSchema) } },
      responses: { 200: { description: 'The person’s right now', content: jsonOf(MoneyRightResponseSchema) }, ...errorResponses, ...notFoundResponse, ...conflictResponse, ...validationResponse, 503: teamUnread },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const { uid } = c.req.valid('param');
      const { right } = c.req.valid('json');
      if (!roster || !(await takesMoneyRights(store, organization.id))) throw notHere();
      const userId = await roster.userIdOf(uid);
      if (!userId) throw notOnTeam();
      const ownersOnTeam = await otherOwnersOnTeam(store, roster, organization.id, userId);
      const result = await store.memberships.lowerMoneyRight({ organizationId: organization.id, userId, right, ownersOnTeam, at: c.get('now')(), audit: auditOf(c, { organizationId: organization.id, actorType: 'API_KEY', actorId: apiKey.id }, userId) });
      if (result.kind === 'seat_limit') throw refused('raise_refused');
      if (result.kind !== 'set' && result.kind !== 'unchanged') throw refused(result.kind);
      return c.json({ uid, right }, 200);
    },
  );

  return app;
}
