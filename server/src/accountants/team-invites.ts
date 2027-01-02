import { generateSetupToken } from '../auth/account-setup.js';
import { sessionDigest } from '../auth/sessions.js';
import { normalizeEmail } from '../auth/users.js';
import { ApiError } from '../errors.js';
import { canInviteAccountant } from '../features.js';
import { LINK_SIGN_IN_MS, type IdentityClaims } from '../identity/token.js';
import type { TeamAccountantInvite, TeamClient } from '../identity/team-client.js';
import type { Logger } from '../logger.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { AccountantGrantRecord, LedgerStore, UserRecord } from '../repositories/ports.js';
import { grantAudit } from './grants.js';

/**
 * MUT-2892: an accountant invited from the business's setup page on Barmajiyat. The Team service keeps that invitation
 * and MTB3A never heard of it, so the person arrived with nothing and was sent into their own books. While their
 * Barmajiyat token is at hand, the invitations waiting for its verified address are opened here as MTB3A invites: the
 * same page, the same accept and sign-up (routes/accountants.ts), exactly the level and the business of the invitation.
 *
 * Opened for as long as the sign-in that proved the address is good (`LINK_SIGN_IN_MS`), so an invitation cancelled on
 * the setup page is soon closed here too; signing in again opens it again while the Team still has it.
 */
const OUR_APP = 'mtb3a';
/** More than one person is ever invited to at once. */
const MAX_AT_ONCE = 20;
const ORG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface TeamInviteDeps {
  store: LedgerStore;
  team: Pick<TeamClient, 'accountantInvitesOf'>;
  pepper: string;
  /** ACCOUNTANTS_PER_PROFILE_MAX. */
  maxPerProfile: number;
  logger: Logger;
}

export interface WaitingInvite {
  /** For `/accountant-invite`; null when none waits. */
  token: string | null;
  /** Nothing to accept, but the person already has the books of the business that invited them. */
  profileId: string | null;
}

/**
 * Opens the invitations waiting for this account and answers the first, or the one they came for (`inviteId`, from the
 * link; it only picks among their own). 503 when the Team does not answer: "none" would be a guess.
 */
export async function openTeamInvites(deps: TeamInviteDeps, input: { idToken: string; claims: IdentityClaims; inviteId?: string | undefined; at: Date; requestId: string | null }): Promise<WaitingInvite> {
  const { claims, at, inviteId } = input;
  const found: WaitingInvite = { token: null, profileId: null };
  if (!claims.emailVerified || claims.email === null) return found;
  let invites: TeamAccountantInvite[];
  try {
    invites = await deps.team.accountantInvitesOf(input.idToken);
  } catch (error) {
    deps.logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'the Team service did not say which accountant invitations wait');
    throw new ApiError('SERVICE_UNAVAILABLE', 'The invitations could not be read; try again shortly');
  }
  const email = normalizeEmail(claims.email);
  const userId = (await deps.store.barmajiyatIdentities.findByUid(claims.uid))?.userId ?? null;
  // Cancelled and sent anew it has another id: then, as with none, the first that waits.
  const asked = invites.filter((i) => i.id === inviteId);
  for (const invite of (asked.length > 0 ? asked : invites).slice(0, MAX_AT_ONCE)) {
    const token = await open(deps, invite, { ...input, email, uid: claims.uid, userId, at });
    found.token ??= token;
    if (token === null && userId !== null && ORG_ID.test(invite.orgId) && (await deps.store.accountantGrants.findActive(userId, invite.orgId))) found.profileId ??= invite.orgId;
  }
  return found;
}

async function open(deps: TeamInviteDeps, invite: TeamAccountantInvite, who: { email: string; uid: string; userId: string | null; at: Date; requestId: string | null }): Promise<string | null> {
  const { store } = deps;
  const level = invite.access[OUR_APP];
  const expiresAt = new Date(invite.expiresAt);
  if (!level || !ORG_ID.test(invite.orgId) || !(expiresAt > who.at)) return null;
  const organization = await store.organizations.getById(invite.orgId);
  // Only a business, and only one whose people the Team decides: nobody else can have invited to it there.
  if (!organization || organization.personalOwnerUserId !== null || organization.profileType !== 'BUSINESS') return null;
  if ((await store.businessTeams.get(organization.id))?.source !== 'TEAM') return null;
  if (who.userId && (await store.memberships.find(who.userId, organization.id))) return null;
  const inviter = await store.barmajiyatIdentities.findByUid(invite.invitedBy);
  const ownerId = profileOwnerOf(organization);
  const invitedByUserId = inviter && (await store.memberships.find(inviter.userId, organization.id)) ? inviter.userId : ownerId;
  // Accountant access switched off for the owner, or for who invited, stops these too.
  for (const id of new Set([ownerId, invitedByUserId])) if (id && !(await canInviteAccountant(store, id))) return null;
  const owner = ownerId ? await store.users.getById(ownerId) : null;
  const token = generateSetupToken();
  const grant = await store.accountantGrants.openTeamInvite({
    organizationId: organization.id,
    inviteEmail: who.email,
    accountantUserId: who.userId,
    invite: { id: invite.id, expiresAt, uid: who.uid },
    canWrite: level === 'WRITE',
    locale: owner?.locale ?? 'ar',
    invitedByUserId,
    tokenDigest: sessionDigest(deps.pepper, token),
    at: who.at,
    expiresAt: new Date(Math.min(expiresAt.getTime(), who.at.getTime() + LINK_SIGN_IN_MS)),
    max: deps.maxPerProfile,
    auditFor: (g) => [grantAudit(g, 'accountant.invited', invitedByUserId, who.requestId)],
  });
  return grant ? token : null;
}

/** Whether this person may take up the invite: one opened from the Team is for the Barmajiyat account it was opened for, and nobody else. */
export async function isForThisAccount(store: LedgerStore, grant: AccountantGrantRecord, user: Pick<UserRecord, 'id'>): Promise<boolean> {
  return grant.teamInviteUid === null || (await store.barmajiyatIdentities.findByUser(user.id))?.uid === grant.teamInviteUid;
}
