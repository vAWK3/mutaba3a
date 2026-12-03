import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { BOOKS_CHECK_JOB_PATH, runBatchJob, type BooksCheckBatchDeps } from '../books-check/batch.js';
import { ApiError } from '../errors.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-1061 (plan D11): the job that checks a batch's run, asked for by `maybeStartBatchRun` on the receipt-read queue.
 * Google OIDC only (the read queue's invoker), like the read job; never the shared job token. A redelivered task finds
 * the run DONE and answers `none`.
 */
const JobRequestSchema = z.object({ runId: z.string().uuid() }).openapi('BooksCheckJobRequest');
const JobResultSchema = z.object({ status: z.enum(['done', 'none']) }).openapi('BooksCheckJobResult');

function oidcAuth(verifier: ReadJobVerifier | null): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!verifier) throw new ApiError('JOBS_NOT_CONFIGURED', 'The books-check job is not configured on this server');
    if (!(await verifier.verify(c.req.header('authorization')))) throw new ApiError('JOB_UNAUTHORIZED', 'Missing or invalid Google OIDC token');
    await next();
  };
}

export function booksCheckJobRoutes(options: { batch: BooksCheckBatchDeps | null; verifier: ReadJobVerifier | null }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  // BOOKS_CHECK off: 404 before anything else (jobs sit outside the /v1 dark-launch table).
  app.use(BOOKS_CHECK_JOB_PATH, async (_c, next) => {
    if (!options.batch) throw new ApiError('NOT_FOUND', 'Not found');
    await next();
  });
  app.use(BOOKS_CHECK_JOB_PATH, oidcAuth(options.verifier));
  app.openapi(
    createRoute({
      method: 'post',
      path: BOOKS_CHECK_JOB_PATH,
      tags: ['Books check'],
      summary: "Check an upload batch's books-check run (Cloud Tasks) (MUT-1061)",
      description: 'Runs the engine for a RUNNING batch run and stores its report. A run already DONE or FAILED answers `none`. Google OIDC only. 404 while BOOKS_CHECK is off.',
      security: [{ googleOidc: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: JobRequestSchema } } } },
      responses: {
        200: { description: 'Checked, or nothing to do', content: { 'application/json': { schema: JobResultSchema } } },
        404: { description: 'BOOKS_CHECK is off', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'VALIDATION_FAILED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      if (!options.batch) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json({ status: await runBatchJob(options.batch, c.req.valid('json').runId) }, 200);
    },
  );
  return app;
}
