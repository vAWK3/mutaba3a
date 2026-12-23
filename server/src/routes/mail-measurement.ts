import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { ServerEvents } from '../analytics/server-events.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { requestClientIp } from '../auth/sessions.js';
import { readLinkToken } from '../email/mail-links.js';
import { CONVERSION_DAYS, recordMailClick, runMailConversions } from '../email/mail-measurement.js';
import type { Logger } from '../logger.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, MailConversionRunSchema, MailLinkTargetSchema, OperatorMailListSchema } from '../schemas.js';

/**
 * MUT-2052 (epic MUT-2048, ADR-745): campaign mail, measured. On the unguarded store: none of these acts for a profile.
 *
 *   POST /v1/mail-links/{token}          public; the portal's `/go/<token>` page (and the app) asks where the link leads
 *   POST /jobs/v1/mail/conversions       daily, the job token: who used the feature within 7 days
 *   GET  /v1/operator/mail               Operator › Mail, behind the operator gate: one row per mail and campaign
 *
 * With MAIL_LINK_TRACKING off a link still leads where it should, and nothing is recorded or checked.
 */
export const OPERATOR_MAIL_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operator/mail']);
/** Opens per client address per minute that are recorded; over it the link still works. */
export const MAIL_LINKS_PER_MINUTE = 60;

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const TokenParamSchema = z.object({ token: z.string().min(1).openapi({ param: { name: 'token', in: 'path' }, description: 'The last part of the mail’s `/go/<token>` link.' }) });

export interface MailMeasurementRouteOptions {
  store: LedgerStore;
  settings: SessionSettings;
  limiter: RateLimiter;
  events: ServerEvents;
  logger: Pick<Logger, 'info' | 'warn'>;
  /** MAIL_LINK_TRACKING. */
  tracking: boolean;
}

export function mailMeasurementRoutes(options: MailMeasurementRouteOptions): OpenAPIHono<AppEnv> {
  const { store, settings, events, logger, tracking } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-links/{token}',
      tags: ['Mail'],
      summary: 'Where a mail’s link leads (MUT-2052)',
      description:
        'Public. Answers the portal path to open, always 200: the link’s own path (also when its signature does not hold), or `/` when it is not a path of the portal. ' +
        'A valid link’s first open is recorded once, unless MAIL_LINK_TRACKING is off or the address asks too often. The phone calls it when `/go/<token>` opens the app.',
      security: [],
      request: { params: TokenParamSchema },
      responses: { 200: { description: 'The path to open', content: { 'application/json': { schema: MailLinkTargetSchema } } } },
    }),
    async (c) => {
      const now = c.get('now')();
      const { path, click } = readLinkToken(settings.pepper, c.req.valid('param').token);
      if (tracking && click) {
        // The reader is on their way to a page: whatever goes wrong with the counting, they get there.
        try {
          const ip = requestClientIp((name) => c.req.header(name), settings);
          if ((await options.limiter.check(`mail-link:${ip}`, now)).allowed) await recordMailClick({ store, events }, click, now);
        } catch (err) {
          logger.warn({ err }, 'mail link click not recorded');
        }
      }
      c.header('Cache-Control', 'no-store');
      c.header('Referrer-Policy', 'no-referrer');
      return c.json({ path }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/mail/conversions',
      tags: ['Operator'],
      summary: 'Daily: which campaign mails led to their feature being used (Cloud Scheduler, MUT-2052)',
      description: `For each mail that teaches a feature and is at most ${CONVERSION_DAYS} days old: converted once the person uses it; older ones are closed. Does nothing while MAIL_LINK_TRACKING is off. Idempotent. Counts only.`,
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: MailConversionRunSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        503: errorResponse('JOBS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      if (!tracking) return c.json({ enabled: false, checked: 0, converted: 0, closed: 0, failed: 0 }, 200);
      return c.json({ enabled: true, ...(await runMailConversions({ store, events, logger }, c.get('now')())) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/mail',
      tags: ['Operator'],
      summary: 'What each campaign mail did (MUT-2052)',
      description: `Newest first, one row per mail and campaign of the last 13 months. \`clicked\` is people, not clicks. \`bounced\` and \`optedOut\` are the people whose address bounced or complained, or who stopped marketing mail from a mail, within ${CONVERSION_DAYS} days of it. Counts only.`,
      security: [{ session: [] }],
      responses: {
        200: { description: 'The campaigns', content: { 'application/json': { schema: OperatorMailListSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not an operator'),
      },
    }),
    async (c) => {
      const campaigns = await store.mailMeasurement.measurement(CONVERSION_DAYS);
      return c.json({ enabled: tracking, campaigns: campaigns.map(({ lastSentAt, ...row }) => ({ ...row, lastSentAt: lastSentAt.toISOString() })) }, 200);
    },
  );

  return app;
}
