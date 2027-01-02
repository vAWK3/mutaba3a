import { timingSafeEqual, createHash } from 'node:crypto';
import type { Context } from 'hono';
import type { AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import { unusableAccount } from '../../identity/start-account.js';
import { IdentityUnavailable, type IdentityClaims } from '../../identity/token.js';
import { mainOwnerOf } from '../../co-owners.js';
import { isBusinessProfile, ownsProfile } from '../../personal-profile.js';
import { createTeamAccessGate } from '../../identity/team-access.js';
import type { MembershipCheck } from '../../identity/team-membership.js';
import type { IntegrationProvider, LedgerStore, MembershipRecord, Organization } from '../../repositories/ports.js';
import type { PartnerServiceTokens } from '../../routes/partner-provisioning.js';
import { normalizeEmail } from '../../auth/users.js';
import { entitlementsFor } from '../../billing/coverage.js';
import { withDetailsDeadline } from '../../billing-details/deadline.js';
import { lapsedError, standingOf, standingRefuses } from '../../billing/gate.js';
import { connectedProfile } from '../entitlements/read.js';
import { appServiceToken } from '../partner-door.js';
import { partnerMayHold } from '../partner-apps.js';
import { CONFIRM_METHODS, CONFIRM_WINDOW_SECONDS, confirmedStrongly } from './confirm.js';
import type { BusinessSetupDeps } from './deps.js';
import { appRights, narrowed, personRights, SETUP_PAGE_PROVIDER, type SetupPermission, type SetupRights } from './rights.js';

/**
 * MUT-2505 (ADR-806): the one door of every setup route. In this order: the caller's service token, the person's
 * Barmajiyat token, the app's connection, the business, the person's part in it. Rights are read on each request,
 * so a role taken away is refused on the next one.
 */
export interface SetupDoorOptions extends BusinessSetupDeps {
  /** Beneath the route guard; team access still applies to memberships. */
  store: LedgerStore;
  tokens: PartnerServiceTokens;
  now: () => Date;
}

export type SetupProvider = typeof SETUP_PAGE_PROVIDER | IntegrationProvider;

export interface SetupPerson {
  claims: IdentityClaims;
  /** Their MTB3A account; null when they have none (a team Admin or a named HR manager may have none). */
  userId: string | null;
}

export interface SetupCaller {
  provider: SetupProvider;
  organization: Organization;
  person: SetupPerson;
  /** What the person may do, before the app narrows it. */
  own: SetupRights;
  /** What is left through this caller: what every check reads. */
  rights: SetupRights;
}

const notFound = (reason?: 'NO_RECORD' | 'NOT_A_MEMBER') => new ApiError('NOT_FOUND', 'Not found', reason ? { reason } : undefined);
const unauthorized = () => new ApiError('SERVICE_UNAUTHORIZED', 'Missing or invalid X-Service-Token');
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

const holding = (provider: SetupProvider) => (permission: SetupPermission) => provider === SETUP_PAGE_PROVIDER || partnerMayHold(provider, 'service', permission);

/** The calling app or the setup page, by its own service token. */
export function setupService(c: Context<AppEnv>, options: SetupDoorOptions, provider: SetupProvider): void {
  if (provider !== SETUP_PAGE_PROVIDER) {
    if (!appServiceToken(c, options.tokens, provider)) throw unauthorized();
    return;
  }
  const given = c.req.header('x-service-token');
  if (given === undefined) throw unauthorized();
  if (!options.pageToken) throw new ApiError('PARTNER_SERVICE_NOT_CONFIGURED', 'No service token is configured for the setup page on this server');
  if (!timingSafeEqual(digest(given), digest(options.pageToken))) throw unauthorized();
}

/** The checked claims behind `Authorization: Bearer`; null when the caller sent none. Any age: a change asks for more. */
async function personClaims(c: Context<AppEnv>, options: SetupDoorOptions): Promise<IdentityClaims | null> {
  const header = c.req.header('authorization');
  if (header === undefined) return null;
  if (!options.verifier) throw new ApiError('SERVICE_UNAVAILABLE', 'Sign in with Barmajiyat is not on here, so the person can’t be checked');
  let claims: IdentityClaims | null;
  try {
    claims = await options.verifier.verify(/^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? '');
  } catch (e) {
    if (e instanceof IdentityUnavailable) throw new ApiError('SERVICE_UNAVAILABLE', 'The Barmajiyat sign-in could not be checked; try again shortly');
    throw e;
  }
  if (!claims) throw new ApiError('UNAUTHENTICATED', 'The Barmajiyat sign-in is not valid or has expired', { reason: 'TOKEN_INVALID' });
  return claims;
}

const noToken = () => new ApiError('UNAUTHENTICATED', 'Send the person’s Barmajiyat token', { reason: 'TOKEN_INVALID' });

/** The business, for a caller that may see it: an app only one it is connected to. */
async function businessFor(options: SetupDoorOptions, provider: SetupProvider, profileId: string): Promise<Organization> {
  if (provider !== SETUP_PAGE_PROVIDER && !(await connectedProfile(options.store, provider, profileId))) throw notFound();
  const organization = await options.store.organizations.getById(profileId);
  if (!organization || !isBusinessProfile(organization)) throw notFound('NO_RECORD');
  return organization;
}

/** The person's MTB3A account on this business, or null. An account that has a part here but isn't connected says so. */
async function accountOf(options: SetupDoorOptions, claims: IdentityClaims, organizationId: string): Promise<string | null> {
  const { store } = options;
  const link = await store.barmajiyatIdentities.findByUid(claims.uid);
  if (link) {
    const user = await store.users.getById(link.userId);
    if (!user) return null;
    if (unusableAccount(user, options.now())) throw new ApiError('CONFLICT', 'This MTB3A account can’t be used', { reason: 'ACCOUNT_UNAVAILABLE' });
    return user.id;
  }
  if (!claims.email || !claims.emailVerified) return null;
  const unconnected = await store.users.findByEmail(normalizeEmail(claims.email));
  if (unconnected && (await store.memberships.find(unconnected.id, organizationId))) {
    throw new ApiError('CONFLICT', 'The person signs in to MTB3A with Barmajiyat first, to connect their account', { reason: 'ACCOUNT_NOT_CONNECTED' });
  }
  return null;
}

/** The apps that named them, counted only while still connected and still allowed to write people. */
async function namedPeopleEditor(options: SetupDoorOptions, organizationId: string, uid: string): Promise<boolean> {
  for (const app of await options.store.businessSetup.peopleEditorApps(organizationId, uid)) {
    if (partnerMayHold(app, 'service', 'people:write') && (await connectedProfile(options.store, app, organizationId))) return true;
  }
  return false;
}

const unchecked = () => new ApiError('SERVICE_UNAVAILABLE', 'Your access to this business could not be checked; try again shortly');

/**
 * MUT-2857: whether the business's own team still has this member, by the rule of every other route (team-access.ts), asked
 * here whatever TEAM_ACCESS says: this page lets an owner change what documents print.
 */
async function teamAllows(options: SetupDoorOptions, held: MembershipRecord, known: MembershipCheck | null): Promise<boolean> {
  const { store, team } = options;
  if (!team) return true;
  const listTeamSourced = async () => (known?.source === 'TEAM' ? [held.organizationId] : store.businessTeams.listTeamSourced());
  const verdict = await createTeamAccessGate({ teams: { listTeamSourced }, identities: store.barmajiyatIdentities, checker: team }).verdict(held.userId, held.organizationId, async () => held.createdAt);
  if (verdict === 'unavailable') throw unchecked();
  return verdict === 'allowed';
}

/**
 * MUT-2891: an ACTIVE Admin in the Team service's own answer for this person and this business, where it keeps the team.
 * A mirrored team only copies MTB3A's owners, so its Admin who is no owner here is a copy not yet brought up to date.
 */
const namesAdmin = (team: MembershipCheck | undefined) => team?.verdict === 'ACTIVE' && !team.stale && team.role === 'ADMIN' && team.source === 'TEAM';

/** Asked again before such an Admin's write: a removal or demotion counts at once, and no answer is a refusal. */
export async function assertStillNamesAdmin(options: SetupDoorOptions, caller: SetupCaller): Promise<void> {
  const team = await options.team?.fresh(caller.organization.id, caller.person.claims.uid);
  if (team?.verdict === 'UNAVAILABLE') throw unchecked();
  if (!namesAdmin(team)) throw notAllowed('business', 'edit');
}

export const notAllowed = (section: Section, need: string) => new ApiError('ROLE_NOT_PERMITTED', 'Your part in this business does not allow this', { section, need });

async function rightsOf(options: SetupDoorOptions, provider: SetupProvider, organization: Organization, claims: IdentityClaims, userId: string | null): Promise<SetupRights> {
  const held = userId ? await options.store.memberships.find(userId, organization.id) : null;
  const team = await options.team?.check(organization.id, claims.uid);
  const membership = held && (await teamAllows(options, held, team ?? null)) ? held : null;
  const owner = membership !== null && ownsProfile(organization, userId!, membership.role);
  const peopleEditor = await namedPeopleEditor(options, organization.id, claims.uid);
  const own = personRights({
    owner,
    mainOwner: owner && mainOwnerOf(organization) === userId,
    role: membership?.role ?? null,
    teamAdmin: team?.verdict === 'ACTIVE' && team.role === 'ADMIN',
    // The setup page's alone: no connected app gets it.
    teamNamesAdmin: provider === SETUP_PAGE_PROVIDER && namesAdmin(team),
    peopleEditor,
  });
  if (own) return own;
  // Nothing else gives them a part, and the team didn't say: that is not a "no".
  if (team?.verdict === 'UNAVAILABLE') throw unchecked();
  throw notFound('NOT_A_MEMBER');
}

/** A request for a person: both tokens, then what they may do on this business. */
export async function setupCaller(c: Context<AppEnv>, options: SetupDoorOptions, provider: SetupProvider, profileId: string): Promise<SetupCaller> {
  setupService(c, options, provider);
  const claims = await personClaims(c, options);
  if (!claims) throw noToken();
  const organization = await businessFor(options, provider, profileId);
  const userId = await accountOf(options, claims, organization.id);
  const own = await rightsOf(options, provider, organization, claims, userId);
  return { provider, organization, person: { claims, userId }, own, rights: narrowed(own, holding(provider)) };
}

/** Money alone may be read by a connected app with no person (MUT-2506). With a person's token it is that person's. */
export async function setupMoneyReader(c: Context<AppEnv>, options: SetupDoorOptions, provider: SetupProvider, profileId: string): Promise<Omit<SetupCaller, 'person' | 'own'> & { person: SetupPerson | null }> {
  if (c.req.header('authorization') !== undefined || provider === SETUP_PAGE_PROVIDER) return setupCaller(c, options, provider, profileId);
  setupService(c, options, provider);
  const organization = await businessFor(options, provider, profileId);
  const rights = appRights(holding(provider));
  if (!rights.money.read) throw new ApiError('INSUFFICIENT_SCOPE', 'This app may not read Money', { required: 'money:read' });
  return { provider, organization, person: null, rights };
}

/** A connected app speaking for itself about who manages employees. */
export async function setupEditorsApp(c: Context<AppEnv>, options: SetupDoorOptions, provider: SetupProvider, profileId: string): Promise<{ app: IntegrationProvider; organization: Organization }> {
  setupService(c, options, provider);
  if (provider === SETUP_PAGE_PROVIDER || !partnerMayHold(provider, 'service', 'people:write')) {
    throw new ApiError('INSUFFICIENT_SCOPE', 'Only an app that writes the people directory names who manages it', { required: 'people:write' });
  }
  const organization = await businessFor(options, provider, profileId);
  return { app: provider, organization };
}

type Section = keyof SetupRights;

/** 403 in the right words: the person may not, or they may and this app may not. */
export function assertMay(caller: SetupCaller, section: Section, need: string): void {
  const read = (rights: SetupRights) => (rights[section] as Record<string, unknown>)[need];
  if (read(caller.rights)) return;
  if (read(caller.own)) throw new ApiError('INSUFFICIENT_SCOPE', 'This app may not do this', { required: `${section}.${need}` });
  throw notAllowed(section, need);
}

/** A sensitive change (or read) takes a passkey or an emailed code at most 10 minutes old. */
export function assertConfirmed(caller: SetupCaller, now: Date): void {
  if (confirmedStrongly(caller.person.claims, now)) return;
  throw new ApiError('UNAUTHENTICATED', 'Confirm with a passkey or an emailed code', { reason: 'CONFIRM_REQUIRED', windowSeconds: CONFIRM_WINDOW_SECONDS, methods: [...CONFIRM_METHODS] });
}

/** A change on a business whose plan lapsed (or is past its plan's count) is 402, as MTB3A's own screens refuse it. */
export async function assertWritable(c: Context<AppEnv>, store: LedgerStore, organization: Organization, now: Date): Promise<void> {
  if (!c.get('billingGate')) return;
  const malafatConnected = (await connectedProfile(store, 'MALAFAT', organization.id)) !== null;
  const entitlements = await entitlementsFor(store, [{ organization, malafatConnected }], now);
  const entitlement = (await withDetailsDeadline(store, entitlements, now)).get(organization.id)!;
  if (standingRefuses(standingOf(entitlement.state), 'PATCH')) throw lapsedError(organization.id, entitlement);
}
