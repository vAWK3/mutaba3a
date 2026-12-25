import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { todayFor } from '../agreements/compose.js';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { hasScope } from '../auth/scopes.js';
import { summaryDoors } from '../business-summary/doors.js';
import { daysLeft } from '../business-papers/papers.js';
import { ownerInvitesOf } from '../co-owner-invites.js';
import { featureOn } from '../feature-grants.js';
import { hasFeature } from '../features.js';
import { isLiveInvitation, teamRefusal } from '../firm.js';
import { isBusinessProfile, isMalafatFirm, ownsProfile } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { errorResponses } from './shared.js';
import { PERSON } from './security.js';

/**
 * MUT-2617 (epic MUT-2445): what each card of the portal's Business page says, in one read instead of one per card. A
 * part the person may not open is null (`summaryDoors`); a submitter gets every part null; an accountant is refused
 * before the route (it names no read scope an accountant holds).
 */

/** Names beside the Team card (the faces). */
const FACES = 3;
const WITHHOLDING = 'withholding_certificate';
/** A certificate this close to its end is said on the card (business-papers `paperState`: expiring). */
const EXPIRING_DAYS = 30;

const count = z.number().int().min(0);

export const BusinessSummarySchema = z
  .object({
    team: z.object({ people: count, invited: count, names: z.array(z.string()).openapi({ description: 'Up to 3 of the people by display name, the caller first.' }) }).nullable(),
    accountant: z.object({ names: z.array(z.string()), invited: count }).nullable(),
    employees: z.object({ active: count }).nullable(),
    details: z.object({ taxNumber: z.string().nullable().openapi({ description: 'The company number, else the VAT file number.' }) }).nullable(),
    papers: z.object({ count, withholdingDaysLeft: z.number().int().nullable().openapi({ description: 'Days until the withholding certificate expires, when 30 or fewer; negative once past.' }) }).nullable(),
    accounts: z.object({ banks: count, cards: count }).nullable(),
    categories: z.object({ count }).nullable(),
    priceList: z.object({ items: count }).nullable(),
  })
  .openapi('BusinessSummary');

export function businessSummaryRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/business-summary',
      tags: ['Profiles'],
      summary: 'What the Business page’s cards say (MUT-2617)',
      description: 'One read for the card states of the selected business. A part is null when the caller may not open that page, or the server has it off: everything for a SUBMITTER and on a Personal profile; accountant, employees, details, papers, accounts and categories for anyone who is not an owner. Not for an accountant (403). Since 1.627.0.',
      security: PERSON,
      responses: { 200: { description: 'The states', content: { 'application/json': { schema: BusinessSummarySchema } } }, ...errorResponses },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const { organization, user, membershipRole } = auth;
      const firmRole = auth.firmRole ?? null;
      const owned = ownsProfile(organization, user.id, membershipRole);
      const doors = summaryDoors({
        organization,
        business: isBusinessProfile(organization),
        firmRole,
        owned,
        reads: { expenses: hasScope(auth.scopes, 'expenses:read'), issuing: hasScope(auth.scopes, 'issuing:read') },
        on: {
          accountantAccess: c.get('accountantAccess') && (await hasFeature(store, user.id, 'accountant_access')),
          payroll: c.get('payroll'),
          businessPapers: await featureOn(c, store, 'business_papers'),
          priceList: await featureOn(c, store, 'saved_items'),
        },
      });
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const [team, accountant, employees, details, papers, accounts, categories, priceList] = await Promise.all([
        doors.team ? teamState(store, organization, { userId: user.id, owner: firmRole === 'OWNER', owned, ownerInvites: c.get('ownerInvites') }, now) : null,
        doors.accountant ? accountantState(store, organization.id, now) : null,
        doors.employees ? store.payroll.countActiveEmployees(organization.id, today).then((active) => ({ active })) : null,
        doors.details ? store.taxIdentities.get(organization.id).then((t) => ({ taxNumber: t?.companyNumber ?? t?.vatFileNumber ?? null })) : null,
        doors.papers ? papersState(store, organization.id, today) : null,
        doors.accounts
          ? store.paymentAccounts.list(organization.id, { includeArchived: false }).then((all) => ({ banks: all.filter((a) => a.kind === 'BANK').length, cards: all.filter((a) => a.kind === 'CARD').length }))
          : null,
        doors.categories ? store.expenseCategories.list(organization.id, { includeArchived: false }).then((all) => ({ count: all.length })) : null,
        doors.priceList ? store.savedItems.countLive(organization.id).then((items) => ({ items })) : null,
      ]);
      return c.json({ team, accountant, employees, details, papers, accounts, categories, priceList }, 200);
    },
  );

  return app;
}

async function teamState(store: LedgerStore, organization: Organization, caller: { userId: string; owner: boolean; owned: boolean; ownerInvites: boolean }, now: Date) {
  const nameOf = async (userId: string) => (await store.users.getById(userId))?.displayName ?? '';
  const namesOf = async (userIds: string[]) => (await Promise.all([...userIds].sort((a, b) => Number(b === caller.userId) - Number(a === caller.userId)).slice(0, FACES).map(nameOf))).filter(Boolean);
  if (isMalafatFirm(organization)) {
    const seats = await store.externalIdentities.listByOrganization(organization.id);
    return { people: seats.length, invited: 0, names: await namesOf(seats.flatMap((s) => (s.userId ? [s.userId] : []))) };
  }
  const memberships = await store.memberships.listByOrganization(organization.id);
  // Pending invitations, as the Team page lists them: the staff ones for a firm's OWNER, the co-owner ones for an owner.
  const staff = caller.owner && teamRefusal(organization) === null ? (await store.firmInvitations.listPending(organization.id)).filter((i) => isLiveInvitation(i, now)).length : 0;
  const coOwners = caller.owned && caller.ownerInvites ? ownerInvitesOf(organization.id, await store.ownerInvites.listFor([organization.id]), now).filter((i) => i.kind === 'CO_OWNER' && i.state === 'pending').length : 0;
  return { people: memberships.length, invited: staff + coOwners, names: await namesOf(memberships.map((m) => m.userId)) };
}

async function accountantState(store: LedgerStore, organizationId: string, now: Date) {
  const grants = await store.accountantGrants.listByOrganization(organizationId);
  const active = grants.filter((g) => g.status === 'ACTIVE' && g.accountantUserId);
  const names = (await Promise.all(active.map(async (g) => (await store.users.getById(g.accountantUserId!))?.displayName ?? ''))).filter(Boolean);
  return { names, invited: grants.filter((g) => g.status === 'PENDING' && g.inviteExpiresAt > now).length };
}

async function papersState(store: LedgerStore, organizationId: string, today: string) {
  const current = await store.businessPapers.current(organizationId);
  const expiresOn = current.find((p) => p.kind === WITHHOLDING)?.expiresOn;
  const left = expiresOn ? daysLeft(expiresOn, today) : null;
  return { count: current.length, withholdingDaysLeft: left !== null && left <= EXPIRING_DAYS ? left : null };
}
