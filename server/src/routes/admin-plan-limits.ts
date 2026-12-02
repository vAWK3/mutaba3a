import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { LIMIT_FIELDS, LIMITED_PLANS, type PlanLimitRow } from '../billing/plan-limits.js';
import type { Logger } from '../logger.js';
import { planLimitActions } from '../operator/actions/planLimits.js';
import { TOKEN_ACTOR, type ActionContext } from '../operator/actor.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, PlanLimitsSchema } from '../schemas.js';

/**
 * MUT-950 (epic MUT-949): the operator's lever on the plan limits through the admin token, until (and beside) the
 * portal's operator console (MUT-951), which calls the same action. Behind /admin/*'s token.
 *
 *   GET /admin/v1/plan-limits   the limits in force, the announced changes and the whole history
 *   PUT /admin/v1/plan-limits   change the named limits (an increase now, a decrease from the first of next month)
 */
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

const FieldSchema = z.enum(LIMIT_FIELDS);
const PlanSchema = z.enum(LIMITED_PLANS);
const ScheduledSchema = z.object({ plan: PlanSchema, field: FieldSchema, value: z.number().int(), effectiveFrom: z.string().datetime() });

const HistoryRowSchema = z.object({
  id: z.string().uuid(),
  plan: PlanSchema,
  field: FieldSchema,
  value: z.number().int(),
  previousValue: z.number().int(),
  effectiveFrom: z.string().datetime(),
  createdAt: z.string().datetime(),
  createdBy: z.string(),
  batchId: z.string().uuid(),
  cancelledAt: z.string().datetime().nullable(),
});

const LimitsByPlanSchema = z.object({ starter: PlanLimitsSchema, solo: PlanLimitsSchema, business: PlanLimitsSchema, firm: PlanLimitsSchema });

const AdminPlanLimitsSchema = z
  .object({ limits: LimitsByPlanSchema, scheduled: z.array(ScheduledSchema), history: z.array(HistoryRowSchema) })
  .openapi('AdminPlanLimits');

const PlanLimitsPatchRequestSchema = z
  .object({
    limits: z
      .object({
        starter: PlanLimitsSchema.partial().strict(),
        solo: PlanLimitsSchema.partial().strict(),
        business: PlanLimitsSchema.partial().strict(),
        firm: PlanLimitsSchema.partial().strict(),
      })
      .partial()
      .strict(),
  })
  .strict()
  .openapi('AdminPlanLimitsRequest');

const AdminPlanLimitsAppliedSchema = z
  .object({ changed: z.array(HistoryRowSchema).openapi({ description: 'The rows written; empty when nothing changed.' }), cancelled: z.number().int().openapi({ description: 'Announced changes the request replaced.' }), ...AdminPlanLimitsSchema.shape })
  .openapi('AdminPlanLimitsApplied');

const rowOf = (r: PlanLimitRow) => ({ ...r, effectiveFrom: r.effectiveFrom.toISOString(), createdAt: r.createdAt.toISOString(), cancelledAt: r.cancelledAt?.toISOString() ?? null });

export function adminPlanLimitsRoutes(store: Pick<LedgerStore, 'planLimits'>, options: { logger: Logger }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const actions = planLimitActions({ store, logger: options.logger });
  /** The admin token carries no identity: the change rows keep the label `admin`. */
  const ctxOf = (c: Context<AppEnv>): ActionContext => ({ actor: TOKEN_ACTOR, at: c.get('now')(), requestId: c.get('requestId'), requestUrl: c.req.url });
  const viewOf = async (at: Date) => {
    const view = await actions.view(at);
    return { limits: view.limits, scheduled: view.scheduled.map((s) => ({ ...s, effectiveFrom: s.effectiveFrom.toISOString() })), history: view.history.map(rowOf) };
  };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/plan-limits',
      tags: ['Admin'],
      summary: 'The plans’ limits in force, the announced changes and the history',
      responses: { 200: { description: 'The limits', content: { 'application/json': { schema: AdminPlanLimitsSchema } } }, 401: errorResponse('Missing or invalid admin token') },
    }),
    async (c) => c.json(await viewOf(c.get('now')()), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/v1/plan-limits',
      tags: ['Admin'],
      summary: 'Change plan limits',
      description:
        'MUT-950: name only the limits that change. A value above the one in force takes effect now; below it, from the first instant of the next Asia/Jerusalem month. ' +
        'Naming the value in force cancels an announced change. 422 lists every plan and field that breaks the rules (out of order across Starter ≤ Solo ≤ Business ≤ Firm, outside 0–1,000,000, under 1 for businesses, documents or scans, Starter partners or AI reads above 0), now or when an announced change lands.',
      request: { body: { content: { 'application/json': { schema: PlanLimitsPatchRequestSchema } }, required: true } },
      responses: {
        200: { description: 'What was written, and the limits now', content: { 'application/json': { schema: AdminPlanLimitsAppliedSchema } } },
        401: errorResponse('Missing or invalid admin token'),
        422: errorResponse('The limits break the rules'),
      },
    }),
    async (c) => {
      const applied = await actions.apply(ctxOf(c), c.req.valid('json').limits);
      return c.json({ changed: applied.changes.map(rowOf), cancelled: applied.cancelled, ...(await viewOf(c.get('now')())) }, 200);
    },
  );

  return app;
}
