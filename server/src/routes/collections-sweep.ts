import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { ServerEvents } from '../analytics/server-events.js';
import type { AppEnv } from '../auth/middleware.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { runCollectionsSweep } from '../collections/sweep.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

const CollectionsSweepSummarySchema = z
  .object({ ended: z.number().int(), resumed: z.number().int(), started: z.number().int(), casesReady: z.number().int(), evidencePurged: z.number().int(), failed: z.number().int() })
  .openapi('CollectionsSweepSummary');

/**
 * MUT-2322 (epic MUT-2321, plan T14): the daily collections run, by Cloud Scheduler with the job token, on the unguarded
 * store. Counts only, never a name or an amount. 404 while COLLECTIONS is off (`enabled`), after the job token.
 */
export function collectionsSweepRoutes(options: { store: LedgerStore; events: ServerEvents; logger: Logger; enabled: boolean; storage?: AttachmentStorage | null }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/collections/sweep',
      tags: ['Collections'],
      summary: 'Daily: end paid collections, resume lapsed promises, auto start where a profile asked (Cloud Scheduler)',
      description:
        'A sequence with nothing overdue ends PAID; one whose customer was archived ends CUSTOMER_ARCHIVED; a promise whose day passed resumes counting from it; a collection file that became ready is noted once (MUT-2323); where a profile turned auto start on, each late customer and currency without a sequence (or whose last one ended PAID) gets one; removed evidence older than 30 days is deleted with its file. Every write is at the version read: a second run the same day does nothing more. No push, no mail.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: CollectionsSweepSummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'The feature is off on this server', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await runCollectionsSweep({ store: options.store, events: options.events, now: c.get('now')(), storage: options.storage ?? null, onError: (err) => options.logger.error({ job: 'collections-sweep', err }, 'A collection could not be swept') });
      options.logger.info({ job: 'collections-sweep', ...summary }, 'Collections swept');
      return c.json(summary, 200);
    },
  );
  return app;
}
