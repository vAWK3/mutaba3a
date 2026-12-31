import { loadComparisons, type Comparison } from '../books-check/compare.js';
import { resolveFinding } from '../books-check/resolve.js';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Form101Source, LedgerSource } from '../books-check/snapshot.js';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { booksCheckAccess, BOOKS_CHECK_NEXT_PLAN, type BooksCheckAccess } from '../books-check/access.js';
import { RULES, type Rule } from '../books-check/types.js';
import { booksCheckWindowOf, DEFAULT_BOOKS_CHECK_WINDOW, filterByWindow, type BooksCheckWindow } from '../books-check/window.js';
import { countsOf } from '../books-check/engine.js';
import { todayIn } from '../dates.js';
import { isPayrollFinding, runWithoutPayroll } from '../books-check/payroll-findings.js';
import { newestRunView, startRun, type BooksCheckRunDeps } from '../books-check/run.js';
import { isIsoMonth } from '../dates.js';
import { ApiError } from '../errors.js';
import type { FxHistoryDeps } from '../fx-history.js';
import type { Logger } from '../logger.js';
import type { BooksCheckFindingRecord, BooksCheckRunRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { ownsProfile } from '../personal-profile.js';
import { mayRecordReceived, mtb3aOwnsFirmMoney } from '../income/compose.js';
import { ownedSiblings } from '../books-check/siblings.js';
import { PaymentMethodSchema, BooksCheckActionSchema, BooksCheckCandidateSchema, BooksCheckRuleSchema, BooksCheckSubjectsSchema, BooksCheckWindowSchema, ErrorEnvelopeSchema, type ReceiptCheckSchema } from '../schemas.js';
import { checkRole, liveFindings, loadSubjects, subjectsOfFinding, type Subjects } from '../books-check/subjects.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse } from './shared.js';
import { idempotent } from '../idempotency.js';
import { findingStep } from '../books/steps.js';
import { applyFinding, dismissFinding, fixAll, restoreFinding, undoFinding, undoFixAll, type ApplyContext } from '../books-check/apply.js';
import { batchSummary } from '../books-check/batch.js';
import type { VatAtRiskRates } from '../expenses/vat-at-risk-load.js';

/**
 * MUT-1060 (epic MUT-1055, ADR-432): the books check's report.
 *
 *   POST /v1/books-check/runs     run it now (201); one already running is returned as it is (202)
 *   GET  /v1/books-check/latest   the latest report: `full` access lists findings, `counts` only counts per rule
 *   GET  /v1/books-check/counts   one month's open findings per rule (MUT-971's month close reads it)
 *   GET  /v1/books-check/batches/{batchId}   MUT-1061: an upload batch's "N matched · M need you"
 *   POST /v1/books-check/findings/{id}/apply|dismiss|undo   MUT-1094: one finding's fix, its dismissal, its Undo
 *   POST /v1/books-check/runs/{id}/fix-all                  MUT-1094: every sure copy, pair and match at once
 *   POST /v1/books-check/fix-alls/{id}/undo                 MUT-1094: Undo of that, item by item
 *
 * BOOKS_CHECK off: every route answers 404 (the dark-launch table). A person's own session only (never Malafat or an
 * API key). Access is the profile payer's plan (access.ts): a firm's SUBMITTER gets 403 ROLE_NOT_PERMITTED. Apply,
 * dismiss, Fix all and Undo come with MUT-1094.
 */
export const BOOKS_CHECK_ENDPOINTS: ReadonlySet<string> = new Set([
  'POST /v1/books-check/runs',
  'GET /v1/books-check/latest',
  'GET /v1/books-check/counts',
  'GET /v1/books-check/batches/:batchId',
  // MUT-1094: apply, dismiss, Undo, Fix all.
  'POST /v1/books-check/findings/:findingId/apply',
  'POST /v1/books-check/findings/:findingId/resolve',
  'POST /v1/books-check/findings/:findingId/dismiss',
  'POST /v1/books-check/findings/:findingId/undo',
  'POST /v1/books-check/findings/:findingId/restore',
  'POST /v1/books-check/runs/:runId/fix-all',
  'POST /v1/books-check/fix-alls/:fixAllId/undo',
]);

export interface BooksCheckRouteOptions {
  /** Historical FX beneath the guard (`fxDaily` is the server's own table); null = no FX candidates. */
  fx: { store: FxHistoryDeps['store']; url: string; timeoutMs: number } | null;
  logger: Logger;
  /** MUT-56: false only where no scanner runs (a subject's `hasPreview`). */
  scanning?: boolean;
  /** MUT-1409: CLIENT_IDENTITY is on, so R9 reads the business type's state. */
  clientIdentity?: boolean;
  /** MUT-1422 (BOOKS_CHECK_PAID_WITH_SINCE): R10's start day; absent = R10 is off. */
  paidWithSince?: string | null;
  /** MUT-1662 (WRITE_OFF on): R14 reads the written-off owed items that carry a tax invoice. */
  writeOff?: boolean;
  /** MUT-1903 (FORM_101 on): R15's employees and accepted Form 101 years, beneath the guard. */
  form101?: Form101Source | null;
  /** MUT-1795 (VAT_AT_RISK_ENABLED on): R17 reads the VAT at risk; `rates` = the official rates. Absent = off. */
  vatAtRisk?: { rates: VatAtRiskRates } | null;
  /** MUT-1804 (BOOKS_RECONCILE_ENABLED): R18–R21 run; R13 reads the cheques either way. */
  reconcile?: boolean;
  /** MUT-1284 (GENERAL_LEDGER on): R22–R26 and R23's fix, beneath the guard. */
  ledger?: LedgerSource | null;
  /** MUT-2574: whether an accountant opens this client's payroll, beneath the guard (payroll/access.ts). */
  opensPayroll: (userId: string, organizationId: string, officeOn: boolean) => Promise<boolean>;
}

const CountsByRuleSchema = z.object(Object.fromEntries(RULES.map((r) => [r, z.number().int()])) as Record<Rule, z.ZodNumber>).openapi('BooksCheckCountsByRule');

const BooksCheckRunSchema = z
  .object({
    id: z.string().uuid(),
    trigger: z.enum(['BATCH', 'ON_DEMAND', 'MONTH_CLOSE', 'ON_FILING']),
    status: z.enum(['RUNNING', 'DONE', 'FAILED']),
    startedAt: z.string().datetime(),
    finishedAt: z.string().datetime().nullable(),
    counts: z.object({ byRule: CountsByRuleSchema, exact: z.number().int(), suggested: z.number().int() }).nullable(),
  })
  .openapi('BooksCheckRun');

const NewestRunSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(['RUNNING', 'DONE', 'FAILED']).openapi({ description: 'A RUNNING run older than 5 minutes died with its process and reads FAILED (reason STALE).' }),
    trigger: z.enum(['BATCH', 'ON_DEMAND', 'MONTH_CLOSE', 'ON_FILING']),
    startedAt: z.string().datetime(),
    finishedAt: z.string().datetime().nullable(),
    failure: z.object({ reason: z.enum(['STALE', 'ERROR']) }).nullable().openapi({ description: 'Only on a FAILED run: STALE = abandoned past the stale limit, ERROR = the check threw.' }),
  })
  .openapi('BooksCheckNewestRun');

