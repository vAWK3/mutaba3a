import { createHash } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import type { Catalog } from '../billing/checkout.js';
import { firstAmountsOf, OFFERS, type OfferCatalogs, type OfferEntry } from '../billing/offer.js';
import { launchOfferFor } from '../billing/offer-read.js';
import { NO_BILLING_TAXES, type BillingTaxes } from '../billing/jurisdictions/index.js';
import { LIMIT_FIELDS, PUBLIC_PLANS } from '../billing/plan-limits.js';
import { limitsViewOf } from '../billing/plan-limits-store.js';
import { SUITE_CATALOG } from '../billing/engine/catalog.js';
import { dayOf } from '../billing/engine/contract/calendar.js';
import { FREE_PLAN, PLAN_NAMES, PLANS_ON_SALE, type PlanName } from '../billing/plans.js';
import type { CheckoutGateway } from '../billing/stripe/checkout-gateway.js';
import { NO_CATALOG, planCatalogsOrNothing } from '../billing/yearly-switch-line.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, PlanLimitsSchema } from '../schemas.js';
import { SESSION_ONLY } from './billing.js';

/**
 * MUT-950 (epic MUT-949): what each plan includes, as data. The phone, the portal's pricing and Billing, the website and
 * the terms text fill their numbers from here (MUT-952..954).
 *
 *   GET  /v1/plans                      public: every plan's limits in force and the changes announced but not yet in force
 *   POST /v1/billing/plan-limits-seen   a signed-in person has seen the changes announced up to `through` (a notice and a
 *                                       congratulations show once; the cursor is the person's, not the device's)
 */
export const PLANS_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['POST /v1/billing/plan-limits-seen']);

/** The response may be shared by caches for this long: a change shows within a minute here, matching the store's cache. */
const PUBLIC_MAX_AGE_SECONDS = 60;

const LimitFieldSchema = z.enum(LIMIT_FIELDS);

const PricePairSchema = z.object({ month: z.number().int().nonnegative(), year: z.number().int().nonnegative() });

/** MUT-365: a plan's list prices per currency, minor units, before VAT (Stripe adds VAT at Checkout). */
const PublicPlanPricesSchema = z
  .object({ ILS: PricePairSchema.nullable(), USD: PricePairSchema.nullable() })
  .openapi('PublicPlanPrices', { description: 'Minor units, before VAT. A currency without both prices in the catalog is null.' });

/** MUT-365 (MUT-525, ADR-340): the launch offer on a plan's yearly price while its coupon runs and plans are on sale. */
const PublicPlanLaunchSchema = z
  .object({
    id: z.string(),
    percentOff: z.number().positive().max(100),
    endsAt: z.string().datetime().openapi({ description: 'The last moment a new Checkout gets it (an hour before the coupon’s redeem-by).' }),
    firstYear: z.object({ ILS: z.number().int().nonnegative().nullable(), USD: z.number().int().nonnegative().nullable() }).openapi({ description: 'The first year after the coupon, minor units before VAT; null where that currency is not sold.' }),
  })
  .openapi('PublicPlanLaunch');

const PublicPlansSchema = z
  .object({
    plans: z.array(
      z.object({
        plan: z.enum(PUBLIC_PLANS),
        onSale: z.boolean().openapi({ description: 'MUT-2630: whether a person can start on this plan today (Starter, and `solo`, sold per business). The others are closed.' }),
        limits: PlanLimitsSchema,
        scheduled: z.array(z.object({ field: LimitFieldSchema, value: z.number().int(), effectiveFrom: z.string().datetime() })).openapi({ description: 'Announced changes, soonest first. A decrease lists here until the first of next month.' }),
        prices: PublicPlanPricesSchema.nullable().openapi({ description: 'MUT-365: null for Starter, and for every plan while the catalog cannot be read.' }),
        launch: PublicPlanLaunchSchema.nullable().openapi({ description: 'MUT-365: null for Starter, when no launch coupon runs, or while plans are not on sale.' }),
      }),
    ),
    vatRates: z.array(z.object({ country: z.string().length(2), percent: z.number() })).openapi({ description: 'MUT-2740: the countries whose tax this server adds on top of its prices; empty when none.' }),
  })
  .openapi('PublicPlans');

export interface PlansRouteOptions {
  /** Stripe's catalog and coupons (cached by the gateway); null on a server without Stripe: no prices. */
  checkout: CheckoutGateway | null;
  /** MUT-2740: the country taxes added on top. Public, so billing:tax-remove can compare its setting with the server's. */
  taxes?: BillingTaxes;
  /** PLAN_CHECKOUT: the launch offer shows only while someone could take it. */
  planSales: boolean;
  /** ADR-811 (PAYMENTS_OPEN): absent, no paid plan has a price here, so the website shows no price section. */
  paymentsOpen?: boolean;
  offers?: readonly OfferEntry[];
  logger: Pick<Logger, 'warn' | 'error'>;
}

type PublicPrices = z.infer<typeof PublicPlanPricesSchema>;
type PublicLaunch = z.infer<typeof PublicPlanLaunchSchema>;

const NO_PRICES: { prices: Record<PlanName, PublicPrices | null>; launches: Record<PlanName, PublicLaunch | null> } = {
  prices: { solo: null, business: null, firm: null },
  launches: { solo: null, business: null, firm: null },
};

