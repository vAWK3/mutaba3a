import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { ServerEvents } from '../analytics/server-events.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv } from '../auth/middleware.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, TrialMailRequestSchema, WeeklyGuideRunSchema, WeeklyGuideSummarySchema } from '../schemas.js';
import type { GuideFeatureSwitches } from '../weekly-guide/audience.js';
import { runWeeklyGuide } from '../weekly-guide/run.js';

/**
 * MUT-2053 (epic MUT-2048, ADR-745): the weekly guide mail's doors, on the unguarded store.
 *
 *   POST /jobs/v1/weekly-guide/send     Cloud Scheduler, Sundays 10:00 and 14:00 Jerusalem, X-Job-Token: counts only
 *   POST /admin/v1/weekly-guide/send    the operator, with one row per person: the guide they get, or why none
 */
export interface WeeklyGuideRouteOptions {
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  /** WEEKLY_GUIDE_MAIL. */
  enabled: boolean;
  hebrew: boolean;
  portalOrigin: string | undefined;
  pepper: string;
  tracking: ServerEvents | null;
  /** `invoicingForAll` and `agentAccessForAll` come with the request, as everywhere. */
  features: Omit<GuideFeatureSwitches, 'invoicingForAll' | 'agentAccessForAll'>;
  /** Production: refuse a real operator run whose links would point at a loopback origin. */
  refuseLoopbackLinks: boolean;
}

const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function weeklyGuideRoutes(options: WeeklyGuideRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const { portalOrigin, features, refuseLoopbackLinks, ...rest } = options;

  const run = (requestUrl: string, now: Date, dryRun: boolean, switches: Pick<GuideFeatureSwitches, 'invoicingForAll' | 'agentAccessForAll'>) => {
    const origin = setupLinkOrigin(portalOrigin, requestUrl).replace(/\/+$/, '');
    if (!dryRun && refuseLoopbackLinks && LOOPBACK.test(origin)) {
      throw new ApiError('LINK_ORIGIN_LOOPBACK', 'These mails would link to a local address; set PORTAL_ORIGIN or call the service by its public URL', { origin });
    }
    return runWeeklyGuide({ ...rest, now, origin, dryRun, features: { ...features, ...switches } });
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/weekly-guide/send',
      tags: ['Operator'],
      summary: 'The weekly guide mail (Cloud Scheduler, Sundays, MUT-2053)',
      description:
        'Mails each owner who said yes to marketing email, and did not turn the weekly guide off, the next guide about a feature they do not use yet. Once per person and ISO week (Asia/Jerusalem), never the same feature twice. ' +
        'Not in the account’s first 7 days, to someone who never signed in, or within 7 days of a product-news mail. Mails nobody while WEEKLY_GUIDE_MAIL is off or the order is not approved; `skipped` says why. `incomplete` means the next run continues. Counts only.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: WeeklyGuideSummarySchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        503: errorResponse('JOBS_NOT_CONFIGURED'),
      },
    }),
    async (c) => c.json((await run(c.req.url, c.get('now')(), false, { invoicingForAll: c.get('invoicingForAll'), agentAccessForAll: c.get('agentAccessForAll') })).summary, 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/weekly-guide/send',
      tags: ['Admin'],
      summary: 'Run the weekly guide mail now, or see who it would mail (MUT-2053)',
      description: 'The same run as the job, with one row per active account: the guide it gets, or why none. No address. `dryRun` mails and writes nothing, and looks at everyone also while the mail is off. In production a real run whose links would point at a local address is refused (409 LINK_ORIGIN_LOOPBACK).',
      security: [{ adminToken: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: TrialMailRequestSchema } } } },
      responses: {
        200: { description: 'The run', content: { 'application/json': { schema: WeeklyGuideRunSchema } } },
        401: errorResponse('Missing or invalid admin token'),
        409: errorResponse('LINK_ORIGIN_LOOPBACK'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => c.json(await run(c.req.url, c.get('now')(), c.req.valid('json').dryRun, { invoicingForAll: c.get('invoicingForAll'), agentAccessForAll: c.get('agentAccessForAll') }), 200),
  );
  return app;
}