const LockReasonSchema = z.enum(['POSTED_BY_BILL', 'PERIOD_CLOSED', 'MATCHED_TO_STATEMENT']).nullable();

const CompareSchema = z
  .object({
    expenseId: z.string().uuid().nullable().openapi({ description: 'The expense that changes on save; null when saving records a new one.' }),
    sides: z.array(
      z.object({
        id: z.string().uuid().openapi({ description: 'The expense’s or the receipt’s id: what `amountFrom`, `dateFrom` and `supplierFrom` name.' }),
        role: z.enum(['expense', 'receipt', 'original', 'copy', 'invoice', 'document']),
        amountMinor: z.string().nullable(),
        currency: z.string().nullable(),
        date: z.string().nullable(),
        supplier: z.string().nullable(),
        note: z.string().nullable().openapi({ description: 'The expense’s own note.' }),
        vatMinor: z.string().nullable().openapi({ description: 'The VAT recorded on the expense, or read off the receipt.' }),
        pictureIds: z.array(z.string().uuid()).openapi({ description: 'Which of `pictures` belong to this record.' }),
      }),
    ),
    pictures: z.array(z.object({ id: z.string().uuid().openapi({ description: 'The receipt’s id.' }), mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png']), hasPreview: z.boolean() })),
    locks: z.object({ amount: LockReasonSchema, date: LockReasonSchema, supplier: LockReasonSchema }).openapi({ description: 'Why a detail cannot change.' }),
    blocked: LockReasonSchema.openapi({ description: 'Why the step as a whole cannot be saved: the pictures cannot change, or the second expense cannot go.' }),
  })
  .openapi('BooksCheckComparison');

const ResolveBodySchema = z
  .object({
    amountFrom: z.string().uuid().optional().openapi({ description: 'The side (`compare.sides[].id`) whose amount wins; absent keeps it as it is.' }),
    dateFrom: z.string().uuid().optional(),
    supplierFrom: z.string().uuid().optional(),
    removeReceiptIds: z.array(z.string().uuid()).max(20).optional().openapi({ description: 'The unticked pictures, deleted (restorable for 30 days). At least one must stay.' }),
    categoryId: z.string().uuid().nullable().optional().openapi({ description: 'Only when a new expense is recorded; absent = the supplier’s usual one.' }),
    paidWith: PaymentMethodSchema.optional().openapi({ description: 'Only when a new expense is recorded.' }),
    paymentAccountId: z.string().uuid().nullable().optional().openapi({ description: 'Only when a new expense is recorded.' }),
  })
  .strict()
  .openapi('ResolveBooksCheckFindingRequest');

const BooksCheckFindingSchema = z
  .object({
    id: z.string().uuid(),
    subjectKey: z.string().openapi({ description: 'MUT-2818: stable across runs for the same records; the finding’s `id` is not.' }),
    compare: CompareSchema.optional().openapi({ description: 'MUT-2819: on an open R7 amount, R6 or R2 finding in `latest`, what the side-by-side comparison draws.' }),
    step: z.enum(['TO_REVIEW', 'NEEDS_RECEIPT', 'BOOKS_CHECK']).openapi({ description: 'MUT-2817: the month step that counts it. A screen with the steps draws only BOOKS_CHECK ones under Books check. Since 1.672.0-mut2817.' }),
    rule: BooksCheckRuleSchema,
    confidence: z.enum(['EXACT', 'SUGGESTED']).openapi({ description: 'Only EXACT findings of R1, R2 and R5 are applied by Fix all (MUT-1094).' }),
    action: BooksCheckActionSchema,
    actionArgs: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string()), z.null()])).openapi({ description: 'Ids and field values the action needs. Since 1.678.0-mut2764, R2 and R6 may add `sameNumber` and `sameNumberKind` (the number the two documents carry) and `relation` `invoice_receipt` (an invoice and the receipt that pays it).' }),
    receiptIds: z.array(z.string().uuid()),
    expenseIds: z.array(z.string().uuid()),
    candidates: z.array(BooksCheckCandidateSchema),
    subjectOn: z.string().nullable().openapi({ format: 'date', description: 'The day the finding is about.' }),
    status: z.enum(['OPEN', 'APPLIED', 'DISMISSED', 'STALE', 'UNDONE']).openapi({ description: 'MUT-1094: OPEN in the report; APPLIED, DISMISSED or UNDONE after those actions. Additive since 1.288.0-mut1094.' }),
    otherProfile: z
      .object({
        id: z.string().uuid(),
        name: z.string().nullable().openapi({ description: 'The other profile’s name, only when the caller owns it; null otherwise (“another profile”).' }),
        keepIn: z.array(z.enum(['here', 'other'])).openapi({ description: 'The sides the caller may keep: `here` deletes the other profile’s copy (the caller owns that profile), `other` deletes this one’s (the caller owns this profile). Empty: only Both are right.' }),
        actionable: z.boolean().openapi({ description: '`keepIn` is not empty.' }),
      })
      .optional()
      .openapi({ description: 'MUT-1364: on an R8 finding only, the profile holding the other copy. Never its amount, vendor or date. Since 1.375.0-mut1364.' }),
  })
  .openapi('BooksCheckFinding');

