import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { roleAllows, roleNotPermitted } from '../auth/firm-roles.js';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { isLiveInvitation, teamRefusal } from '../firm.js';
import { isMalafatFirm } from '../personal-profile.js';
import type { LedgerStore, MalafatRole, MembershipRole } from '../repositories/ports.js';
import type { TeamRoster } from '../identity/team-roster.js';
import { errorResponses } from './shared.js';
import { PERSON } from './security.js';

/**
 * MUT-596 (ADR-254 D2, AC6): who is on the selected profile, read-only. On a firm whose members Malafat syncs
 * (`memberSyncAt`) it lists Malafat's seats with their Malafat role, those not signed in to MTB3A yet included, and
 * says the list is managed in Malafat; elsewhere, the memberships. A session's, for a member of the profile (never an
 * accountant: the route carries no read scope an accountant holds).
 */

const MemberSchema = z
  .object({
    name: z.string().openapi({ description: 'The person’s display name, or a pending seat’s or invitation’s email' }),
    role: z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']).nullable().openapi({ description: 'The MTB3A role (an invitation’s: the role it offers); null for a seat nobody has claimed yet' }),
    malafatRole: z.enum(['PARTNER', 'BOOKKEEPER', 'OFFICE_ADMIN', 'ASSOCIATE', 'INTERN']).nullable(),
    pending: z.boolean().openapi({ description: 'Malafat lists them but they have not signed in to MTB3A yet, or an invitation not yet accepted' }),
    you: z.boolean(),
    /** MUT-306: a member (or a Malafat seat), or an owner’s pending invitation. Additive since 1.261.0-mut306. */
    kind: z.enum(['member', 'invitation']).optional(),
    /** MUT-306: the member’s user id (PATCH and DELETE /v1/members/{userId}); null for a pending seat or an invitation. Additive since 1.261.0-mut306. */
    userId: z.string().uuid().nullable().optional(),
    /** MUT-306: an invitation’s id (resend, revoke) and when its link stops working; null for a member. Additive since 1.261.0-mut306. */
    invitationId: z.string().uuid().nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    /** MUT-306: an invitation past its 7 days (Resend, or Revoke to free its seat). Additive since 1.261.0-mut306. */
    expired: z.boolean().optional(),
    /** MUT-2574: on an accountant’s office, for its OWNER: whether this BOOKKEEPER opens clients’ payroll. Absent on anyone else’s row and for anyone else. Additive since 1.617.0-mut2574. */
    clientPayroll: z.boolean().optional(),
    /** MUT-1893: on the business's team with no MTB3A role (`include=team`): give one with POST /v1/members. `pending`: they haven't signed in to MTB3A yet, so they can't take one. Additive since 1.698.0-mut1893. */
    onTeam: z.literal(true).optional(),
  })
  .openapi('ProfileMember');

const MembersSchema = z.object({ managedInMalafat: z.boolean(), items: z.array(MemberSchema) }).openapi('ProfileMembers');

type Member = z.infer<typeof MemberSchema>;

/** MUT-1893: asked for by name, so an app that doesn't know people without a role is never sent one. */
const MembersQuerySchema = z.object({ include: z.enum(['team']).optional().openapi({ param: { name: 'include', in: 'query' } }) });

