import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { TEAM_MIRROR_LAG_ALERT_SECONDS, TEAM_OWNER_ALERT_EVERY_MS, type TeamReconciler } from '../identity/team-reconciler.js';
import type { Logger } from '../logger.js';
import type { ErrorReporter } from '../observability/reporter.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * BAR-78 (BAR-46, ADR-711 d3): Cloud Scheduler runs this every 5 minutes. It brings the Team service's copy of every
 * MIRROR business to MTB3A's memberships (`team:backfill --reconcile --apply`), idempotently. Off (no reconciler) = 404
 * after the job token. Counts and ages only; never a person or a business id (MUT-2862: but for the log line of a refused logo, by business id). One Sentry message per run when the oldest
 * dated change the copy was missing is older than 2 minutes, and one a day (per instance, and when the number changes) while
 * a business is not copied because its owner changed.
 */
export const TEAM_RECONCILE_JOB_PATH = '/jobs/v1/team-reconcile';

export const TeamReconcileSchema = z
  .object({
    dryRun: z.boolean(),
    businesses: z.number().int().openapi({ description: 'Business profiles planned (PERSONAL profiles never are).' }),
    inSync: z.number().int(),
    drift: z.number().int().openapi({ description: 'Operations needed (dry run) or sent (apply).' }),
    changed: z.number().int(),
    seeded: z.number().int(),
    skipped: z.number().int().openapi({ description: 'Businesses left alone: already TEAM, owner changed, or the Team service failed for them.' }),
    oldestUnmirroredSeconds: z.number().int().nullable().openapi({ description: 'Age of the oldest dated change the copy was missing.' }),
    undatedChanges: z.number().int().openapi({ description: 'Changes MTB3A holds no timestamp for (first seed, role change, removal).' }),
    kept: z.number().int().openapi({ description: 'Team rows of people who are not MTB3A users, left alone.' }),
    unsure: z.number().int().openapi({ description: 'Team rows left alone because MTB3A can’t tell whose they are.' }),
    ownerMoved: z.number().int().openapi({ description: 'Businesses whose owner was changed in the team (a handover, or an owner who linked their Barmajiyat account); in a dry run, would be.' }),
    ownerChanged: z.number().int().openapi({ description: 'Of skipped: businesses not copied because the team has another owner id and it could not be changed.' }),
    ownerLinked: z.number().int().openapi({ description: 'Of ownerChanged: the same owner, who linked their Barmajiyat account after the last copy.' }),
    renamed: z.number().int().openapi({ description: 'Businesses whose name was sent to the team; in a dry run, would be. Not part of drift. 0 while TEAM_NAMES is off. Since 1.645.0-mut2722.' }),
    nameStuck: z.number().int().openapi({ description: 'Businesses whose name could not be sent: the team has another owner id, or the Team service failed for them. Since 1.645.0-mut2722.' }),
    detailsSent: z.number().int().openapi({ description: 'Businesses whose names by language or logo were sent to the team; in a dry run, would be. Not part of drift. 0 while TEAM_BRAND is off. Since 1.702.0-mut2862.' }),
    detailsStuck: z.number().int().openapi({ description: 'Businesses whose names by language or logo could not be sent: the Team service failed or refused them. Since 1.702.0-mut2862.' }),
  })
  .openapi('TeamReconcile');

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function teamReconcileJobRoutes(options: { reconciler: TeamReconciler | null; logger: Logger; reporter: Pick<ErrorReporter, 'captureMessage'> }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  let alerted = { count: 0, at: 0 };
  app.openapi(
    createRoute({
      method: 'post',
      path: TEAM_RECONCILE_JOB_PATH,
      tags: ['Sign in with Barmajiyat'],
      summary: 'Bring the Team service copy of every MIRROR business to MTB3A (every 5 minutes; a dry run unless dryRun=false)',
      description: 'BAR-78 (BAR-46, ADR-711 d3). Idempotent. A business already TEAM is skipped. Counts only; a logo the Team service refuses is also logged with its business id. Sentry gets one message when the oldest dated change the copy was missing is over 120 seconds, and one a day while ownerChanged is not 0.',
      security: [{ jobToken: [] }],
      request: { query: z.object({ dryRun: z.enum(['true', 'false']).default('true').openapi({ description: 'false writes to the Team service; anything else is a dry run.' }) }) },
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: TeamReconcileSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('This is off on this server (TEAM_RECONCILER_ENABLED)'),
      },
    }),
    async (c) => {
      if (!options.reconciler) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await options.reconciler.run(c.req.valid('query').dryRun !== 'false');
      options.logger.info({ job: 'team-reconcile', ...summary }, 'team reconcile');
      if (summary.oldestUnmirroredSeconds !== null && summary.oldestUnmirroredSeconds > TEAM_MIRROR_LAG_ALERT_SECONDS) {
        options.reporter.captureMessage('warning', 'team_mirror_lag', { oldestUnmirroredSeconds: String(summary.oldestUnmirroredSeconds) });
      }
      const now = c.get('now')().getTime();
      if (summary.ownerChanged === 0) alerted = { count: 0, at: 0 };
      else if (summary.ownerChanged !== alerted.count || now - alerted.at >= TEAM_OWNER_ALERT_EVERY_MS) {
        alerted = { count: summary.ownerChanged, at: now };
        options.reporter.captureMessage('warning', 'team_mirror_owner_changed', { ownerChanged: String(summary.ownerChanged), ownerLinked: String(summary.ownerLinked) });
      }
      return c.json(summary, 200);
    },
  );
  return app;
}
