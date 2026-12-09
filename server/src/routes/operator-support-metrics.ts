import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { addDays, compareIsoDates, daysBetween, isIsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { AppEnv } from '../auth/middleware.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { localDateOf } from '../support/clock.js';
import { METRICS_MAX_DAYS, supportMetricsFor } from '../support/metrics.js';
import { SupportMetricsQuerySchema, SupportMetricsSchema } from './support-schemas.js';

/**
 * MUT-1246 (epic MUT-1238, ADR-478): the support numbers for the operator console, behind the /v1 authenticate() and the
 * operator gate (a non-operator gets 404), on the unguarded base store. A read: no step-up. Like the rest of the operator's
 * desk it stays on while SUPPORT_DESK_ENABLED is off.
 *
 *   GET /v1/operator/support/metrics?from=&to=   threads, first reply against the promise, P1 median, per customer, outcomes, cost
 */
export const OPERATOR_SUPPORT_METRICS_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operator/support/metrics']);

/** The days a report covers when `from` is left out, today included. */
export const METRICS_DEFAULT_DAYS = 28;

export function operatorSupportMetricsRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/support/metrics',
      tags: ['Support'],
      summary: 'The support numbers over a range of local days: reply times, threads per active customer, outcomes, cost (MUT-1246)',
      description:
        'Threads opened by channel and category; the share answered within the promise; the P1 median first reply in working minutes; threads per active customer per month; the outcome mix of the threads closed in the range; the ten busiest categories; and staff minutes × the hourly cost as a cost per active customer per month (staff minutes are a fixed 10 per staff reply until time tracking exists: `staff.basis`). ' +
        'The range is whole days in the desk’s time zone, both ends included (at most 366 days). The numbers hold no message text and no names. Additive since 1.332.0-mut1246.',
      security: [{ session: [] }],
      request: { query: SupportMetricsQuerySchema },
      responses: {
        200: { description: 'The numbers', content: { 'application/json': { schema: SupportMetricsSchema } } },
        401: { description: 'Not signed in', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'Not an operator', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'VALIDATION_FAILED (`from` after `to`, or more than 366 days)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const query = c.req.valid('query');
      for (const field of ['from', 'to'] as const) if (query[field] !== undefined && !isIsoDate(query[field])) throw new ApiError('VALIDATION_FAILED', `\`${field}\` is not a date`, { field });
      const to = query.to ?? localDateOf(now, (await store.support.settings()).timezone);
      const from = query.from ?? addDays(to, -(METRICS_DEFAULT_DAYS - 1));
      if (compareIsoDates(from, to) > 0) throw new ApiError('VALIDATION_FAILED', '`from` is after `to`', { field: 'from' });
      if (daysBetween(from, to) >= METRICS_MAX_DAYS) throw new ApiError('VALIDATION_FAILED', `The range is at most ${METRICS_MAX_DAYS} days`, { field: 'from' });
      return c.json(await supportMetricsFor(store, { from, to }, now), 200);
    },
  );
  return app;
}
