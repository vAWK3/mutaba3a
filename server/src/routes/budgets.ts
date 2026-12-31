import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { nextPlanFor, planLimitError, type PlanLimitKind } from '../billing/plan-limit.js';
import { amountIn, amountsProblem, appliedFrom, isEveryMonth } from '../budgets/amounts.js';
import { fiscalMonths, fiscalYearOf } from '../budgets/months.js';
import { OPEN_WHEN_THIN, questionSetsFor } from '../budgets/question-sets.js';
import { lookbackStart, monthRange, readAgreedIncome, readMoney } from '../budgets/read.js';
import { LOOKBACK_MONTHS, suggestBudget } from '../budgets/suggest.js';
import { categoryGlimpses, monthVsActual, type CurrencyTotals, type PaidRow } from '../budgets/vs-actual.js';
import { isIsoMonth, monthOf, type IsoMonth } from '../dates.js';
import { ApiError } from '../errors.js';
import { displayCategoryNames, presetKeyForName } from '../expenses/presets.js';
import { seedCategoriesIfEmpty } from '../expenses/seed.js';
import { requireFeature } from '../feature-grants.js';
import { convertToBase, type CachedFxRates, type FxRate } from '../fx-rates.js';
import { readRates } from '../fx-reading.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { formatMoney, MoneyParseError, parseMoney, type Currency } from '../money.js';
import { ownsProfile, profileOwnerOf, profileTypeOf } from '../personal-profile.js';
import { BUDGET_LINE_SOURCES, type BudgetActor, type BudgetLineRecord, type BudgetLinesRefusal, type BudgetRecord, type JsonObject, type LedgerStore, type NewBudgetLine, type Organization } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, IfMatchHeaderSchema, IsoDateSchema, IsoMonthSchema } from '../schemas.js';
import { stockLimitOf } from '../usage/caps.js';
import { usageStampFor } from '../usage/plan-of.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, requestLanguage, validationResponse, versionMismatch } from './shared.js';

/**
 * MUT-1515, 1516, 1517 (epic MUT-1513, ADR-743): a profile's budgets. One per financial year; a draft until an owner
 * approves it; an approved one is edited in place from the current month, earlier months only when `applyFrom` asks. Each
 * line keeps its currency; converted figures are for display and name their rate (ADR-004). Dark behind BUDGET (404 off,
 * unless the person holds the `budget` grant).
 */
export interface BudgetRouteDeps {
  fxRates: CachedFxRates | null;
  /** Tells the profile's owners a budget is ready to approve (the bell); absent signed out, where nobody else prepares one. */
  /** An accountant's work, by the office's name (office-name.ts); absent signed out. */
  officeName?: ((organizationId: string, userId: string) => Promise<string | null>) | undefined;
  budgetReady?: ((input: { organization: Organization; budget: BudgetRecord; preparedByUserId: string; now: Date }) => Promise<void>) | undefined;
}

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const TAGS = ['Budgets'];
const MAX_LINES_AT_ONCE = 200;
const NAME_MAX = 80;
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const DirectionSchema = z.enum(['IN', 'OUT', 'TRANSFER']).openapi('BudgetDirection', { description: 'OUT: an expense category (`categoryId` null = uncategorised). IN: money received (`customerId` null = everyone without a line). TRANSFER: to another profile of the same owner; never income or cost.' });
const AmountsSchema = z.record(IsoMonthSchema, AmountSchema).openapi('BudgetAmounts', { description: 'Month (YYYY-MM) → amount in the line’s currency. A month with nothing is absent.' });
const PersonSchema = z.object({ name: z.string().nullable(), accountant: z.boolean(), at: z.string().datetime() });

const BudgetSchema = z
  .object({
    id: z.string().uuid(),
    fiscalYear: z.number().int(),
    startMonth: z.number().int(),
    months: z.array(IsoMonthSchema),
    status: z.enum(['DRAFT', 'APPROVED']),
    approved: PersonSchema.nullable(),
    prepared: PersonSchema.nullable().openapi({ description: 'Who prepared the draft for the owners, when it wasn’t one of them.' }),
    version: z.number().int(),
  })
  .openapi('Budget');

const BudgetLineSchema = z
  .object({
    id: z.string().uuid(),
    budgetId: z.string().uuid(),
    direction: DirectionSchema,
    name: z.string().nullable(),
    currency: CurrencySchema,
    amounts: AmountsSchema,
    everyMonth: z.boolean(),
    categoryId: z.string().uuid().nullable(),
    customerId: z.string().uuid().nullable(),
    projectId: z.string().uuid().nullable(),
    transfer: z
      .object({ side: z.enum(['to', 'from']), profileId: z.string().uuid().nullable(), profileName: z.string().nullable() })
      .nullable()
      .openapi({ description: 'The other profile. Its id and name are null for a reader who doesn’t own both.' }),
    source: z.enum(BUDGET_LINE_SOURCES),
    office: z.object({ action: z.enum(['added', 'changed']), name: z.string().nullable(), at: z.string().datetime() }).nullable().openapi({ description: 'The accountant’s last touch: they added it, or made the last change.' }),
    endedFrom: IsoMonthSchema.nullable().openapi({ description: 'Removed from an approved budget: it plans nothing from this month on.' }),
    canEdit: z.boolean(),
    version: z.number().int(),
  })
  .openapi('BudgetLine');

const NewLineSchema = z
  .object({
    direction: DirectionSchema,
    name: z.string().trim().min(1).max(NAME_MAX).nullable().optional(),
    currency: CurrencySchema,
    amounts: AmountsSchema,
    categoryId: z.string().uuid().nullable().optional(),
    customerId: z.string().uuid().nullable().optional(),
    projectId: z.string().uuid().nullable().optional(),
    transferProfileId: z.string().uuid().nullable().optional(),
    source: z.enum(BUDGET_LINE_SOURCES).optional(),
  })
  .strict()
  .openapi('NewBudgetLine');

