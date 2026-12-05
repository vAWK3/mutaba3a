import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import type { Logger } from '../logger.js';
import { runLearning } from '../moments/learn-run.js';
import { learningOn, MOMENTS_OFF, type MomentsServerSettings } from '../moments/settings.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, MomentsLearnRunSchema } from '../schemas.js';

/**
 * MUT-1230 (epic MUT-1222, ADR-445): the nightly learning job, by Cloud Scheduler with the job token (the shared /jobs/* gate).
 * It stores each person's rhythm and budget multiplier (`moments/learn-run.ts`), 500 people at a time. With MOMENTS_LEARNING off
 * (or the engine off) it does nothing and answers `enabled: false`: no profile is computed before MUT-1234's privacy text is
 * approved, so a scheduler that runs early changes nothing. A retry or a second run writes nothing new.
 */
export function momentsLearnJobRoutes(options: { store: LedgerStore; logger: Pick<Logger, 'info'>; settings?: MomentsServerSettings }): OpenAPIHono<AppEnv> {
  const settings = options.settings ?? MOMENTS_OFF;
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/moments/learn',
      tags: ['Operator'],
      summary: 'Nightly: learn each person’s rhythm and moments budget multiplier (Cloud Scheduler, MUT-1230)',
      description: 'Stores a profile (rhythm, multiplier, best push hour) for the people whose profile is missing or older than 20 hours, 500 at a time. Does nothing while MOMENTS_LEARNING is off. Idempotent.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'What was written (or that learning is off)', content: { 'application/json': { schema: MomentsLearnRunSchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      if (!learningOn(settings)) return c.json({ enabled: false, users: 0, batches: 0, more: false }, 200);
      const result = await runLearning({ store: options.store, now: c.get('now')() });
      options.logger.info({ job: 'moments-learn', users: result.users, batches: result.batches, more: result.more }, 'moment profiles learned');
      return c.json({ enabled: true, ...result }, 200);
    },
  );
  return app;
}
