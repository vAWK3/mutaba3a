import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { keyAuth, requireCapability, requireScope, type AppEnv } from '../auth/middleware.js';
import { canConnectToMalafat, isMalafatFirm } from '../personal-profile.js';
import { moneyInMtb3a } from '../malafat/two-way.js';
import { missingScopes } from '../auth/scopes.js';
import { PARTNER_APPS, partnerAppOpen, partnerScopeSet } from '../platform/partner-apps.js';
import { ApiError } from '../errors.js';
import { publicStepUpJwk, STEP_UP_KEY_OVERLAP_MS } from '../auth/malafat-step-up.js';
import { idempotent } from '../idempotency.js';
import { UniqueViolation } from '../repositories/memory.js';
import type { ApiKeyRecord, IntegrationProvider, LedgerStore } from '../repositories/ports.js';
import {
  SyncMembersRequestSchema,
  SyncMembersResponseSchema,
  StepUpKeyRequestSchema,
  StepUpKeyResponseSchema,
  ApiKeySummarySchema,
  BindIntegrationRequestSchema,
  BindIntegrationResponseSchema,
  DisconnectIntegrationResponseSchema,
  ErrorEnvelopeSchema,
  IntegrationProviderSchema,
  IntegrationStatusResponseSchema,
  FirmNameRequestSchema,
  FirmNameResponseSchema,
  MatterLinkRequestSchema,
  MatterLinkResponseSchema,
} from '../schemas.js';
import { isReviewers } from '../reviewers.js';
import { takesMoneyRights } from './money-rights.js';
import { serializeApiKey, serializeIntegration, serializeOrganization } from '../serializers.js';

/** MUT-1881, MUT-1750: which partner app's binding a key-held call reads or ends: the key's own. Naming another is refused. */
const ProviderQuerySchema = z.object({ provider: IntegrationProviderSchema.optional().openapi({ description: 'The partner app; left out, the key’s own (a Malafat key: MALAFAT, as before). Another app than the key’s is 403 PRINCIPAL_NOT_ACCEPTED, details.reason KEY_OF_ANOTHER_APP (since 1.527.0-mut1750).' }) });

/** The app a call acts for: the key's. A key never reads, binds or ends another app's connection (ADR-518 d3). */
function appOfKey(apiKey: ApiKeyRecord, named: IntegrationProvider | undefined): IntegrationProvider {
  if (named !== undefined && named !== apiKey.provider) throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'This key belongs to another partner app', { reason: 'KEY_OF_ANOTHER_APP' });
  return apiKey.provider;
}

