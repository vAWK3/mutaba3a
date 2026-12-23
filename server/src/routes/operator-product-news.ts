import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { operatorStepUpUntil } from '../auth/step-up.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { approvalProblems } from '../email/product-news.js';
import type { ServerEvents } from '../analytics/server-events.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { byLabelOf } from '../operator/actor.js';
import { issueView } from '../product-news/view.js';
import { runProductNewsSend } from '../product-news/run.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProductNewsDraftRequestSchema, ProductNewsIssueSchema, ProductNewsListSchema, ProductNewsMonthParamSchema, ProductNewsRunSchema } from '../schemas.js';

/**
 * MUT-1233 (epic MUT-1222): Operator › Product news. The month's draft (the release scribe pastes it from the Done tickets),
 * its preview per language, Approve and Send. Behind the /v1 authenticate() and the operator gate (non-operator 404; every write
 * needs the operator's passkey step-up), on the unguarded base store.
 *
 *   GET  /v1/operator/product-news                  the issues (newest month first), the flag, when the step-up lapses
 *   PUT  /v1/operator/product-news/{month}          save the draft (an approved one goes back to draft; a sent one is refused)
 *   POST /v1/operator/product-news/{month}/approve  DRAFT → APPROVED (Arabic and English needed)
 *   POST /v1/operator/product-news/{month}/send     send an APPROVED month (the same run as the job route; idempotent per month)
 */
export const OPERATOR_PRODUCT_NEWS_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/operator/product-news',
  'PUT /v1/operator/product-news/:month',
  'POST /v1/operator/product-news/:month/approve',
  'POST /v1/operator/product-news/:month/send',
]);

const SESSION = [{ session: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export interface OperatorProductNewsOptions {
  store: LedgerStore;
  mailer: Mailer;
  logger: Pick<Logger, 'info' | 'warn'>;
  /** PRODUCT_NEWS_MAIL. */
  enabled: boolean;
  /** PRODUCT_NEWS_HEBREW. */
  hebrew: boolean;
  portalOrigin: string | undefined;
  pepper: string;
  /** MAIL_LINK_TRACKING: where the measured send is told; null = off. */
  tracking: ServerEvents | null;
}

export function operatorProductNewsRoutes(options: OperatorProductNewsOptions): OpenAPIHono<AppEnv> {
  const { store, logger } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/product-news',
      tags: ['Operator'],
      summary: 'The monthly product-news issues with their preview per language (MUT-1233)',
      description: 'Newest month first. `enabled` is PRODUCT_NEWS_MAIL: while false a Send sends nothing. `preview` is what each language’s mail will say. Additive since MUT-1233.',
      security: SESSION,
      responses: {
        200: { description: 'The issues', content: { 'application/json': { schema: ProductNewsListSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not an operator'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const issues = await store.productNews.list();
      return c.json({ enabled: options.enabled, hebrew: options.hebrew, stepUpUntil: operatorStepUpUntil(personSession(c).session, now)?.toISOString() ?? null, issues: issues.map(issueView) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/product-news/{month}',
      tags: ['Operator'],
      summary: 'Save the month’s draft: a subject and a Markdown body per language (MUT-1233)',
      description: 'Creates the month’s issue or replaces its text. An approved issue that is edited goes back to draft (what is sent is what was approved). A sent issue answers 409 PRODUCT_NEWS_SENT. Needs the operator step-up.',
      security: SESSION,
      request: { params: ProductNewsMonthParamSchema, body: { required: true, content: { 'application/json': { schema: ProductNewsDraftRequestSchema } } } },
      responses: {
        200: { description: 'The issue', content: { 'application/json': { schema: ProductNewsIssueSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('CROSS_SITE_REQUEST or RECENT_SIGN_IN_REQUIRED'),
        404: errorResponse('Not an operator'),
        409: errorResponse('PRODUCT_NEWS_SENT'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { month } = c.req.valid('param');
      const { subject, body, features } = c.req.valid('json');
      const { issue, saved } = await store.productNews.saveDraft({ month, subject, body, features, at: c.get('now')() });
      if (!saved) throw new ApiError('PRODUCT_NEWS_SENT', 'This month was already sent');
      logger.info({ requestId: c.get('requestId'), month, event: 'product_news_saved', by: byLabelOf({ kind: 'operator', userId: c.get('identity').user.id }, 'admin') }, 'product news draft saved');
      return c.json(issueView(issue), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/product-news/{month}/approve',
      tags: ['Operator'],
      summary: 'Approve the month’s draft for sending (MUT-1233)',
      description: 'Needs a subject and a body in Arabic and in English (Hebrew optional, but not half written); otherwise 422 PRODUCT_NEWS_INCOMPLETE. Idempotent. Records who and when. Needs the operator step-up.',
      security: SESSION,
      request: { params: ProductNewsMonthParamSchema },
      responses: {
        200: { description: 'The issue', content: { 'application/json': { schema: ProductNewsIssueSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('CROSS_SITE_REQUEST or RECENT_SIGN_IN_REQUIRED'),
        404: errorResponse('Not an operator, or no draft for that month'),
        422: errorResponse('PRODUCT_NEWS_INCOMPLETE'),
      },
    }),
    async (c) => {
      const { month } = c.req.valid('param');
      const existing = await store.productNews.get(month);
      if (!existing) throw new ApiError('NOT_FOUND', 'No draft for that month');
      const problems = approvalProblems(existing);
      if (existing.status === 'DRAFT' && problems.length > 0) throw new ApiError('PRODUCT_NEWS_INCOMPLETE', 'Write the subject and body in Arabic and English first', { problems });
      const by = byLabelOf({ kind: 'operator', userId: c.get('identity').user.id }, 'admin');
      const result = await store.productNews.approve(month, by, c.get('now')());
      if (!result) throw new ApiError('NOT_FOUND', 'No draft for that month');
      if (result.changed) logger.info({ requestId: c.get('requestId'), month, event: 'product_news_approved', by }, 'product news approved');
      return c.json(issueView(result.issue), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/product-news/{month}/send',
      tags: ['Operator'],
      summary: 'Send the month’s approved issue to everyone who has not turned Product news off (MUT-1233)',
      description:
        'The same run as POST /jobs/v1/product-news/send, for one month. Sends nothing (`status: skipped`, with a `reason`) unless PRODUCT_NEWS_MAIL is on, the month has a draft, that draft is approved and it was not already sent; a second Send is a no-op. ' +
        'Counts only. `incomplete`: the day’s mail cap, a failure or the time budget stopped it; Send again to continue (nobody gets it twice). Needs the operator step-up.',
      security: SESSION,
      request: { params: ProductNewsMonthParamSchema },
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: ProductNewsRunSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('CROSS_SITE_REQUEST or RECENT_SIGN_IN_REQUIRED'),
        404: errorResponse('Not an operator'),
      },
    }),
    async (c) => {
      const { month } = c.req.valid('param');
      const summary = await runProductNewsSend({
        store,
        mailer: options.mailer,
        logger,
        now: c.get('now')(),
        month,
        enabled: options.enabled,
        hebrew: options.hebrew,
        origin: setupLinkOrigin(options.portalOrigin, c.req.url),
        pepper: options.pepper,
        tracking: options.tracking,
      });
      logger.info({ requestId: c.get('requestId'), month, event: 'product_news_send', by: byLabelOf({ kind: 'operator', userId: c.get('identity').user.id }, 'admin'), status: summary.status, reason: summary.reason }, 'product news send');
      return c.json(summary, 200);
    },
  );

  return app;
}
