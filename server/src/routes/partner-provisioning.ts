import type { BillingDetailsInput } from '../billing-details/records.js';
import { billingWithCountry } from '../business-identity/country.js';
import { countryViewOf } from '../business-identity/read.js';
import { assertCountryUsable } from './billing-details.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { partnerAppOpen, readsEntitlementsOnly, readsPeopleDirectory } from '../platform/partner-apps.js';
import { UniqueViolation } from '../repositories/memory.js';
import type { IntegrationProvider, IntegrationRecord, LedgerStore, UserLocale, UserRecord } from '../repositories/ports.js';
import { normalizeEmail } from '../auth/users.js';
import { PartnerPersonBusinessesSchema, ProvisionPartnerProfileRequestSchema, ProvisionPartnerProfileResponseSchema } from '../business-identity/schemas.js';
import { announcePendingSignup } from '../email/under-review.js';
import { checkedClaims, startAccount, unusableAccount, verifiedEmailOf, type StartAccountDeps } from '../identity/start-account.js';
import { addTeamBusiness, mayAdd, nameOf, freeBusinessCapAt } from '../identity/team-businesses.js';
import { TeamClientError, type TeamClient, type TeamOrg } from '../identity/team-client.js';
import type { RegisterBusinessTeam } from '../identity/team-register.js';
import { FRESH_SIGN_IN_MS, type IdentityClaims, type IdentityVerifier } from '../identity/token.js';
import type { BusinessIdentityPatch } from '../business-identity/write.js';
import { addressColumnsFor } from '../organization-address.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../schemas.js';
import type { FieldChanges } from '../tax-identity/business-type.js';
import { EMPTY_TAX_IDENTITY, planTaxIdentityWrite, type PlannedTaxIdentityWrite } from '../tax-identity/plan-write.js';
import { serializeIntegration } from '../serializers.js';
import { slugify } from './admin.js';
import { emailNotAccepted, signupClosed } from './self-service.js';
import { countryRules } from '../jurisdictions/index.js';

/**
 * MUT-1881 (ADR-543 d1): the route a partner app's backend calls at its first sign-up. Every business in any app has
 * one MTB3A profile: this finds it by the app's tenant id, or makes it. Pointing a tenant at an EXISTING profile (the
 * owner has one already, or Sader's own) is the operator's connect (PUT /v1/operator/organizations/{id}/integrations/
 * {provider}), done before the tenant first asks: nobody is matched by email, and no profile is ever handed to a caller
 * that merely asks for it.
 *
 *   POST /partner/v1/{provider}/profiles    X-Service-Token: the app's service token (MTHOOL_SERVICE_TOKEN)
 *
 * Outside /v1: no person signs in here, the token is the app's. 503 while the app has no token on this server.
 */
export const PARTNER_PROVISIONING_PATH = '/partner/v1/{provider}/profiles';
export const PARTNER_BUSINESSES_PATH = '/partner/v1/{provider}/businesses';

const ProviderParam = z.object({ provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }) });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** The service tokens by partner app; an app without one has no way in (503, never an empty compare). */
export type PartnerServiceTokens = Partial<Record<IntegrationProvider, string>>;

/** MUT-1750 (ADR-518): an app behind PARTNER_APPS answers like an unknown one while the switch is off. */
export function partnerAppGate(partnerApps: boolean): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const provider = IntegrationProviderSchema.safeParse(c.req.param('provider'));
    if (provider.success && !partnerAppOpen(provider.data, partnerApps)) throw new ApiError('NOT_FOUND', 'Not found');
    await next();
  };
}

/** MUT-1843 (ADR-755): an app that only reads entitlements has that one door; every other route under its path refuses it. */
export const partnerReadOnlyDoor: MiddlewareHandler<AppEnv> = async (c, next) => {
  const provider = IntegrationProviderSchema.safeParse(c.req.param('provider'));
  if (provider.success && readsEntitlementsOnly(provider.data) && !(c.req.method === 'GET' && c.req.path === `/partner/v1/${provider.data}/entitlements`)) {
    throw new ApiError('INSUFFICIENT_SCOPE', 'This app may only read what a business has', { allowed: 'entitlements:read' });
  }
  await next();
};

