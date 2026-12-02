import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import type { Logger } from '../logger.js';
import { partnerTermsActions } from '../operator/actions/partnerTerms.js';
import { TOKEN_ACTOR, type ActionContext } from '../operator/actor.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, OperatorPartnerTermsSchema, OperatorPartnerTermsStatusRequestSchema } from '../schemas.js';
import { partnerTermsOperatorJson } from './operator-partners.js';

/**
 * MUT-1065 (epic MUT-579): the partner terms' status through the admin token, beside the portal's operator console,
 * which calls the same action (operator/actions/partnerTerms.ts). Behind /admin/*'s token; dark while PARTNER_PROGRAM
 * is off, like the console's routes. The change rows keep the label `admin`. QA's live runs make the terms final here
 * before a partner accepts.
 *
 *   GET /admin/v1/partner-terms          the current version's status, fingerprints, acceptances and history
 *   PUT /admin/v1/partner-terms/status   { state: FINAL | DRAFT }; DRAFT refused once anyone accepted
 */
export const PARTNER_TERMS_ADMIN_ENDPOINTS: ReadonlySet<string> = new Set(['GET /admin/v1/partner-terms', 'PUT /admin/v1/partner-terms/status']);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function adminPartnerTermsRoutes(store: LedgerStore, options: { logger: Logger }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const terms = partnerTermsActions({ store, logger: options.logger });
  const ctxOf = (c: Context<AppEnv>): ActionContext => ({ actor: TOKEN_ACTOR, at: c.get('now')(), requestId: c.get('requestId'), requestUrl: c.req.url });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/partner-terms',
      tags: ['Admin'],
      summary: 'The current partner terms’ status (MUT-1065)',
      responses: {
        200: { description: 'The status', content: { 'application/json': { schema: OperatorPartnerTermsSchema } } },
        401: errorResponse('Missing or invalid admin token'),
        404: errorResponse('The partner program is off'),
      },
    }),
    async (c) => c.json(partnerTermsOperatorJson(await terms.view()), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/v1/partner-terms/status',
      tags: ['Admin'],
      summary: 'Make the current partner terms final, or back to draft (MUT-1065)',
      request: { body: { required: true, content: { 'application/json': { schema: OperatorPartnerTermsStatusRequestSchema } } } },
      responses: {
        200: { description: 'The status now', content: { 'application/json': { schema: OperatorPartnerTermsSchema } } },
        401: errorResponse('Missing or invalid admin token'),
        404: errorResponse('The partner program is off'),
        409: errorResponse('CONFLICT reason TERMS_ACCEPTED: partners accepted this version'),
      },
    }),
    async (c) => c.json(partnerTermsOperatorJson(await terms.setState(ctxOf(c), c.req.valid('json').state)), 200),
  );

  return app;
}