export function memberRoutes(store: LedgerStore, roster: TeamRoster | null = null): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/members',
      tags: ['Profiles'],
      summary: 'Who is on this profile (MUT-596); a firm owner also sees pending invitations (MUT-306)',
      description: 'On a firm, not for a SUBMITTER: 403 ROLE_NOT_PERMITTED { domain: members } (MUT-305). MUT-306: members carry `userId`; for the firm’s OWNER, pending invitations follow the members (`kind: invitation`, expired ones included). MUT-1893: with `include=team`, for the OWNER of a business whose team Barmajiyat keeps, the people on that team with no MTB3A role are listed too (`onTeam`), and somebody removed from it and added again is there without their old role.',
      security: PERSON,
      request: { query: MembersQuerySchema },
      responses: { 200: { description: 'Members', content: { 'application/json': { schema: MembersSchema } } }, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, firmRole, membershipRole } = sessionAuth(c);
      // MUT-305 (firm-books.md §4.2 members row): a SUBMITTER doesn't see who else is on the firm.
      if (firmRole && !roleAllows(firmRole, 'members', 'read')) throw roleNotPermitted(firmRole, { domain: 'members' });
      const nameOf = async (userId: string) => (await store.users.getById(userId))?.displayName ?? '';
      // MUT-2574: an office owner's switch per staff member (PUT /v1/accountant-office/members/{userId}/scope).
      const switches = c.get('accountantOffice') && organization.accountantOfficeAt != null && membershipRole === 'OWNER';
      const payrollStaff = switches ? new Set(await store.clientRecords.payrollAllowedIn(organization.id)) : null;
      const payrollOf = (userId: string | null, role: MembershipRole | null) => (payrollStaff && userId && role === 'BOOKKEEPER' ? { clientPayroll: payrollStaff.has(userId) } : {});
      if (!isMalafatFirm(organization)) {
        const managesTeam = firmRole === 'OWNER' && teamRefusal(organization) === null;
        const people = managesTeam && c.req.valid('query').include === 'team' ? ((await roster?.people(organization.id, user.id)) ?? null) : null;
        const held = await store.memberships.listByOrganization(organization.id);
        // `find` asks the team (team-access.ts): the role of somebody removed and added again opens nothing, so they read as
        // without one. Who left and stayed out keeps their row: it holds a seat until the owner removes it.
        const teamNow = new Set((people ?? []).map((p) => p.userId));
        const stands = await Promise.all(held.map(async (m) => !teamNow.has(m.userId) || (await store.memberships.find(m.userId, organization.id)) !== null));
        const memberships = held.filter((_, i) => stands[i]);
        const withRole = new Set(memberships.map((m) => m.userId));
        const noRole: Member[] = await Promise.all(
          (people ?? []).filter((p) => (p.userId ? !withRole.has(p.userId) : p.name)).map(async (p) => ({
            name: p.userId ? await nameOf(p.userId) : (p.name ?? ''),
            role: null,
            malafatRole: null,
            pending: p.userId === null,
            you: false,
            kind: 'member' as const,
            userId: p.userId,
            invitationId: null,
            expiresAt: null,
            onTeam: true as const,
          })),
        );
        const items: Member[] = await Promise.all(
          memberships.map(async (m) => ({ name: await nameOf(m.userId), role: m.role, malafatRole: null, pending: false, you: m.userId === user.id, kind: 'member' as const, userId: m.userId, invitationId: null, expiresAt: null, ...payrollOf(m.userId, m.role) })),
        );
        // MUT-306: the firm's OWNER also sees its pending invitations, expired ones included (Resend or Revoke).
        const now = c.get('now')();
        const invitations = managesTeam ? await store.firmInvitations.listPending(organization.id) : [];
        const invited: Member[] = invitations.map((i) => ({
          name: i.email,
          role: i.role,
          malafatRole: null,
          pending: true,
          you: false,
          kind: 'invitation' as const,
          userId: null,
          invitationId: i.id,
          expiresAt: i.expiresAt.toISOString(),
          expired: !isLiveInvitation(i, now),
        }));
        return c.json({ managedInMalafat: false, items: [...inListOrder(items), ...inListOrder(noRole), ...inListOrder(invited)] }, 200);
      }
      const [seats, memberships] = await Promise.all([store.externalIdentities.listByOrganization(organization.id), store.memberships.listByOrganization(organization.id)]);
      const roleOf = new Map<string, MembershipRole>(memberships.map((m) => [m.userId, m.role]));
      const items: Member[] = await Promise.all(
        seats.map(async (s) => ({
          name: s.userId ? await nameOf(s.userId) : s.email,
          role: s.userId ? (roleOf.get(s.userId) ?? null) : null,
          malafatRole: s.malafatRole as MalafatRole,
          pending: s.userId === null,
          you: s.userId === user.id,
          kind: 'member' as const,
          userId: s.userId,
          invitationId: null,
          expiresAt: null,
          ...payrollOf(s.userId, s.userId ? (roleOf.get(s.userId) ?? null) : null),
        })),
      );
      return c.json({ managedInMalafat: true, items: inListOrder(items) }, 200);
    },
  );

  return app;
}

/** The order the list reads in: who is in MTB3A already, then pending seats; each by name (a store's order is none). */
function inListOrder(items: Member[]): Member[] {
  return [...items].sort((a, b) => Number(a.pending) - Number(b.pending) || a.name.localeCompare(b.name));
}
