import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { keyAuth, requireScope, type AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import { idempotent } from '../../idempotency.js';
import type { IntegrationProvider, LedgerStore, Organization } from '../../repositories/ports.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../../schemas.js';
import { partnerMayHold } from '../partner-apps.js';
import { endItem, grantItem, type GrantActor, type Granter } from './grant.js';
import { connectedProfile, itemsFor } from './read.js';
import { ProfileEntitlementsSchema, serializeEntitlements } from './schemas.js';
import type { EntitlementService } from './service.js';

/**
 * MUT-1782 (ADR-519 d6): an app switches on what it sells, for a profile it is connected to. Two doors, one rule:
 *
 *   PUT|DELETE /v1/entitlements/{key}                                             the profile's API key (`entitlements:grant`)
 *   PUT|DELETE /partner/v1/{provider}/profiles/{profileId}/entitlements/{key}     the app's service token, the only way to a
 *                                                                                 profile a person owns (it holds no key)
 *   POST|DELETE /admin/v1/organizations/{organizationId}/entitlements/{key}       the operator, any item that is sold (GET lists)
 *
 * Each answers the profile's whole entitlements, as GET /v1/entitlements reads them.
 */
export const ENTITLEMENT_GRANT_ENDPOINTS: ReadonlySet<string> = new Set([
  'PUT /v1/entitlements/:key',
  'DELETE /v1/entitlements/:key',
  'GET /admin/v1/organizations/:organizationId/entitlements',
  'POST /admin/v1/organizations/:organizationId/entitlements/:key',
  'DELETE /admin/v1/organizations/:organizationId/entitlements/:key',
  'PUT /partner/v1/:provider/profiles/:profileId/entitlements/:key',
  'DELETE /partner/v1/:provider/profiles/:profileId/entitlements/:key',
]);

const KeyParam = z.object({ key: z.string().min(1).max(96).openapi({ param: { name: 'key', in: 'path' }, example: 'hr.work_hours' }) });
const ServiceParams = KeyParam.extend({ provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }), profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' } }) });
const AdminParams = KeyParam.extend({ organizationId: z.string().uuid().openapi({ param: { name: 'organizationId', in: 'path' } }) });
const Limits = z.record(z.string().max(32), z.number().int().min(0).max(1_000_000).nullable()).refine((l) => Object.keys(l).length <= 10, 'too many limits');
const GrantBody = z
  .object({
    limits: Limits.optional().openapi({ description: 'By the item’s limit names (`employees`); null, or left out, is no limit.' }),
    endsAt: z.string().datetime().optional().openapi({ description: 'When it ends by itself; left out, until it is ended.' }),
    sourceRef: z.string().trim().min(1).max(255).openapi({ description: 'The app’s own order or add-on id.' }),
  })
  .strict()
  .openapi('GrantEntitlementRequest');
const OperatorBody = GrantBody.partial({ sourceRef: true }).openapi('OperatorGrantEntitlementRequest');

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ok = { 200: { description: 'The profile’s entitlements now', content: { 'application/json': { schema: ProfileEntitlementsSchema } } } };
const refusals = {
  401: errorResponse('No valid credential'),
  403: errorResponse('INSUFFICIENT_SCOPE; NOT_A_SELLER: the app does not sell this item'),
  404: errorResponse('UNKNOWN_CATALOG_ITEM; the profile is not connected to this app; or ENTITLEMENTS_API is off'),
  422: errorResponse('Validation failed: details.reason UNKNOWN_LIMIT, endsAt in the past; the Idempotency-Key was used with another body'),
};
const GRANT_DESCRIPTION = 'One standing row per app and item: sent again, it takes the new limits, end and reference; sent the same, nothing changes. Another seller’s row, or the operator’s, is never touched, and keeps the item on by itself.';
const END_DESCRIPTION = 'Ends this app’s own row. The item stays on while another source turns it on. Idempotent.';

export interface EntitlementGrantOptions {
  /** The request-scoped store, for the key's idempotency claims. */
  store: LedgerStore;
  /** Beneath the guard: the rows are written once the route has decided who may. */
  baseStore: LedgerStore;
  service: EntitlementService;
  /** MUT-1783: sends the change to the connected apps at once, best effort. Null while PARTNER_WEBHOOKS is off. */
  announce?: ((organizationId: string) => void) | null;
}

export function entitlementGrantRoutes(options: EntitlementGrantOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, service } = options;
  const app = new OpenAPIHono<AppEnv>();
  const actorOf = (c: Context<AppEnv>, actorType: GrantActor['actorType'], actorId: string | null): GrantActor => ({ actorType, actorId, requestId: c.get('requestId') ?? null });
  const answer = async (c: Context<AppEnv>, organization: Organization, by: Granter) => {
    const read = await service.of(organization, c.get('now')());
    if (read.changed) options.announce?.(organization.id);
    return serializeEntitlements(by === 'OPERATOR' ? read : { ...read, items: itemsFor(by.app, read.items) });
  };

  async function grant(c: Context<AppEnv>, organization: Organization, key: string, by: Granter, body: z.infer<typeof OperatorBody>, grantedBy: string, actor: GrantActor) {
    await grantItem(baseStore, { organizationId: organization.id, key, by, limits: body.limits, endsAt: body.endsAt ? new Date(body.endsAt) : null, sourceRef: body.sourceRef, grantedBy, actor, at: c.get('now')() });
    return answer(c, organization, by);
  }
  async function end(c: Context<AppEnv>, organization: Organization, key: string, by: Granter, actor: GrantActor) {
    await endItem(baseStore, { organizationId: organization.id, key, by, actor, at: c.get('now')() });
    return answer(c, organization, by);
  }

  // ---- the profile's API key ---------------------------------------------------------------------------------------
  const keyDoor = async (c: Context<AppEnv>) => {
    const { organization, apiKey } = keyAuth(c);
    if (!(await connectedProfile(baseStore, apiKey.provider, organization.id))) throw new ApiError('CONFLICT', 'Connect this app to the profile first', { reason: 'NOT_CONNECTED' });
    return { organization, by: { app: apiKey.provider }, grantedBy: `key:${apiKey.id}`, actor: actorOf(c, 'API_KEY', apiKey.id) };
  };
  const keyResponses = { ...ok, ...refusals, 409: errorResponse('CONFLICT reason NOT_CONNECTED') };

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/entitlements/{key}',
      tags: ['Entitlements'],
      summary: 'Switch on an item this app sells (MUT-1782)',
      description: GRANT_DESCRIPTION,
      security: [{ apiKey: [] }],
      middleware: [requireScope('entitlements:grant'), idempotent(store, 'entitlements.grant')] as const,
      request: { params: KeyParam, headers: z.object({ 'idempotency-key': z.string().min(8).max(128).openapi({ description: 'Client-generated key, unique per operation attempt (plan §14.2).' }) }), body: { required: true, content: { 'application/json': { schema: GrantBody } } } },
      responses: keyResponses,
    }),
    async (c) => {
      const door = await keyDoor(c);
      return c.json(await grant(c, door.organization, c.req.valid('param').key, door.by, c.req.valid('json'), door.grantedBy, door.actor), 200);
    },
  );
  app.openapi(
    createRoute({ method: 'delete', path: '/v1/entitlements/{key}', tags: ['Entitlements'], summary: 'End an item this app switched on (MUT-1782)', description: END_DESCRIPTION, security: [{ apiKey: [] }], middleware: [requireScope('entitlements:grant')] as const, request: { params: KeyParam }, responses: keyResponses }),
    async (c) => {
      const door = await keyDoor(c);
      return c.json(await end(c, door.organization, c.req.valid('param').key, door.by, door.actor), 200);
    },
  );

  // ---- the app's service token (the token itself is checked for every /partner/v1/{provider} path, app.ts) -------------
  const serviceDoor = async (c: Context<AppEnv>, provider: IntegrationProvider, profileId: string) => {
    const organization = (await connectedProfile(baseStore, provider, profileId)) ? await baseStore.organizations.getById(profileId) : null;
    if (!organization) throw new ApiError('NOT_FOUND', 'Not found');
    if (!partnerMayHold(provider, 'service', 'entitlements:grant')) throw new ApiError('INSUFFICIENT_SCOPE', 'This operation requires the "entitlements:grant" scope', { required: 'entitlements:grant' });
    return { organization, by: { app: provider }, grantedBy: `service:${provider}`, actor: actorOf(c, 'SYSTEM', null) };
  };
  const serviceResponses = { ...ok, ...refusals, 503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED') };

  app.openapi(
    createRoute({ method: 'put', path: '/partner/v1/{provider}/profiles/{profileId}/entitlements/{key}', tags: ['Partner apps'], summary: 'Switch on an item this app sells, by service token (MUT-1782)', description: `${GRANT_DESCRIPTION} Needs no Idempotency-Key: the row is the app’s one for the item.`, security: [{ serviceToken: [] }], request: { params: ServiceParams, body: { required: true, content: { 'application/json': { schema: GrantBody } } } }, responses: serviceResponses }),
    async (c) => {
      const { provider, profileId, key } = c.req.valid('param');
      const door = await serviceDoor(c, provider, profileId);
      return c.json(await grant(c, door.organization, key, door.by, c.req.valid('json'), door.grantedBy, door.actor), 200);
    },
  );
  app.openapi(
    createRoute({ method: 'delete', path: '/partner/v1/{provider}/profiles/{profileId}/entitlements/{key}', tags: ['Partner apps'], summary: 'End an item this app switched on, by service token (MUT-1782)', description: END_DESCRIPTION, security: [{ serviceToken: [] }], request: { params: ServiceParams }, responses: serviceResponses }),
    async (c) => {
      const { provider, profileId, key } = c.req.valid('param');
      const door = await serviceDoor(c, provider, profileId);
      return c.json(await end(c, door.organization, key, door.by, door.actor), 200);
    },
  );

  // ---- the operator ------------------------------------------------------------------------------------------------
  const adminDoor = async (organizationId: string) => {
    const organization = await baseStore.organizations.getById(organizationId);
    if (!organization) throw new ApiError('NOT_FOUND', 'Organization not found');
    return organization;
  };
  const adminResponses = { ...ok, 401: errorResponse('Missing or wrong admin token'), 403: errorResponse('NOT_A_SELLER: the item comes with the plan'), 404: errorResponse('Unknown organization; UNKNOWN_CATALOG_ITEM'), 422: refusals[422] };

  app.openapi(
    createRoute({ method: 'get', path: '/admin/v1/organizations/{organizationId}/entitlements', tags: ['Admin'], summary: 'What a profile has, as the operator (MUT-1782)', security: [{ adminToken: [] }], request: { params: AdminParams.omit({ key: true }) }, responses: { ...ok, 401: adminResponses[401], 404: errorResponse('Unknown organization'), 422: refusals[422] } }),
    async (c) => c.json(await answer(c, await adminDoor(c.req.valid('param').organizationId), 'OPERATOR'), 200),
  );
  app.openapi(
    createRoute({ method: 'post', path: '/admin/v1/organizations/{organizationId}/entitlements/{key}', tags: ['Admin'], summary: 'Switch on a sold item for a profile, as the operator (MUT-1782)', description: GRANT_DESCRIPTION, security: [{ adminToken: [] }], request: { params: AdminParams, body: { required: true, content: { 'application/json': { schema: OperatorBody } } } }, responses: adminResponses }),
    async (c) => {
      const { organizationId, key } = c.req.valid('param');
      return c.json(await grant(c, await adminDoor(organizationId), key, 'OPERATOR', c.req.valid('json'), 'operator', actorOf(c, 'ADMIN', null)), 200);
    },
  );
  app.openapi(
    createRoute({ method: 'delete', path: '/admin/v1/organizations/{organizationId}/entitlements/{key}', tags: ['Admin'], summary: 'End the operator’s own row for an item (MUT-1782)', description: 'An app’s row for the same item stays.', security: [{ adminToken: [] }], request: { params: AdminParams }, responses: adminResponses }),
    async (c) => {
      const { organizationId, key } = c.req.valid('param');
      return c.json(await end(c, await adminDoor(organizationId), key, 'OPERATOR', actorOf(c, 'ADMIN', null)), 200);
    },
  );
  return app;
}
