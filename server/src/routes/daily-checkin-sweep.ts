import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { LedgerStore } from '../repositories/ports.js';
import { categoryCheckinUnsubscribe, mailerCheckinMail, type DailyCheckinUnsubscribe } from '../reminders/daily-checkin-mail.js';
import { runDailyCheckinSweep } from '../reminders/daily-checkin-run.js';
import { DailyCheckinSweepSummarySchema, ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-1002 (ADR-385): the daily check-in sweep (reminders/daily-checkin-run.ts), every 15 minutes by Cloud Scheduler
 * with the job token, on the unguarded store. Counts only. 404 while DAILY_CHECKIN_ENABLED is off, after the job token.
 */
export function dailyCheckinSweepRoutes(options: { store: LedgerStore; push: PushService; mailer: Mailer; unsubscribe: DailyCheckinUnsubscribe | null; settings: SessionSettings; logger: Logger; enabled: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/daily-checkin/sweep',
      tags: ['Reminders'],
      summary: 'Every 15 minutes: send the daily check-ins that are due (Cloud Scheduler)',
      description:
        'For each person with the check-in on whose time fell in the last 15 minutes on one of their days (their zone): one push to every live phone and/or one mail, unless they logged an expense that local day. Never between 21:00 and 08:30; a missed slot is never sent late. A second run sends nothing twice (the send log). Additive since 1.249.0-mut1002.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: DailyCheckinSweepSummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'The feature is off on this server', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const origin = setupLinkOrigin(options.settings.portalOrigin, c.req.url);
      // MUT-615: unless the app was handed another way out, the mail carries the daily-checkin category's own
      const unsubscribe = options.unsubscribe ?? categoryCheckinUnsubscribe({ pepper: options.settings.pepper, origin });
      const mail = mailerCheckinMail({ mailer: options.mailer, origin, unsubscribe });
      const summary = await runDailyCheckinSweep({ store: options.store, push: options.push, mail, logger: options.logger, now: c.get('now')() });
      options.logger.info({ job: 'daily-checkin-sweep', ...summary }, 'daily check-ins swept');
      return c.json(summary, 200);
    },
  );
  return app;
}