const AccessSchema = z.enum(['full', 'counts']);
const NextPlanSchema = z.enum(['solo', 'business', 'firm']).nullable().openapi({ description: 'The plan that opens findings and fixes; null with full access.' });

const LatestQuerySchema = z.object({ window: BooksCheckWindowSchema.optional().openapi({ description: 'MUT-1654 (D11): the period to show. Absent = the one the person chose last (PATCH /v1/me/books-check-window), else M3. Home\'s count and the reminder ask for M3.' }) });

const LatestSchema = z
  .object({
    access: AccessSchema,
    window: BooksCheckWindowSchema.openapi({ description: 'MUT-1654: the period `run.counts`, `findings` and `dismissed` are filtered to, by each finding\'s own day.' }),
    nextPlan: NextPlanSchema,
    run: BooksCheckRunSchema.nullable().openapi({ description: 'The latest finished run; null before the first.' }),
    running: z.boolean().openapi({ description: 'A run is going now.' }),
    newestRun: NewestRunSchema.nullable().optional().openapi({ description: 'MUT-1788: the newest run in any status, so a FAILED one is visible while `run` still holds the last DONE report. Null before the first run. Absent from servers before 1.401.0-mut1788.' }),
    findings: z.array(BooksCheckFindingSchema).optional().openapi({ description: 'Open findings, by rule; only with full access.' }),
    dismissed: z.array(BooksCheckFindingSchema).optional().openapi({ description: 'MUT-1062: the findings the person dismissed whose dismissal still holds (the data is unchanged), for the Dismissed list and Restore; only with full access, their records are in `subjects` too. Since 1.312.0-mut1062.' }),
    subjects: BooksCheckSubjectsSchema.optional().openapi({ description: 'MUT-1219: every receipt and expense the open findings name (candidates too), once each; with full access once a run is done. Since 1.310.0-mut1219.' }),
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

const AffectedSchema = z.object({ receipts: z.array(z.string().uuid()), expenses: z.array(z.string().uuid()) }).openapi('BooksCheckAffected', { description: 'The receipts and expenses the fix changed, to refresh.' });
const AppliedSchema = z.object({ finding: BooksCheckFindingSchema, affected: AffectedSchema }).openapi('BooksCheckApplied');
const DismissedSchema = z.object({ finding: BooksCheckFindingSchema }).openapi('BooksCheckDismissed');
const FindingUndoSchema = z.object({ undone: z.boolean(), reason: z.string().optional().openapi({ description: 'Why not: CHANGED (a record moved since), GONE (deleted, or its kept file purged), NOT_APPLIED.' }) }).openapi('BooksCheckFindingUndo');
const FixAllSchema = z
  .object({
    fixAll: z.object({ id: z.string().uuid(), runId: z.string().uuid(), appliedAt: z.string().datetime(), findingIds: z.array(z.string().uuid()) }),
    applied: z.array(AppliedSchema),
    skipped: z.array(z.object({ findingId: z.string().uuid(), reason: z.string() })).openapi({ description: 'STALE (its records changed since the check) or the refusal of its write (TOO_MANY_RECEIPTS, POSTED_BY_BILL…). Never forced.' }),
  })
  .openapi('BooksCheckFixAll');
const FixAllUndoSchema = z
  .object({ undone: z.array(z.string().uuid()), notUndone: z.array(z.object({ findingId: z.string().uuid(), reason: z.string() })) })
  .openapi('BooksCheckFixAllUndo');
const FindingParam = z.object({ findingId: z.string().uuid() });
const ApplyBodySchema = z
  .object({
    expenseId: z.string().uuid().optional().openapi({ description: 'MUT-1219: one of the finding’s candidates (SUGGESTED R5).' }),
    keepIn: z.enum(['here', 'other']).optional().openapi({ description: 'MUT-1364: R8’s side to keep (required on KEEP_ONE_OF_PAIR, refused on any other action). Since 1.375.0-mut1364.' }),
    excludeReceiptIds: z.array(z.string().uuid()).min(1).max(50).optional().openapi({ description: 'MUT-2091: receipts taken out of a same-number group (R2, FILE_TOGETHER) before it is filed; they stay as they are. 422 VALIDATION_FAILED reason NOT_A_GROUP on another action, NOT_IN_GROUP for an id the group doesn’t name, NOTHING_LEFT when no receipt would be left. Since 1.474.0-mut2091.' }),
  })
  .strict()
  .openapi('BooksCheckApplyRequest');
const planRequired = { 403: { description: 'PLAN_REQUIRED {feature: booksCheck, nextPlan} on a free or trial plan; ROLE_NOT_PERMITTED for a firm’s submitter; READ_ONLY_PROFILE for an accountant', content: { 'application/json': { schema: ErrorEnvelopeSchema } } } } as const;

const ResolvedSchema = AppliedSchema.extend({ expenseId: z.string().uuid().openapi({ description: 'The expense the records ended up on.' }) }).openapi('BooksCheckResolved');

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

/** MUT-1364: what the caller may see and do of an R8 pair's other profile (`pairViewOf`). */
export interface PairView {
  /** The caller's own sibling profiles, by id, with their names. */
  owned: ReadonlyMap<string, string>;
  /** The caller owns the profile the report is about. */
  ownsHere: boolean;
}

export function serializeFinding(f: BooksCheckFindingRecord, pairs?: PairView, comparisons?: ReadonlyMap<string, Comparison>) {
  const compare = comparisons?.get(f.id);
  const base = { ...(compare ? { compare } : {}), id: f.id, subjectKey: f.subjectKey, step: findingStep(f.rule), rule: f.rule, confidence: f.confidence, action: f.action, actionArgs: f.actionArgs, receiptIds: f.refs.receiptIds, expenseIds: f.refs.expenseIds, candidates: f.refs.candidates, subjectOn: f.subjectOn, status: f.status };
  const otherId = f.actionArgs.otherProfileId;
  if (f.action !== 'KEEP_ONE_OF_PAIR' || typeof otherId !== 'string' || !pairs) return base;
  const name = pairs.owned.get(otherId) ?? null;
  const keepIn = [...(name !== null ? (['here'] as const) : []), ...(pairs.ownsHere ? (['other'] as const) : [])];
  return { ...base, otherProfile: { id: otherId, name, keepIn, actionable: keepIn.length > 0 } };
}

/** MUT-1364: the caller's view of R8 pairs, read once per request (ADR-502: a name only for a profile the caller owns). */
export async function pairViewOf(store: LedgerStore, organization: Organization, userId: string, role: Parameters<typeof ownsProfile>[2]): Promise<PairView> {
  const owned = await ownedSiblings(store, organization, userId);
  return { owned: new Map(owned.map((o) => [o.id, o.name])), ownsHere: ownsProfile(organization, userId, role) };
}

/**
 * The run's counts for a window: the stored ones are the default window's (what Home reads), so another window counts
 * the stored findings again. Counts are per rule, EXACT and SUGGESTED, with the FX skips the run recorded.
 */
function withWindowCounts(latest: { run: BooksCheckRunRecord; findings: readonly BooksCheckFindingRecord[] }, window: BooksCheckWindow): BooksCheckRunRecord {
  if (window === DEFAULT_BOOKS_CHECK_WINDOW || !latest.run.counts) return latest.run;
  return { ...latest.run, counts: countsOf(latest.findings, latest.run.counts.fxSkipped) };
}

/**
 * MUT-2089: the report with only the findings whose records are still there; when any went, the counts are counted
 * again from what is left (with the FX skips the run recorded).
 */
function withLiveFindings(latest: { run: BooksCheckRunRecord; findings: readonly BooksCheckFindingRecord[] }, subjects: Subjects): { run: BooksCheckRunRecord; findings: BooksCheckFindingRecord[] } {
  const findings = liveFindings(latest.findings, subjects);
  if (findings.length === latest.findings.length || !latest.run.counts) return { run: latest.run, findings };
  return { run: { ...latest.run, counts: countsOf(findings, latest.run.counts.fxSkipped) }, findings };
}

export function zeroCounts(): Record<Rule, number> {
  return Object.fromEntries(RULES.map((r) => [r, 0])) as Record<Rule, number>;
}

/**
 * What a receipt shows of the latest report (MUT-1053/1054 read it): the finding with full access, its rule alone with
 * counts. MUT-1219: with full access also every receipt it names, this receipt's role, and the other side's subjects
 * (`subjects`: loaded once for the whole page).
 */
export function receiptChecksOf(findings: readonly BooksCheckFindingRecord[], receiptId: string, access: 'full' | 'counts', subjects: Subjects = { receipts: {}, expenses: {} }): Array<z.infer<typeof ReceiptCheckSchema>> {
  return findings
    .filter((f) => f.refs.receiptIds.includes(receiptId))
    .map((f) =>
      access === 'full'
        ? {
            rule: f.rule,
            findingId: f.id,
            confidence: f.confidence,
            action: f.action,
            candidates: f.refs.candidates,
            receiptIds: f.refs.receiptIds,
            role: checkRole(f, receiptId, subjects.receipts[receiptId]?.kind ?? null),
            subjects: subjectsOfFinding(subjects, f, receiptId),
          }
        : { rule: f.rule },
    );
}

export function booksCheckRoutes(store: LedgerStore, options: BooksCheckRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  async function accessOf(c: Context<AppEnv>): Promise<{ organization: Organization; access: Exclude<BooksCheckAccess, 'none'>; userId: string }> {
    const { organization, user, firmRole } = sessionAuth(c);
    const access = await booksCheckAccess(store, organization, firmRole, c.get('now')());
    if (access === 'none') throw roleNotPermitted('SUBMITTER', { action: 'books-check' });
    return { organization, access, userId: user.id };
  }

  /** MUT-2574: office staff who may not open the client's payroll don't read it here either. The business's own people are unchanged. */
  async function payrollHidden(c: Context<AppEnv>): Promise<boolean> {
    const { organization, user, membershipRole } = sessionAuth(c);
    return membershipRole === null && !(await options.opensPayroll(user.id, organization.id, c.get('accountantOffice')));
  }

  function runDeps(c: Context<AppEnv>): BooksCheckRunDeps {
    const now = c.get('now');
    return { store, ledger: options.ledger ?? null, paidWithSince: options.paidWithSince ?? null, writeOff: options.writeOff ?? false, form101: options.form101 ?? null, vatAtRisk: options.vatAtRisk ? { store, rates: options.vatAtRisk.rates } : null, reconcile: { store, on: options.reconcile ?? false }, paymentPairs: store, taxIdentities: options.clientIdentity ? store.taxIdentities : null, fx: options.fx ? { store: options.fx.store, url: options.fx.url, timeoutMs: options.fx.timeoutMs, logger: options.logger, now } : null, logger: options.logger, now };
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
      return c.json({ run: serializeRun((await payrollHidden(c)) ? runWithoutPayroll(run) : run) }, created ? 201 : 202);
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
      request: { query: LatestQuerySchema },
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The report', content: { 'application/json': { schema: LatestSchema } } }, ...forbidden, ...errorResponses },
    }),
    async (c) => {
      const { organization, access } = await accessOf(c);
      const window: BooksCheckWindow = c.req.valid('query').window ?? booksCheckWindowOf(c.get('identity').user.booksCheckWindow) ?? DEFAULT_BOOKS_CHECK_WINDOW;
      const today = todayIn(organization.timezone, c.get('now')());
      const [all, newest, hidden] = await Promise.all([store.booksCheck.latest(organization.id), store.booksCheck.newestRun(organization.id), payrollHidden(c)]);
      const stored = all && hidden ? { run: runWithoutPayroll(all.run), findings: all.findings.filter((f) => !isPayrollFinding(f)) } : all;
      const newestView = newest ? newestRunView(newest, c.get('now')()) : null;
      // MUT-1654 (D11): the run keeps the widest window; every view filters it by the finding's own day.
      const windowed = stored ? { ...stored, findings: filterByWindow(stored.findings, today, window) } : null;
      const allDismissed = access === 'full' ? (await store.booksCheck.dismissedFindings(organization.id)).filter((f) => !hidden || !isPayrollFinding(f)) : [];
      const windowedDismissed = filterByWindow(allDismissed, today, window);
      const subjects = access === 'full' && windowed ? await loadSubjects(store, organization.id, [...windowed.findings, ...windowedDismissed], options.scanning !== false) : null;
      // MUT-2089: a finding whose record was deleted since the run (or is out of the caller's view) is left out, and the
      // counts follow; never a row with no record.
      const latest = windowed && subjects ? withLiveFindings(windowed, subjects) : windowed;
      const dismissed = subjects ? liveFindings(windowedDismissed, subjects) : windowedDismissed;
      const anyPair = [...(latest?.findings ?? []), ...dismissed].some((f) => f.action === 'KEEP_ONE_OF_PAIR');
      const pairs = access === 'full' && anyPair ? await pairViewOf(store, organization, sessionAuth(c).user.id, sessionAuth(c).membershipRole) : undefined;
      const comparisons = access === 'full' && latest ? await loadComparisons(store, organization, latest.findings, options.scanning !== false) : undefined;
      return c.json(
        {
          access,
          window,
          nextPlan: access === 'full' ? null : BOOKS_CHECK_NEXT_PLAN,
          run: latest ? serializeRun(withWindowCounts(latest, window)) : null,
          running: newestView?.status === 'RUNNING',
          newestRun: newestView ? { id: newestView.run.id, status: newestView.status, trigger: newestView.run.trigger, startedAt: newestView.run.startedAt.toISOString(), finishedAt: newestView.run.finishedAt?.toISOString() ?? null, failure: newestView.failure } : null,
          ...(access === 'full' ? { findings: (latest?.findings ?? []).map((f) => serializeFinding(f, pairs, comparisons)), dismissed: dismissed.map((f) => serializeFinding(f, pairs)) } : {}),
          ...(subjects ? { subjects } : {}),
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
      const [latest, hidden] = await Promise.all([store.booksCheck.latest(organization.id), payrollHidden(c)]);
      const counts = zeroCounts();
      for (const f of latest?.findings ?? []) if (!(hidden && isPayrollFinding(f)) && f.subjectOn?.startsWith(`${month}-`)) counts[f.rule] += 1;
      return c.json({ access, month, run: latest ? serializeRun(hidden ? runWithoutPayroll(latest.run) : latest.run) : null, counts }, 200);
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

  /** MUT-1094: fixes need full access: counts → 403 PLAN_REQUIRED with the plan that opens them. */
  async function writerOf(c: Context<AppEnv>): Promise<ApplyContext> {
    const { organization, access, userId } = await accessOf(c);
    if (access !== 'full') throw new ApiError('PLAN_REQUIRED', 'Fixing the books check comes with Pro', { feature: 'booksCheck', nextPlan: BOOKS_CHECK_NEXT_PLAN });
    return { store, ledger: options.ledger ?? null, organizationId: organization.id, userId, now: c.get('now')(), requestId: c.get('requestId'), payrollHidden: await payrollHidden(c), joins: mtb3aOwnsFirmMoney(sessionAuth(c)) && mayRecordReceived(sessionAuth(c)) ? store : null };
  }

  const fixRoute = <P extends z.ZodObject, S extends z.ZodType>(path: string, summary: string, description: string, params: P, schema: S, operation: string) =>
    createRoute({
      method: 'post',
      path,
      tags: ['Books check'],
      summary,
      description: `${description} Since 1.288.0-mut1094.`,
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, operation)] as const,
      request: { params, headers: IdempotencyHeaderSchema },
      responses: { 200: { description: 'Done', content: { 'application/json': { schema } } }, ...planRequired, ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    });

  const applyRoute = fixRoute(
    '/v1/books-check/findings/{findingId}/apply',
    'Apply one finding’s fix (MUT-1094)',
    'Runs the finding’s action through the existing rules (filing limit, POSTED_BY_BILL, versions); never approves. 409 BOOKS_CHECK_STALE when its records changed since the check (the finding becomes STALE; `details.reason` CHANGED) or when it is not open any more (`details.reason` NOT_OPEN, applied or dismissed already, nothing moved). ' +
      'MUT-1219: an optional body `{expenseId}` files a SUGGESTED R5 (FILE_ONTO) onto that one of its `candidates` instead of the top one; an id that is not a candidate, a body on another action, or another expense on an EXACT one is 422 VALIDATION_FAILED (reason NOT_A_CANDIDATE). The Idempotency-Key covers the body. Since 1.310.0-mut1219. ' +
      'MUT-1364 (R8, KEEP_ONE_OF_PAIR): `{keepIn: here|other}` is required (422 reason KEEP_IN_REQUIRED; on another action 422 NOT_A_PAIR). The copy on the other side is deleted (30-day Undo), in whichever profile it is: 403 READ_ONLY_PROFILE reason NOT_OWNER when the caller does not own that profile, 409 PERIOD_CLOSED when its month is closed there, 409 POSTED_BY_BILL, 409 BOOKS_CHECK_STALE when either side changed or the two are no longer the same person’s profiles. Since 1.375.0-mut1364.',
    FindingParam,
    AppliedSchema,
    'books-check.apply',
  );
  app.openapi(
    { ...applyRoute, request: { ...applyRoute.request, body: { required: false, content: { 'application/json': { schema: ApplyBodySchema } } } } },
    async (c) => {
      const body = (c.req.header('content-type')?.includes('application/json') ? c.req.valid('json') : undefined) as z.infer<typeof ApplyBodySchema> | undefined;
      const choice =
        body?.expenseId || body?.keepIn || body?.excludeReceiptIds
          ? { ...(body.expenseId ? { expenseId: body.expenseId } : {}), ...(body.keepIn ? { keepIn: body.keepIn } : {}), ...(body.excludeReceiptIds ? { excludeReceiptIds: body.excludeReceiptIds } : {}) }
          : undefined;
      const applied = await applyFinding(await writerOf(c), c.req.valid('param').findingId, choice);
      return c.json({ finding: serializeFinding(applied.finding), affected: applied.affected }, 200);
    },
  );

  const resolveRoute = createRoute({
    method: 'post',
    path: '/v1/books-check/findings/{findingId}/resolve',
    tags: ['Books check'],
    summary: 'Save every choice of one comparison (MUT-2819)',
    description:
      'For a finding with `compare`: applies all the choices together or nothing. R7: the chosen details go onto the expense, its VAT split again at the same rate. R6: the two expenses become one (the first stays, its empty category, notes, payment method and project are filled from the second, the kept pictures are on it). R2: the documents are filed on their expense, or on a new one recorded from the chosen details. ' +
      'One `undo` takes the whole step back. 409 CONFLICT `details.reason` POSTED_BY_BILL, PERIOD_CLOSED (thrown as PERIOD_CLOSED), MATCHED_TO_STATEMENT, TOO_MANY_RECEIPTS or RECEIPT_IS_CREDIT_NOTE; 409 BOOKS_CHECK_STALE when a record changed since the check; 422 VALIDATION_FAILED `details.reason` NOT_A_SIDE, NO_VALUE, NOT_A_PICTURE, KEEP_ONE_PICTURE, NOTHING_CHOSEN (keep as is: dismiss), NOT_FOR_THIS_FINDING or NOT_APPLICABLE. Since 1.671.0-mut2819.',
    security: PERSON,
    middleware: [requireScope('expenses:write'), idempotent(store, 'books-check.resolve')] as const,
    request: { params: FindingParam, headers: IdempotencyHeaderSchema, body: { required: true, content: { 'application/json': { schema: ResolveBodySchema } } } },
    responses: { 200: { description: 'Saved', content: { 'application/json': { schema: ResolvedSchema } } }, ...planRequired, ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
  });
  app.openapi(resolveRoute, async (c) => {
    const resolved = await resolveFinding(await writerOf(c), store, c.req.valid('param').findingId, c.req.valid('json'));
    return c.json({ finding: serializeFinding(resolved.finding), affected: resolved.affected, expenseId: resolved.expenseId }, 200);
  });

  app.openapi(
    fixRoute(
      '/v1/books-check/findings/{findingId}/dismiss',
      'Dismiss a finding (MUT-1094)',
      'Hidden from the next checks until its records change. MUT-1364: an R8 pair (“Both are right”) is dismissed in the other profile too when the caller owns it; Restore takes back both. Since 1.375.0-mut1364.',
      FindingParam,
      DismissedSchema,
      'books-check.dismiss',
    ),
    async (c) => {
      const finding = await dismissFinding(await writerOf(c), c.req.valid('param').findingId);
      return c.json({ finding: serializeFinding(finding) }, 200);
    },
  );

  app.openapi(
    fixRoute(
      '/v1/books-check/findings/{findingId}/restore',
      'Take a dismissal back (MUT-1062)',
      'The finding is listed again: at once when it belongs to the latest report, through a new check otherwise. 409 BOOKS_CHECK_STALE when it is not dismissed any more (the records changed, or it was restored).',
      FindingParam,
      DismissedSchema,
      'books-check.restore',
    ),
    async (c) => {
      const ctx = await writerOf(c);
      const restored = await restoreFinding(ctx, c.req.valid('param').findingId);
      if (restored.rerun) await startRun(runDeps(c), sessionAuth(c).organization, { trigger: 'ON_DEMAND', userId: ctx.userId });
      // MUT-1364: an R8 pair's other profile lists it again through its own new check when its latest report predates the dismissal.
      const other = restored.rerunOther ? await store.organizations.getById(restored.rerunOther) : null;
      if (other) await startRun(runDeps(c), other, { trigger: 'ON_DEMAND', userId: ctx.userId });
      return c.json({ finding: serializeFinding(restored.finding) }, 200);
    },
  );

  app.openapi(
    fixRoute(
      '/v1/books-check/findings/{findingId}/undo',
      'Undo one applied fix (MUT-1094)',
      'Reverses the fix while its records are unchanged since; `undone: false` with a reason otherwise. 409 BOOKS_CHECK_UNDO_EXPIRED after 30 days.',
      FindingParam,
      FindingUndoSchema,
      'books-check.undo',
    ),
    async (c) => c.json(await undoFinding(await writerOf(c), c.req.valid('param').findingId), 200),
  );

  app.openapi(
    fixRoute(
      '/v1/books-check/runs/{runId}/fix-all',
      'Fix all sure findings of a run (MUT-1094)',
      'Applies the run’s open EXACT copies (R1), pairs (R2) and matches (R5), each on its own; a stale one is skipped, never forced.',
      z.object({ runId: z.string().uuid() }),
      FixAllSchema,
      'books-check.fix-all',
    ),
    async (c) => {
      const result = await fixAll(await writerOf(c), c.req.valid('param').runId);
      return c.json(
        {
          fixAll: { id: result.fixAll.id, runId: result.fixAll.runId, appliedAt: result.fixAll.appliedAt.toISOString(), findingIds: result.fixAll.findingIds },
          applied: result.applied.map((a) => ({ finding: serializeFinding(a.finding), affected: a.affected })),
          skipped: result.skipped,
        },
        200,
      );
    },
  );

  app.openapi(
    fixRoute(
      '/v1/books-check/fix-alls/{fixAllId}/undo',
      'Undo a Fix all (MUT-1094)',
      'Reverses every item whose records are unchanged since; the rest come back in `notUndone` with a reason. 409 BOOKS_CHECK_UNDO_EXPIRED after 30 days.',
      z.object({ fixAllId: z.string().uuid() }),
      FixAllUndoSchema,
      'books-check.fix-all-undo',
    ),
    async (c) => c.json(await undoFixAll(await writerOf(c), c.req.valid('param').fixAllId), 200),
  );

  return app;
}
