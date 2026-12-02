import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { personSession } from '../auth/middleware.js';
import { requestClientIp } from '../auth/sessions.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { activePartner, ensureLink, joinUrl, linkForCode, type PartnerProgramConfig } from '../partners/program.js';
import { runReferralSweep } from '../partners/sweep.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore, ReferralCounts } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, JoinCodeCheckSchema, PartnerViewSchema, ReferralSweepSummarySchema } from '../schemas.js';

/**
 * MUT-580 (epic MUT-579, ADR-374): the partner's side and the public code check.
 *
 *   GET  /v1/partner                    the partner's own link and referral counts; 404 unless he is an active partner
 *   GET  /v1/join/{code}                public: whether a /join code opens a partner's link now ({valid} only)
 *   POST /jobs/v1/partners/referral-sweep   daily: SIGNED_UP referrals past 90 days with no payment → EXPIRED
 *
 * PARTNER_PROGRAM off: /v1/partner and the job answer 404 (the dark-launch table and the job's own check); /v1/join
 * answers {valid:false}, so the /join page falls back to plain sign-up.
 */
export const PARTNER_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/partner']);
export const PARTNER_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/partner']);

export interface PartnerRouteOptions {
  store: LedgerStore;
  /** The base store: the public check and the job run beneath the guard. */
  baseStore: LedgerStore;
  settings: SessionSettings;
  config: PartnerProgramConfig;
  /** The public check's budget per client address (the sign-in limiter, under its own key). */
  ipLimiter: RateLimiter;
  logger: Logger;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const CodeParam = z.object({ code: z.string().max(32).openapi({ param: { name: 'code', in: 'path' }, example: '7K3QW9XH2M' }) });

/** The API's counts, from the store's by-status map. */
export function referralCountsView(counts: ReferralCounts) {
  return { signedUp: counts.SIGNED_UP, paying: counts.PAYING, expired: counts.EXPIRED, void: counts.VOID };
}

export function partnerRoutes(options: PartnerRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, settings, config, ipLimiter, logger } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/partner',
      tags: ['Partners'],
      summary: 'Your partner link and how many people it brought, by status (MUT-580)',
      description: 'Only for an active partner (the `partner_program` feature, PARTNER_PROGRAM on); everyone else gets 404. The link is made on the first read. No names and no amounts.',
      security: [{ session: [] }, { deviceSession: [] }],
      responses: {
        200: { description: 'The link and the counts', content: { 'application/json': { schema: PartnerViewSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not a partner, or the partner program is off'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      if (!(await activePartner(store, config, user.id))) throw new ApiError('NOT_FOUND', 'Not found');
      const now = c.get('now')();
      const [link, counts] = await Promise.all([ensureLink(store, user.id, now), store.partners.countsFor(user.id)]);
      const origin = setupLinkOrigin(settings.portalOrigin, c.req.url);
      return c.json({ link: { code: link.code, url: joinUrl(origin, link.code) }, counts: referralCountsView(counts) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/join/{code}',
      tags: ['Partners'],
      summary: 'Whether a partner code opens a link now (public; never names the partner) (MUT-580)',
      description: 'The /join page asks before it keeps the code for sign-up. `valid: false` for an unknown, rotated or malformed code, a partner who is no longer one, and while the partner program is off. Budget: the sign-in limiter per client address.',
      security: [],
      request: { params: CodeParam },
      responses: {
        200: { description: 'Valid or not', content: { 'application/json': { schema: JoinCodeCheckSchema } } },
        429: errorResponse('RATE_LIMITED: this client asked too often; details.retryAfterSeconds'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const ip = requestClientIp((name) => c.req.header(name), settings);
      const budget = await ipLimiter.check(`partner-join:${ip}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many requests; try again later', { retryAfterSeconds: budget.retryAfterSeconds });
      }
      const link = await linkForCode(baseStore, config, c.req.valid('param').code);
      return c.json({ valid: link !== null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/partners/referral-sweep',
      tags: ['Partners'],
      summary: 'Daily: referrals with no first payment 90 days after they began become EXPIRED (Cloud Scheduler) (MUT-580)',
      description: 'Bounded batches; a second run the same day moves nothing more. 404 while PARTNER_PROGRAM is off, after the job token.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: ReferralSweepSummarySchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('The partner program is off on this server'),
        503: errorResponse('JOBS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      if (!config.on) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await runReferralSweep(baseStore, c.get('now')());
      logger.info({ job: 'partner-referral-sweep', ...summary }, 'partner referrals swept');
      return c.json(summary, 200);
    },
  );

  return app;
}
