import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { PaperCopyJob, type PaperCopyJobDeps } from '../business-papers/copy-job.js';
import { ApiError } from '../errors.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

export const MAKHZAN_PAPERS_JOB_PATH = '/jobs/v1/makhzan/papers';
/** Under the Scheduler's deadline (280 s), one paper with its time limits included; what is left waits for the next run. */
const BUDGET_MS = 120_000;

const count = z.number().int();
const RunSchema = z.object({ arrived: count, waiting: count, failed: count, erased: count }).openapi('MakhzanPapersRun');
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

/** MUT-2496 (ADR-822): the job that copies business papers to Makhzan, apart from the document requests' sweep. On the unguarded store. */
export function makhzanPaperRoutes(deps: PaperCopyJobDeps | null): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: MAKHZAN_PAPERS_JOB_PATH,
      tags: ['Business papers'],
      summary: 'Copy changed business papers to Makhzan, and erase there what was deleted here (Cloud Scheduler, every 5 minutes)',
      description:
        'MUT-2496 (ADR-822). Only papers that passed the malware scan, of businesses the operator switched on; erasing goes on whatever the switch says. What fails is tried again with longer gaps and never given up. Counts only. Additive since 1.684.0-mut2496.',
      security: [{ jobToken: [] }],
      responses: { 200: { description: 'What the run did', content: { 'application/json': { schema: RunSchema } } }, 401: errorResponse('JOB_UNAUTHORIZED'), 404: errorResponse('Makhzan or the file storage is not configured on this server') },
    }),
    async (c) => {
      if (!deps) throw new ApiError('NOT_FOUND', 'Not found');
      const run = await new PaperCopyJob(deps).run(new Date(deps.now().getTime() + BUDGET_MS));
      if (Object.values(run).some((n) => n > 0)) deps.logger.info({ job: 'makhzan-papers', ...run }, 'paper copies worked');
      return c.json(run, 200);
    },
  );
  return app;
}