/** Constant-time compare on digests, so the length of the token never shows. */
export function partnerServiceAuth(tokens: PartnerServiceTokens): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const provider = IntegrationProviderSchema.safeParse(c.req.param('provider'));
    if (!provider.success) throw new ApiError('NOT_FOUND', 'Not found');
    const expected = tokens[provider.data];
    if (!expected) throw new ApiError('PARTNER_SERVICE_NOT_CONFIGURED', 'No service token is configured for this partner app on this server');
    const given = digest(c.req.header('x-service-token') ?? '');
    if (!timingSafeEqual(given, digest(expected))) throw new ApiError('SERVICE_UNAUTHORIZED', 'Missing or invalid X-Service-Token');
    await next();
  };
}

/** The tenant a partner app's call names (`X-Tenant-Id`): its CONNECTED integration's profile, or a plain 404 (no hint which part missed). Only an app whose scope set holds the directory reaches it. */
export function partnerTenant(store: LedgerStore): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const provider = IntegrationProviderSchema.safeParse(c.req.param('provider'));
    const tenantId = c.req.header('x-tenant-id');
    if (!provider.success || !tenantId || !readsPeopleDirectory(provider.data)) throw new ApiError('NOT_FOUND', 'Not found');
    const integration = await store.integrations.findByProviderAndTenant(provider.data, tenantId);
    const organization = integration?.status === 'CONNECTED' ? await store.organizations.getById(integration.organizationId) : null;
    if (!organization) throw new ApiError('NOT_FOUND', 'Not found');
    c.set('partnerTenant', { provider: provider.data, organization });
    await next();
  };
}

/**
 * MUT-1970 (ADR-557): the business identity a new profile starts with, checked by Business details' own rules before
 * anything is made (a refusal creates nothing). Null when none was sent.
 */
function planDetails(details: BusinessIdentityPatch | undefined, vault: SealedIdVault | null, on: boolean, name: string, live: readonly string[]): { plan: PlannedTaxIdentityWrite | null; address: BusinessIdentityPatch['address']; billing: BillingDetailsInput | null } | null {
  if (!details) return null;
  if (!on || !vault) throw new ApiError('VALIDATION_FAILED', 'Business details are not taken here yet', { reason: 'FEATURE_OFF', field: 'businessIdentity' });
  const { address, country, ...identity } = details;
  if (country !== undefined) assertCountryUsable(country, live);
  const billing = country === undefined ? null : billingWithCountry(country, { current: null, legalName: identity.legalName ?? name, address, organization: null });
  const plan = Object.keys(identity).length > 0 ? planTaxIdentityWrite(EMPTY_TAX_IDENTITY, identity, { digest: (id) => vault.digest(id), issuerExists: false, registrationNumbers: countryRules(null).taxIdentity.registrationNumbers }) : null;
  return { plan, address, billing };
}

/** Writes the planned details onto the profile just made: Business details (marked as the owner's), then its address. */
async function applyDetails(store: LedgerStore, vault: SealedIdVault, organizationId: string, planned: NonNullable<ReturnType<typeof planDetails>>, ownerUserId: string, now: Date): Promise<void> {
  const { plan, address, billing } = planned;
  if (plan) {
    const fieldChanges: FieldChanges = {};
    for (const field of plan.changed) fieldChanges[field] = { at: now.toISOString(), by: 'OWNER' };
    await store.taxIdentities.put(organizationId, { ...plan.values, ...(plan.idNumber ? { sealed: vault.columns(plan.idNumber) } : {}), fieldChanges, answered: null }, null, now, {});
  }
  if (address) await store.issuing.reconcileIdentity(organizationId, { identity: null, address: addressColumnsFor({ ...address, postalCode: address.postalCode ?? null }), copy: {} }, now);
  if (billing) await store.billingDetails.save({ organizationId, details: billing, expectedVersion: 0, userId: ownerUserId, at: now });
}

