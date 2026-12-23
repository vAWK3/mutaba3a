import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { storeMissingDays, type FxHistoryDeps } from '../fx-history.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { FINISHED_TTL_MS, type JobRunner } from './runner.js';

/**
 * MUT-1640 (ADR-742), MUT-2407: the Scheduler's two routes, by the shared job token.
 *
 *   POST /jobs/v1/background/run    every minute: works the queue
 *   POST /jobs/v1/fx-rates/store    every morning: keeps the ECB's daily rates
 */
/** Under the Scheduler's deadline; what is left waits for the next minute. */
const RUN_BUDGET_MS = 240_000;
/** How far back a missed morning is made up. */
export const FX_DAYS_BACK = 14;

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const count = z.number().int();
const RunSchema = z.object({ steps: count, finished: count, retried: count, failed: count, pruned: count }).openapi('BackgroundRunSummary');
const FxSchema = z.object({ stored: count, missing: count.openapi({ description: 'Business days with no rate: a bank holiday, or the provider did not answer.' }) }).openapi('FxRatesStoreSummary');

export interface BackgroundRouteOptions {
  store: LedgerStore;
  runner: JobRunner;
  logger: Logger;
  /** FX_RATES_URL; null in tests with no provider. */
  fx: Pick<FxHistoryDeps, 'url' | 'timeoutMs' | 'fetch'> | null;
}

export function backgroundRoutes({ store, runner, logger, fx }: BackgroundRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const security = [{ jobToken: [] }];
  const unauthorized = { 401: errorResponse('JOB_UNAUTHORIZED') };
  app.openapi(
    createRoute({
      method: 'post', path: '/jobs/v1/background/run', tags: ['Jobs'], security,
      summary: 'Work the background jobs (MUT-1640, every minute)',
      description: 'Takes due jobs one step at a time until none is due or its time is up; a job goes on where the last run left it. Two runs at once share the queue. Finished jobs are forgotten after 30 days. Answers counts only.',
      responses: { 200: { description: 'What the run did', content: { 'application/json': { schema: RunSchema } } }, ...unauthorized },
    }),
    async (c) => {
      const now = c.get('now');
      const counts = await runner.run({ until: new Date(now().getTime() + RUN_BUDGET_MS) });
      return c.json({ ...counts, pruned: await store.backgroundJobs.prune(new Date(now().getTime() - FINISHED_TTL_MS)) }, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'post', path: '/jobs/v1/fx-rates/store', tags: ['Jobs'], security,
      summary: 'Keep the ECB’s daily rates (MUT-2407, every morning)',
      description: `Stores the published rate of each of the last ${FX_DAYS_BACK} days that has none, so a posting uses its own day’s rate. A run that was missed is made up by the next.`,
      responses: { 200: { description: 'What the run stored', content: { 'application/json': { schema: FxSchema } } }, ...unauthorized },
    }),
    async (c) => {
      if (!fx) return c.json({ stored: 0, missing: 0 }, 200);
      const now = c.get('now')();
      const days = Array.from({ length: FX_DAYS_BACK }, (_, i) => new Date(now.getTime() - (i + 1) * 86_400_000).toISOString().slice(0, 10));
      return c.json(await storeMissingDays({ ...fx, store, logger, now: () => now }, days), 200);
    },
  );
  return app;
}
