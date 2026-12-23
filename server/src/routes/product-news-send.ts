import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv } from '../auth/middleware.js';
import { monthOf, todayIn } from '../dates.js';
import type { ServerEvents } from '../analytics/server-events.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { runProductNewsSend } from '../product-news/run.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProductNewsJobRequestSchema, ProductNewsRunSchema } from '../schemas.js';

/** The Israeli month the product news is about when the call does not name one. */
const NEWS_TIMEZONE = 'Asia/Jerusalem';

/**
 * MUT-1233 (epic MUT-1222): the product-news send as a job route, with the job token (the shared /jobs/* gate), on the unguarded
 * store. Nothing schedules it: Operator › Product news's Send runs the same code, and this door exists so a script or a later
 * scheduler can. It sends nothing while PRODUCT_NEWS_MAIL is off, for a month with no approved draft, or for a month already sent.
 */
export function productNewsSendRoutes(options: { store: LedgerStore; mailer: Mailer; logger: Pick<Logger, 'info' | 'warn'>; enabled: boolean; hebrew: boolean; portalOrigin: string | undefined; pepper: string; tracking: ServerEvents | null }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/product-news/send',
      tags: ['Operator'],
      summary: 'Send the month’s approved product-news issue (job token, MUT-1233)',
      description:
        'Body `{ month?: "YYYY-MM" }`, default the current month in Asia/Jerusalem. Mails every active account that has not turned Product news off, including accounts never opened, in their language (Arabic when they have none; Hebrew only behind PRODUCT_NEWS_HEBREW), through the mailer’s caps. ' +
        'Idempotent per month: a second call is a no-op. Does nothing while PRODUCT_NEWS_MAIL is off or when the month has no approved draft. Counts only.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: ProductNewsRunSchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'VALIDATION_FAILED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      const now = c.get('now')();
      // The body is optional (a scheduler posts none): read it by hand so an empty body is not a validation error.
      const raw: unknown = await c.req.json().catch(() => ({}));
      const parsed = ProductNewsJobRequestSchema.safeParse(raw ?? {});
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED', 'month must be YYYY-MM');
      const month = parsed.data.month ?? monthOf(todayIn(NEWS_TIMEZONE, now));
      const summary = await runProductNewsSend({
        store: options.store,
        mailer: options.mailer,
        logger: options.logger,
        now,
        month,
        enabled: options.enabled,
        hebrew: options.hebrew,
        origin: setupLinkOrigin(options.portalOrigin, c.req.url),
        pepper: options.pepper,
        tracking: options.tracking,
      });
      return c.json(summary, 200);
    },
  );
  return app;
}
