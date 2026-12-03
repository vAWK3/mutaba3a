import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { booksCheckAccess, BOOKS_CHECK_NEXT_PLAN, type BooksCheckAccess } from '../books-check/access.js';
import { RULES, type Rule } from '../books-check/types.js';
import { startRun, type BooksCheckRunDeps } from '../books-check/run.js';
import { isIsoMonth } from '../dates.js';
import { ApiError } from '../errors.js';
import type { FxHistoryDeps } from '../fx-history.js';
import type { Logger } from '../logger.js';
import type { BooksCheckFindingRecord, BooksCheckRunRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { BooksCheckActionSchema, BooksCheckCandidateSchema, BooksCheckRuleSchema, type ReceiptCheckSchema } from '../schemas.js';
import { PERSON } from './security.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { batchSummary } from '../books-check/batch.js';

/**
 * MUT-1060 (epic MUT-1055, ADR-432): the books check's report.
 *
 *   POST /v1/books-check/runs     run it now (201); one already running is returned as it is (202)
 *   GET  /v1/books-check/latest   the latest report: `full` access lists findings, `counts` only counts per rule
 *   GET  /v1/books-check/counts   one month's open findings per rule (MUT-971's month close reads it)
 *   GET  /v1/books-check/batches/{batchId}   MUT-1061: an upload batch's "N matched · M need you"
 *
 * BOOKS_CHECK off: every route answers 404 (the dark-launch table). A person's own session only (never Malafat or an
 * API key). Access is the profile payer's plan (access.ts): a firm's SUBMITTER gets 403 ROLE_NOT_PERMITTED. Apply,
 * dismiss, Fix all and Undo come with MUT-1094.
 */
export const BOOKS_CHECK_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/books-check/runs', 'GET /v1/books-check/latest', 'GET /v1/books-check/counts', 'GET /v1/books-check/batches/:batchId']);

export interface BooksCheckRouteOptions {
  /** Historical FX beneath the guard (`fxDaily` is the server's own table); null = no FX candidates. */
  fx: { store: FxHistoryDeps['store']; url: string; timeoutMs: number } | null;
  logger: Logger;
}

const CountsByRuleSchema = z.object(Object.fromEntries(RULES.map((r) => [r, z.number().int()])) as Record<Rule, z.ZodNumber>).openapi('BooksCheckCountsByRule');

const BooksCheckRunSchema = z
  .object({
    id: z.string().uuid(),
    trigger: z.enum(['BATCH', 'ON_DEMAND', 'MONTH_CLOSE']),
    status: z.enum(['RUNNING', 'DONE', 'FAILED']),
    startedAt: z.string().datetime(),
    finishedAt: z.string().datetime().nullable(),
    counts: z.object({ byRule: CountsByRuleSchema, exact: z.number().int(), suggested: z.number().int() }).nullable(),
  })
  .openapi('BooksCheckRun');

const BooksCheckFindingSchema = z
  .object({
    id: z.string().uuid(),
    rule: BooksCheckRuleSchema,
    confidence: z.enum(['EXACT', 'SUGGESTED']).openapi({ description: 'Only EXACT findings of R1, R2 and R5 are applied by Fix all (MUT-1094).' }),
    action: BooksCheckActionSchema,
    actionArgs: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string()), z.null()])).openapi({ description: 'Ids and field values the action needs.' }),
    receiptIds: z.array(z.string().uuid()),
    expenseIds: z.array(z.string().uuid()),
    candidates: z.array(BooksCheckCandidateSchema),
    subjectOn: z.string().nullable().openapi({ format: 'date', description: 'The day the finding is about.' }),
  })
  .openapi('BooksCheckFinding');

const AccessSchema = z.enum(['full', 'counts']);
const NextPlanSchema = z.enum(['solo', 'business', 'firm']).nullable().openapi({ description: 'The plan that opens findings and fixes; null with full access.' });

const LatestSchema = z
  .object({
    access: AccessSchema,
    nextPlan: NextPlanSchema,
    run: BooksCheckRunSchema.nullable().openapi({ description: 'The latest finished run; null before the first.' }),
    running: z.boolean().openapi({ description: 'A run is going now.' }),
    findings: z.array(BooksCheckFindingSchema).optional().openapi({ description: 'Open findings, by rule; only with full access.' }),
  })
  .openapi('BooksCheckLatest');

const RunResponseSchema = z.object({ run: BooksCheckRunSchema }).openapi('BooksCheckRunResponse');

const CountsQuerySchema = z.object({ month: z.string().openapi({ example: '2026-11', description: 'YYYY-MM' }) });
const MonthCountsSchema = z
  .object({ access: AccessSchema, month: z.string(), run: BooksCheckRunSchema.nullable(), counts: CountsByRuleSchema })
  .openapi('BooksCheckMonthCounts', { description: 'Open findings of the latest run about that month, per rule. Zero everywhere before the first run.' });

const BatchSummarySchema = z
  .object({
    state: z.enum(['reading', 'done', 'none']).openapi({ description: '`reading`: a receipt is still being read or the check is running; `none`: fewer than 3 receipts, not checked by itself.' }),
    total: z.number().int(),
    matched: z.number().int().openapi({ description: 'Receipts the check matched to an expense or to another document of one payment (sure or suggested).' }),
    needYou: z.number().int().openapi({ description: 'The rest: copies, receipts nothing matched, read failures.' }),
  })
  .openapi('BooksCheckBatch');

const forbidden = { 403: { description: 'ROLE_NOT_PERMITTED for a firm’s submitter', content: { 'application/json': { schema: z.object({ error: z.object({ code: z.string(), message: z.string() }) }) } } } } as const;