/** MUT-2554 (ADR-799): the person whose Barmajiyat token the app sent. */
export interface PartnerPersonOptions {
  /** Null = Sign in with Barmajiyat is off on this server. */
  verifier: IdentityVerifier | null;
  account: Omit<StartAccountDeps, 'store'>;
  /** Null = no Team service here. */
  registerTeam: RegisterBusinessTeam | null;
  /** BAR-131: reads and connects a business that started in another app; null = no Team service here. */
  organizations: Pick<TeamClient, 'organization' | 'connectSelf'> | null;
  /** MUT-2898: brings a new business's details from the Team service; null = no Team service here. Never throws. */
  carryDetails: ((input: { organizationId: string; ownerUserId: string; requestId: string | null }) => Promise<void>) | null;
}

const ownerRequired = () => new ApiError('VALIDATION_FAILED', 'A new business needs the person who owns it: send their Barmajiyat token', { reason: 'OWNER_REQUIRED' });
const unavailable = () => new ApiError('ORGANIZATION_MISMATCH', 'MTB3A can’t make the record of this organization', { reason: 'ORGANIZATION_UNAVAILABLE' });
const operatorOnly = () => new ApiError('CONFLICT', 'This app’s existing businesses are connected by the operator', { reason: 'OPERATOR_ONLY' });
const noSuchBusiness = () => new ApiError('NOT_FOUND', 'Not found');
const accountUnavailable = () => new ApiError('CONFLICT', 'This person’s MTB3A account can’t be used', { reason: 'ACCOUNT_UNAVAILABLE' });