/** MUT-2630: the per-business price in force today in the vendored catalog (before VAT); null without both intervals. */
function catalogPricesOf(plan: PlanName, now: Date): PublicPrices | null {
  const day = dayOf(now);
  const prices = SUITE_CATALOG.apps.flatMap((a) => a.lines).find((l) => l.line === `mtb3a.${plan}`)?.prices ?? [];
  const inForce = (currency: 'ILS' | 'USD', interval: 'month' | 'year') => prices.find((p) => p.currency === currency && p.interval === interval && p.from <= day && (p.to === undefined || day <= p.to))?.amountMinor;
  const pair = (currency: 'ILS' | 'USD') => {
    const month = inForce(currency, 'month');
    const year = inForce(currency, 'year');
    return month === undefined || year === undefined ? null : { month, year };
  };
  const result = { ILS: pair('ILS'), USD: pair('USD') };
  return result.ILS || result.USD ? result : null;
}

/** MUT-365: the paid plans' prices and launch offers; a Stripe failure hides them, never the read. */
async function pricesAndLaunches(options: PlansRouteOptions | undefined, now: Date, requestId: string): Promise<typeof NO_PRICES> {
  if (!options?.checkout || !options.paymentsOpen) return NO_PRICES;
  const plans = await planCatalogsOrNothing(options.checkout, options.logger, requestId);
  if (!plans) return NO_PRICES;
  const catalogs: OfferCatalogs = { legacy: NO_CATALOG, plans };
  const result = { prices: { ...NO_PRICES.prices }, launches: { ...NO_PRICES.launches } };
  for (const plan of PLAN_NAMES) {
    const catalog = plans[plan];
    result.prices[plan] = catalog.ILS || catalog.USD ? { ILS: pairOf(catalog.ILS), USD: pairOf(catalog.USD) } : null;
    if (!options.planSales) continue;
    const offer = await launchOfferFor(options.checkout, options.offers ?? OFFERS, plan, 'year', catalogs, now, false, options.logger, requestId);
    result.launches[plan] = offer ? { id: offer.id, percentOff: offer.percentOff, endsAt: offer.endsAt.toISOString(), firstYear: firstAmountsOf(offer, catalog) } : null;
  }
  return result;
}

function pairOf(pair: Catalog['ILS']) {
  return pair ? { month: pair.month.unitAmount, year: pair.year.unitAmount } : null;
}

const PlanLimitsSeenRequestSchema = z.object({ through: z.string().datetime().openapi({ description: 'The `announcedAt` of the latest notice the person was shown.' }) }).strict().openapi('PlanLimitsSeenRequest');
const PlanLimitsSeenSchema = z.object({ seenAt: z.string().datetime() }).openapi('PlanLimitsSeen');

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function plansRoutes(store: Pick<LedgerStore, 'planLimits'>, options?: PlansRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/plans',
      tags: ['Plans'],
      summary: 'What each plan includes: its limits in force and the changes announced',
      description:
        'MUT-950: public, no session. Cached for 60 seconds (`Cache-Control`, `ETag`; ' +
        'a matching `If-None-Match` is 304). A limit increase is in `limits` at once; a decrease stays in `scheduled` until the first of the next Asia/Jerusalem month, then moves into `limits`. ' +
        'MUT-365: each paid plan’s list `prices` from the Stripe catalog (before VAT, whether or not plans are on sale) and, while plans are on sale, ' +
        'its yearly `launch` offer while the coupon runs; a Stripe failure makes them null rather than failing the read. ' +
        'CORS-open (`Access-Control-Allow-Origin: *`, no credentials) for the website.',
      security: [],
      responses: {
        200: { description: 'The plans, Starter first', content: { 'application/json': { schema: PublicPlansSchema } } },
        304: { description: 'Unchanged since the `ETag` sent in `If-None-Match`' },
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const [{ limits, scheduled }, sold] = await Promise.all([limitsViewOf(store, now), pricesAndLaunches(options, now, c.get('requestId'))]);
      const body = {
        plans: PUBLIC_PLANS.map((plan) => ({
          plan,
          onSale: plan === FREE_PLAN || (options?.paymentsOpen === true && (PLANS_ON_SALE as readonly string[]).includes(plan)),
          limits: { ...limits[plan] },
          scheduled: scheduled.filter((s) => s.plan === plan).map((s) => ({ field: s.field, value: s.value, effectiveFrom: s.effectiveFrom.toISOString() })),
          prices: plan === 'starter' || !options?.paymentsOpen ? null : (PLANS_ON_SALE as readonly string[]).includes(plan) ? catalogPricesOf(plan, now) : sold.prices[plan],
          launch: plan === 'starter' ? null : sold.launches[plan],
        })),
        vatRates: (options?.taxes ?? NO_BILLING_TAXES).list().map(({ country, percent }) => ({ country, percent })),
      };
      const etag = `"${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 24)}"`;
      c.header('Access-Control-Allow-Origin', '*');
      c.header('Cache-Control', `public, max-age=${PUBLIC_MAX_AGE_SECONDS}`);
      c.header('ETag', etag);
      if (c.req.header('if-none-match') === etag) return c.body(null, 304);
      return c.json(body, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/billing/plan-limits-seen',
      tags: ['Plans'],
      summary: 'Mark the plan-limit notices shown up to a point as seen',
      description:
        'MUT-950: moves the person’s cursor forward to `through` (never past now, never back), so each notice and congratulations in GET /v1/billing `planNotices` shows once. ' +
        'Open in the lapse gate: it is the person’s own state.',
      security: SESSION_ONLY,
      request: { body: { content: { 'application/json': { schema: PlanLimitsSeenRequestSchema } }, required: true } },
      responses: {
        200: { description: 'The cursor now', content: { 'application/json': { schema: PlanLimitsSeenSchema } } },
        401: errorResponse('Not signed in'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const through = new Date(c.req.valid('json').through);
      const to = through.getTime() > now.getTime() ? now : through;
      await store.planLimits.markSeen(user.id, to);
      return c.json({ seenAt: ((await store.planLimits.seenAtOf(user.id)) ?? to).toISOString() }, 200);
    },
  );

  return app;
}
