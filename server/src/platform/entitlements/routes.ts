import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { requireScope, type AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../../schemas.js';
import { DEVICE_ONLY, PERSON_OR_MALAFAT_KEY_READ } from '../../routes/security.js';
import { partnerMayHold } from '../partner-apps.js';
import { answersOf, connectedProfile, itemsFor } from './read.js';
import { EntitlementItemSchema, entitlementsEtag, ProfileEntitlementsSchema, serializeEntitlements } from './schemas.js';
import type { EntitlementService } from './service.js';

/**
 * MUT-1881 follow-up (ADR-514 d4, ADR-541 §6): `GET /partner/v1/{provider}/entitlements?profileId=`, on the same
 * service-token door as the provisioning and people routes (the token names the app, so the app is in the path, as
 * there). Only a profile the app is CONNECTED to: anything else is 404. An unknown key grants nothing. Read-only.
 */
export const PARTNER_ENTITLEMENTS_PATH = '/partner/v1/{provider}/entitlements';

const Params = z.object({ provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }) });
const Query = z.object({
  profileId: z.string().uuid().openapi({ description: 'The MTB3A profile (the business id the app maps its tenant to).' }),
  key: z.string().min(1).max(64).optional().openapi({ description: 'Ask for one key. An unknown key answers `granted: false`.' }),
});
const Response = z
  .object({
    profileId: z.string().uuid(),
    entitlements: z.array(z.object({ key: z.string(), granted: z.boolean() })),
    version: z.number().int().optional().openapi({ description: 'MUT-1751: as GET /v1/entitlements answers it, with `nextChangeAt` and `items`. Absent while ENTITLEMENTS_API is off. Since 1.537.0-mut1751.' }),
    nextChangeAt: z.string().datetime().nullable().optional(),
    items: z.array(EntitlementItemSchema).optional(),
  })
  .openapi('PartnerEntitlements');
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

/** MUT-1751: every route the switch closes. */
export const ENTITLEMENT_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/entitlements']);

/**
 * MUT-1751 (ADR-519): `GET /v1/entitlements`: what the profile has, for a member's own session and for any credential of a
 * connected app that holds `entitlements:read`. The same answer whoever asks.
 */
export function entitlementRoutes(options: { store: LedgerStore; service: EntitlementService }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/entitlements',
      tags: ['Entitlements'],
      summary: 'What a profile has: the suite’s catalog, on or off, with its limits (MUT-1751)',
      description:
        'A session names the profile with X-Mutaba3a-Profile; an API key, a delegated token and a paired device answer for their own, and need `entitlements:read` (a delegated token must have asked for it). An API key’s app must be connected to the profile. The answer is the same for all of them. Keep it, and ask again with `If-None-Match`: 304 while nothing changed. A partner app’s backend reads it at GET /partner/v1/{provider}/entitlements.',
      security: [...PERSON_OR_MALAFAT_KEY_READ, ...DEVICE_ONLY],
      middleware: [requireScope('entitlements:read')] as const,
      responses: {
        200: { description: 'The whole catalog', content: { 'application/json': { schema: ProfileEntitlementsSchema } } },
        304: { description: 'Unchanged since the `ETag` sent in `If-None-Match`' },
        401: errorResponse('No valid credential'),
        403: errorResponse('INSUFFICIENT_SCOPE; READ_ONLY_PROFILE for an accountant'),
        404: errorResponse('Not a profile of the caller’s, or ENTITLEMENTS_API is off'),
        409: errorResponse('CONFLICT reason NOT_CONNECTED: the key’s app is not connected to the profile'),
      },
    }),
    async (c) => {
      const auth = c.get('auth');
      if (auth.kind === 'apiKey' && !(await connectedProfile(options.store, auth.apiKey.provider, auth.organization.id))) throw new ApiError('CONFLICT', 'Connect this app to the profile first', { reason: 'NOT_CONNECTED' });
      const whole = await options.service.of(auth.organization, c.get('now')());
      // MUT-1843: a connected app's credential sees the catalog as its app does; a member's own session, all of it.
      const app = auth.kind === 'apiKey' ? auth.apiKey.provider : auth.kind === 'device' ? auth.device.app : (auth.via ?? null);
      const answer = app ? { ...whole, items: itemsFor(app, whole.items) } : whole;
      const etag = entitlementsEtag(answer);
      c.header('ETag', etag);
      if (c.req.header('if-none-match') === etag) return c.body(null, 304);
      return c.json(serializeEntitlements(answer), 200);
    },
  );
  return app;
}

export function partnerEntitlementsRoutes(store: LedgerStore, service: EntitlementService | null = null): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: PARTNER_ENTITLEMENTS_PATH,
      tags: ['Partner apps'],
      summary: 'What a profile is entitled to, by key, for a partner app (ADR-514 d4)',
      description: 'The profile must be connected to this app. A key nothing grants (or an unknown one) is `granted: false`. Apps may cache the answer; this server wins on conflict.',
      security: [{ serviceToken: [] }],
      request: { params: Params, query: Query },
      responses: {
        200: { description: 'The keys', content: { 'application/json': { schema: Response } } },
        304: { description: 'Unchanged since the `ETag` sent in `If-None-Match`' },
        401: errorResponse('SERVICE_UNAUTHORIZED'),
        404: errorResponse('The profile is not connected to this app'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { provider } = c.req.valid('param');
      const { profileId, key } = c.req.valid('query');
      const organization = (await connectedProfile(store, provider, profileId)) ? await store.organizations.getById(profileId) : null;
      if (!organization) throw new ApiError('NOT_FOUND', 'Not found');
      if (!service || !partnerMayHold(provider, 'service', 'entitlements:read')) return c.json({ profileId, entitlements: answersOf(provider, null, key) }, 200);
      const whole = await service.of(organization, c.get('now')());
      const answer = { ...whole, items: itemsFor(provider, whole.items) };
      const etag = entitlementsEtag(answer);
      c.header('ETag', etag);
      if (c.req.header('if-none-match') === etag) return c.body(null, 304);
      return c.json({ ...serializeEntitlements(answer), entitlements: answersOf(provider, answer.items, key) }, 200);
    },
  );
  return app;
}