export function partnerProvisioningRoutes(store: LedgerStore, options: { vault?: SealedIdVault | null; person: PartnerPersonOptions }): OpenAPIHono<AppEnv> {
  const vault = options.vault ?? null;
  const { verifier, account, registerTeam, organizations, carryDetails } = options.person;
  const app = new OpenAPIHono<AppEnv>();

  /** The person behind `Authorization: Bearer`, checked; null when the app sent none. */
  async function personOf(c: Context<AppEnv>, now: Date): Promise<IdentityClaims | null> {
    const header = c.req.header('authorization');
    if (header === undefined) return null;
    if (!verifier) throw new ApiError('SERVICE_UNAVAILABLE', 'Sign in with Barmajiyat is not on here, so the person can’t be checked');
    return checkedClaims(verifier, /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? '', now, FRESH_SIGN_IN_MS);
  }

  /** The MTB3A account connected to this Barmajiyat account, or null. */
  async function linkedUser(claims: IdentityClaims): Promise<UserRecord | null> {
    const link = await store.barmajiyatIdentities.findByUid(claims.uid);
    return link ? store.users.getById(link.userId) : null;
  }

  function usable(user: UserRecord, now: Date): UserRecord {
    if (unusableAccount(user, now)) throw accountUnavailable();
    return user;
  }

  /** The person's account, checked now and made only when the answer is called (a refusal makes nothing). When they have none: on the free plan, no trial and no pilot; MTB3A asks for its terms at their first sign-in there. */
  async function accountOf(claims: IdentityClaims, input: { locale: UserLocale; defaultCurrency: string; timezone: string; provider: IntegrationProvider; requestId: string; now: Date }): Promise<() => Promise<UserRecord>> {
    const existing = await linkedUser(claims);
    if (existing) {
      const user = usable(existing, input.now);
      return async () => user;
    }
    const { signup } = account;
    const email = normalizeEmail(verifiedEmailOf(claims));
    // Read before the switch, so a person who only has to connect their account is told so while signup is closed.
    if (await store.users.findByEmail(email)) throw new ApiError('CONFLICT', 'An MTB3A account already has this address; the person connects it first, by signing in to MTB3A with Barmajiyat', { reason: 'ACCOUNT_EXISTS' });
    if (!signup.enabled) throw signupClosed();
    const screened = await signup.domainScreen().screen(email);
    if (screened.kind === 'refused') throw emailNotAccepted(screened.reason);
    return async () => {
      try {
        const user = await startAccount(
          { store, ...account },
          { uid: claims.uid, email, domain: { domainClass: screened.domainClass, domainReasons: screened.reasons }, locale: input.locale, defaultCurrency: input.defaultCurrency, timezone: input.timezone, acceptance: null, trial: false, via: `partner:${input.provider}`, requestId: input.requestId, now: input.now },
        );
        if (user.status === 'PENDING_REVIEW') await announcePendingSignup(signup, user);
        return user;
      } catch (error) {
        // Another call of the same person's made the account meanwhile.
        const raced = await linkedUser(claims);
        if (raced) return usable(raced, input.now);
        throw error;
      }
    };
  }

  /**
   * BAR-131: the business in the Team service, with MTB3A connected to it by its owner's own token. The Team service refuses
   * an unknown business, another person and a sign-in that is not fresh. Asked last, after MTB3A's own refusals: the
   * connection stays, and from then on only MTB3A renames the business.
   */
  async function ownedOrganization(c: Context<AppEnv>, organizationId: string, claims: IdentityClaims): Promise<TeamOrg> {
    if (!organizations) throw new ApiError('SERVICE_UNAVAILABLE', 'The Team service is not on here, so the organization can’t be checked');
    const idToken = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')![1]!;
    let org: TeamOrg | null;
    try {
      await organizations.connectSelf(organizationId, idToken);
      org = await organizations.organization(organizationId);
    } catch (error) {
      if (!(error instanceof TeamClientError) || error.status >= 500 || error.status === 429) throw new ApiError('SERVICE_UNAVAILABLE', 'The Team service did not answer; try again');
      if (error.code === 'CONFIRM_REQUIRED') throw new ApiError('UNAUTHENTICATED', 'The sign-in to Barmajiyat is too old for this', { reason: 'TOKEN_STALE' });
      if (error.code === 'STRONG_FACTOR_REQUIRED') throw new ApiError('UNAUTHENTICATED', 'This needs a sign-in to Barmajiyat with a second step', { reason: 'STRONG_FACTOR_REQUIRED' });
      if (error.status === 401) throw new ApiError('UNAUTHENTICATED', 'The Team service did not accept the sign-in to Barmajiyat', { reason: 'TOKEN_INVALID' });
      if (error.status === 403 || error.code === 'ORG_NOT_FOUND') throw noSuchBusiness();
      throw new ApiError('CONFLICT', 'The Team service refused to connect MTB3A to this organization', { reason: 'TEAM_REFUSED' });
    }
    if (!org || org.ownerId !== claims.uid) throw noSuchBusiness();
    if (!mayAdd(org, claims.uid)) throw unavailable();
    return org;
  }

  const countryOf = async (organizationId: string) => countryViewOf((await store.issuing.rulesFactsOf([organizationId])).get(organizationId));

  /** What the answer says about the owner. A person sent on a business they created is registered in Team again: idempotent. A firm's named owner (ADR-792) is not: whether such a firm has a team from MTB3A is its own decision (ADR-795 d8). */
  async function ownerOf(integration: IntegrationRecord, claims: IdentityClaims | null): Promise<{ owner: 'SET' | 'KEPT' | 'NONE'; teamRegistered?: boolean }> {
    const organization = (await store.organizations.getById(integration.organizationId))!;
    if (organization.ownerUserId === null) return { owner: organization.firmOwnerUserId ? 'KEPT' : 'NONE' };
    const user = claims ? await linkedUser(claims) : null;
    if (!claims || user?.id !== organization.ownerUserId) return { owner: 'KEPT' };
    return { owner: 'SET', teamRegistered: (await registerTeam?.({ organizationId: organization.id, uid: claims.uid, name: organization.name })) ?? false };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: PARTNER_PROVISIONING_PATH,
      tags: ['Partner apps'],
      summary: 'Find or create the business profile for a partner app’s tenant, with its owner (MUT-1881, MUT-2554)',
      description:
        'Idempotent by (provider, externalTenantId): a tenant that already has a profile gets its stored state (200, `created: false`); a new one gets a new Business profile, its connection and its owner, together or not at all (201). Audited. ' +
        'MUT-2554 (ADR-799, since 1.638.0-mut2554): send the person’s Barmajiyat ID token as `Authorization: Bearer`, beside the service token. They own the new business; no field names an owner. A person with no MTB3A account gets one on the free plan, connected to their Barmajiyat account. A new business without a person is refused (422 OWNER_REQUIRED). With `profileId` the person’s own business is connected instead. BAR-131 (ADR-832, since 1.693.0-bar131): `organizationId` names a business that started in another app: its owner, by the Team service and a fresh token, gets its record here under that same id and name, or the record it has is connected. Every refusal makes nothing, so the same call can be sent again. ' +
        'MUT-1970 (ADR-557, with `one_business_identity`): `businessIdentity` gives the new profile its Business details and address, checked by Business details’ rules before anything is made (422, nothing created); a tenant that already has a profile, or a picked business, keeps its details (`businessIdentityApplied: false`).',
      security: [{ serviceToken: [] }, { serviceToken: [], identityToken: [] }],
      request: { params: ProviderParam, body: { required: true, content: { 'application/json': { schema: ProvisionPartnerProfileRequestSchema } } } },
      responses: {
        200: { description: 'The tenant already had a profile, or the picked business was connected', content: { 'application/json': { schema: ProvisionPartnerProfileResponseSchema } } },
        201: { description: 'A profile was created', content: { 'application/json': { schema: ProvisionPartnerProfileResponseSchema } } },
        400: errorResponse('EMAIL_NOT_ACCEPTED: a disposable address can’t start an account'),
        401: errorResponse('SERVICE_UNAUTHORIZED; or UNAUTHENTICATED about the person’s token, details.reason TOKEN_INVALID, TOKEN_STALE (signed in to Barmajiyat over 10 minutes ago) or EMAIL_NOT_VERIFIED (someone new whose address Barmajiyat has not verified); with `organizationId` also STRONG_FACTOR_REQUIRED'),
        404: errorResponse('NOT_FOUND: `profileId` is not a business this person owns (see GET /partner/v1/{provider}/businesses); or the person is new and signup is closed'),
        409: errorResponse('ORGANIZATION_MISMATCH: details.reason DISCONNECTED (the operator reconnects it), TENANT_CONNECTED or PROFILE_CONNECTED (a pick that is connected elsewhere), RETRY (the organization’s record was just made) or ORGANIZATION_UNAVAILABLE (MTB3A can’t make it: it was erased here, or an erased one left documents or files under its id). CONFLICT: details.reason ACCOUNT_EXISTS (their address has an MTB3A account that is not connected yet), ACCOUNT_UNAVAILABLE (disabled or closing), OPERATOR_ONLY (this app’s picks are the operator’s), TEAM_REFUSED (the Team service did not connect MTB3A to the organization)'),
        422: errorResponse('Validation failed; OWNER_REQUIRED (a new business with no person); FEATURE_OFF (businessIdentity while ONE_BUSINESS_IDENTITY is off); Business details’ refusals, details.field'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED; or SERVICE_UNAVAILABLE: the person’s token could not be checked, try again'),
      },
    }),
    async (c) => {
      const { provider } = c.req.valid('param');
      const body = c.req.valid('json');
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const claims = await personOf(c, now);
      // MUT-1970: checked first, so a refused body never makes a profile; an existing profile keeps its details.
      const details = planDetails(body.businessIdentity as BusinessIdentityPatch | undefined, vault, c.get('oneBusinessIdentity'), body.displayName, c.get('invoicingJurisdictions'));
      const kept = details ? { businessIdentityApplied: false } : {};
      const stored = async (integration: IntegrationRecord) =>
        c.json({ profileId: integration.organizationId, created: false, integration: serializeIntegration(integration), ...(await ownerOf(integration, claims)), ...(await countryOf(integration.organizationId)), ...kept }, 200);

      if (body.profileId && body.organizationId) throw new ApiError('VALIDATION_FAILED', 'Send profileId or organizationId, not both', { field: 'organizationId' });

      const found = await store.integrations.findByProviderAndTenant(provider, body.externalTenantId);
      if (found && found.status !== 'CONNECTED') throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant’s profile was disconnected; an operator reconnects it', { reason: 'DISCONNECTED' });
      if (found) {
        if ((body.profileId ?? body.organizationId ?? found.organizationId) !== found.organizationId) throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant is already connected to another business', { reason: 'TENANT_CONNECTED' });
        return stored(found);
      }
      if (!claims) throw ownerRequired();

      // The same answer whether its owner opened MTB3A first or not.
      if (body.organizationId && provider === 'MALAFAT') throw operatorOnly();

      // BAR-131: a record with the organization's id is there already (its owner opened MTB3A first): it is connected like a pick.
      const pick = body.profileId ?? (body.organizationId && (await store.organizations.getById(body.organizationId)) ? body.organizationId : undefined);
      if (pick) {
        // A connection to Malafat changes what the business pays and who runs its members: the operator makes it.
        if (provider === 'MALAFAT') throw operatorOnly();
        const user = await linkedUser(claims);
        if (!user) throw noSuchBusiness();
        let result;
        try {
          result = await store.partnerProfiles.connectOwned({ ownerUserId: usable(user, now).id, organizationId: pick, provider, externalTenantId: body.externalTenantId, displayName: body.displayName, requestId, at: now });
        } catch (err) {
          if (!(err instanceof UniqueViolation)) throw err;
          return stored(await concurrent(provider, body.externalTenantId, pick));
        }
        if (result.kind === 'not_found') throw noSuchBusiness();
        if (result.kind === 'taken') {
          // The same pick, sent twice at once: the other call connected it.
          if (result.integration.status === 'CONNECTED' && result.integration.externalTenantId === body.externalTenantId) return stored(result.integration);
          throw new ApiError('ORGANIZATION_MISMATCH', 'This business is connected to another tenant of this app, or was', { reason: result.integration.status === 'CONNECTED' ? 'PROFILE_CONNECTED' : 'DISCONNECTED' });
        }
        return stored(result.integration);
      }

      if (body.organizationId && (await store.partnerProfiles.hasLeftovers(body.organizationId))) throw unavailable();
      const startOwner = await accountOf(claims, { locale: body.locale ?? 'ar', defaultCurrency: body.defaultCurrency, timezone: body.timezone, provider, requestId, now });
      const org = body.organizationId ? await ownedOrganization(c, body.organizationId, claims) : null;
      const owner = await startOwner();
      let made;
      try {
        made = org ? await addTeamBusiness(store, org, {
          ownerUserId: owner.id, name: nameOf(org) ?? body.displayName, defaultCurrency: body.defaultCurrency, timezone: body.timezone, freeBusinessCap: await freeBusinessCapAt(store, now), connection: { provider, externalTenantId: body.externalTenantId }, requestId, at: now,
        }) : await store.partnerProfiles.provision({
          ownerUserId: owner.id,
          provider,
          externalTenantId: body.externalTenantId,
          name: body.displayName,
          slug: `${slugify(body.displayName)}-${randomBytes(3).toString('hex')}`,
          defaultCurrency: body.defaultCurrency,
          timezone: body.timezone,
          freeBusinessCap: await freeBusinessCapAt(store, now),
          requestId,
          at: now,
        });
      } catch (err) {
        if (!(err instanceof UniqueViolation)) throw err;
        return stored(await concurrent(provider, body.externalTenantId, body.organizationId));
      }
      if (made.kind !== 'created') {
        if (made.kind === 'owner_unavailable') throw accountUnavailable();
        // Made by another call between the two reads (the owner opened MTB3A): the app asks again and it is connected.
        if (made.kind === 'exists') throw new ApiError('ORGANIZATION_MISMATCH', 'This organization’s record was just made; retry', { reason: 'RETRY' });
        throw unavailable();
      }
      const { organization } = made;
      const integration = made.integration!;
      if (details && vault) {
        await applyDetails(store, vault, organization.id, details, owner.id, now);
        const fields = [...(details.plan ? [...details.plan.changed, ...(details.plan.tradeNameChanged ? ['tradeName'] : [])] : []), ...(details.address ? ['address'] : [])];
        if (details.billing) await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: owner.id, action: 'billing_details.confirmed', entityType: 'billing_details', entityId: organization.id, metadata: { country: details.billing.country, via: provider }, requestId });
        await store.audit.append({ organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: 'tax_identity.updated', entityType: 'tax_identity', entityId: organization.id, metadata: { fields, as: 'owner', via: provider }, requestId });
      }
      // What the app sent is there already, so it stays.
      if (body.organizationId !== undefined) await carryDetails?.({ organizationId: organization.id, ownerUserId: owner.id, requestId });
      return c.json({ profileId: organization.id, created: true, integration: serializeIntegration(integration), ...(await ownerOf(integration, claims)), ...(await countryOf(organization.id)), ...(details ? { businessIdentityApplied: true } : {}) }, 201);
    },
  );

  /** The connection another call for this tenant made while this one ran; 409 when it is not the one asked for. */
  async function concurrent(provider: IntegrationProvider, externalTenantId: string, profileId?: string): Promise<IntegrationRecord> {
    const other = await store.integrations.findByProviderAndTenant(provider, externalTenantId);
    if (other?.status === 'CONNECTED' && (profileId === undefined || other.organizationId === profileId)) return other;
    throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant was just connected by another call; retry', { reason: 'TENANT_CONNECTED' });
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: PARTNER_BUSINESSES_PATH,
      tags: ['Partner apps'],
      summary: 'The businesses the person already has, to pick one from (MUT-2554)',
      description:
        'The businesses the person is the owner of, oldest first: the Business profiles they created and, since 1.648.0-mut2723, a firm run through Malafat (or made by an operator or an app) that names them as its owner while they are a partner in it, for the app’s "a business you already have" step; connect one with `profileId` on POST /partner/v1/{provider}/profiles. The person is proved by their Barmajiyat ID token (`Authorization: Bearer`). A business they only share, a firm with another owner and their Personal profile are left out. Makes nothing. Since 1.638.0-mut2554 (ADR-799).',
      security: [{ serviceToken: [], identityToken: [] }],
      request: { params: ProviderParam },
      responses: {
        200: { description: 'The person’s businesses', content: { 'application/json': { schema: PartnerPersonBusinessesSchema } } },
        401: errorResponse('SERVICE_UNAUTHORIZED; or UNAUTHENTICATED, details.reason TOKEN_INVALID (or none sent) or TOKEN_STALE (signed in to Barmajiyat over 10 minutes ago)'),
        409: errorResponse('CONFLICT, details.reason ACCOUNT_UNAVAILABLE: their MTB3A account is disabled or closing'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED; or SERVICE_UNAVAILABLE: the person’s token could not be checked, try again'),
      },
    }),
    async (c) => {
      const { provider } = c.req.valid('param');
      const now = c.get('now')();
      const claims = await personOf(c, now);
      if (!claims) throw new ApiError('UNAUTHENTICATED', 'Send the person’s Barmajiyat token', { reason: 'TOKEN_INVALID' });
      const user = await linkedUser(claims);
      if (!user) {
        const held = claims.emailVerified && claims.email !== null && (await store.users.findByEmail(normalizeEmail(claims.email))) !== null;
        return c.json({ account: held ? ('CONNECT_FIRST' as const) : ('NONE' as const), items: [] }, 200);
      }
      const businesses = await store.partnerProfiles.listConnectable(usable(user, now).id);
      const connections = new Map((await store.integrations.listByOrganizationsAndProvider(businesses.map((o) => o.id), provider)).map((i) => [i.organizationId, i]));
      const items = businesses.map((o) => {
        const connection = connections.get(o.id);
        return { profileId: o.id, name: o.name, connection: connection?.status ?? ('NONE' as const), externalTenantId: connection?.status === 'CONNECTED' ? connection.externalTenantId : null };
      });
      return c.json({ account: 'CONNECTED' as const, items }, 200);
    },
  );
  return app;
}
