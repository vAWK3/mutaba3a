import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import type { Logger } from '../logger.js';
import { runGoals } from '../moments/goals.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, MomentsGoalsRunSchema } from '../schemas.js';

/**
 * MUT-1232 (epic MUT-1222, ADR-444): the nightly goals job, by Cloud Scheduler with the job token (the shared /jobs/*
 * gate). For everyone shown a moment, or held out of it, in the last 90 days, it writes one `goal` row when they reached
 * the moment's goal inside its window (`moments/goals.ts`). Counts only; a retry or a second run writes nothing new.
 * Needs no switch: with MOMENTS_ENGINE off the ledger still fills from the legacy routes, and the numbers are right.
 */
export function momentsGoalsJobRoutes(options: { store: LedgerStore; logger: Pick<Logger, 'info'> }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/moments/goals',
      tags: ['Operator'],
      summary: 'Nightly: write a goal row for everyone who reached a moment’s goal in its window (Cloud Scheduler, MUT-1232)',
      description: 'Counts people followed (shown or held out, last 90 days), those who reached the goal, and the goal rows taken in now. Idempotent per person, moment and group.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'What was counted and written', content: { 'application/json': { schema: MomentsGoalsRunSchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      const result = await runGoals({ store: options.store, now: c.get('now')() });
      options.logger.info({ job: 'moments-goals', cohorts: result.cohorts, reached: result.reached, written: result.written }, 'moment goals written');
      return c.json({ cohorts: result.cohorts, reached: result.reached, written: result.written }, 200);
    },
  );
  return app;
}
