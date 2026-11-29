import { createHash } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { LIMIT_FIELDS, LIMITED_PLANS } from '../billing/plan-limits.js';
import { limitsViewOf } from '../billing/plan-limits-store.js';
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

const PublicPlansSchema = z
  .object({
    plans: z.array(
      z.object({
        plan: z.enum(LIMITED_PLANS),
        limits: PlanLimitsSchema,
        scheduled: z.array(z.object({ field: LimitFieldSchema, value: z.number().int(), effectiveFrom: z.string().datetime() })).openapi({ description: 'Announced changes, soonest first. A decrease lists here until the first of next month.' }),
      }),
    ),
  })
  .openapi('PublicPlans');

const PlanLimitsSeenRequestSchema = z.object({ through: z.string().datetime().openapi({ description: 'The `announcedAt` of the latest notice the person was shown.' }) }).strict().openapi('PlanLimitsSeenRequest');
const PlanLimitsSeenSchema = z.object({ seenAt: z.string().datetime() }).openapi('PlanLimitsSeen');

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function plansRoutes(store: Pick<LedgerStore, 'planLimits'>): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/plans',
      tags: ['Plans'],
      summary: 'What each plan includes: its limits in force and the changes announced',
      description:
        'MUT-950: public, no session, limits only (prices are in GET /v1/billing). Cached for 60 seconds (`Cache-Control`, `ETag`; ' +
        'a matching `If-None-Match` is 304). A limit increase is in `limits` at once; a decrease stays in `scheduled` until the first of the next Asia/Jerusalem month, then moves into `limits`.',
      security: [],
      responses: {
        200: { description: 'The plans, Starter first', content: { 'application/json': { schema: PublicPlansSchema } } },
        304: { description: 'Unchanged since the `ETag` sent in `If-None-Match`' },
      },
    }),
    async (c) => {
      const { limits, scheduled } = await limitsViewOf(store, c.get('now')());
      const body = {
        plans: LIMITED_PLANS.map((plan) => ({
          plan,
          limits: { ...limits[plan] },
          scheduled: scheduled.filter((s) => s.plan === plan).map((s) => ({ field: s.field, value: s.value, effectiveFrom: s.effectiveFrom.toISOString() })),
        })),
      };
      const etag = `"${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 24)}"`;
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
