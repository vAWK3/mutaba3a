import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { pilotEndingRows } from '../billing/pilot-ending.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, OperatorPilotEndingSchema } from '../schemas.js';

/**
 * MUT-1108 (ADR-388): Operator › Pilot ending, mounted behind the /v1 authenticate() and the operator gate (a non-operator
 * gets 404), on the unguarded base store like the rest of the console. A read: no step-up.
 *
 *   GET /v1/operator/pilot-ending   pilot testers whose pilot ends within 30 days or is in its grace
 */
export const OPERATOR_PILOT_ENDING_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operator/pilot-ending']);

const SESSION = [{ session: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function operatorPilotEndingRoutes(store: LedgerStore, portalOrigin: string | undefined): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/pilot-ending',
      tags: ['Operator'],
      summary: 'Pilot testers whose pilot ends within 30 days or is in its grace (MUT-1108)',
      description:
        'Each tester: days left (or grace days left), the stage the mail series reached, whether they pay, the recap’s headline, last sign-in, co-owners, ' +
        'and a wa.me link with a short message in their language when their phone is international. Soonest end first; paid testers last. Empty (not 404) with PILOT_END off.',
      security: SESSION,
      responses: {
        200: { description: 'The list', content: { 'application/json': { schema: OperatorPilotEndingSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not an operator'),
      },
    }),
    async (c) => {
      if (!store.billing.pilotEnd) return c.json({ items: [] }, 200);
      return c.json({ items: await pilotEndingRows({ store, now: c.get('now')(), origin: setupLinkOrigin(portalOrigin, c.req.url) }) }, 200);
    },
  );
  return app;
}
