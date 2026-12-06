import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AttachmentStorage } from '../attachments/storage.js';
import { runSweep, SCAN_SWEEP_BUDGET_MS, type ScanSweepDeps } from '../attachments/scan/scan-sweep.js';
import type { MalwareScanner } from '../attachments/scan/scanner-client.js';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

export const ATTACHMENT_SCAN_JOB_PATH = '/jobs/v1/attachments/scan-sweep';

const ScanSweepSummarySchema = z
  .object({
    clean: z.number().int(),
    infected: z.number().int(),
    retried: z.number().int(),
    failed: z.number().int(),
    budgetSpent: z.boolean(),
  })
  .openapi('AttachmentScanSweepSummary');

/**
 * MUT-56 (D2): the malware scan sweep, by Cloud Scheduler every minute with the job token, on the unguarded store.
 * Counts only, never a filename. It scans new uploads, retries errors and backfills files from before the scanner.
 */
export function attachmentScanJobRoutes(options: { store: LedgerStore; storage: AttachmentStorage | null; scanner: MalwareScanner | null; logger: Logger; enabled?: boolean; timeoutMs?: number; budgetMs?: number; onClean?: ScanSweepDeps['onClean'] }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: ATTACHMENT_SCAN_JOB_PATH,
      tags: ['Attachments'],
      summary: 'Scan the files waiting to be checked for malware (Cloud Scheduler, every minute)',
      description: 'MUT-56. Claims one waiting file at a time, scans it and records the verdict: CLEAN lets it be downloaded, INFECTED moves it to quarantine. An error leaves it waiting; after 5 tries or 30 minutes it becomes FAILED and stays blocked. Counts only. Additive since 1.52.0-mut56.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: ScanSweepSummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'ATTACHMENT_SCAN is off on this server', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'No scanner or no storage on this deployment', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      // ATTACHMENT_SCAN off: nothing scans, so the route is as good as absent (after the job token, like the VAT sweep).
      if (options.enabled === false) throw new ApiError('NOT_FOUND', 'Not found');
      if (!options.storage || !options.scanner) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'No scanner is configured on this deployment (SCANNER_URL)');
      const summary = await runSweep({ store: options.store, storage: options.storage, scanner: options.scanner, logger: options.logger, ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}), ...(options.onClean ? { onClean: options.onClean } : {}) }, c.get('now'), options.budgetMs ?? SCAN_SWEEP_BUDGET_MS);
      options.logger.info({ job: 'attachment-scan-sweep', ...summary }, 'attachments scanned');
      return c.json(summary, 200);
    },
  );
  return app;
}
