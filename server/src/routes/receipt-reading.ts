import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { RECEIPT_READ_JOB_PATH } from '../receipts/reading/cloud-tasks.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import type { ReceiptReader } from '../receipts/reading/reader.js';
import type { ReceiptThumbnailer } from '../receipts/thumbnails/thumbnailer.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-441 (R-D2, R8): the one read job.
 *
 *   POST /jobs/v1/receipts/read  {receiptId}   Cloud Tasks: read that receipt now
 *   POST /jobs/v1/receipts/read  {receiptId, phase: 'ai'}   MUT-1009: the AI fallback's read of it (its own task)
 *   POST /jobs/v1/receipts/read  {receiptId, phase: 'thumb'}   MUT-1332: make its thumbnail (runs with SERVER_OCR off too)
 *   POST /jobs/v1/receipts/read  (no body)     Cloud Scheduler, every 5 min: ask again for PENDING receipts whose
 *                                              lease is free, and give up (FAILED `exhausted`) on the ones past
 *                                              3 attempts or 30 minutes. It never reads itself (R10 #7).
 *
 * Only a Google-signed OIDC token for the queue's or the Scheduler's service account opens it; the shared X-Job-Token
 * does not (app.ts keeps jobAuth off this one path). Every end state answers 200, so Cloud Tasks stops; only a read
 * worth retrying (the OCR service timed out or is down) answers 503 (R10 #10). Logs carry codes and counts, never text.
 */
export interface ReceiptReadRouteOptions {
  /** Null: SERVER_OCR is off; an authenticated call answers 200 `off`, so a leftover task stops. */
  reader: ReceiptReader | null;
  /** MUT-1332 (RECEIPT_THUMBNAILS): the thumbnail phase and its backfill. Null: a `thumb` task answers `off`. */
  thumbnails?: ReceiptThumbnailer | null;
  /** Null: no audience or invoker is configured; the route answers 503 JOBS_NOT_CONFIGURED. */
  verifier: ReadJobVerifier | null;
}

const ReadJobRequestSchema = z
  .object({
    receiptId: z.string().uuid(),
    phase: z.enum(['ocr', 'ai', 'hash', 'thumb']).optional().openapi({ description: "MUT-1009: 'ai' runs the AI fallback's read (additive since 1.233.0-mut1009); MUT-1092: 'hash' only stores the file's content hash (additive since 1.245.0-mut1092); MUT-1332: 'thumb' makes the receipt's thumbnail from its CLEAN file (additive since 1.321.0-mut1332); absent or 'ocr' the OCR read." }),
  })
  .openapi('ReceiptReadJobRequest');
const ReadJobResultSchema = z
  .object({
    status: z.enum(['done', 'skipped', 'failed', 'busy', 'none', 'retry', 'off', 'swept']).openapi({
      description:
        'done: read, and the fields it found fill the suggestion\'s empty ones. skipped: nothing to read for (filed, deleted, every field present, no grant). ' +
        'failed: given up (unreadable, or exhausted). busy: another read holds it. none: not waiting to be read. retry (503): try again. ' +
        'off: SERVER_OCR is off (for `thumb`: RECEIPT_THUMBNAILS). swept: the no-body sweep ran. A `thumb` task answers done, failed (final), skipped (unsupported or too large, final) or none.',
    }),
    enqueued: z.number().int().optional(),
    failed: z.number().int().optional(),
    enqueueErrors: z.number().int().optional(),
  })
  .openapi('ReceiptReadJobResult');

const BODY_RULE = 'The body must be {"receiptId": "<uuid>", "phase"?: "ocr" | "ai" | "hash" | "thumb"} or empty';

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

function oidcAuth(verifier: ReadJobVerifier | null): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!verifier) throw new ApiError('JOBS_NOT_CONFIGURED', 'The receipt read job is not configured on this server');
    if (!(await verifier.verify(c.req.header('authorization')))) throw new ApiError('JOB_UNAUTHORIZED', 'Missing or invalid Google OIDC token');
    await next();
  };
}

export function receiptReadingRoutes(options: ReceiptReadRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.use(RECEIPT_READ_JOB_PATH, oidcAuth(options.verifier));

  app.openapi(
    createRoute({
      method: 'post',
      path: RECEIPT_READ_JOB_PATH,
      tags: ['Receipts'],
      summary: 'Read one receipt (Cloud Tasks), or sweep the waiting ones (Cloud Scheduler) (MUT-441)',
      description:
        'With `{receiptId}`: claim the receipt for 90 s, read its file on our own OCR service, and fill the suggestion\'s empty fields. ' +
        'With `{receiptId, phase: "ai"}` (MUT-1009): the AI fallback\'s read of it, for an opted-in uploader on a paid plan under the AI-read cap; its own 200 s claim, two tries at most. ' +
        'With `{receiptId, phase: "thumb"}` (MUT-1332): make its WebP thumbnail, once, from its CLEAN file, in a sandboxed worker. ' +
        'With no body: ask again for every waiting receipt whose claim lapsed (OCR and AI reads), and give up on those past their tries; and ask for the thumbnails of CLEAN receipts that have none. ' +
        'Google OIDC only (the queue\'s and the Scheduler\'s service accounts); the X-Job-Token does not open it.',
      security: [{ googleOidc: [] }],
      request: { body: { required: false, content: { 'application/json': { schema: ReadJobRequestSchema } } } },
      responses: {
        200: { description: 'An end state (or the sweep ran)', content: { 'application/json': { schema: ReadJobResultSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        422: errorResponse('VALIDATION_FAILED'),
        503: { description: 'retry: the OCR service timed out or is unavailable; or JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ReadJobResultSchema.or(ErrorEnvelopeSchema) } } },
      },
    }),
    async (c) => {
      const raw = (await c.req.text()).trim();
      const thumbnails = options.thumbnails ?? null;
      if (!options.reader && !thumbnails) return c.json({ status: 'off' as const }, 200);
      if (raw === '') {
        const read = options.reader ? await options.reader.sweep() : { enqueued: 0, failed: 0, enqueueErrors: 0 };
        // MUT-1332: the thumbnail backfill rides the same 5-minute sweep (no new scheduler).
        const thumbs = thumbnails ? await thumbnails.sweep() : { enqueued: 0, enqueueErrors: 0 };
        return c.json({ status: 'swept' as const, enqueued: read.enqueued + thumbs.enqueued, failed: read.failed, enqueueErrors: read.enqueueErrors + thumbs.enqueueErrors }, 200);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new ApiError('VALIDATION_FAILED', BODY_RULE);
      }
      const body = ReadJobRequestSchema.safeParse(parsed);
      if (!body.success) throw new ApiError('VALIDATION_FAILED', BODY_RULE);
      if (body.data.phase === 'thumb') return c.json({ status: thumbnails ? await thumbnails.make(body.data.receiptId) : ('off' as const) }, 200);
      if (!options.reader) return c.json({ status: 'off' as const }, 200);
      const status = body.data.phase === 'ai' ? await options.reader.readAi(body.data.receiptId) : body.data.phase === 'hash' ? await options.reader.readHash(body.data.receiptId) : await options.reader.readOne(body.data.receiptId);
      return status === 'retry' ? c.json({ status }, 503) : c.json({ status }, 200);
    },
  );

  return app;
}