const errorResponses = {
  401: { description: 'Missing, malformed, unknown, revoked, expired or wrong-environment key', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
  403: { description: 'Key lacks the required scope; CAPABILITY_NOT_ALLOWED (the operation is not part of the key’s app); PRINCIPAL_NOT_ACCEPTED reason KEY_OF_ANOTHER_APP', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
  429: { description: 'Rate limited', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;

/**
 * /v1/integration — the credential and binding surface Malafat uses
 * (plan §10.1 validate credential, §10.4 disconnect, §11 "Integration:
 * validate credential, inspect scopes").
 */
export function integrationRoutes(store: LedgerStore, version: string): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/integration',
      tags: ['Integration'],
      summary: 'Validate the API key and describe its organization, scopes and binding',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:read')] as const,
      request: { query: ProviderQuerySchema },
      responses: {
        200: { description: 'Credential is valid', content: { 'application/json': { schema: IntegrationStatusResponseSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const provider = appOfKey(apiKey, c.req.valid('query').provider);
      const scopes = partnerScopeSet(provider);
      const integration = await store.integrations.findByOrganizationAndProvider(organization.id, provider);
      return c.json(
        {
          organization: serializeOrganization(organization),
          apiKey: serializeApiKey(apiKey),
          requiredScopes: [...scopes.required],
          missingScopes: missingScopes(apiKey.scopes, scopes.required),
          optionalScopes: [...scopes.optional],
          missingOptionalScopes: missingScopes(apiKey.scopes, scopes.optional),
          integration: integration ? serializeIntegration(integration) : null,
          moneyInMtb3a: provider === 'MALAFAT' && moneyInMtb3a(organization),
          server: { version, apiVersion: 'v1' as const, time: c.get('now')().toISOString() },
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/integration/members',
      tags: ['Integration'],
      summary: 'Sync the firm’s members and roles from Malafat (MUT-594)',
      description:
        'The full list, every time: the server adds, re-roles and removes. PARTNER → OWNER (owns the firm: accountants, share links), BOOKKEEPER → BOOKKEEPER (money only, MUT-713), OFFICE_ADMIN, ASSOCIATE and INTERN → SUBMITTER (MUT-712). ' +
        'A person with no MTB3A account waits as a pending seat until their first Sign in with Malafat; nobody is matched by email. A removal ends that person’s membership and Malafat connections for this firm at once. ' +
        'Members made in MTB3A before the first sync are left alone until they sign in with Malafat. After the first sync the firm’s members are read-only in MTB3A.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write'), requireCapability('member_sync'), idempotent(store, 'integration.members')] as const,
      request: {
        headers: z.object({ 'idempotency-key': z.string().min(8).max(128).openapi({ description: 'Client-generated key, unique per operation attempt (plan §14.2).' }) }),
        body: { required: true, content: { 'application/json': { schema: SyncMembersRequestSchema } } },
      },
      responses: {
        200: { description: 'Synced', content: { 'application/json': { schema: SyncMembersResponseSchema } } },
        409: { description: 'CONFLICT with details.reason NOT_CONNECTED: bind the tenant first; RIGHTS_GIVEN_BY_OWNERS: money rights are on and the firm’s owners give them (MUT-2856)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation or idempotency-key failure', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const { members } = c.req.valid('json');
      const now = c.get('now')();
      const integration = await store.integrations.findByOrganizationAndProvider(organization.id, apiKey.provider);
      if (!integration || integration.status !== 'CONNECTED') throw new ApiError('CONFLICT', 'Bind this organization to its Malafat tenant first', { reason: 'NOT_CONNECTED' });
      // MUT-2856: on such a firm an owner gives each person their rights, so the firm's key never sends roles.
      if (c.get('malafatMoneyRights') && (isReviewers(organization.id) || (await takesMoneyRights(store, organization.id)))) {
        throw new ApiError('CONFLICT', 'The firm’s owners give its people their rights; only lower one with PUT /v1/integration/members/{uid}/money-right', { reason: 'RIGHTS_GIVEN_BY_OWNERS' });
      }
      const result = await store.externalIdentities.syncMembers({
        organizationId: organization.id,
        tenantId: integration.externalTenantId,
        // MUT-2375: the time Malafat asked, never later than now.
        members: members.map(({ marketingEmail: said, ...m }) => (said ? { ...m, marketingEmail: { on: said.on, askedAt: new Date(Math.min(new Date(said.askedAt).getTime(), now.getTime())), bySubject: said.bySubject } } : m)),
        at: now,
        roleAudit: { actorType: 'API_KEY', actorId: apiKey.id, requestId: c.get('requestId') },
        audit: [
          {
            organizationId: organization.id,
            actorType: 'API_KEY',
            actorId: apiKey.id,
            action: 'integration.members_synced',
            entityType: 'integration',
            entityId: integration.id,
            metadata: { listed: members.length },
            requestId: c.get('requestId'),
          },
        ],
      });
      return c.json(result, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/integration/bind',
      tags: ['Integration'],
      summary: 'Bind this organization to the calling system’s tenant',
      description:
        'Idempotent. Re-binding the same tenant returns the existing binding; binding a different tenant while one is CONNECTED is rejected with ORGANIZATION_MISMATCH. A DISCONNECTED binding to the same tenant is reconnected, keeping its id so external references survive (plan §10.4).',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write'), idempotent(store, 'integration.bind')] as const,
      request: {
        headers: z.object({
          'idempotency-key': z
            .string()
            .min(8)
            .max(128)
            .openapi({ description: 'Client-generated key, unique per operation attempt (plan §14.2).' }),
        }),
        body: { required: true, content: { 'application/json': { schema: BindIntegrationRequestSchema } } },
      },
      responses: {
        200: { description: 'Already bound to this tenant', content: { 'application/json': { schema: BindIntegrationResponseSchema } } },
        201: { description: 'Bound', content: { 'application/json': { schema: BindIntegrationResponseSchema } } },
        404: { description: 'An app that is not open on this server (PARTNER_APPS)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: {
          description: 'Bound to a different tenant, the tenant is bound to another organization, or this is a profile a person owns (CONFLICT, details.reason PERSONAL_PROFILE or OWNED_PROFILE) or a Personal profile (CONFLICT, details.reason PERSONAL_PROFILE; MUT-963: any Business profile may bind, no firm flag)',
          content: { 'application/json': { schema: ErrorEnvelopeSchema } },
        },
        422: { description: 'Validation or idempotency-key failure', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const body = c.req.valid('json');
      const now = c.get('now')();

      // MUT-1750: the key's app, and only while it is open on this server.
      if (!partnerAppOpen(body.provider, c.get('partnerApps'))) throw new ApiError('NOT_FOUND', 'Not found');
      appOfKey(apiKey, body.provider);

      const existing = await store.integrations.findByOrganizationAndProvider(organization.id, body.provider);
      if (existing && existing.status === 'CONNECTED') {
        if (existing.externalTenantId !== body.externalTenantId) {
          throw new ApiError('ORGANIZATION_MISMATCH', 'This organization is already connected to a different tenant', {
            connectedTenantId: existing.externalTenantId,
          });
        }
        return c.json({ integration: serializeIntegration(existing), created: false }, 200);
      }

      // MUT-721 (ADR-367 d6), MUT-963 (ADR-512): Malafat binds to a Business profile, never to a Personal one. A binding
      // that already existed (a reconnect) is left alone.
      if (!existing && !canConnectToMalafat(organization)) {
        throw new ApiError('CONFLICT', `A Personal profile cannot be connected to ${PARTNER_APPS[body.provider].label}`, { reason: 'PERSONAL_PROFILE' });
      }

      const takenBy = await store.integrations.findByProviderAndTenant(body.provider, body.externalTenantId);
      if (takenBy && takenBy.organizationId !== organization.id && takenBy.status === 'CONNECTED') {
        throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant is already connected to another organization');
      }

      let integration;
      try {
        integration = await store.integrations.connect({
          organizationId: organization.id,
          provider: body.provider,
          externalTenantId: body.externalTenantId,
          displayName: body.displayName,
          connectedByApiKeyId: apiKey.id,
          at: now,
        });
      } catch (err) {
        if (err instanceof UniqueViolation) {
          throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant is already connected to another organization');
        }
        throw err;
      }

      await store.audit.append({
        organizationId: organization.id,
        actorType: 'API_KEY',
        actorId: apiKey.id,
        action: existing ? 'integration.reconnected' : 'integration.connected',
        entityType: 'integration',
        entityId: integration.id,
        metadata: { provider: body.provider, externalTenantId: body.externalTenantId },
        requestId: c.get('requestId'),
      });

      return c.json({ integration: serializeIntegration(integration), created: !existing }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/integration/step-up-key',
      tags: ['Integration'],
      summary: 'Register the key Malafat signs its two-step assertions with (MUT-1738)',
      description:
        'ADR-513 d3. Every delegated call that changes issuing carries `X-Malafat-Step-Up`: a compact JWS (ES256) signed with this key, header `{alg: ES256, kid}`, claims `{iss: <OAuth client id>, aud: "mtb3a-issuing", sub: <the token\'s MTB3A user id>, tid: <Malafat tenant id>, amr: ["otp"|"webauthn"], auth_time, iat, exp, jti}`; `exp - iat` at most 300 s, `auth_time` within 12 hours, each `jti` used once (a retry needs a new assertion). A miss is 403 TWO_FACTOR_SETUP_REQUIRED `details.reason: TWO_STEP_REQUIRED`. ' +
        'Registering a new `kid` keeps the previous key valid for 24 hours (rotation). The same kid with the same key again changes nothing; with another key it is 409. Audited. Since 1.390.0-mut1738.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write'), requireCapability('step_up')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: StepUpKeyRequestSchema } } } },
      responses: {
        200: { description: 'Registered', content: { 'application/json': { schema: StepUpKeyResponseSchema } } },
        404: { description: 'This organization is not connected to Malafat', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: { description: 'CONFLICT reason KID_TAKEN: this kid names another key', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'VALIDATION_FAILED reason STEP_UP_KEY_INVALID: not a public EC P-256 key', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const now = c.get('now')();
      const parsed = publicStepUpJwk(c.req.valid('json').jwk);
      if (!parsed) throw new ApiError('VALIDATION_FAILED', 'Send a public EC P-256 key with a kid', { field: 'jwk', reason: 'STEP_UP_KEY_INVALID' });
      const integration = await store.integrations.findByOrganizationAndProvider(organization.id, apiKey.provider);
      if (!integration || integration.status !== 'CONNECTED') throw new ApiError('NOT_FOUND', 'This organization is not connected to Malafat');
      const retiresAt = new Date(now.getTime() + STEP_UP_KEY_OVERLAP_MS);
      const audit = [{ organizationId: organization.id, actorType: 'API_KEY' as const, actorId: apiKey.id, action: 'integration.step_up_key_registered', entityType: 'integration', entityId: integration.id, metadata: { kid: parsed.kid }, requestId: c.get('requestId') }];
      const before = await store.stepUp.usableKeys(integration.id, now);
      const result = await store.stepUp.putKey({ integrationId: integration.id, kid: parsed.kid, jwk: parsed.jwk, at: now, retiresAt, audit });
      if (result.kind === 'kid_taken') throw new ApiError('CONFLICT', 'This kid already names another key; register the new key under a new kid', { field: 'jwk.kid', reason: 'KID_TAKEN' });
      const replaced = result.kind === 'created' && before.some((k) => k.retiredAt === null);
      return c.json({ kid: parsed.kid, created: result.kind === 'created', previousValidUntil: replaced ? retiresAt.toISOString() : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/integration/firm-name',
      tags: ['Integration'],
      summary: 'Send the firm’s new main name from Malafat (MAL-2041)',
      description:
        'A Malafat firm’s main name is Malafat’s: nobody in MTB3A can change it. Send it when the firm is renamed, and once for a firm whose names differ. Trimmed, 1 to 200 characters. Naturally idempotent (the name as it is answers `changed: false` and writes nothing), so a failed send is simply sent again. ' +
        'Audited; MTB3A passes it on to the Team service. Since 1.711.0-mal2041.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write'), requireCapability('member_sync')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: FirmNameRequestSchema } } } },
      responses: {
        200: { description: 'The firm’s main name, and whether this call changed it', content: { 'application/json': { schema: FirmNameResponseSchema } } },
        409: { description: 'CONFLICT with details.reason NOT_CONNECTED: bind the tenant first; NOT_A_MALAFAT_FIRM: Malafat has never synced this business’s members, so its owners name it', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const { name } = c.req.valid('json');
      const integration = await store.integrations.findByOrganizationAndProvider(organization.id, apiKey.provider);
      if (!integration || integration.status !== 'CONNECTED') throw new ApiError('CONFLICT', 'Bind this organization to its Malafat tenant first', { reason: 'NOT_CONNECTED' });
      const notAFirm = () => new ApiError('CONFLICT', 'This business is not a Malafat firm', { reason: 'NOT_A_MALAFAT_FIRM' });
      if (!isMalafatFirm(organization)) throw notAFirm();
      const renamed = await store.organizations.renameMalafatFirm(organization.id, name, c.get('now')(), [{ organizationId: organization.id, actorType: 'API_KEY', actorId: apiKey.id, action: 'organization.updated', entityType: 'organization', entityId: organization.id, metadata: { fields: ['name'], via: apiKey.provider }, requestId: c.get('requestId') }]);
      if (renamed.kind === 'not_found') throw notAFirm();
      return c.json({ name, changed: renamed.kind === 'renamed' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/integration/matter-link',
      tags: ['Integration'],
      summary: 'Say where one of your matters opens (MUT-2612)',
      description: 'ADR-793. MTB3A shows "Open in Malafat" on a matter only once this is set. Idempotent; audited. Since 1.628.0-mut2612.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: MatterLinkRequestSchema } } } },
      responses: {
        200: { description: 'Kept', content: { 'application/json': { schema: MatterLinkResponseSchema } } },
        404: { description: 'This organization is not connected to Malafat', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const { template } = c.req.valid('json');
      const integration = apiKey.provider === 'MALAFAT' ? await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT') : null;
      if (!integration || integration.status !== 'CONNECTED') throw new ApiError('NOT_FOUND', 'This organization is not connected to Malafat');
      await store.integrations.setMatterLink({ organizationId: organization.id, id: integration.id, template, at: c.get('now')() });
      await store.audit.append({ organizationId: organization.id, actorType: 'API_KEY', actorId: apiKey.id, action: 'integration.matter_link_set', entityType: 'integration', entityId: integration.id, requestId: c.get('requestId') });
      return c.json({ template }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/integration/brand-pack',
      tags: ['Integration'],
      summary: 'Retired: Malafat’s brand-pack push (MUT-1883)',
      description:
        'MUT-1883 (ADR-542): the business profile, branding included, is edited in MTB3A only and read through `GET /partner/v1/{provider}/profiles/{profileId}/business-identity` (its `brand` block; re-read on `business_identity.changed`). Every call with the firm’s key (`integration:read`, which every Malafat key holds) is 410 GONE with `details.reason` BRAND_PACK_RETIRED, and nothing is read or kept, so an outbox can stop retrying. The `firm:write` scope is gone. Kept until MAL-1704 ships; was the push of 1.392.0-mut1740.',
      security: [{ apiKey: [] }],
      // Any Malafat key holds integration:read (a required scope), so every caller of the old push reaches the 410.
      middleware: [requireScope('integration:read'), requireCapability('brand_pack')] as const,
      responses: {
        410: { description: 'GONE, details.reason BRAND_PACK_RETIRED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...errorResponses,
      },
    }),
    (c) => {
      keyAuth(c);
      throw new ApiError('GONE', 'The brand pack is no longer pushed: the business profile is edited in MTB3A and read through the business-identity door', { reason: 'BRAND_PACK_RETIRED' });
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/integration/disconnect',
      tags: ['Integration'],
      summary: 'Disconnect the binding and revoke the calling key',
      description:
        'Financial history and external references are preserved (plan §10.4). The calling API key is revoked; the response is the last one it can make.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write')] as const,
      request: { query: ProviderQuerySchema },
      responses: {
        200: { description: 'Disconnected', content: { 'application/json': { schema: DisconnectIntegrationResponseSchema } } },
        404: { description: 'No binding exists', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const now = c.get('now')();
      const existing = await store.integrations.findByOrganizationAndProvider(organization.id, appOfKey(apiKey, c.req.valid('query').provider));
      if (!existing) throw new ApiError('NOT_FOUND', 'This organization has no integration to disconnect');

      const integration = existing.status === 'CONNECTED' ? await store.integrations.disconnect(existing.id, now) : existing;
      await store.apiKeys.revoke(apiKey.id, 'DISCONNECTED_BY_CLIENT', now);
      await store.audit.append({
        organizationId: organization.id,
        actorType: 'API_KEY',
        actorId: apiKey.id,
        action: 'integration.disconnected',
        entityType: 'integration',
        entityId: existing.id,
        metadata: { apiKeyRevoked: true },
        requestId: c.get('requestId'),
      });

      return c.json({ integration: serializeIntegration(integration ?? existing), apiKeyRevoked: true as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/api-keys/self/revoke',
      tags: ['Integration'],
      summary: 'Revoke the calling key (rotation: validate the new key first, then call this with the old one)',
      description: 'Idempotent. The binding is untouched; only this key stops working. Audited.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('integration:write')] as const,
      responses: {
        200: { description: 'Revoked', content: { 'application/json': { schema: ApiKeySummarySchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const now = c.get('now')();
      const record = await store.apiKeys.revoke(apiKey.id, 'ROTATED_BY_CLIENT', now);
      await store.audit.append({
        organizationId: organization.id,
        actorType: 'API_KEY',
        actorId: apiKey.id,
        action: 'api_key.revoked',
        entityType: 'api_key',
        entityId: apiKey.id,
        metadata: { reason: 'ROTATED_BY_CLIENT' },
        requestId: c.get('requestId'),
      });
      return c.json(serializeApiKey(record ?? apiKey), 200);
    },
  );

  return app;
}
