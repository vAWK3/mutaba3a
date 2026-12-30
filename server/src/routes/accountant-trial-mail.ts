import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv } from '../auth/middleware.js';
import { runAccountantTrialMail } from '../billing/accountant-trial-mail.js';
import { trialMailLinks } from '../billing/trial-mail.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { LedgerStore } from '../repositories/ports.js';
import { AccountantTrialMailSummarySchema, ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-1355 (epic MUT-1351, ADR-469): the daily end-of-trial notices for after-pilot trials an accountant gave
 * (billing/accountant-trial-mail.ts). Cloud Scheduler, X-Job-Token, counts only. 404 while ACCOUNTANT_TRIALS is off.
 * Links use the portal's origin (PORTAL_ORIGIN), else the host the request came to, as every other mail does.
 */
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function accountantTrialMailRoutes(options: { store: LedgerStore; mailer: Mailer; logger: Logger; push: PushService | null; portalOrigin: string | undefined; enabled: boolean; paymentsOpen?: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/billing/accountant-trial-mail',
      tags: ['Billing'],
      summary: 'Daily end-of-trial notices for trials accountants gave (Cloud Scheduler)',
      description:
        'MUT-1355 (ADR-469). Mails, and pushes to the phones of, each person whose after-pilot accountant trial ends within 3 days (Asia/Jerusalem) or ended in the last 3: ' +
        'Subscribe to keep the plan, or "you are on Starter". Each stage once per trial grant; a person who pays, or whom another live grant covers, is skipped. ' +
        'Answers counts only. 404 while ACCOUNTANT_TRIALS is off. Additive since 1.324.0-mut1352.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: AccountantTrialMailSummarySchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('ACCOUNTANT_TRIALS is off'),
        503: errorResponse('JOBS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const origin = setupLinkOrigin(options.portalOrigin, c.req.url);
      const { summary } = await runAccountantTrialMail({ paymentsOpen: options.paymentsOpen === true, store: options.store, mailer: options.mailer, push: options.push, logger: options.logger, now: c.get('now')(), subscribeLink: trialMailLinks(origin).subscribe, dryRun: false });
      return c.json(summary, 200);
    },
  );
  return app;
}
