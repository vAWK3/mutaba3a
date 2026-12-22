import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { ServerEvents } from '../analytics/server-events.js';
import type { AppEnv } from '../auth/middleware.js';
import { runCollectionsPush } from '../collections/push.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

const CollectionsPushSummarySchema = z.object({ people: z.number().int(), sent: z.number().int(), failed: z.number().int() }).openapi('CollectionsPushSummary');

/**
 * MUT-2339 (epic MUT-2321): the daily collections push, by Cloud Scheduler with the job token. Counts only. 404 while
 * COLLECTIONS or BUSINESS_HOME is off (`enabled`: the push opens a Home item), after the job token.
 */
export function collectionsPushRoutes(options: { store: LedgerStore; push: PushService; events: ServerEvents; logger: Logger; enabled: boolean; customerReminders: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/collections/push',
      tags: ['Collections'],
      summary: 'Daily at 09:00: one push per person with reminders due (Cloud Scheduler)',
      description:
        'For each person who sends collection steps (owners, co-owners, bookkeepers), has a live phone and keeps the Owed reminder on: one push across their business profiles with the number of reminders due (capped per profile as on Home, dismissed profiles left out). Never a name or an amount. Nothing is sent or queued on a profile in the jurisdiction’s quiet hours, or on the person’s days off. A second run the same day sends nothing again.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: CollectionsPushSummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'The feature is off on this server', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await runCollectionsPush({ store: options.store, push: options.push, events: options.events, now: c.get('now')(), customerReminders: options.customerReminders, onError: (err) => options.logger.error({ job: 'collections-push', err }, 'A collections push failed') });
      options.logger.info({ job: 'collections-push', ...summary }, 'Collections push run');
      return c.json(summary, 200);
    },
  );
  return app;
}
