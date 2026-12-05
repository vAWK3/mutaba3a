import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { operatorStepUpUntil } from '../auth/step-up.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { MOMENT_EVENT_KINDS } from '../moments/budget.js';
import { momentEntry, MOMENTS_CATALOG } from '../moments/catalog.js';
import { momentStats, MIN_PEOPLE } from '../moments/aggregates.js';
import { goalRuleOf, goalWindowDaysOf } from '../moments/goals.js';
import { parseProfile } from '../moments/learn.js';
import { holdoutOf, learningOn, MOMENTS_OFF, type MomentsServerSettings } from '../moments/settings.js';
import { MomentSwitchCache } from '../moments/switches.js';
import { byLabelOf } from '../operator/actor.js';
import type { LedgerStore } from '../repositories/ports.js';
import { normalizeEmail } from '../auth/users.js';
import { ErrorEnvelopeSchema, OperatorMomentPersonQuerySchema, OperatorMomentPersonResponseSchema, OperatorMomentsResponseSchema, OperatorMomentSwitchRequestSchema, OperatorMomentSwitchResponseSchema } from '../schemas.js';

/**
 * MUT-1224 (epic MUT-1222, ADR-442): Operator › Moments. The catalog with each moment's switch and its last 30 days,
 * and the switch itself: off stops the moment on every surface at the next arbiter call (within the 60-second switch
 * cache), no release. Behind the /v1 authenticate() and the operator gate (non-operator 404; the PUT needs the
 * operator's step-up), on the unguarded base store. Every change is a row of `moment_switch_changes` (the audit trail:
 * a switch belongs to no profile) and a log line.
 *
 *   GET /v1/operator/moments               catalog, switches, 30-day counts, the newest 50 changes
 *   GET /v1/operator/moments/person?email= one person's learned rhythm, multiplier, best push hour, last computed (MUT-1230)
 *   PUT /v1/operator/moments/{momentId}    { enabled }
 *
 * MUT-1232 adds, per moment, shown, answers, the goal rate and the holdout's goal rate over 30 and 90 days (one GROUP BY
 * over the ledger, `aggregatesSince`) and the goal with its window; MUT-1230 the per-person learned values.
 */
export const OPERATOR_MOMENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operator/moments', 'GET /v1/operator/moments/person', 'PUT /v1/operator/moments/:momentId']);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const DAY_MS = 86_400_000;
const COUNT_DAYS = 30;
const STATS_DAYS = 90;
const CHANGES_SHOWN = 50;

const MomentIdParamSchema = z.object({
  momentId: z
    .string()
    .min(1)
    .max(64)
    .openapi({ param: { name: 'momentId', in: 'path' }, example: 'tip.scan' }),
});

