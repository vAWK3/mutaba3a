import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../../schemas.js';
import { connectedProfile, entitlementsOf } from './read.js';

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
  })
  .openapi('PartnerEntitlements');
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function partnerEntitlementsRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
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
        401: errorResponse('SERVICE_UNAUTHORIZED'),
        404: errorResponse('The profile is not connected to this app'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { provider } = c.req.valid('param');
      const { profileId, key } = c.req.valid('query');
      if (!(await connectedProfile(store, provider, profileId))) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json({ profileId, entitlements: await entitlementsOf(key) }, 200);
    },
  );
  return app;
}
