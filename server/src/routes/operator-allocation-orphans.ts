import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ORPHAN_GRACE_MS } from '../issuing/allocation-grant.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, OperatorAllocationOrphansSchema } from '../schemas.js';

/**
 * MUT-1953 (ADR-556): Operator › Allocation orphans, behind the /v1 authenticate() and the operator gate (a non-operator
 * gets 404), on the unguarded base store like the rest of the console. A read: no step-up.
 *
 *   GET /v1/operator/allocation-orphans   numbers the Tax Authority granted that no issued document carries
 *
 * The Tax Authority's decision service (Cancel, Continue, FurtherObjection) answers an unapproved (held) invoice only, so
 * an approved number can't be cancelled through the API: this list is what the accountant is told from.
 */
export const OPERATOR_ALLOCATION_ORPHANS_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operator/allocation-orphans']);

const SESSION = [{ session: [] }];
const LIMIT = 200;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function operatorAllocationOrphanRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/allocation-orphans',
      tags: ['Operator'],
      summary: 'Allocation numbers granted for an issue that never became a document (MUT-1953)',
      description:
        'Each number the Tax Authority granted whose issue request key no issued document carries, 15 minutes after the grant (a phone retries within that). Oldest first, at most 200. ' +
        '`cancellable` is false: the Tax Authority’s decision service answers an unapproved invoice only, so an approved number is recorded here for the accountant, not cancelled. Since 1.429.0-mut1953.',
      security: SESSION,
      responses: {
        200: { description: 'The list', content: { 'application/json': { schema: OperatorAllocationOrphansSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not an operator'),
      },
    }),
    async (c) => {
      const rows = await store.issuing.orphanedAllocationGrants(new Date(c.get('now')().getTime() - ORPHAN_GRACE_MS), LIMIT);
      return c.json(
        {
          items: rows.map((r) => ({ id: r.id, organizationId: r.organizationId, requestKey: r.requestKey, invoiceId: r.invoiceId, docType: r.docType, documentNumber: r.documentNumber, number: r.number, grantedAt: r.createdAt.toISOString(), cancellable: false as const })),
        },
        200,
      );
    },
  );
  return app;
}
