import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import type { RunningBillingEngine } from '../billing/engine/start.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/** MUT-2571: Cloud Scheduler runs this every 5 minutes. Idempotent, and safe to miss or to run twice at once. Counts only. */
export const BILLING_ENGINE_JOB_PATH = '/jobs/v1/billing-engine';

export const BillingEngineJobSchema = z
  .object({
    finished: z.number().int().openapi({ description: 'Payments a crash had left without an answer, now finished.' }),
    tried: z.number().int().openapi({ description: 'Documents a card was tried for.' }),
    busy: z.number().int().openapi({ description: 'Documents that could not be collected this time.' }),
    sent: z.number().int().openapi({ description: 'Events the billing service took.' }),
    failed: z.number().int().openapi({ description: 'Events it did not take; they are sent again.' }),
  })
  .openapi('BillingEngineJob');

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function billingEngineJobRoutes(options: { engine: Pick<RunningBillingEngine, 'job'> | null; logger: Logger }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: BILLING_ENGINE_JOB_PATH,
      tags: ['Billing'],
      summary: 'Run Barmajiyat’s billing engine: the day’s changes, the cards that are due, and the news (every 5 minutes)',
      description: 'MUT-2571. Idempotent. Off (BILLING_ENGINE) it answers 404 after the job token.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: BillingEngineJobSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('This is off on this server (BILLING_ENGINE)'),
      },
    }),
    async (c) => {
      if (!options.engine) throw new ApiError('NOT_FOUND', 'Not found');
      const counts = await options.engine.job();
      options.logger.info({ job: 'billing-engine', ...counts }, 'billing engine');
      return c.json(counts, 200);
    },
  );
  return app;
}
