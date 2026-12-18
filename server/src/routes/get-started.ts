import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { getStartedFactsOf } from '../get-started/facts.js';
import { getStartedSteps } from '../get-started/steps.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, GetStartedSchema } from '../schemas.js';

/**
 * MUT-675 (ADR-344): the Get started state, for the portal's and the phone's card and hub.
 *
 *   GET  /v1/me/get-started          which steps apply to this person, which are done, and whether they dismissed the card
 *   POST /v1/me/get-started/dismiss  the person dismisses the card; idempotent, and the first dismissal's time is kept
 *
 * Person-level, session or device session: the steps look across every profile the person owns, so neither takes an
 * X-Mutaba3a-Profile. The steps are derived from real facts (get-started/steps.ts), the dismissal is one column on the
 * person. Nothing about the card is logged and no audit row is written: a preference, not an event a firm sees.
 */
export const GET_STARTED_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/get-started', 'POST /v1/me/get-started/dismiss']);

export interface GetStartedRouteOptions {
  /** The guarded store: the person's own reads, across the profiles they own. */
  store: LedgerStore;
  /** The Tax Authority connection's environment; null when this server has none configured. */
  taxEnvironment: string | null;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SESSION = [{ session: [] }, { deviceSession: [] }];

export function getStartedRoutes(options: GetStartedRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const { store } = options;

  async function view(userId: string, now: Date, invoicingForAll: boolean, agentAccessForAll: boolean, categorySetup: boolean) {
    const [facts, user] = await Promise.all([getStartedFactsOf({ store, userId, now, invoicingForAll, agentAccessForAll, taxEnvironment: options.taxEnvironment, categorySetup }), store.users.getById(userId)]);
    return { steps: getStartedSteps(facts), dismissed: !!user?.getStartedDismissedAt };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/get-started',
      tags: ['Sessions'],
      summary: 'The Get started steps for this person (MUT-675)',
      description:
        'Which setup steps apply to you and which are finished, in the order the card shows them, and whether you dismissed the card. Done follows real facts and un-completes if the ' +
        'fact reverses (the Tax Authority connection ends, the last accountant invite is stopped). A step appears only when its feature is on for the account; an accountant with a grant gets none.',
      security: SESSION,
      responses: {
        200: { description: 'The steps and the dismissal', content: { 'application/json': { schema: GetStartedSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => c.json(await view(c.get('identity').user.id, c.get('now')(), c.get('invoicingForAll'), c.get('agentAccessForAll'), c.get('categorySetup')), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/get-started/dismiss',
      tags: ['Sessions'],
      summary: 'Dismiss the Get started card (MUT-675)',
      description: 'Per person, so every device sees it. Idempotent, so no Idempotency-Key: a repeat keeps the first time. The steps stay listed for the hub. Writes no audit row.',
      security: SESSION,
      responses: {
        200: { description: 'The steps and the dismissal, now dismissed', content: { 'application/json': { schema: GetStartedSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      await store.users.setGetStartedDismissedAt(user.id, now, now);
      return c.json(await view(user.id, now, c.get('invoicingForAll'), c.get('agentAccessForAll'), c.get('categorySetup')), 200);
    },
  );

  return app;
}
