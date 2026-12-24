import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { partnerAppOpen, partnerScopeSet, readsEntitlementsOnly } from '../platform/partner-apps.js';
import { UniqueViolation } from '../repositories/memory.js';
import type { IntegrationProvider, LedgerStore } from '../repositories/ports.js';
import { ProvisionPartnerProfileRequestSchema, ProvisionPartnerProfileResponseSchema } from '../business-identity/schemas.js';
import type { BusinessIdentityPatch } from '../business-identity/write.js';
import { addressColumnsFor } from '../organization-address.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../schemas.js';
import type { FieldChanges } from '../tax-identity/business-type.js';
import { EMPTY_TAX_IDENTITY, planTaxIdentityWrite, type PlannedTaxIdentityWrite } from '../tax-identity/plan-write.js';
import { serializeIntegration } from '../serializers.js';
import { slugify } from './admin.js';

/**
 * MUT-1881 (ADR-543 d1): the route a partner app's backend calls at its first sign-up. Every business in any app has
 * one MTB3A profile: this finds it by the app's tenant id, or makes it. Pointing a tenant at an EXISTING profile (the
 * owner has one already, or Sader's own) is the operator's connect (PUT /v1/operator/organizations/{id}/integrations/
 * {provider}), done before the tenant first asks: nobody is matched by email, and no profile is ever handed to a caller
 * that merely asks for it. A profile made here has no member until an owner invite (MUT-1099) names one.
 *
 *   POST /partner/v1/{provider}/profiles    X-Service-Token: the app's service token (MTHOOL_SERVICE_TOKEN)
 *
 * Outside /v1: no person signs in here, the token is the app's. 503 while the app has no token on this server.
 */
export const PARTNER_PROVISIONING_PATH = '/partner/v1/{provider}/profiles';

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
    if (!provider.success || !tenantId || !partnerScopeSet(provider.data).required.includes('people:read')) throw new ApiError('NOT_FOUND', 'Not found');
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
function planDetails(details: BusinessIdentityPatch | undefined, vault: SealedIdVault | null, on: boolean): { plan: PlannedTaxIdentityWrite | null; address: BusinessIdentityPatch['address'] } | null {
  if (!details) return null;
  if (!on || !vault) throw new ApiError('VALIDATION_FAILED', 'Business details are not taken here yet', { reason: 'FEATURE_OFF', field: 'businessIdentity' });
  const { address, ...identity } = details;
  const plan = Object.keys(identity).length > 0 ? planTaxIdentityWrite(EMPTY_TAX_IDENTITY, identity, { digest: (id) => vault.digest(id), issuerExists: false }) : null;
  return { plan, address };
}

/** Writes the planned details onto the profile just made: Business details (marked as the owner's), then its address. */
async function applyDetails(store: LedgerStore, vault: SealedIdVault, organizationId: string, planned: NonNullable<ReturnType<typeof planDetails>>, now: Date): Promise<void> {
  const { plan, address } = planned;
  if (plan) {
    const fieldChanges: FieldChanges = {};
    for (const field of plan.changed) fieldChanges[field] = { at: now.toISOString(), by: 'OWNER' };
    await store.taxIdentities.put(organizationId, { ...plan.values, ...(plan.idNumber ? { sealed: vault.columns(plan.idNumber) } : {}), fieldChanges, answered: null }, null, now, {});
  }
  if (address) await store.issuing.reconcileIdentity(organizationId, { identity: null, address: addressColumnsFor({ ...address, postalCode: address.postalCode ?? null }), copy: {} }, now);
}

export function partnerProvisioningRoutes(store: LedgerStore, options: { vault?: SealedIdVault | null } = {}): OpenAPIHono<AppEnv> {
  const vault = options.vault ?? null;
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: PARTNER_PROVISIONING_PATH,
      tags: ['Partner apps'],
      summary: 'Find or create the business profile for a partner app’s tenant (MUT-1881, ADR-543)',
      description:
        'Idempotent by (provider, externalTenantId): a tenant that already has a profile gets it (200, `created: false`); a new one gets a new Business profile and its connection (201). A profile that already exists elsewhere is pointed at a tenant by the operator beforehand, never by this call. Audited as the system. MUT-1970 (ADR-557, with `one_business_identity`): `businessIdentity` gives the new profile its Business details and address, checked by Business details’ rules before anything is made (422, nothing created); a tenant that already has a profile keeps its details (`businessIdentityApplied: false`).',
      security: [{ serviceToken: [] }],
      request: { params: ProviderParam, body: { required: true, content: { 'application/json': { schema: ProvisionPartnerProfileRequestSchema } } } },
      responses: {
        200: { description: 'The tenant already had a profile', content: { 'application/json': { schema: ProvisionPartnerProfileResponseSchema } } },
        201: { description: 'A profile was created', content: { 'application/json': { schema: ProvisionPartnerProfileResponseSchema } } },
        401: errorResponse('SERVICE_UNAUTHORIZED'),
        409: errorResponse('ORGANIZATION_MISMATCH: the tenant is connected to a profile that was disconnected, or a concurrent call made it'),
        422: errorResponse('Validation failed; FEATURE_OFF (businessIdentity while ONE_BUSINESS_IDENTITY is off); Business details’ refusals, details.field'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { provider } = c.req.valid('param');
      const body = c.req.valid('json');
      // MUT-1970: checked first, so a refused body never makes a profile; an existing profile keeps its details.
      const details = planDetails(body.businessIdentity as BusinessIdentityPatch | undefined, vault, c.get('oneBusinessIdentity'));
      const applied = details ? { businessIdentityApplied: false } : {};
      const found = await store.integrations.findByProviderAndTenant(provider, body.externalTenantId);
      if (found?.status === 'CONNECTED') return c.json({ profileId: found.organizationId, created: false, integration: serializeIntegration(found), ...applied }, 200);
      if (found) throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant’s profile was disconnected; an operator reconnects it', { reason: 'DISCONNECTED' });
      const now = c.get('now')();
      try {
        const organization = await store.organizations.create({ name: body.displayName, slug: `${slugify(body.displayName)}-${randomBytes(3).toString('hex')}`, defaultCurrency: body.defaultCurrency, timezone: body.timezone });
        const integration = await store.integrations.connect({ organizationId: organization.id, provider, externalTenantId: body.externalTenantId, displayName: body.displayName, connectedByApiKeyId: null, at: now });
        await store.audit.append({ organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: 'organization.provisioned_for_partner', entityType: 'integration', entityId: integration.id, metadata: { provider }, requestId: c.get('requestId') });
        if (details && vault) {
          await applyDetails(store, vault, organization.id, details, now);
          const fields = [...(details.plan ? [...details.plan.changed, ...(details.plan.tradeNameChanged ? ['tradeName'] : [])] : []), ...(details.address ? ['address'] : [])];
          await store.audit.append({ organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: 'tax_identity.updated', entityType: 'tax_identity', entityId: organization.id, metadata: { fields, as: 'owner', via: provider }, requestId: c.get('requestId') });
        }
        return c.json({ profileId: organization.id, created: true, integration: serializeIntegration(integration), ...(details ? { businessIdentityApplied: true } : {}) }, 201);
      } catch (err) {
        if (err instanceof UniqueViolation) throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant was just connected by another call; retry');
        throw err;
      }
    },
  );
  return app;
}
