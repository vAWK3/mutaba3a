import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ScanStatusSchema } from '../schemas.js';

/**
 * MUT-56: the operator's two levers on the malware scan, through the admin token (`npm run attachments:scan-report`,
 * `users.ts attachments-rescan`). Behind /admin/*'s token.
 *
 *   GET  /admin/v1/attachments/scan-report   live READY files per scanStatus, per table: the proof that every pilot file was scanned
 *   POST /admin/v1/attachments/rescan        { kind, id }: a FAILED file goes back to PENDING (attempts 0, the clock restarts)
 */
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const Counts = z.object({ PENDING: z.number().int(), CLEAN: z.number().int(), INFECTED: z.number().int(), FAILED: z.number().int() });
// MUT-507: invoice-inbox items are the third kind.
const ScanReportSchema = z.object({ attachments: Counts, expenseReceipts: Counts, incomeInvoices: Counts }).openapi('AdminAttachmentScanReport');
const RescanRequestSchema = z.object({ kind: z.enum(['attachment', 'expense_receipt', 'income_invoice']), id: z.string().uuid() }).openapi('AdminAttachmentRescanRequest');
const RescanResponseSchema = z.object({ rescanned: z.literal(true), scanStatus: ScanStatusSchema }).openapi('AdminAttachmentRescan');

export function adminAttachmentScanRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/attachments/scan-report',
      tags: ['Admin'],
      summary: 'How many stored files are in each malware-scan state (MUT-56)',
      responses: { 200: { description: 'Counts', content: { 'application/json': { schema: ScanReportSchema } } }, 401: errorResponse('Missing or invalid admin token') },
    }),
    async (c) => c.json(await store.scans.report(), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/attachments/rescan',
      tags: ['Admin'],
      summary: 'Scan a FAILED file again (MUT-56)',
      request: { body: { required: true, content: { 'application/json': { schema: RescanRequestSchema } } } },
      responses: {
        200: { description: 'Back to PENDING', content: { 'application/json': { schema: RescanResponseSchema } } },
        401: errorResponse('Missing or invalid admin token'),
        404: errorResponse('No such file in the FAILED state'),
      },
    }),
    async (c) => {
      const { kind, id } = c.req.valid('json');
      if (!(await store.scans.rescan(kind, id, c.get('now')()))) throw new ApiError('NOT_FOUND', 'No such file in the FAILED state');
      return c.json({ rescanned: true as const, scanStatus: 'PENDING' as const }, 200);
    },
  );

  return app;
}
