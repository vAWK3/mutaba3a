import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { ALL_PLAN_LOOKUP_KEYS } from '../billing/plans.js';
import { planCatalogsFrom } from '../billing/checkout.js';
import { OFFERS, type OfferCatalogs, type OfferEntry } from '../billing/offer.js';
import { mailOfferOf, pilotOfferOrNothing } from '../billing/offer-read.js';
import { runPilotEnd, type PilotEndMailRunOptions } from '../billing/pilot-end-job.js';
import type { CheckoutGateway } from '../billing/stripe/checkout-gateway.js';
import { StripeGatewayError } from '../billing/stripe/errors.js';
import type { Mailer } from '../email/ports.js';
import type { PushService } from '../push/service.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, PilotEndMailRunSchema, PilotEndMailSummarySchema, TrialMailRequestSchema } from '../schemas.js';

/**
 * MUT-1104 (ADR-388): the two doors to the daily pilot-end mail run (billing/pilot-end-job.ts), like the trial mail's.
 *
 *   POST /jobs/v1/billing/pilot-end    Cloud Scheduler, daily 09:30 Asia/Jerusalem, X-Job-Token: counts only
 *   POST /admin/v1/billing/pilot-end   the operator (`npm run billing:pilot-end-mail [-- --dry-run]`): counts and rows
 *
 * Runs on the unguarded store. PILOT_END off: the run answers 200 and mails nothing. Links use the portal's origin.
 */
export interface PilotEndMailRouteOptions {
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  portalOrigin: string | undefined;
  pepper: string;
  mailCap: { daily: number; securityReserve: number };
  budget: number;
  headroom: number;
  refuseLoopbackLinks: boolean;
  /** Where the per-tester offer is read from (cached); absent, the mails carry no offer. */
  checkout?: CheckoutGateway | null;
  offers?: readonly OfferEntry[];
  /** MUT-1215: the phone push for d7 and d1; absent = no push. */
  push?: PushService;
  /** ADR-811 (PAYMENTS_OPEN): absent = closed: the mails say the dates and offer nothing. */
  paymentsOpen?: boolean;
}

const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function pilotEndMailRoutes(options: PilotEndMailRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  const run = async (requestUrl: string, now: Date, dryRun: boolean) => {
    const origin = setupLinkOrigin(options.portalOrigin, requestUrl);
    if (!dryRun && options.refuseLoopbackLinks && LOOPBACK.test(origin)) {
      throw new ApiError('LINK_ORIGIN_LOOPBACK', 'These mails would link to a local address; set PORTAL_ORIGIN or call the service by its public URL', { origin });
    }
    let catalogs: OfferCatalogs | null | undefined;
    const offerFor: PilotEndMailRunOptions['offerFor'] = async (plan, endsAt) => {
      if (!options.checkout) return null;
      if (catalogs === undefined) {
        try {
          catalogs = { legacy: { ILS: null, USD: null }, plans: planCatalogsFrom(await options.checkout.pricesByLookupKey(ALL_PLAN_LOOKUP_KEYS)) };
        } catch (err) {
          if (!(err instanceof StripeGatewayError)) throw err;
          options.logger.warn({ code: err.code, type: err.type }, 'pilot-end mail: prices unavailable; no offer in the mails');
          catalogs = null;
        }
      }
      if (!catalogs) return null;
      const offer = await pilotOfferOrNothing(options.checkout, options.offers ?? OFFERS, plan, 'year', catalogs, { endsAt }, now, false, options.logger, 'pilot-end-mail');
      return offer ? mailOfferOf(offer) : null;
    };
    return runPilotEnd({ store: options.store, mailer: options.mailer, logger: options.logger, now, origin, pepper: options.pepper, mailCap: options.mailCap, budget: options.budget, headroom: options.headroom, dryRun, paymentsOpen: options.paymentsOpen === true, offerFor, ...(options.push ? { push: options.push } : {}) });
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/billing/pilot-end',
      tags: ['Billing'],
      summary: 'Daily pilot-end mails (Cloud Scheduler)',
      description:
        'Mails each person told about a pilot that is ending (the creator and the owners of their businesses) the mail for the stage the pilot is in: ' +
        '30, 14, 7 and 1 days before the end, on the last day, and when the 7-day grace runs out. Each stage once per person; a second run sends nothing new. ' +
        'Nothing after the creator pays or the pilot is revoked. Inside its own budget and headroom of the daily mail cap. Answers counts only; with PILOT_END off it mails nothing.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: PilotEndMailSummarySchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        503: errorResponse('JOBS_NOT_CONFIGURED'),
      },
    }),
    async (c) => c.json((await run(c.req.url, c.get('now')(), false)).summary, 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/billing/pilot-end',
      tags: ['Admin'],
      summary: 'Run the pilot-end mails now, or see who they would mail',
      description:
        'The same run as the daily job, for the operator, with one row per person: their stage, and whether they are mailed or why not ' +
        '(paid, revoked, covered, not-in-stage, already-sent, one-per-day, topic-off, suppressed, budget, headroom). `dryRun` mails and records nothing. ' +
        'In production a real run whose links would point at a local address is refused (409 LINK_ORIGIN_LOOPBACK).',
      security: [{ adminToken: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: TrialMailRequestSchema } } } },
      responses: {
        200: { description: 'The run', content: { 'application/json': { schema: PilotEndMailRunSchema } } },
        401: errorResponse('Missing or invalid admin token'),
        409: errorResponse('LINK_ORIGIN_LOOPBACK'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => c.json(await run(c.req.url, c.get('now')(), c.req.valid('json').dryRun), 200),
  );

  return app;
}