const PatchLineSchema = z
  .object({
    name: z.string().trim().min(1).max(NAME_MAX).nullable().optional(),
    currency: CurrencySchema.optional(),
    amounts: AmountsSchema.optional(),
    applyFrom: IsoMonthSchema.optional().openapi({ description: 'On an approved budget, the first month the change reaches; default the current month. An earlier month changes what was approved, on purpose.' }),
    categoryId: z.string().uuid().nullable().optional(),
    customerId: z.string().uuid().nullable().optional(),
    projectId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .openapi('BudgetLinePatch');

const LimitSchema = z.object({ used: z.number().int(), cap: z.number().int().nullable() });
const BudgetWithLinesSchema = z.object({ budget: BudgetSchema, lines: z.array(BudgetLineSchema), lineLimit: LimitSchema }).openapi('BudgetWithLines');
const RateSchema = z.object({
  currency: CurrencySchema,
  rate: z.number().openapi({ description: 'Units of the currency per 1 of the base currency.' }),
  source: z.enum(['BLEND']).optional().openapi({ description: 'MUT-2421: the row is EGP, LBP, KWD or crosses one: not the ECB’s figure. Since 1.667.0-mut2421.' }),
  rateDate: IsoDateSchema.optional().openapi({ description: 'MUT-2421: with `source`, the day of this row’s figure.' }),
});
export const BudgetRatesSchema = z.object({ date: IsoDateSchema, source: z.literal('ECB'), stale: z.boolean(), rates: z.array(RateSchema) }).openapi('BudgetRates');
const TotalsShape = { incomeBudgeted: AmountSchema, incomeActual: AmountSchema, expenseBudgeted: AmountSchema, expenseActual: AmountSchema, expenseRemaining: AmountSchema, leftOver: AmountSchema.openapi({ description: 'Income budgeted minus expenses budgeted.' }) };

const MonthSchema = z
  .object({
    month: IsoMonthSchema,
    started: z.boolean().openapi({ description: 'False for a month still ahead: nothing happened yet, so clients show the budget alone.' }),
    lines: z.array(
      z.object({
        lineId: z.string().uuid(),
        group: z.enum(['income', 'everyMonth', 'someMonths', 'transfers']),
        budgeted: AmountSchema,
        actual: AmountSchema.nullable().openapi({ description: 'On a transfer to the owner’s own You: what they paid themselves that month (GET /v1/own-withdrawals). Null on any other transfer. A transfer is in no total.' }),
        remaining: AmountSchema.nullable().openapi({ description: 'budgeted − actual; negative when over.' }),
        over: z.boolean().openapi({ description: 'Spent more than budgeted. Never true for income.' }),
      }),
    ),
    notBudgeted: z.array(z.object({ direction: z.enum(['IN', 'OUT']), currency: CurrencySchema, categoryId: z.string().uuid().nullable(), customerId: z.string().uuid().nullable(), total: AmountSchema, count: z.number().int() })),
    totals: z.array(z.object({ currency: CurrencySchema, ...TotalsShape })),
    base: z.object({ currency: CurrencySchema, ...TotalsShape }).nullable().openapi({ description: 'Every currency in the profile’s own, at `rates`. Null when a rate is missing.' }),
    rates: BudgetRatesSchema.nullable().openapi({ description: 'The rates behind `base`; null when everything is already in one currency, or no rate could be read.' }),
  })
  .openapi('BudgetMonth');

const SuggestionSchema = z
  .object({
    direction: z.enum(['IN', 'OUT']),
    currency: CurrencySchema,
    categoryId: z.string().uuid().nullable(),
    customerId: z.string().uuid().nullable(),
    customerName: z.string().nullable(),
    cadence: z.enum(['monthly', 'everyMonths', 'yearly']),
    intervalMonths: z.number().int(),
    amounts: AmountsSchema,
    source: z.enum(['SUGGESTED', 'FROM_AGREEMENT']),
    repeating: z.boolean(),
  })
  .openapi('BudgetSuggestion');

const QuestionSetSchema = z
  .object({ key: z.string(), name: z.string(), icon: z.string(), open: z.boolean().openapi({ description: 'Opens by itself: there is too little history to suggest from.' }), questions: z.array(z.object({ key: z.string(), direction: z.enum(['IN', 'OUT']), name: z.string(), categoryId: z.string().uuid().nullable() })) })
  .openapi('BudgetQuestionSet');

const idParam = z.object({ budgetId: z.string().uuid() });
const lineParam = z.object({ lineId: z.string().uuid() });
const lineIds = z.object({ lineIds: z.array(z.string().uuid()).min(1).max(MAX_LINES_AT_ONCE) }).strict();

export function budgetRoutes(store: LedgerStore, deps: BudgetRouteDeps): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  for (const path of ['/v1/budgets', '/v1/budgets/*', '/v1/budget-lines/*', '/v1/profile/fiscal-year']) app.use(path, requireFeature(store, 'budget'));
  const read = requireScope('budgets:read');
  const write = requireScope('budgets:write');

  // ---- who and when ----------------------------------------------------------

  const actorOf = (c: Context<AppEnv>): BudgetActor => ({ userId: sessionAuth(c).user.id, office: sessionAuth(c).access === 'accountant' });
  const isOwner = (c: Context<AppEnv>) => {
    const { organization, user, membershipRole } = sessionAuth(c);
    return ownsProfile(organization, user.id, membershipRole);
  };
  const assertOwner = (c: Context<AppEnv>, action: string) => {
    if (!isOwner(c)) throw new ApiError('ROLE_NOT_PERMITTED', 'Only the profile’s owners can do this', { action, role: sessionAuth(c).membershipRole });
  };
  const currentMonth = (c: Context<AppEnv>): IsoMonth => monthOf(todayFor(sessionAuth(c).organization, c.get('now')()));
  const mayWrite = (c: Context<AppEnv>) => sessionAuth(c).scopes.includes('budgets:write');

  /** Whether the person made both profiles (never a co-owner, never an accountant): only then is a transfer theirs to plan or see named. */
  const ownsBoth = (c: Context<AppEnv>, other: Organization | null) => {
    const me = sessionAuth(c).user.id;
    return other !== null && profileOwnerOf(other) === me && profileOwnerOf(sessionAuth(c).organization) === me;
  };

  async function audit(c: Context<AppEnv>, action: string, entityId: string | null, metadata: JsonObject): Promise<void> {
    const { organization, user } = sessionAuth(c);
    await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: 'budget', entityId, metadata, requestId: c.get('requestId') });
  }

  // ---- limits ----------------------------------------------------------------

  async function limitsOf(c: Context<AppEnv>) {
    const { organization, user, writerOfRecord } = sessionAuth(c);
    const stamp = await usageStampFor(store, { organization, principal: { kind: 'session', sessionKind: null, delegated: false }, actorUserId: user.id, writerOfRecord }, c.get('now')());
    return { plan: stamp.plan, lines: stockLimitOf(stamp.plan, 'budgetLinesMax', stamp.limits), years: stockLimitOf(stamp.plan, 'budgetYears', stamp.limits) };
  }
  const overLimit = (c: Context<AppEnv>, plan: Awaited<ReturnType<typeof limitsOf>>['plan'], limit: PlanLimitKind, used: number, cap: number) =>
    planLimitError({ limit, plan, nextPlan: nextPlanFor(plan), canUpgrade: c.get('planCheckout') ?? false, used, cap });

  function refused(c: Context<AppEnv>, result: BudgetLinesRefusal, limits: Awaited<ReturnType<typeof limitsOf>>): ApiError {
    if (result.kind === 'cap') return overLimit(c, limits.plan, 'budgetLines', result.used, limits.lines ?? result.used);
    const { direction, currency, categoryId, customerId, projectId } = result.line;
    return new ApiError('CONFLICT', 'The budget already has a line for this', { reason: 'BUDGET_LINE_EXISTS', direction, currency, categoryId, customerId, projectId });
  }

  // ---- wire ------------------------------------------------------------------

  /** A person's display name, or for an accountant's work their office's (never which of its people); each read once per request. */
  function names(organizationId: string) {
    const seen = new Map<string, Promise<string | null>>();
    return (userId: string | null, office = false): Promise<string | null> => {
      if (!userId) return Promise.resolve(null);
      const key = `${userId}|${office}`;
      if (!seen.has(key)) seen.set(key, office ? (deps.officeName?.(organizationId, userId) ?? Promise.resolve(null)) : store.users.getById(userId).then((u) => u?.displayName ?? null));
      return seen.get(key)!;
    };
  }

  async function budgetWire(b: BudgetRecord, nameOf = names(b.organizationId)) {
    const outsider = b.preparedByUserId !== null && (await isOutsider(b));
    return {
      id: b.id,
      fiscalYear: b.fiscalYear,
      startMonth: b.startMonth,
      months: fiscalMonths(b.fiscalYear, b.startMonth),
      status: b.status,
      approved: b.approvedAt ? { name: await nameOf(b.approvedByUserId), accountant: false, at: b.approvedAt.toISOString() } : null,
      prepared: b.preparedByUserId ? { name: await nameOf(b.preparedByUserId, outsider), accountant: outsider, at: b.createdAt.toISOString() } : null,
      version: b.version,
    };
  }
  /** The preparer holds no membership here: the profile's accountant, not its bookkeeper. */
  const isOutsider = async (b: BudgetRecord) => (await store.memberships.find(b.preparedByUserId!, b.organizationId)) === null;

  const amountsWire = (amounts: Readonly<Record<IsoMonth, bigint>>, currency: string) => Object.fromEntries(Object.entries(amounts).map(([m, minor]) => [m, formatMoney({ minor, currency: currency as Currency })]));

  async function linesWire(c: Context<AppEnv>, lines: readonly BudgetLineRecord[], nameOf = names(sessionAuth(c).organization.id)) {
    const here = sessionAuth(c).organization.id;
    const otherOf = (l: BudgetLineRecord) => (l.organizationId === here ? l.transferProfileId! : l.organizationId);
    const others = new Map((await store.organizations.getByIds([...new Set(lines.filter((l) => l.direction === 'TRANSFER').map(otherOf))])).map((o) => [o.id, o]));
    const budgets = new Map<string, readonly IsoMonth[]>();
    for (const l of lines) {
      if (budgets.has(l.budgetId)) continue;
      const b = await store.budgets.getById(l.organizationId, l.budgetId);
      budgets.set(l.budgetId, b ? fiscalMonths(b.fiscalYear, b.startMonth) : []);
    }
    return Promise.all(
      lines.map(async (l) => {
        const other = l.direction === 'TRANSFER' ? (others.get(otherOf(l)) ?? null) : null;
        const mine = l.direction !== 'TRANSFER' || ownsBoth(c, other);
        const office = l.changedByOffice ? { action: 'changed' as const, by: l.changedByUserId, at: l.changedAt! } : l.createdByOffice && l.changedAt === null ? { action: 'added' as const, by: l.createdByUserId, at: l.createdAt } : null;
        return {
          id: l.id,
          budgetId: l.budgetId,
          direction: l.direction,
          name: l.name,
          currency: l.currency as Currency,
          amounts: amountsWire(l.amounts, l.currency),
          everyMonth: isEveryMonth(l.amounts, budgets.get(l.budgetId)!),
          categoryId: l.categoryId,
          customerId: l.customerId,
          projectId: l.projectId,
          transfer: l.direction === 'TRANSFER' ? { side: l.organizationId === here ? ('to' as const) : ('from' as const), profileId: mine ? (other?.id ?? null) : null, profileName: mine ? (other?.name ?? null) : null } : null,
          source: l.source,
          office: office ? { action: office.action, name: await nameOf(office.by, true), at: office.at.toISOString() } : null,
          endedFrom: l.endedFrom,
          canEdit: mayWrite(c) && mine && l.deletedAt === null,
          version: l.version,
        };
      }),
    );
  }

  /** A budget with its lines: an ended line stays only while it still has months to show. */
  async function whole(c: Context<AppEnv>, budget: BudgetRecord) {
    const nameOf = names(budget.organizationId);
    const lines = (await store.budgets.linesOf(budget)).filter((l) => l.deletedAt === null || Object.keys(l.amounts).some((m) => amountIn(l, m) > 0n));
    const { lines: cap } = await limitsOf(c);
    return { budget: await budgetWire(budget, nameOf), lines: await linesWire(c, lines, nameOf), lineLimit: { used: lines.filter((l) => l.budgetId === budget.id && l.deletedAt === null).length, cap } };
  }

  async function budgetOf(c: Context<AppEnv>, id: string): Promise<BudgetRecord> {
    const budget = await store.budgets.getById(sessionAuth(c).organization.id, id);
    if (!budget) throw new ApiError('NOT_FOUND', 'No such budget');
    return budget;
  }

  // ---- lines in --------------------------------------------------------------

  function amountsOf(wire: Record<string, string>, currency: Currency, months: readonly IsoMonth[]): Record<IsoMonth, bigint> {
    const amounts: Record<IsoMonth, bigint> = {};
    for (const [month, text] of Object.entries(wire)) {
      if (!isIsoMonth(month)) throw validationError('MONTH_OUTSIDE_YEAR', `${month} isn’t a month`, { field: 'amounts', month });
      try {
        amounts[month] = parseMoney(text, currency).minor;
      } catch (err) {
        if (err instanceof MoneyParseError) throw validationError('AMOUNT_INVALID', err.message, { field: 'amounts', month });
        throw err;
      }
    }
    const problem = amountsProblem(amounts, months);
    if (problem) throw validationError(problem, problem === 'MONTH_OUTSIDE_YEAR' ? 'A month is outside the budget’s financial year' : 'An amount is negative or too large', { field: 'amounts' });
    return amounts;
  }

  const assertPlansSomething = (amounts: Readonly<Record<IsoMonth, bigint>>) => {
    if (!Object.values(amounts).some((v) => v > 0n)) throw validationError('BUDGET_LINE_EMPTY', 'A line needs an amount in at least one month', { field: 'amounts' });
  };

  /** Each id names something live of this profile. Read once per id, however many lines. */
  async function assertRefs(c: Context<AppEnv>, lines: ReadonlyArray<{ categoryId?: string | null | undefined; customerId?: string | null | undefined; projectId?: string | null | undefined }>) {
    const { organization } = sessionAuth(c);
    const missing = (field: string) => validationError('NOT_FOUND', `No such ${field.replace('Id', '')}`, { field });
    const ids = (field: 'categoryId' | 'customerId' | 'projectId') => [...new Set(lines.flatMap((l) => l[field] ?? []))];
    for (const id of ids('categoryId')) if (!(await store.expenseCategories.getById(organization.id, id))) throw missing('categoryId');
    for (const id of ids('customerId')) if (!(await store.customers.getById(organization.id, id))) throw missing('customerId');
    for (const id of ids('projectId')) if (!(await store.projects.getById(organization.id, id))) throw missing('projectId');
  }

  async function newLines(c: Context<AppEnv>, wire: ReadonlyArray<z.infer<typeof NewLineSchema>>, budget: Pick<BudgetRecord, 'fiscalYear' | 'startMonth' | 'status'>): Promise<NewBudgetLine[]> {
    const { organization } = sessionAuth(c);
    const months = fiscalMonths(budget.fiscalYear, budget.startMonth);
    // A line added to an approved budget starts now: what was approved for the months before stays.
    const from = budget.status === 'APPROVED' ? currentMonth(c) : null;
    await assertRefs(c, wire);
    const lines: NewBudgetLine[] = [];
    for (const l of wire) {
      const only = (allowed: ReadonlyArray<'categoryId' | 'customerId' | 'projectId' | 'transferProfileId'>) => {
        for (const field of ['categoryId', 'customerId', 'projectId', 'transferProfileId'] as const) if (l[field] && !allowed.includes(field)) throw validationError('BUDGET_LINE_FIELD', `${field} doesn’t go with ${l.direction}`, { field });
      };
      only(l.direction === 'OUT' ? ['categoryId', 'projectId'] : l.direction === 'IN' ? ['customerId', 'projectId'] : ['transferProfileId']);
      if (l.direction === 'TRANSFER') {
        const target = l.transferProfileId && l.transferProfileId !== organization.id ? await store.organizations.getById(l.transferProfileId) : null;
        if (!ownsBoth(c, target)) throw validationError('TRANSFER_PROFILE_NOT_OWNED', 'A transfer goes to another profile of your own', { field: 'transferProfileId' });
      }
      const amounts = appliedFrom({}, amountsOf(l.amounts, l.currency, months), from);
      assertPlansSomething(amounts);
      lines.push({ direction: l.direction, name: l.name ?? null, currency: l.currency, amounts, categoryId: l.categoryId ?? null, customerId: l.customerId ?? null, projectId: l.projectId ?? null, transferProfileId: l.transferProfileId ?? null, source: l.source ?? 'TYPED' });
    }
    return lines;
  }

  /** The lines a write names, with their budgets; a transfer the person doesn't own on both sides is refused. */
  async function writableLines(c: Context<AppEnv>, ids: readonly string[]): Promise<Array<{ line: BudgetLineRecord; budget: BudgetRecord }>> {
    const here = sessionAuth(c).organization;
    const out: Array<{ line: BudgetLineRecord; budget: BudgetRecord }> = [];
    for (const id of new Set(ids)) {
      const line = await store.budgets.getLine(here.id, id);
      const budget = line ? await store.budgets.getById(line.organizationId, line.budgetId) : null;
      if (!line || !budget) throw new ApiError('NOT_FOUND', 'No such line');
      if (line.direction === 'TRANSFER') {
        const other = await store.organizations.getById(line.organizationId === here.id ? line.transferProfileId! : line.organizationId);
        if (!ownsBoth(c, other)) {
          const { firmRole } = sessionAuth(c);
          throw firmRole ? roleNotPermitted(firmRole, { action: 'budgets.transfer' }) : new ApiError('ROLE_NOT_PERMITTED', 'Only the person who owns both profiles changes a transfer', { action: 'budgets.transfer' });
        }
      }
      out.push({ line, budget });
    }
    return out;
  }

  // ---- financial year --------------------------------------------------------

  const FiscalYearSchema = z.object({ startMonth: z.number().int().min(1).max(12) }).strict().openapi('FiscalYearSetting');

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/profile/fiscal-year', tags: TAGS, summary: 'The month the profile’s financial year starts in (MUT-1515)',
      security: SESSION_ONLY, middleware: [read] as const,
      responses: { 200: json('The setting', FiscalYearSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => c.json({ startMonth: await store.budgets.fiscalStartOf(sessionAuth(c).organization.id) }, 200),
  );

  app.openapi(
    createRoute({
      method: 'put', path: '/v1/profile/fiscal-year', tags: TAGS, summary: 'Set the month the financial year starts in (MUT-1515)',
      description: 'Owners only. A draft budget moves onto the new months, each amount staying in its calendar month; an approved budget keeps its months. Setting the old month back restores a draft exactly.',
      security: SESSION_ONLY, middleware: [write] as const,
      request: { body: jsonBody(FiscalYearSchema) },
      responses: { 200: json('The setting', FiscalYearSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOwner(c, 'profile.fiscal_year');
      const { startMonth } = c.req.valid('json');
      const { id } = sessionAuth(c).organization;
      if ((await store.budgets.fiscalStartOf(id)) !== startMonth) {
        await store.budgets.setFiscalStart(id, startMonth, c.get('now')());
        await audit(c, 'profile.fiscal_year_set', null, { startMonth });
      }
      return c.json({ startMonth }, 200);
    },
  );

  // ---- budgets ---------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/budgets', tags: TAGS, summary: 'The profile’s budgets, and the years it may budget (MUT-1515)',
      security: SESSION_ONLY, middleware: [read] as const,
      responses: {
        200: json('The budgets', z.object({
          budgets: z.array(BudgetSchema),
          startMonth: z.number().int(),
          currentYear: z.number().int().openapi({ description: 'The financial year today is in.' }),
          years: z.array(z.object({ fiscalYear: z.number().int(), months: z.array(IsoMonthSchema), allowed: z.boolean().openapi({ description: 'False: the plan has no budget for this year (`limits.budgetYears`).' }) })).openapi({ description: 'The current financial year and the next one.' }),
          baseCurrency: CurrencySchema.openapi({ description: 'The profile’s own currency, the one `base` totals are in.' }),
          lineCap: z.number().int().nullable().openapi({ description: 'Lines the plan allows on one budget; null = no limit.' }),
          canEdit: z.boolean(),
          canApprove: z.boolean(),
        }).openapi('BudgetList')),
        ...notFoundResponse, ...errorResponses,
      },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const [budgets, startMonth, limits] = await Promise.all([store.budgets.list(organization.id), store.budgets.fiscalStartOf(organization.id), limitsOf(c)]);
      const currentYear = fiscalYearOf(currentMonth(c), startMonth);
      const nameOf = names(organization.id);
      return c.json({
        budgets: await Promise.all(budgets.map((b) => budgetWire(b, nameOf))),
        startMonth,
        currentYear,
        years: [currentYear, currentYear + 1].map((fiscalYear, i) => ({ fiscalYear, months: fiscalMonths(fiscalYear, startMonth), allowed: limits.years === null || i < limits.years })),
        baseCurrency: organization.defaultCurrency as Currency,
        lineCap: limits.lines,
        canEdit: mayWrite(c),
        canApprove: isOwner(c),
      }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/budgets', tags: TAGS, summary: 'Start a draft budget for a financial year, with its first lines (MUT-1515)',
      description: 'The current financial year or the next. One budget per year: 409 BUDGET_EXISTS names it. All the lines or none. Over the plan: 409 PLAN_LIMIT (`budgetLines`, `budgetYears`). A draft an accountant or a bookkeeper prepares puts one notice in each owner’s bell.',
      security: SESSION_ONLY, middleware: [write, idempotent(store, 'budgets.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(z.object({ fiscalYear: z.number().int().min(2000).max(2200), lines: z.array(NewLineSchema).max(MAX_LINES_AT_ONCE).optional() }).strict().openapi('CreateBudgetRequest')) },
      responses: { 201: json('The draft', BudgetWithLinesSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const { fiscalYear, lines = [] } = c.req.valid('json');
      const now = c.get('now')();
      const startMonth = await store.budgets.fiscalStartOf(organization.id);
      const ahead = fiscalYear - fiscalYearOf(currentMonth(c), startMonth);
      if (ahead < 0 || ahead > 1) throw validationError('BUDGET_YEAR', 'A budget is for the current financial year or the next', { field: 'fiscalYear' });
      const limits = await limitsOf(c);
      if (limits.years !== null && ahead >= limits.years) throw overLimit(c, limits.plan, 'budgetYears', limits.years, limits.years);
      const owner = isOwner(c);
      const result = await store.budgets.create({ organizationId: organization.id, fiscalYear, startMonth, preparedByUserId: owner ? null : user.id, lines: await newLines(c, lines, { fiscalYear, startMonth, status: 'DRAFT' }), actor: actorOf(c), cap: limits.lines }, now);
      if (result.kind === 'exists') throw new ApiError('CONFLICT', 'This financial year already has a budget', { reason: 'BUDGET_EXISTS', budgetId: result.budget.id });
      if (result.kind !== 'created') throw refused(c, result, limits);
      await audit(c, 'budget.created', result.budget.id, { fiscalYear, lines: result.lines.length });
      if (!owner) await deps.budgetReady?.({ organization, budget: result.budget, preparedByUserId: user.id, now });
      return c.json(await whole(c, result.budget), 201);
    },
  );

  // Before /v1/budgets/{budgetId}, which would take these words as an id.
  app.openapi(
    createRoute({
      method: 'get', path: '/v1/budgets/suggestions', tags: TAGS, summary: 'Lines suggested from the profile’s own records (MUT-1516)',
      description: 'From full months only: the median of up to the last six for what is paid most months, its own months for what is paid every few months or once a year, live retainers for income, and money received (never Owed). Each keeps its currency. Nothing is stored. `history: thin` (under three full months) or `none`: ask the question sets.',
      security: SESSION_ONLY, middleware: [read] as const,
      request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2200) }) },
      responses: { 200: json('The suggestions', z.object({ history: z.enum(['none', 'thin', 'rich']), monthsUsed: z.number().int(), suggestions: z.array(SuggestionSchema) }).openapi('BudgetSuggestions')), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, scopes } = sessionAuth(c);
      const month = currentMonth(c);
      const budgetMonths = fiscalMonths(c.req.valid('query').year, await store.budgets.fiscalStartOf(organization.id));
      const [money, agreed, categories] = await Promise.all([
        readMoney(store, organization.id, lookbackStart(month, LOOKBACK_MONTHS), todayFor(organization, c.get('now')())),
        // An accountant reads no agreements (ADR-245): their suggestions have received money only.
        scopes.includes('agreements:read') ? readAgreedIncome(store, organization.id, budgetMonths) : [],
        store.expenseCategories.list(organization.id, { includeArchived: true }),
      ]);
      const byId = new Map(categories.map((k) => [k.id, k]));
      const live = (id: string | null) => id === null || byId.get(id)?.archivedAt === null;
      const result = suggestBudget({ currentMonth: month, budgetMonths, ...money, agreed, presetKeyOf: (id) => presetKeyForName(byId.get(id)?.name ?? '') });
      const suggestions = await Promise.all(
        result.suggestions.filter((s) => live(s.categoryId)).map(async (s) => ({ ...s, currency: s.currency as Currency, amounts: amountsWire(s.amounts, s.currency), customerName: s.customerId ? ((await store.customers.getById(organization.id, s.customerId))?.name ?? null) : null })),
      );
      return c.json({ history: result.history, monthsUsed: result.monthsUsed, suggestions }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/budgets/question-sets', tags: TAGS, summary: 'The guided questions, by set (MUT-1516)',
      description: 'A business is asked about its own categories, by group; a person about their home, transport and family. Each answer is a monthly line on the category. Names follow Accept-Language.',
      security: SESSION_ONLY, middleware: [read] as const,
      responses: { 200: json('The sets', z.object({ sets: z.array(QuestionSetSchema) })), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, access } = sessionAuth(c);
      if (access !== 'accountant') await seedCategoriesIfEmpty(c, store);
      const lang = requestLanguage(c);
      const categories = displayCategoryNames(await store.expenseCategories.list(organization.id, { includeArchived: true }), lang);
      const sets = questionSetsFor({ personal: profileTypeOf(organization) === 'PERSONAL', categories }, lang);
      return c.json({ sets: sets.map((s) => ({ ...s, open: OPEN_WHEN_THIN.has(s.key) })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/budgets/glimpse', tags: TAGS, summary: 'The approved budget per expense category, for the Expenses page (MUT-1517)',
      description: 'Only an approved budget, only categories with a line that month; empty otherwise. `actual` is the whole category in that currency, as the expense summary has it.',
      security: SESSION_ONLY, middleware: [read] as const,
      request: { query: z.object({ month: IsoMonthSchema }) },
      responses: { 200: json('The figures', z.object({ budgetId: z.string().uuid().nullable(), categories: z.array(z.object({ categoryId: z.string().uuid().nullable(), currency: CurrencySchema, budgeted: AmountSchema, actual: AmountSchema, remaining: AmountSchema, over: z.boolean() })) }).openapi('BudgetGlimpse')), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const { month } = c.req.valid('query');
      const budget = (await store.budgets.list(organization.id)).find((b) => b.status === 'APPROVED' && fiscalMonths(b.fiscalYear, b.startMonth).includes(month));
      if (!budget) return c.json({ budgetId: null, categories: [] }, 200);
      const { from, to } = monthRange(month);
      const [lines, money] = await Promise.all([store.budgets.linesOf(budget), readMoney(store, organization.id, from, to)]);
      const view = monthVsActual({ lines, month, months: fiscalMonths(budget.fiscalYear, budget.startMonth), ...money });
      return c.json({
        budgetId: budget.id,
        categories: categoryGlimpses(view).map((g) => ({ categoryId: g.categoryId, currency: g.currency as Currency, budgeted: moneyText(g.budgetedMinor, g.currency), actual: moneyText(g.actualMinor, g.currency), remaining: moneyText(g.budgetedMinor - g.actualMinor, g.currency), over: g.actualMinor > g.budgetedMinor })),
      }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/budgets/{budgetId}', tags: TAGS, summary: 'A budget and its lines (MUT-1515)',
      description: 'The lines in the order they were added, then transfers other profiles of the owner make to this one.',
      security: SESSION_ONLY, middleware: [read] as const,
      request: { params: idParam },
      responses: { 200: json('The budget', BudgetWithLinesSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => c.json(await whole(c, await budgetOf(c, c.req.valid('param').budgetId)), 200),
  );

  app.openapi(
    createRoute({
      method: 'delete', path: '/v1/budgets/{budgetId}', tags: TAGS, summary: 'Delete a draft and its lines (MUT-1515)',
      description: 'An approved budget is never deleted: 409 BUDGET_APPROVED.',
      security: SESSION_ONLY, middleware: [write] as const,
      request: { params: idParam },
      responses: { 204: { description: 'Deleted' }, ...conflictResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const budget = await budgetOf(c, c.req.valid('param').budgetId);
      if (!(await store.budgets.deleteDraft(budget.organizationId, budget.id))) throw new ApiError('CONFLICT', 'An approved budget can’t be deleted', { reason: 'BUDGET_APPROVED' });
      await audit(c, 'budget.deleted', budget.id, { fiscalYear: budget.fiscalYear });
      return c.body(null, 204);
    },
  );

  for (const [action, status] of [['approve', 'APPROVED'], ['unapprove', 'DRAFT']] as const) {
    app.openapi(
      createRoute({
        method: 'post', path: `/v1/budgets/{budgetId}/${action}`, tags: TAGS, summary: action === 'approve' ? 'Approve a budget (MUT-1515, If-Match)' : 'Back to draft: the Undo after approving (MUT-1515, If-Match)',
        description: 'Owners and co-owners only: 403 ROLE_NOT_PERMITTED for anyone else. A repeat answers the budget as it is.',
        security: SESSION_ONLY, middleware: [write, ifMatch()] as const,
        request: { params: idParam, headers: IfMatchHeaderSchema },
        responses: { 200: json('The budget', BudgetSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
      }),
      async (c) => {
        assertOwner(c, 'budgets.approve');
        const budget = await budgetOf(c, c.req.valid('param').budgetId);
        if (budget.status === status) return c.json(await budgetWire(budget), 200);
        const result = await store.budgets.setStatus(budget.organizationId, budget.id, c.get('expectedVersion'), status, sessionAuth(c).user.id, c.get('now')());
        if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such budget');
        if (result.kind === 'stale') throw versionMismatch(result.record.version);
        await audit(c, action === 'approve' ? 'budget.approved' : 'budget.unapproved', budget.id, { fiscalYear: budget.fiscalYear });
        return c.json(await budgetWire(result.record), 200);
      },
    );
  }

  // ---- lines -----------------------------------------------------------------

  const LinesSchema = z.object({ lines: z.array(BudgetLineSchema) });

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/budgets/{budgetId}/lines', tags: TAGS, summary: 'Add lines (MUT-1515)',
      description: 'All or none. One line per category, customer or profile, project and currency: 409 BUDGET_LINE_EXISTS. On an approved budget they start this month. Over the plan’s `budgetLinesMax`: 409 PLAN_LIMIT (`budgetLines`).',
      security: SESSION_ONLY, middleware: [write, idempotent(store, 'budgets.lines.add')] as const,
      request: { params: idParam, headers: IdempotencyHeaderSchema, body: jsonBody(z.object({ lines: z.array(NewLineSchema).min(1).max(MAX_LINES_AT_ONCE) }).strict().openapi('AddBudgetLinesRequest')) },
      responses: { 201: json('The new lines', LinesSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const budget = await budgetOf(c, c.req.valid('param').budgetId);
      const limits = await limitsOf(c);
      const result = await store.budgets.addLines({ organizationId: budget.organizationId, budgetId: budget.id, lines: await newLines(c, c.req.valid('json').lines, budget), actor: actorOf(c), cap: limits.lines }, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such budget');
      if (result.kind !== 'added') throw refused(c, result, limits);
      return c.json({ lines: await linesWire(c, result.lines) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/budget-lines/{lineId}', tags: TAGS, summary: 'A line with its history (MUT-1515)',
      security: SESSION_ONLY, middleware: [read] as const,
      request: { params: lineParam },
      responses: {
        200: json('The line', z.object({
          line: BudgetLineSchema,
          history: z.array(PersonSchema.extend({ before: AmountsSchema, after: AmountsSchema })).openapi({ description: 'Newest first; only the months that changed, in the line’s currency.' }),
        }).openapi('BudgetLineDetail')),
        ...notFoundResponse, ...errorResponses,
      },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const line = await store.budgets.getLine(organization.id, c.req.valid('param').lineId);
      if (!line) throw new ApiError('NOT_FOUND', 'No such line');
      const nameOf = names(organization.id);
      const changes = await store.budgets.changesOf(organization.id, line.id);
      return c.json({
        line: (await linesWire(c, [line], nameOf))[0]!,
        history: await Promise.all(changes.map(async (h) => ({ name: await nameOf(h.userId, h.byOffice), accountant: h.byOffice, at: h.at.toISOString(), before: amountsWire(h.before, line.currency), after: amountsWire(h.after, line.currency) }))),
      }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch', path: '/v1/budget-lines/{lineId}', tags: TAGS, summary: 'Change a line (MUT-1515, If-Match)',
      description: '`amounts` replaces the line’s months. On an approved budget it reaches this month and later, unless `applyFrom` names an earlier one; every change is in the line’s history. The currency can’t change while earlier months keep theirs: 422 BUDGET_CURRENCY_LOCKED. A transfer changes on both profiles.',
      security: SESSION_ONLY, middleware: [write, ifMatch()] as const,
      request: { params: lineParam, headers: IfMatchHeaderSchema, body: jsonBody(PatchLineSchema) },
      responses: { 200: json('The line', BudgetLineSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { amounts: wire, applyFrom, currency: newCurrency, ...rest } = c.req.valid('json');
      const [{ line, budget }] = (await writableLines(c, [c.req.valid('param').lineId])) as [{ line: BudgetLineRecord; budget: BudgetRecord }];
      if ((rest.categoryId && line.direction !== 'OUT') || (rest.customerId && line.direction !== 'IN') || (rest.projectId && line.direction === 'TRANSFER')) throw validationError('BUDGET_LINE_FIELD', `That doesn’t go with ${line.direction}`);
      await assertRefs(c, [rest]);
      const from = budget.status === 'APPROVED' ? (applyFrom ?? currentMonth(c)) : null;
      const currency = (newCurrency ?? line.currency) as Currency;
      if (currency !== line.currency) {
        if (!wire) throw validationError('BUDGET_CURRENCY_AMOUNTS', 'A new currency needs its amounts', { field: 'amounts' });
        if (from !== null && Object.keys(line.amounts).some((m) => m < from)) throw validationError('BUDGET_CURRENCY_LOCKED', 'Earlier months are in the line’s currency; add a line in the new one', { field: 'currency' });
      }
      const amounts = wire ? appliedFrom(line.amounts, amountsOf(wire, currency, fiscalMonths(budget.fiscalYear, budget.startMonth)), from) : line.amounts;
      assertPlansSomething(amounts);
      const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
      const result = await store.budgets.updateLine(sessionAuth(c).organization.id, line.id, c.get('expectedVersion'), { ...patch, currency, amounts }, actorOf(c), c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such line');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      if (result.kind !== 'updated') throw refused(c, result, await limitsOf(c));
      return c.json((await linesWire(c, [result.record]))[0]!, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/budget-lines/remove', tags: TAGS, summary: 'Remove lines (MUT-1515)',
      description: 'From a draft they go; from an approved budget they plan nothing from this month on and keep the months before. Undone with /restore. A line already removed is skipped.',
      security: SESSION_ONLY, middleware: [write] as const,
      request: { body: jsonBody(lineIds.openapi('BudgetLineIds')) },
      responses: { 200: json('The ids removed', z.object({ lineIds: z.array(z.string().uuid()) })), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const named = await writableLines(c, c.req.valid('json').lineIds);
      const month = currentMonth(c);
      const removed: string[] = [];
      for (const approved of [false, true]) {
        const ids = named.filter(({ budget }) => (budget.status === 'APPROVED') === approved).map(({ line }) => line.id);
        if (ids.length > 0) removed.push(...(await store.budgets.removeLines(sessionAuth(c).organization.id, ids, approved ? month : null, actorOf(c), c.get('now')())).map((l) => l.id));
      }
      return c.json({ lineIds: removed }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/budget-lines/restore', tags: TAGS, summary: 'Bring removed lines back (MUT-1515)',
      description: 'The Undo after a removal: all of them or none. 409 BUDGET_LINE_EXISTS when another line took the place, 409 PLAN_LIMIT over the plan.',
      security: SESSION_ONLY, middleware: [write] as const,
      request: { body: jsonBody(lineIds) },
      responses: { 200: json('The lines', LinesSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const named = await writableLines(c, c.req.valid('json').lineIds);
      const limits = await limitsOf(c);
      const result = await store.budgets.restoreLines(sessionAuth(c).organization.id, named.map(({ line }) => line.id), limits.lines, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No removed line to bring back');
      if (result.kind !== 'added') throw refused(c, result, limits);
      return c.json({ lines: await linesWire(c, result.lines) }, 200);
    },
  );

  // ---- a month against what happened -----------------------------------------

  /** MUT-2452 (ADR-750 d5): what owners paid themselves in the range, for the planned transfers it is the actual of. Null while OWN_WITHDRAWALS is off. */
  async function paidToYous(c: Context<AppEnv>, lines: readonly BudgetLineRecord[], from: string, to: string): Promise<{ rows: PaidRow[]; yous: Set<string> } | null> {
    if (!c.get('ownWithdrawals')) return null;
    const { organization } = sessionAuth(c);
    const targets = await store.organizations.getByIds([...new Set(lines.flatMap((l) => (l.transferProfileId ? [l.transferProfileId] : [])))]);
    const youOf = new Map(targets.flatMap((o) => (o.personalOwnerUserId ? [[o.personalOwnerUserId, o.id] as const] : [])));
    if (youOf.size === 0) return { rows: [], yous: new Set() };
    const withdrawals = organization.personalOwnerUserId ? await store.ownWithdrawals.listByPerson(organization.personalOwnerUserId, { from, to }) : await store.ownWithdrawals.listByBusiness(organization.id, { from, to });
    const rows = withdrawals.flatMap((w): PaidRow[] => {
      const toProfileId = w.personUserId ? youOf.get(w.personUserId) : undefined;
      return toProfileId ? [{ organizationId: w.organizationId, toProfileId, currency: w.currency, amountMinor: w.amountMinor }] : [];
    });
    return { rows, yous: new Set(youOf.values()) };
  }

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/budgets/{budgetId}/month/{month}', tags: TAGS, summary: 'A month of the budget against what was spent and received (MUT-1517)',
      description: 'Spent and received are the expense summary’s and Reports’ own figures: approved expenses less supplier credits, money received less refunds, never Owed. Each lands on one line, or in `notBudgeted`. Totals per currency; `base` converts them for display at `rates` (ADR-004). Transfers are in no total.',
      security: SESSION_ONLY, middleware: [read] as const,
      request: { params: idParam.extend({ month: IsoMonthSchema }) },
      responses: { 200: json('The month', MonthSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const { budgetId, month } = c.req.valid('param');
      const budget = await budgetOf(c, budgetId);
      const months = fiscalMonths(budget.fiscalYear, budget.startMonth);
      if (!months.includes(month)) throw validationError('MONTH_OUTSIDE_YEAR', 'The month is outside the budget’s financial year', { field: 'month' });
      const { from, to } = monthRange(month);
      const [lines, money] = await Promise.all([store.budgets.linesOf(budget), readMoney(store, organization.id, from, to)]);
      const paid = await paidToYous(c, lines, from, to);
      const view = monthVsActual({ lines, month, months, ...money, ...(paid ? { paid } : {}) });
      const base = organization.defaultCurrency as Currency;
      const reading = view.totals.some((t) => t.currency !== base) ? await readRates(deps.fxRates, base, c.get('reportError')) : null;
      return c.json({
        month,
        started: month <= currentMonth(c),
        lines: view.lines.map(({ line, group, budgetedMinor, actualMinor }) => ({
          lineId: line.id,
          group,
          budgeted: moneyText(budgetedMinor, line.currency),
          actual: actualMinor === null ? null : moneyText(actualMinor, line.currency),
          remaining: actualMinor === null ? null : moneyText(budgetedMinor - actualMinor, line.currency),
          over: line.direction === 'OUT' && actualMinor !== null && actualMinor > budgetedMinor,
        })),
        notBudgeted: view.notBudgeted.map((r) => ({ direction: r.direction, currency: r.currency as Currency, categoryId: r.categoryId, customerId: r.customerId, total: moneyText(r.totalMinor, r.currency), count: r.count })),
        totals: view.totals.map((t) => totalsWire(t.currency as Currency, t)),
        base: baseTotals(view.totals, reading?.rates ?? null, base),
        rates: reading ? { date: reading.date, source: 'ECB' as const, stale: reading.stale, rates: reading.rates.filter((r) => r.currency !== base && view.totals.some((t) => t.currency === r.currency)).map(({ currency, rate, source, rateDate }) => ({ currency, rate, ...(source ? { source, rateDate } : {}) })) } : null,
      }, 200);
    },
  );

  return app;
}

const moneyText = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });

type Figures = Omit<CurrencyTotals, 'currency'>;

function totalsWire(currency: Currency, t: Figures) {
  return {
    currency,
    incomeBudgeted: moneyText(t.incomeBudgetedMinor, currency),
    incomeActual: moneyText(t.incomeActualMinor, currency),
    expenseBudgeted: moneyText(t.expenseBudgetedMinor, currency),
    expenseActual: moneyText(t.expenseActualMinor, currency),
    expenseRemaining: moneyText(t.expenseBudgetedMinor - t.expenseActualMinor, currency),
    leftOver: moneyText(t.incomeBudgetedMinor - t.expenseBudgetedMinor, currency),
  };
}

/** Every currency in the profile's own, for display only; null when a currency has no rate (never a guess). */
function baseTotals(totals: readonly CurrencyTotals[], rates: readonly FxRate[] | null, base: Currency) {
  const converted = (pick: (t: CurrencyTotals) => bigint) => convertToBase(totals.map((t) => ({ currency: t.currency as Currency, minor: pick(t) })), rates, base);
  const figures = { incomeBudgetedMinor: converted((t) => t.incomeBudgetedMinor), incomeActualMinor: converted((t) => t.incomeActualMinor), expenseBudgetedMinor: converted((t) => t.expenseBudgetedMinor), expenseActualMinor: converted((t) => t.expenseActualMinor) };
  return Object.values(figures).some((v) => v === null) ? null : totalsWire(base, figures as Figures);
}
