import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { CONSENT_COUNT_MIN_SHOWN, operatorConsentRows } from '../consent/view.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, OperatorConsentsSchema } from '../schemas.js';

/**
 * MUT-1112 (epic MUT-1110, ADR-382): Operator › Consents, the yes rate per consent version from the anonymous counts.
 * Behind the /v1 authenticate() and the operator gate (a non-operator gets 404), on the unguarded base store (the store
 * guard refuses `consents.counts` to every principal). A read, so no step-up.
 *
 *   GET /v1/operator/consents   yes, no and yes rate per consent, version and surface; counts under 5 hidden
 */
export const OPERATOR_CONSENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operator/consents']);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function operatorConsentRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/consents',
      tags: ['Operator'],
      summary: 'Consent answers per consent, version and surface: yes, no and the yes rate (MUT-1112)',
      description:
        'Cumulative answers to each consent ask since it was counted, one row per consent, answerable version (newest first) and surface, zeros included. ' +
        `A count under ${CONSENT_COUNT_MIN_SHOWN} is null (show "<${CONSENT_COUNT_MIN_SHOWN}"), and so is the yes rate whenever either count is. No person and no time is stored. Additive since 1.247.0-mut1112.`,
      security: [{ session: [] }],
      responses: {
        200: { description: 'The counts', content: { 'application/json': { schema: OperatorConsentsSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('Not an operator'),
      },
    }),
    async (c) => c.json({ minShown: CONSENT_COUNT_MIN_SHOWN, rows: operatorConsentRows(await store.consents.counts()) }, 200),
  );

  return app;
}
