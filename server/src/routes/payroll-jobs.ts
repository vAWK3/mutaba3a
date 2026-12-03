import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { runRetentionSweep } from '../payroll/retention.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

export const PAYROLL_RETENTION_JOB_PATH = '/jobs/v1/payroll/retention-sweep';

const RetentionSweepSummarySchema = z
  .object({
    purged: z.number().int().openapi({ description: 'Employees whose records were deleted this run.' }),
    files: z.number().int().openapi({ description: 'Their file rows deleted (the storage objects first).' }),
    failed: z.number().int().openapi({ description: 'Employees left for the next run (an object could not be removed).' }),
    kept: z.number().int().openapi({ description: 'Employees that were not purgeable when claimed (re-hired meanwhile).' }),
  })
  .openapi('PayrollRetentionSweepSummary');

/**
 * MUT-1147 (epic MUT-989, ADR-396 d7): the payroll retention sweep, by Cloud Scheduler once a day with the job token, on
 * the unguarded store. Counts only, never a name, an ID number or a file name. PAYROLL off → 404 (after the job token).
 */
export function payrollJobRoutes(options: { store: LedgerStore; storage: AttachmentStorage | null; logger: Logger; enabled: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: PAYROLL_RETENTION_JOB_PATH,
      tags: ['Payroll'],
      summary: 'Delete departed employees’ records after the retention period (Cloud Scheduler, daily)',
      description:
        'MUT-1147 (ADR-396 d7). An employee whose end day is seven years back (Israel’s calendar) or older is deleted with their checklist, upload links, payslips, files and storage objects. An employee re-hired (end day cleared) is never deleted. One audit row per employee (payroll.employee.purged: the id and the period). Safe to repeat: a run that stopped part-way is finished by the next. Counts only. Additive since 1.292.0-mut1147.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: RetentionSweepSummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'Payroll is off on this server (PAYROLL)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      // PAYROLL off: the route is as good as absent, but only after the job token (like the scan sweep).
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await runRetentionSweep({ store: options.store, storage: options.storage, logger: options.logger, now: c.get('now') });
      options.logger.info({ job: 'payroll-retention-sweep', ...summary }, 'payroll retention swept');
      return c.json(summary, 200);
    },
  );
  return app;
}
