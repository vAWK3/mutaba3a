import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { personSession } from '../auth/middleware.js';
import { requestClientIp } from '../auth/sessions.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { CURRENT_PARTNER_TERMS, partnerTermsAccepted } from '../partners/terms.js';
import { activePartner, ensureLink, joinUrl, linkForCode, type PartnerProgramConfig } from '../partners/program.js';
import { runReferralSweep } from '../partners/sweep.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore, ReferralCounts } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, JoinCodeCheckSchema, PartnerTermsAcceptRequestSchema, PartnerViewSchema, ReferralSweepSummarySchema } from '../schemas.js';

/**
 * MUT-580 (epic MUT-579, ADR-374): the partner's side and the public code check.
 *
 *   GET  /v1/partner                    the partner's terms state, and once accepted his link and referral counts; 404 unless he is an active partner
 *   POST /v1/partner/terms              accept the current partner terms (MUT-585); idempotent
 *   GET  /v1/join/{code}                public: whether a /join code opens a partner's link now ({valid} only)
 *   POST /jobs/v1/partners/referral-sweep   daily: SIGNED_UP referrals past 90 days with no payment → EXPIRED
 *
 * PARTNER_PROGRAM off: /v1/partner and the job answer 404 (the dark-launch table and the job's own check); /v1/join
 * answers {valid:false}, so the /join page falls back to plain sign-up.
 */
export const PARTNER_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/partner', 'POST /v1/partner/terms']);
export const PARTNER_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/partner', 'POST /v1/partner/terms']);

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
      const [latest, counts] = await Promise.all([store.partners.latestTerms(user.id), store.partners.countsFor(user.id)]);
      const termsAccepted = partnerTermsAccepted(latest?.termsVersion ?? null);
      const base = { termsAccepted, termsVersion: CURRENT_PARTNER_TERMS.version, counts: referralCountsView(counts) };
      // MUT-585: the link is shown, and made, only after the current terms are accepted.
      if (!termsAccepted) return c.json(base, 200);
      const link = await ensureLink(store, user.id, now);
      const origin = setupLinkOrigin(settings.portalOrigin, c.req.url);
      return c.json({ ...base, link: { code: link.code, url: joinUrl(origin, link.code) } }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/partner/terms',
      tags: ['Partners'],
      summary: 'Accept the current partner terms (MUT-585)',
      description: 'Records the acceptance of the current version (the evidence: version, locale shown, text fingerprint, client release, time). Idempotent. A version other than the current one is refused with TERMS_VERSION_STALE; details.current names it. 404 unless he is an active partner.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { content: { 'application/json': { schema: PartnerTermsAcceptRequestSchema } }, required: true } },
      responses: {
        200: { description: 'Accepted', content: { 'application/json': { schema: z.object({ termsVersion: z.string() }).openapi('PartnerTermsAccepted') } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not a partner, or the partner program is off'),
        409: errorResponse('TERMS_VERSION_STALE: termsVersion is not the current partner terms; details.current names it'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      if (!(await activePartner(store, config, user.id))) throw new ApiError('NOT_FOUND', 'Not found');
      const body = c.req.valid('json');
      if (body.termsVersion !== CURRENT_PARTNER_TERMS.version) throw new ApiError('TERMS_VERSION_STALE', 'The partner terms changed; read the current version and accept it', { current: CURRENT_PARTNER_TERMS.version });
      await store.partners.acceptTerms({ userId: user.id, termsVersion: CURRENT_PARTNER_TERMS.version, locale: body.locale, textSha256: CURRENT_PARTNER_TERMS.sha256[body.locale], clientRelease: body.clientRelease ?? null, at: c.get('now')() });
      return c.json({ termsVersion: CURRENT_PARTNER_TERMS.version }, 200);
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
