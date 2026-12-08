import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, SupportSweepSummarySchema } from '../schemas.js';
import type { SupportNotifier } from '../support/notify.js';
import { runSupportSweep } from '../support/sweep.js';

/**
 * MUT-1374 (ADR-476): the support desk's reply-clock sweep (support/sweep.ts), every ten minutes by Cloud Scheduler with
 * the job token, on the unguarded store. Counts only. 404 while SUPPORT_DESK_ENABLED is off, after the job token.
 */
export function supportSweepRoutes(options: { store: LedgerStore; notifier: SupportNotifier; settings: SessionSettings; logger: Logger; enabled: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/support/sweep',
      tags: ['Support'],
      summary: 'Every 10 minutes: nudge operators about threads close to or past their reply-by time, and purge old threads (Cloud Scheduler)',
      description:
        'An open thread is nudged once when under a quarter of its promise is left and once when it goes late: to its owner, or every operator when nobody owns it (a mail and a push each; the category, the priority and a console link, never a message). ' +
        'Threads whose last message is older than the retention setting (24 months by default) are deleted with their messages. A second run changes nothing. Additive since 1.327.0-mut1374.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: SupportSweepSummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'The support desk is off on this server', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await runSupportSweep({ support: options.store.support, notifier: options.notifier, logger: options.logger, ctx: { origin: setupLinkOrigin(options.settings.portalOrigin, c.req.url), now: c.get('now')() } });
      return c.json(summary, 200);
    },
  );
  return app;
}