export function operatorMomentRoutes(options: { store: LedgerStore; logger: Pick<Logger, 'info'>; settings?: MomentsServerSettings; switches?: MomentSwitchCache }): OpenAPIHono<AppEnv> {
  const { store, logger } = options;
  const settings = options.settings ?? MOMENTS_OFF;
  const switches = options.switches ?? new MomentSwitchCache();
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/moments',
      tags: ['Operator'],
      summary: 'Every moment in the catalog with its switch and its last 30 days (MUT-1224)',
      description: 'Catalog order. `counts` are ledger rows of the last 30 days per kind. `stats` are shown, answers by answer, goal rate and holdout goal rate over 30 and 90 days (rates null under `minPeople` people). A moment with no switch row is on. Additive since 1.300.0-mut1224; `stats`, `goal`, `holdoutPct`, `minPeople` and `stepUpUntil` since MUT-1232.',
      security: [{ session: [] }],
      responses: {
        200: { description: 'The moments', content: { 'application/json': { schema: OperatorMomentsResponseSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('Not an operator'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const [rows, counts, changes, aggregates] = await Promise.all([
        store.moments.switches(),
        store.moments.countsSince(new Date(now.getTime() - COUNT_DAYS * DAY_MS)),
        store.moments.switchChanges(CHANGES_SHOWN),
        store.moments.aggregatesSince(new Date(now.getTime() - COUNT_DAYS * DAY_MS), new Date(now.getTime() - STATS_DAYS * DAY_MS)),
      ]);
      const byId = new Map(rows.map((r) => [r.momentId, r]));
      const moments = MOMENTS_CATALOG.moments.map((entry) => {
        const row = byId.get(entry.id);
        const tally = Object.fromEntries(MOMENT_EVENT_KINDS.map((kind) => [kind, counts.find((k) => k.momentId === entry.id && k.kind === kind)?.count ?? 0])) as Record<(typeof MOMENT_EVENT_KINDS)[number], number>;
        return {
          id: entry.id,
          class: entry.class,
          surfaces: [...entry.surfaces],
          interrupting: entry.interrupting,
          sourceKind: entry.source.kind,
          group: entry.group ?? null,
          enabled: row?.enabled ?? true,
          updatedBy: row?.updatedBy ?? null,
          updatedAt: row?.updatedAt.toISOString() ?? null,
          counts: tally,
          goal: entry.goal ? { id: entry.goal, windowDays: goalWindowDaysOf(entry), comparable: goalRuleOf(entry)?.comparable === true } : null,
          stats: { days30: momentStats(entry, aggregates, '30'), days90: momentStats(entry, aggregates, '90') },
        };
      });
      return c.json(
        { catalogVersion: MOMENTS_CATALOG.version, engine: settings.engine, holdoutPct: holdoutOf(settings).pct, minPeople: MIN_PEOPLE, stepUpUntil: operatorStepUpUntil(personSession(c).session, now)?.toISOString() ?? null, moments, changes: changes.map((ch) => ({ momentId: ch.momentId, enabled: ch.enabled, changedBy: ch.changedBy, at: ch.at.toISOString() })) },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/moments/person',
      tags: ['Operator'],
      summary: 'One person’s learned moments profile: rhythm, budget multiplier, best push hour, last computed (MUT-1230)',
      description:
        'The exact address, normalised. `account` is null when there is none; `learned` is null when the nightly job has not computed a profile for them. The values are applied only while `learning` is true (MOMENTS_LEARNING with the engine); off, the multiplier is 1. ' +
        'Read-only; each read is logged with the operator and the person’s id. Additive since MUT-1230.',
      security: [{ session: [] }],
      request: { query: OperatorMomentPersonQuerySchema },
      responses: {
        200: { description: 'The profile', content: { 'application/json': { schema: OperatorMomentPersonResponseSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('Not an operator'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { email } = c.req.valid('query');
      const user = await store.users.findByEmail(normalizeEmail(email));
      const learning = learningOn(settings);
      if (!user) return c.json({ account: null, learning, learned: null }, 200);
      const stored = await store.momentProfiles.of(user.id);
      const profile = parseProfile(stored.profile);
      logger.info({ requestId: c.get('requestId'), operatorId: c.get('identity').user.id, subjectId: user.id, event: 'moment_profile_read' }, 'moment profile read');
      return c.json({ account: { id: user.id, email: user.email, displayName: user.displayName }, learning, learned: profile }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/moments/{momentId}',
      tags: ['Operator'],
      summary: 'Turn one moment on or off on every surface, no release (MUT-1224)',
      description:
        'Off: the arbiter never returns it and GET /v1/me/moments/next lists it in `off`, on the phone and the portal, within 60 seconds. Idempotent: setting what it already is changes nothing (`changed: false`, no change row). ' +
        'Each change is kept in the switch history with who and when. Needs the operator step-up. Additive since 1.300.0-mut1224.',
      security: [{ session: [] }],
      request: { params: MomentIdParamSchema, body: { required: true, content: { 'application/json': { schema: OperatorMomentSwitchRequestSchema } } } },
      responses: {
        200: { description: 'The switch now', content: { 'application/json': { schema: OperatorMomentSwitchResponseSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('CROSS_SITE_REQUEST or OPERATOR_STEP_UP_REQUIRED'),
        404: errorResponse('Not an operator, or no such moment'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { momentId } = c.req.valid('param');
      const { enabled } = c.req.valid('json');
      if (!momentEntry(momentId)) throw new ApiError('NOT_FOUND', 'No such moment');
      const by = byLabelOf({ kind: 'operator', userId: c.get('identity').user.id }, 'admin');
      const at = c.get('now')();
      const { switch: row, changed } = await store.moments.setSwitch({ momentId, enabled, by, at });
      if (changed) {
        switches.invalidate();
        logger.info({ requestId: c.get('requestId'), momentId, enabled, by, event: 'moment_switch_changed' }, 'moment switch changed');
      }
      return c.json({ id: row.momentId, enabled: row.enabled, changed, updatedBy: row.updatedBy, updatedAt: row.updatedAt.toISOString() }, 200);
    },
  );

  return app;
}