export function serializeRun(run: BooksCheckRunRecord) {
  return {
    id: run.id,
    trigger: run.trigger,
    status: run.status,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    counts: run.counts ? { byRule: run.counts.byRule, exact: run.counts.exact, suggested: run.counts.suggested } : null,
  };
}

export function serializeFinding(f: BooksCheckFindingRecord) {
  return { id: f.id, rule: f.rule, confidence: f.confidence, action: f.action, actionArgs: f.actionArgs, receiptIds: f.refs.receiptIds, expenseIds: f.refs.expenseIds, candidates: f.refs.candidates, subjectOn: f.subjectOn };
}

export function zeroCounts(): Record<Rule, number> {
  return Object.fromEntries(RULES.map((r) => [r, 0])) as Record<Rule, number>;
}

/** What a receipt shows of the latest report (MUT-1053/1054 read it): the finding with full access, its rule alone with counts. */
export function receiptChecksOf(findings: readonly BooksCheckFindingRecord[], receiptId: string, access: 'full' | 'counts'): Array<z.infer<typeof ReceiptCheckSchema>> {
  return findings
    .filter((f) => f.refs.receiptIds.includes(receiptId))
    .map((f) => (access === 'full' ? { rule: f.rule, findingId: f.id, confidence: f.confidence, action: f.action, candidates: f.refs.candidates } : { rule: f.rule }));
}

export function booksCheckRoutes(store: LedgerStore, options: BooksCheckRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  async function accessOf(c: Context<AppEnv>): Promise<{ organization: Organization; access: Exclude<BooksCheckAccess, 'none'>; userId: string }> {
    const { organization, user, firmRole } = sessionAuth(c);
    const access = await booksCheckAccess(store, organization, firmRole, c.get('now')());
    if (access === 'none') throw roleNotPermitted('SUBMITTER', { action: 'books-check' });
    return { organization, access, userId: user.id };
  }

  function runDeps(c: Context<AppEnv>): BooksCheckRunDeps {
    const now = c.get('now');
    return { store, fx: options.fx ? { store: options.fx.store, url: options.fx.url, timeoutMs: options.fx.timeoutMs, logger: options.logger, now } : null, logger: options.logger, now };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/books-check/runs',
      tags: ['Books check'],
      summary: 'Run the books check on this profile now (MUT-1060)',
      description:
        'Checks the profile and stores its report (201). When a run is already going, that run is returned (202) and no second one starts. Free and trial plans run too: their report is counts only. ' +
        '403 ROLE_NOT_PERMITTED for a firm’s submitter. Since 1.286.0-mut1060.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: {
        201: { description: 'Ran', content: { 'application/json': { schema: RunResponseSchema } } },
        202: { description: 'A run is already going', content: { 'application/json': { schema: RunResponseSchema } } },
        ...forbidden,
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, userId } = await accessOf(c);
      const { run, created } = await startRun(runDeps(c), organization, { trigger: 'ON_DEMAND', userId });
      return c.json({ run: serializeRun(run) }, created ? 201 : 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/books-check/latest',
      tags: ['Books check'],
      summary: 'The latest books-check report (MUT-1060)',
      description:
        '`full` access (Solo, Business, Firm; never a running trial) lists the open findings. `counts` access gets the counts per rule and `nextPlan`, never a finding. ' +
        '403 ROLE_NOT_PERMITTED for a firm’s submitter. Since 1.286.0-mut1060.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The report', content: { 'application/json': { schema: LatestSchema } } }, ...forbidden, ...errorResponses },
    }),
    async (c) => {
      const { organization, access } = await accessOf(c);
      const [latest, newest] = await Promise.all([store.booksCheck.latest(organization.id), store.booksCheck.newestRun(organization.id)]);
      return c.json(
        {
          access,
          nextPlan: access === 'full' ? null : BOOKS_CHECK_NEXT_PLAN,
          run: latest ? serializeRun(latest.run) : null,
          running: newest?.status === 'RUNNING',
          ...(access === 'full' ? { findings: (latest?.findings ?? []).map(serializeFinding) } : {}),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/books-check/counts',
      tags: ['Books check'],
      summary: 'One month’s open books-check findings per rule (MUT-1060, for MUT-971)',
      description: 'Counts of the latest run’s open findings whose day is in `month`. Every access gets them. 403 ROLE_NOT_PERMITTED for a firm’s submitter. Since 1.286.0-mut1060.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: CountsQuerySchema },
      responses: { 200: { description: 'Counts', content: { 'application/json': { schema: MonthCountsSchema } } }, ...forbidden, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { month } = c.req.valid('query');
      if (!isIsoMonth(month)) throw new ApiError('VALIDATION_FAILED', '`month` is YYYY-MM', { field: 'month' });
      const { organization, access } = await accessOf(c);
      const latest = await store.booksCheck.latest(organization.id);
      const counts = zeroCounts();
      for (const f of latest?.findings ?? []) if (f.subjectOn?.startsWith(`${month}-`)) counts[f.rule] += 1;
      return c.json({ access, month, run: latest ? serializeRun(latest.run) : null, counts }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/books-check/batches/{batchId}',
      tags: ['Books check'],
      summary: 'An upload batch’s check: N matched · M need you (MUT-1061)',
      description: 'Counts only, on every plan. 404 for a batch this profile has no receipt of. 403 ROLE_NOT_PERMITTED for a firm’s submitter. Since 1.287.0-mut1061.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: z.object({ batchId: z.string().uuid() }) },
      responses: { 200: { description: 'The batch', content: { 'application/json': { schema: BatchSummarySchema } } }, ...forbidden, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await accessOf(c);
      const summary = await batchSummary(store, organization.id, c.req.valid('param').batchId);
      if (!summary) throw new ApiError('NOT_FOUND', 'No such batch');
      return c.json(summary, 200);
    },
  );

  return app;
}
