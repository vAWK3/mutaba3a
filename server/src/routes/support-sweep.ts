import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Mailer } from '../email/ports.js';
import type { FeatureSwitches } from '../features.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, SupportSweepSummarySchema } from '../schemas.js';
import { runSupportWeekly } from '../support/weekly.js';
import { SupportWeeklySummarySchema } from './support-schemas.js';
import type { SupportNotifier } from '../support/notify.js';
import { runSupportSweep } from '../support/sweep.js';
import { runSupportDigest } from '../support/digest.js';
import { runReviewNotices } from '../reviews/notify.js';

/**
 * MUT-1374 (ADR-476): the support desk's reply-clock sweep (support/sweep.ts), every ten minutes by Cloud Scheduler with
 * the job token, on the unguarded store. Counts only. 404 while SUPPORT_DESK_ENABLED is off, after the job token.
 * The sweep also sends the morning digest (support/digest.ts) when it lands in the first hour of a working day; a digest that
 * fails never fails the sweep.
 * MUT-1246 (ADR-478): and Monday's numbers mail (support/weekly.ts), Monday 08:00 Jerusalem, the same way.
 * MUT-2259 (epic MUT-2250): and the review desk's daily mail to each reviewer (reviews/notify.ts), 08:00 Jerusalem, the
 * same way; it fails alone.
 */
export function supportSweepRoutes(options: { store: LedgerStore; notifier: SupportNotifier; mailer: Mailer; settings: SessionSettings; logger: Logger; enabled: boolean; switches: FeatureSwitches }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/support/sweep',
      tags: ['Support'],
      summary: 'Every 10 minutes: nudge operators about threads close to or past their reply-by time, and purge old threads (Cloud Scheduler)',
      description:
        'An open thread is nudged once when under a quarter of its promise is left and once when it goes late: to its owner, or every operator when nobody owns it (a mail and a push each; the category, the priority and a console link, never a message). ' +
        'In the first hour of a working day it also mails every operator one digest (threads waiting, late, P1 and a console link), once a day, only when something waits. ' +
        'Between 08:00 and 09:00 Jerusalem, not on Saturday, it mails each reviewer whose review desk is on once a day when an item opened for them, or one reminder after three days (titles only; additive since 1.557.0-mut2259). ' +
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
      const origin = setupLinkOrigin(options.settings.portalOrigin, c.req.url);
      const now = c.get('now')();
      const summary = await runSupportSweep({ support: options.store.support, notifier: options.notifier, logger: options.logger, ctx: { origin, now } });
      try {
        const digest = await runSupportDigest({ store: options.store, mailer: options.mailer, logger: options.logger, now, origin });
        if (digest.day) options.logger.info({ job: 'support-digest', ...digest }, 'support digest');
      } catch (err) {
        options.logger.warn({ err, event: 'support_digest_failed' }, 'support digest failed');
      }
      try {
        const notices = await runReviewNotices({ store: options.store, mailer: options.mailer, logger: options.logger, events: c.get('serverEvents'), now, origin, pepper: options.settings.pepper, deskOnForAll: c.get('reviewDesk') === true });
        if (notices.sent > 0 || notices.failed > 0) options.logger.info({ job: 'review-notices', ...notices }, 'review notices');
      } catch (err) {
        options.logger.warn({ err, event: 'review_notices_failed' }, 'review notices failed');
      }
      return c.json(summary, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/support/weekly',
      tags: ['Support'],
      summary: 'Monday 08:00 Jerusalem: mail every operator last week’s support numbers against the week before (Cloud Scheduler)',
      description:
        'One mail per operator, in the operator’s locale: threads opened, the share answered within the promise, the P1 median first reply, threads and cost per active customer, and the outcome mix, for the last full Monday-to-Sunday week and the one before. ' +
        'Numbers only, no message text and no names. A retry or a second run in the same week sends nothing more. Additive since 1.332.0-mut1246.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The week and the run’s counts', content: { 'application/json': { schema: SupportWeeklySummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: { description: 'The support desk is off on this server', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json(await runSupportWeekly({ store: options.store, mailer: options.mailer, logger: options.logger, now: c.get('now')(), switches: options.switches }), 200);
    },
  );
  return app;
}
