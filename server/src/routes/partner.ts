import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { renderSVG } from 'uqr';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { personSession } from '../auth/middleware.js';
import { requestClientIp } from '../auth/sessions.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { CURRENT_PARTNER_TERMS, partnerTermsAccepted, partnerTermsStatusOf } from '../partners/terms.js';
import { activePartner, ensureLink, joinUrl, linkForCode, type PartnerProgramConfig } from '../partners/program.js';
import { runReferralSweep } from '../partners/sweep.js';
import { partnerClientsOf } from '../partners/view.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore, ReferralCounts } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, JoinCodeCheckSchema, PartnerTermsAcceptRequestSchema, PartnerTermsStatusSchema, PartnerViewSchema, ReferralSweepSummarySchema } from '../schemas.js';

/**
 * MUT-580 (epic MUT-579, ADR-374): the partner's side and the public code check.
 *
 *   GET  /v1/partner                    the partner's terms state, and once accepted his link, counts, named clients (MUT-583) and others; 404 unless he is an active partner
 *   POST /v1/partner/terms              accept the current partner terms (MUT-585); idempotent; 409 TERMS_NOT_FINAL while a draft (MUT-1065)
 *   GET  /v1/partner-terms              public: the current partner terms' version and status, DRAFT or FINAL (MUT-1065)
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
      summary: 'Your partner link, the people it brought, and the ones you may name (MUT-580, MUT-583)',
      description:
        'Only for an active partner (the `partner_program` feature, PARTNER_PROGRAM on); everyone else gets 404. Until the current partner terms are accepted only the terms state answers. Then: the link (made on the first read), the counts (signed up, in trial, paying now, ever paid, stopped; every non-VOID referral of any source), `named` (only referees who share a book with you through an active accountant grant: the shared profile’s name, never an email) and `othersCount`. No amounts.',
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
      const latest = await store.partners.latestTerms(user.id);
      const termsAccepted = partnerTermsAccepted(latest?.termsVersion ?? null);
      // MUT-1065: whether the version is in force; while a draft the card shows no Accept.
      const termsFinal = partnerTermsStatusOf(await store.partners.termsStatus(CURRENT_PARTNER_TERMS.version)).state === 'FINAL';
      // MUT-583: the version he accepted last (null: never), so the card can say "Updated terms" to a returning partner.
      const base = { termsAccepted, termsVersion: CURRENT_PARTNER_TERMS.version, acceptedTermsVersion: latest?.termsVersion ?? null, termsFinal };
      // MUT-585 / MUT-583: the link, the counts and the names are shown (and the link made) only after the current terms are accepted.
      if (!termsAccepted) return c.json(base, 200);
      const [link, clients] = await Promise.all([ensureLink(store, user.id, now), partnerClientsOf(store, user.id, now)]);
      const origin = setupLinkOrigin(settings.portalOrigin, c.req.url);
      const url = joinUrl(origin, link.code);
      // MUT-583: the QR comes from the server's renderer (the 2FA one, uqr), so the portal needs no QR library; the
      // portal draws it on a white plate and rasterises it for Download QR.
      return c.json({ ...base, link: { code: link.code, url, qrSvg: renderSVG(url) }, ...clients }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/partner/terms',
      tags: ['Partners'],
      summary: 'Accept the current partner terms (MUT-585)',
      description:
        'Records the acceptance of the current version (the evidence: version, locale shown, text fingerprint, client release, time). Idempotent. A version other than the current one is refused with TERMS_VERSION_STALE; details.current names it. While the operator has not made the version final, 409 TERMS_NOT_FINAL and nothing is written (MUT-1065). 404 unless he is an active partner.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { content: { 'application/json': { schema: PartnerTermsAcceptRequestSchema } }, required: true } },
      responses: {
        200: { description: 'Accepted', content: { 'application/json': { schema: z.object({ termsVersion: z.string() }).openapi('PartnerTermsAccepted') } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not a partner, or the partner program is off'),
        409: errorResponse('TERMS_VERSION_STALE: termsVersion is not the current partner terms; details.current names it. TERMS_NOT_FINAL: the terms are still a draft'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      if (!(await activePartner(store, config, user.id))) throw new ApiError('NOT_FOUND', 'Not found');
      const body = c.req.valid('json');
      if (body.termsVersion !== CURRENT_PARTNER_TERMS.version) throw new ApiError('TERMS_VERSION_STALE', 'The partner terms changed; read the current version and accept it', { current: CURRENT_PARTNER_TERMS.version });
      // MUT-1065: nobody accepts a text that says "not in force". The store checks again under the version's lock.
      const notFinal = () => new ApiError('TERMS_NOT_FINAL', 'The partner terms are not in force yet', { version: CURRENT_PARTNER_TERMS.version });
      if (partnerTermsStatusOf(await store.partners.termsStatus(CURRENT_PARTNER_TERMS.version)).state !== 'FINAL') throw notFinal();
      const saved = await store.partners.acceptTerms({ userId: user.id, termsVersion: CURRENT_PARTNER_TERMS.version, locale: body.locale, textSha256: CURRENT_PARTNER_TERMS.sha256[body.locale], clientRelease: body.clientRelease ?? null, at: c.get('now')(), requireFinal: true });
      if (saved.notFinal) throw notFinal();
      return c.json({ termsVersion: CURRENT_PARTNER_TERMS.version }, 200);
    },
  );

  // MUT-1065: the website's /partner-terms (another origin) shows the draft line or "In force from" from this answer, so
  // making the terms final needs no deploy. Public and readable from any site, like GET /v1/self-service: it names no
  // account, no credentials are allowed, and the request stays CORS-simple. Answers with the program off too (a DRAFT).
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/partner-terms',
      tags: ['Partners'],
      summary: 'Whether the current partner terms are in force (public) (MUT-1065)',
      description: 'DRAFT until the operator makes the version final in the console; then FINAL with `finalAt`. The text itself is the website’s file for `version`, pinned by sha256.',
      security: [],
      responses: { 200: { description: 'The status', content: { 'application/json': { schema: PartnerTermsStatusSchema } } } },
    }),
    async (c) => {
      const status = partnerTermsStatusOf(await baseStore.partners.termsStatus(CURRENT_PARTNER_TERMS.version));
      c.header('Access-Control-Allow-Origin', '*');
      c.header('Cache-Control', 'no-store');
      return c.json({ version: status.version, state: status.state, finalAt: status.finalAt?.toISOString() ?? null }, 200);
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
