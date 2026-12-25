import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import type { AppEnv } from '../auth/middleware.js';
import { amountIn } from '../budgets/amounts.js';
import { fiscalMonths } from '../budgets/months.js';
import { lookbackStart, readMoney } from '../budgets/read.js';
import { addDays, isIsoDate, monthOf, type IsoDate, type IsoMonth } from '../dates.js';
import { ApiError } from '../errors.js';
import { convertToBase, crossRates, type CachedFxRates } from '../fx-rates.js';
import { readRates, type RatesReading } from '../fx-reading.js';
import { identityIdempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { currencyExponent, formatMoney, MoneyParseError, parseMoney, type Currency } from '../money.js';
import { paidToYouByMonth } from '../own-withdrawals/income.js';
import { isYou, memberProfilesOf } from '../personal-profile.js';
import { SAVINGS_GOAL_KINDS, type JsonObject, type LedgerStore, type NewSavingsGoalEntry, type Organization, type SavingsGoalEntryRecord, type SavingsGoalPatch, type SavingsGoalRate, type SavingsGoalRecord } from '../repositories/ports.js';
import { GOAL_ENTRY_KINDS, monthOutlook, monthSoFar, OUTLOOK_REASONS, planGoal, shareLeft, USUAL_MONTHS, type Flow, type GoalPlan, type GoalShare, type MonthFlow, type MonthOutlook } from '../savings-goals/plan.js';
import { AmountSchema, CurrencySchema, IfMatchHeaderSchema, IsoDateSchema, IsoMonthSchema } from '../schemas.js';
import { BudgetRatesSchema } from './budgets.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * MUT-2456 (epic MUT-2446, ADR-750): what a person saves for, and the money they set aside. On their You profile only, and
 * theirs alone: the routes take no profile, act on the caller's own You, and answer 404 to anyone else (savings-goals/access.ts).
 * The saved amount is the opening amount plus the entries, worked out on each read; the rules are savings-goals/plan.ts.
 * Setting money aside writes no expense and no income. Dark behind SAVINGS_GOALS (404 off).
 */
export interface SavingsGoalRouteDeps {
  fxRates: CachedFxRates | null;
}

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const TAGS = ['Savings goals'];
const NAME_MAX = 80;
/** A plan may not run longer than this many months. */
const MAX_PLAN_MONTHS = 1200;
const RATE_DECIMALS = 8;
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const RateSchema = z.object({ rate: z.number(), source: z.literal('ECB'), date: IsoDateSchema }).openapi('SavingsGoalRate', { description: 'The rate an amount in another currency was read at: units of that currency per 1 of the goal’s.' });

const GoalSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    kind: z.enum(SAVINGS_GOAL_KINDS),
    main: z.boolean().openapi({ description: 'The first goal in the order that is not closed.' }),
    position: z.number().int().nullable().openapi({ description: 'Among the goals not closed, 0 first; null once closed.' }),
    state: z.enum(['ACTIVE', 'PAUSED', 'REACHED', 'CLOSED']).openapi({ description: 'REACHED is what the entries say: everything is saved. The other three are the person’s.' }),
    currency: CurrencySchema,
    amount: AmountSchema,
    opening: AmountSchema.openapi({ description: 'Saved before the goal was made.' }),
    saved: AmountSchema.openapi({ description: '`opening` plus the entries.' }),
    remaining: AmountSchema,
    percent: z.number().int().openapi({ description: '0 to 100; 100 only when reached.' }),
    targetDate: IsoDateSchema.nullable().openapi({ description: 'The date the person gave; null when they gave a monthly amount, or neither.' }),
    monthly: AmountSchema.nullable().openapi({ description: 'The monthly amount the person gave; null when they gave a date, or neither.' }),
    plan: z
      .object({
        monthly: AmountSchema.openapi({ description: 'From the date: remaining ÷ months left, rounded up to 10 units of the currency; the last month takes the difference.' }),
        monthsLeft: z.number().int().openapi({ description: 'Months that still save: this one counts, the month it is due in doesn’t.' }),
        finishMonth: IsoMonthSchema.openapi({ description: 'The date’s month; computed when the person gave a monthly amount.' }),
        expected: AmountSchema.openapi({ description: 'Expected by now: what the plan had set aside by the end of the last full month. A skipped month adds nothing.' }),
        behind: AmountSchema.openapi({ description: 'Below `expected` after a month that closed with nothing set aside; else 0. A month that was confirmed or skipped is not one. It is about the month before `month.month`: a SKIP dated in that month is "Leave it as it is".' }),
      })
      .nullable()
      .openapi({ description: 'Null without a date or a monthly amount, and while the goal is paused, reached or closed.' }),
    thisMonth: z
      .object({
        setAside: AmountSchema.openapi({ description: 'Net, this month.' }),
        done: z.boolean().openapi({ description: 'The month’s amount was confirmed (a MONTH entry).' }),
        skipped: z.boolean().openapi({ description: 'MUT-2458: the person skipped the month (a SKIP entry); `suggested` is then 0. Never true together with `done`.' }),
        suggested: AmountSchema.nullable().openapi({ description: 'What to set aside now. Over all the goals it never passes `month.left`; the main goal comes first. Null without a plan.' }),
        limited: z.boolean().openapi({ description: '`suggested` is less than the goal asks for, because no more remains.' }),
        basis: z.enum(['budget', 'history', 'goal']).openapi({ description: '`goal`: what remains is not known (`month.reason`), so the amount is the goal’s own and says nothing about what the person can afford.' }),
      }),
    bought: z
      .object({ expenseId: z.string().uuid(), covered: AmountSchema.openapi({ description: 'What the goal paid of it, in the expense’s currency; 0 when the expense was since deleted or moved.' }), currency: CurrencySchema.nullable(), rate: RateSchema.nullable() })
      .nullable()
      .openapi({ description: 'The purchase. It stays in the expense totals; `covered` was set aside before, so it is not taken from what remains a second time.' }),
    stillSetAsideOn: IsoDateSchema.nullable().openapi({ description: 'MUT-2458: the last day the person said the saved money is still set aside; null before the first answer.' }),
    createdAt: z.string().datetime(),
    version: z.number().int(),
  })
  .openapi('SavingsGoal');

const EntrySchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(GOAL_ENTRY_KINDS),
    amount: AmountSchema.openapi({ description: 'In the goal’s currency; negative on a TAKE_OUT, 0 on a SKIP.' }),
    occurredOn: IsoDateSchema,
    original: z.object({ amount: AmountSchema, currency: CurrencySchema, rate: RateSchema }).nullable().openapi({ description: 'What was typed, when it was in another currency.' }),
    createdAt: z.string().datetime(),
  })
  .openapi('SavingsGoalEntry');

const MonthSchema = z
  .object({
    month: IsoMonthSchema,
    currency: CurrencySchema.openapi({ description: 'You’s own currency; every figure here is in it, at `rates`.' }),
    basis: z.enum(['budget', 'history']).nullable().openapi({ description: 'The approved budget’s month, else the usual month: the median of up to the last six full ones. Null when not known.' }),
    reason: z.enum(OUTLOOK_REASONS).nullable().openapi({ description: 'Why what remains is not known. NO_HISTORY and THIN_HISTORY: under three full months. NO_INCOME, NO_SPENDING: too little of it is logged. NO_RATE: a currency could not be converted.' }),
    monthsUsed: z.number().int(),
    income: AmountSchema.nullable(),
    spending: AmountSchema.nullable().openapi({ description: 'Without what goals paid for.' }),
    setAside: AmountSchema.nullable().openapi({ description: 'Over every goal, this month. Never spending and never income.' }),
    left: AmountSchema.nullable().openapi({ description: 'income − spending − setAside; may be negative. Null when not known.' }),
    paidFromGoals: AmountSchema.nullable().openapi({ description: 'What this month’s purchases took from goals.' }),
    rates: BudgetRatesSchema.nullable(),
  })
  .openapi('SavingsMonth');

const SoFarSchema = z
  .object({
    currency: CurrencySchema,
    cameIn: AmountSchema,
    spent: AmountSchema.openapi({ description: 'Without what goals paid for: that money was set aside before.' }),
    setAside: AmountSchema.openapi({ description: 'Net, over the goals in this currency.' }),
    left: AmountSchema.openapi({ description: 'cameIn − spent − setAside; may be negative.' }),
  })
  .openapi('SavingsMonthSoFar');

const kind = z.enum(SAVINGS_GOAL_KINDS);
const name = z.string().trim().min(1).max(NAME_MAX);
const NewGoalSchema = z
  .object({
    name,
    kind,
    currency: CurrencySchema,
    amount: AmountSchema,
    opening: AmountSchema.optional(),
    targetDate: IsoDateSchema.nullable().optional(),
    monthly: AmountSchema.nullable().optional(),
  })
  .strict()
  .openapi('NewSavingsGoal', { description: 'A `targetDate` or a `monthly` amount, or neither: the other is computed. The currency can’t change later.' });

const PatchGoalSchema = z
  .object({
    name: name.optional(),
    kind: kind.optional(),
    amount: AmountSchema.optional(),
    opening: AmountSchema.optional(),
    targetDate: IsoDateSchema.nullable().optional(),
    monthly: AmountSchema.nullable().optional(),
    state: z.enum(['ACTIVE', 'PAUSED', 'CLOSED']).optional(),
    position: z.number().int().min(0).optional().openapi({ description: '0 makes it the main goal.' }),
    stillSetAsideOn: IsoDateSchema.optional().openapi({ description: 'MUT-2458: the day the person answered that the money is still set aside. Not after today. An earlier day than the one kept changes nothing. With "Another amount", also send the difference as an ADD or a TAKE_OUT entry.' }),
  })
  .strict()
  .openapi('SavingsGoalPatch', { description: 'Giving a `targetDate` clears `monthly`, and the reverse. A new plan starts the expected line again from what is saved.' });

const NewEntrySchema = z
  .object({
    kind: z.enum(GOAL_ENTRY_KINDS).openapi({ description: 'MONTH: the month’s amount, once a month (409 MONTH_DONE). ADD: money besides it. TAKE_OUT: money taken back. SKIP (MUT-2458): the month of `occurredOn` is passed on; 409 MONTH_DONE when it already has its MONTH or its SKIP. A MONTH takes the place of a SKIP.' }),
    amount: AmountSchema.optional().openapi({ description: 'Above 0. Required, except on a SKIP, which takes no `amount` and no `currency`.' }),
    currency: CurrencySchema.optional().openapi({ description: 'Default the goal’s. Another one is converted at the reference rate, and kept as typed beside it.' }),
    occurredOn: IsoDateSchema.optional().openapi({ description: 'Default today.' }),
  })
  .strict()
  .openapi('NewSavingsGoalEntry');

const OneGoalSchema = z.object({ goal: GoalSchema, month: MonthSchema }).openapi('SavingsGoalAnswer');
const goalParam = z.object({ goalId: z.string().uuid() });
const entryParam = goalParam.extend({ entryId: z.string().uuid() });
const writeHeaders = IdempotencyHeaderSchema.merge(IfMatchHeaderSchema);

const moneyText = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });
const rateWire = (r: SavingsGoalRate) => ({ rate: Number(r.rate), source: r.rateSource, date: r.rateDate });
const notFound = (what = 'Not found') => new ApiError('NOT_FOUND', what);
const conflict = (reason: string, message: string, extra: JsonObject = {}) => new ApiError('CONFLICT', message, { reason, ...extra });
const goalClosed = () => conflict('GOAL_CLOSED', 'This goal is closed; open it first');
const goalBought = () => conflict('GOAL_BOUGHT', 'This goal is already bought; undo that first');
const belowZero = () => validationError('SAVED_BELOW_ZERO', 'That is more than was set aside', { field: 'amount' });

/** A goal's figures and, when it is bought, what it paid. */
interface Reading {
  goal: SavingsGoalRecord;
  plan: GoalPlan;
  covered: { currency: string; minor: bigint; month: IsoMonth } | null;
}

export function savingsGoalRoutes(store: LedgerStore, deps: SavingsGoalRouteDeps): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const goals = store.savingsGoals;

  // ---- whose goals -----------------------------------------------------------

  const yous = new WeakMap<object, Organization>();
  const youOf = (c: Context<AppEnv>): Organization => yous.get(c)!;
  // Before any validation, so whoever may not see goals learns nothing from the answer. A request that names a profile
  // names the caller's own You: a business, or another person's You, holds no goals.
  for (const path of ['/v1/savings-goals', '/v1/savings-goals/*']) {
    app.use(path, async (c, next) => {
      const identity = c.get('identity') as AppEnv['Variables']['identity'] | undefined;
      if (!c.get('savingsGoals') || !identity || identity.via) throw notFound();
      const you = (await memberProfilesOf(store, identity.user.id)).find(({ organization }) => isYou(organization, identity.user.id))?.organization;
      const named = c.req.header('x-mutaba3a-profile');
      if (!you || (named && named !== you.id)) throw notFound();
      yous.set(c, you);
      await next();
    });
  }

  const today = (c: Context<AppEnv>): IsoDate => todayFor(youOf(c), c.get('now')());
  /** Codes only: never a name, an amount or a date. */
  const audit = (c: Context<AppEnv>, action: string, entityId: string, metadata: JsonObject = {}) =>
    store.audit.append({ organizationId: youOf(c).id, actorType: 'USER', actorId: c.get('identity').user.id, action, entityType: 'savings_goal', entityId, metadata, requestId: c.get('requestId') });

  // ---- reading ---------------------------------------------------------------

  /** Every goal with its figures, and what remains of the month: a suggestion depends on all of them. */
  async function readAll(c: Context<AppEnv>) {
    const you = youOf(c);
    const base = you.defaultCurrency as Currency;
    const month = monthOf(today(c));
    const [list, entries, money, budget, ownPay] = await Promise.all([
      goals.list(you.id),
      goals.entriesOf(you.id),
      // Read to the end of today only: what is dated later hasn't happened.
      readMoney(store, you.id, lookbackStart(month, USUAL_MONTHS), today(c)),
      budgetedIn(you.id, month),
      // MUT-2452: what they paid themselves is their income.
      c.get('ownWithdrawals') ? paidToYouByMonth(store, c.get('identity').user.id, lookbackStart(month, USUAL_MONTHS), today(c)) : [],
    ]);
    const readings: Reading[] = await Promise.all(
      list.map(async (goal) => {
        const own = entries.filter((e) => e.goalId === goal.id).map((e) => ({ kind: e.kind, amountMinor: e.amountMinor, month: monthOf(e.occurredOn) }));
        const plan = planGoal({ ...goal, currency: goal.currency as Currency, active: goal.status === 'ACTIVE' }, own, month);
        return { goal, plan, covered: await coveredBy(you.id, goal, plan.savedMinor) };
      }),
    );

    const income: MonthFlow[] = [...money.received.map((r) => ({ month: monthOf(r.receivedOn), currency: r.currency, amountMinor: r.amountMinor })), ...ownPay];
    const firstMonth = monthOf(lookbackStart(month, USUAL_MONTHS));
    const covered = readings.flatMap((r) => (r.covered && r.covered.month >= firstMonth ? [{ month: r.covered.month, currency: r.covered.currency, amountMinor: r.covered.minor }] : []));
    // A purchase its goal paid for was put aside before: it is no part of a usual month's spending.
    const spending: MonthFlow[] = [...money.spent.map((r) => ({ month: monthOf(r.occurredOn), currency: r.currency, amountMinor: r.amountMinor })), ...covered.map((r) => ({ ...r, amountMinor: -r.amountMinor }))];
    const setAside: Flow[] = readings.map(({ goal, plan }) => ({ currency: goal.currency, amountMinor: plan.setAsideMinor })).filter((f) => f.amountMinor !== 0n);
    const paidNow = covered.filter((r) => r.month === month);
    const due = readings.filter(({ plan }) => plan.monthlyMinor !== null);
    const goalCurrencies = due.map(({ goal }) => goal.currency as Currency);

    const used = new Set<string>([...income, ...spending, ...setAside, ...(budget ? [...budget.income, ...budget.spending] : [])].map((f) => f.currency).concat(goalCurrencies));
    used.delete(base);
    const reading = used.size > 0 ? await readRates(deps.fxRates, base, c.get('reportError')) : null;
    const perBase = (currency: Currency) => reading?.rates.find((r) => r.currency === currency)?.rate ?? null;
    const outlook = monthOutlook({ month, base, income, spending, setAside, budget, goalCurrencies, perBase });
    const shares = shareLeft(due.map(({ goal, plan }) => ({ id: goal.id, currency: goal.currency as Currency, dueNowMinor: plan.dueNowMinor })), outlook.leftMinor, base, perBase);
    const paidMinor = convertToBase(paidNow.map((r) => ({ currency: r.currency as Currency, minor: r.amountMinor })), reading?.rates ?? null, base);
    return { readings, entries, shares, outlook, soFar: () => monthSoFar({ month, base, income, spending, setAside }), month: monthWire(month, base, outlook, paidMinor, reading, used) };
  }

  /** What the approved budget plans for the month; a transfer from the person's own business is income here (ADR-750 d5). */
  async function budgetedIn(youId: string, month: IsoMonth): Promise<{ income: Flow[]; spending: Flow[] } | null> {
    const budget = (await store.budgets.list(youId)).find((b) => b.status === 'APPROVED' && fiscalMonths(b.fiscalYear, b.startMonth).includes(month));
    if (!budget) return null;
    const lines = (await store.budgets.linesOf(budget)).map((l) => ({ line: l, currency: l.currency, amountMinor: amountIn(l, month) })).filter((l) => l.amountMinor > 0n);
    const comesIn = (l: (typeof lines)[number]['line']) => l.direction === 'IN' || (l.direction === 'TRANSFER' && l.transferProfileId === youId);
    return { income: lines.filter((l) => comesIn(l.line)), spending: lines.filter((l) => !comesIn(l.line)) };
  }

  /** What the goal paid of its purchase: all that was saved, up to the expense. Nothing once the expense is gone. */
  async function coveredBy(youId: string, goal: SavingsGoalRecord, savedMinor: bigint): Promise<Reading['covered']> {
    const expense = goal.boughtExpenseId ? await store.expenses.getById(youId, goal.boughtExpenseId) : null;
    if (!expense) return null;
    const inItsCurrency = goal.boughtRate ? BigInt(Math.floor(Number(savedMinor) * Number(goal.boughtRate.rate) * 10 ** (currencyExponent(expense.currency as Currency) - currencyExponent(goal.currency as Currency)))) : savedMinor;
    // The expense's currency was changed after it was linked: there is no rate to say what was covered.
    const minor = !goal.boughtRate && expense.currency !== goal.currency ? 0n : inItsCurrency < expense.amountMinor ? inItsCurrency : expense.amountMinor;
    return { currency: expense.currency, minor, month: monthOf(expense.occurredOn) };
  }

  // ---- wire ------------------------------------------------------------------

  function monthWire(month: IsoMonth, base: Currency, o: MonthOutlook, paidMinor: bigint | null, reading: RatesReading | null, used: ReadonlySet<string>) {
    const text = (minor: bigint | null) => (minor === null ? null : moneyText(minor, base));
    return {
      month,
      currency: base,
      basis: o.basis,
      reason: o.reason,
      monthsUsed: o.monthsUsed,
      income: text(o.incomeMinor),
      spending: text(o.spendingMinor),
      setAside: text(o.setAsideMinor),
      left: text(o.leftMinor),
      paidFromGoals: text(paidMinor),
      rates: reading ? { date: reading.date, source: 'ECB' as const, stale: reading.stale, rates: reading.rates.filter((r) => used.has(r.currency)).map(({ currency, rate }) => ({ currency, rate })) } : null,
    };
  }

  function goalWire({ goal, plan, covered }: Reading, share: GoalShare | undefined, basis: MonthOutlook['basis']) {
    const text = (minor: bigint) => moneyText(minor, goal.currency);
    const closed = goal.status === 'CLOSED';
    return {
      id: goal.id,
      name: goal.name,
      kind: goal.kind,
      main: !closed && goal.position === 0,
      position: closed ? null : goal.position,
      state: !closed && plan.reached ? ('REACHED' as const) : goal.status,
      currency: goal.currency as Currency,
      amount: text(goal.targetMinor),
      opening: text(goal.openingMinor),
      saved: text(plan.savedMinor),
      remaining: text(plan.remainingMinor),
      percent: plan.percent,
      targetDate: goal.targetDate,
      monthly: goal.monthlyMinor === null ? null : text(goal.monthlyMinor),
      plan: plan.monthlyMinor === null || plan.reached ? null : { monthly: text(plan.monthlyMinor), monthsLeft: plan.monthsLeft!, finishMonth: plan.finishMonth!, expected: text(plan.expectedMinor!), behind: text(plan.behindMinor) },
      thisMonth: { setAside: text(plan.setAsideMinor), done: plan.monthDone, skipped: plan.monthSkipped, suggested: share ? text(share.minor) : null, limited: share?.limited ?? false, basis: basis ?? ('goal' as const) },
      bought: goal.boughtExpenseId ? { expenseId: goal.boughtExpenseId, covered: moneyText(covered?.minor ?? 0n, covered?.currency ?? goal.currency), currency: (covered?.currency ?? null) as Currency | null, rate: goal.boughtRate && rateWire(goal.boughtRate) } : null,
      stillSetAsideOn: goal.stillSetAsideOn,
      createdAt: goal.createdAt.toISOString(),
      version: goal.version,
    };
  }

  const entryWire = (e: SavingsGoalEntryRecord, currency: string) => ({
    id: e.id,
    kind: e.kind,
    amount: moneyText(e.amountMinor, currency),
    occurredOn: e.occurredOn,
    original: e.original && { amount: moneyText(e.original.amountMinor, e.original.currency), currency: e.original.currency as Currency, rate: rateWire(e.original) },
    createdAt: e.createdAt.toISOString(),
  });

  async function answer(c: Context<AppEnv>, goalId: string) {
    const all = await readAll(c);
    const reading = all.readings.find((r) => r.goal.id === goalId);
    if (!reading) throw notFound('No such goal');
    return { all, body: { goal: goalWire(reading, all.shares.get(goalId), all.outlook.basis), month: all.month } };
  }

  // ---- writing ---------------------------------------------------------------

  function amountOf(text: string, currency: Currency, field: string): bigint {
    try {
      return parseMoney(text, currency).minor;
    } catch (err) {
      if (err instanceof MoneyParseError) throw validationError('AMOUNT_INVALID', err.message, { field });
      throw err;
    }
  }
  function positive(text: string, currency: Currency, field: string): bigint {
    const minor = amountOf(text, currency, field);
    if (minor <= 0n) throw validationError('AMOUNT_INVALID', 'The amount must be above 0', { field });
    return minor;
  }
  function opening(text: string, currency: Currency): bigint {
    const minor = amountOf(text, currency, 'opening');
    if (minor < 0n) throw validationError('AMOUNT_INVALID', 'The amount can’t be negative', { field: 'opening' });
    return minor;
  }

  function assertPlan(c: Context<AppEnv>, g: Pick<SavingsGoalRecord, 'targetMinor' | 'targetDate' | 'monthlyMinor'>, dateGiven: boolean): void {
    if (g.targetDate !== null && dateGiven) {
      if (!isIsoDate(g.targetDate)) throw validationError('DATE_INVALID', 'Not a date', { field: 'targetDate' });
      if (g.targetDate < today(c)) throw validationError('DATE_PAST', 'The date has passed', { field: 'targetDate' });
      if (Number(g.targetDate.slice(0, 4)) - Number(today(c).slice(0, 4)) > MAX_PLAN_MONTHS / 12) throw validationError('PLAN_TOO_LONG', 'The date is too far away', { field: 'targetDate' });
    }
    if (g.monthlyMinor !== null && g.targetMinor / g.monthlyMinor > BigInt(MAX_PLAN_MONTHS)) throw validationError('PLAN_TOO_LONG', 'The monthly amount is too small for this goal', { field: 'monthly' });
  }
  function assertHappened(c: Context<AppEnv>, day: string, field: string): void {
    if (!isIsoDate(day)) throw validationError('DATE_INVALID', 'Not a date', { field });
    // A day ahead passes: the phone may be in a timezone where it is already tomorrow.
    if (day > addDays(today(c), 1)) throw validationError('DATE_FUTURE', 'The day must be today or earlier', { field });
  }
  const onlyOne = (body: { targetDate?: string | null | undefined; monthly?: string | null | undefined }) => {
    if (body.targetDate && body.monthly) throw validationError('DATE_OR_MONTHLY', 'Give a date or a monthly amount, not both', { field: 'monthly' });
  };

  /** Units of `currency` per 1 of the goal's, today; 503 FX_RATES_UNAVAILABLE when there are none (never a guess). */
  async function rateFor(goalCurrency: Currency, currency: Currency): Promise<{ stored: SavingsGoalRate; convert: (minor: bigint) => bigint }> {
    if (!deps.fxRates) throw new ApiError('FX_RATES_UNAVAILABLE', 'Reference rates are unavailable; use the goal’s own currency');
    const { snapshot } = await deps.fxRates.get();
    const rates = crossRates(snapshot, goalCurrency);
    const { rate } = rates.find((r) => r.currency === currency)!;
    return { stored: { rate: rate.toFixed(RATE_DECIMALS), rateSource: 'ECB', rateDate: snapshot.rateDate }, convert: (minor) => convertToBase([{ currency, minor }], rates, goalCurrency)! };
  }

  async function goalOf(c: Context<AppEnv>, id: string): Promise<SavingsGoalRecord> {
    const goal = await goals.getById(youOf(c).id, id);
    if (!goal) throw notFound('No such goal');
    return goal;
  }

  // ---- goals -----------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/savings-goals', tags: TAGS, summary: 'Your goals, and what remains of the month (MUT-2456)',
      description: 'Yours alone, on your own You profile (the built-in Personal); no profile header is needed, and one that names another profile is 404. The goals not closed in their order, the main one first, then the closed ones.',
      security: SESSION_ONLY,
      request: { query: z.object({ soFar: z.enum(['true']).optional().openapi({ description: 'MUT-2455: also what came in, was spent and set aside this month. Home asks for it only when the person shows the amounts.' }) }) },
      responses: { 200: json('The goals', z.object({ goals: z.array(GoalSchema), month: MonthSchema, soFar: z.array(SoFarSchema).optional().openapi({ description: 'Only with `soFar=true`. Actual figures up to today, one row per currency, You’s own first; never converted.' }) }).openapi('SavingsGoalList')), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { readings, shares, outlook, month, soFar } = await readAll(c);
      const figures = c.req.valid('query').soFar ? { soFar: soFar().map((f) => ({ currency: f.currency, cameIn: moneyText(f.cameInMinor, f.currency), spent: moneyText(f.spentMinor, f.currency), setAside: moneyText(f.setAsideMinor, f.currency), left: moneyText(f.leftMinor, f.currency) })) } : {};
      return c.json({ goals: readings.map((r) => goalWire(r, shares.get(r.goal.id), outlook.basis)), month, ...figures }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/savings-goals', tags: TAGS, summary: 'Set a goal (MUT-2456)',
      description: 'Last in the order, so the first goal is the main one. No limit on how many, whatever the plan.',
      security: SESSION_ONLY, middleware: [identityIdempotent(store, 'savings-goals.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(NewGoalSchema) },
      responses: { 201: json('The goal', OneGoalSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const body = c.req.valid('json');
      onlyOne(body);
      const { currency } = body;
      const goal = {
        name: body.name,
        kind: body.kind,
        currency,
        targetMinor: positive(body.amount, currency, 'amount'),
        openingMinor: body.opening === undefined ? 0n : opening(body.opening, currency),
        targetDate: body.targetDate ?? null,
        monthlyMinor: body.monthly ? positive(body.monthly, currency, 'monthly') : null,
        planFrom: monthOf(today(c)),
      };
      assertPlan(c, goal, true);
      const created = await goals.create(youOf(c).id, goal, c.get('now')());
      await audit(c, 'savings_goal.created', created.id, { kind: created.kind });
      return c.json((await answer(c, created.id)).body, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/savings-goals/{goalId}', tags: TAGS, summary: 'A goal and the money set aside for it (MUT-2456)',
      security: SESSION_ONLY, request: { params: goalParam },
      responses: { 200: json('The goal', OneGoalSchema.extend({ entries: z.array(EntrySchema).openapi({ description: 'Newest first.' }) }).openapi('SavingsGoalDetail')), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { goalId } = c.req.valid('param');
      const { all, body } = await answer(c, goalId);
      return c.json({ ...body, entries: all.entries.filter((e) => e.goalId === goalId).map((e) => entryWire(e, body.goal.currency)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch', path: '/v1/savings-goals/{goalId}', tags: TAGS, summary: 'Change, pause, close or move a goal (MUT-2456, If-Match)',
      description: 'A goal that was bought is not reopened here: 409 GOAL_BOUGHT. Lowering `opening` below what was taken out is 422 SAVED_BELOW_ZERO.',
      security: SESSION_ONLY, middleware: [ifMatch(), identityIdempotent(store, 'savings-goals.update')] as const,
      request: { params: goalParam, headers: writeHeaders, body: jsonBody(PatchGoalSchema) },
      responses: { 200: json('The goal', OneGoalSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const body = c.req.valid('json');
      onlyOne(body);
      const goal = await goalOf(c, c.req.valid('param').goalId);
      const currency = goal.currency as Currency;
      const patch: SavingsGoalPatch = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.kind !== undefined) patch.kind = body.kind;
      if (body.position !== undefined) patch.position = body.position;
      if (body.state !== undefined) patch.status = body.state;
      if (body.stillSetAsideOn !== undefined) {
        assertHappened(c, body.stillSetAsideOn, 'stillSetAsideOn');
        // Answers sent late, or from a second device, never take the date back.
        if (goal.stillSetAsideOn === null || body.stillSetAsideOn > goal.stillSetAsideOn) patch.stillSetAsideOn = body.stillSetAsideOn;
      }
      if (body.opening !== undefined) patch.openingMinor = opening(body.opening, currency);
      if (body.amount !== undefined) patch.targetMinor = positive(body.amount, currency, 'amount');
      if (body.targetDate !== undefined) patch.targetDate = body.targetDate;
      if (body.monthly !== undefined) patch.monthlyMinor = body.monthly === null ? null : positive(body.monthly, currency, 'monthly');
      // One of the two leads: giving one takes the other's place.
      if (patch.targetDate) patch.monthlyMinor = null;
      if (patch.monthlyMinor) patch.targetDate = null;
      const next = { ...goal, ...patch };
      assertPlan(c, next, body.targetDate !== undefined && next.targetDate !== goal.targetDate);
      const replanned = next.targetMinor !== goal.targetMinor || next.targetDate !== goal.targetDate || next.monthlyMinor !== goal.monthlyMinor || (next.status === 'ACTIVE' && goal.status !== 'ACTIVE');
      if (replanned) patch.planFrom = monthOf(today(c));
      const result = await goals.update(youOf(c).id, goal.id, c.get('expectedVersion'), patch, c.get('now')());
      if (result.kind === 'not_found') throw notFound('No such goal');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      if (result.kind === 'bought') throw goalBought();
      if (result.kind === 'negative') throw belowZero();
      await audit(c, 'savings_goal.updated', goal.id, { fields: Object.keys(body).sort() });
      return c.json((await answer(c, goal.id)).body, 200);
    },
  );

  const RemovedSchema = z.object({ id: z.string().uuid() }).openapi('SavingsGoalRemoved');

  app.openapi(
    createRoute({
      method: 'delete', path: '/v1/savings-goals/{goalId}', tags: TAGS, summary: 'Delete a goal and its entries, for good (MUT-2456, If-Match)',
      description: 'An expense it was linked to stays as it is.',
      security: SESSION_ONLY, middleware: [ifMatch(), identityIdempotent(store, 'savings-goals.delete')] as const,
      request: { params: goalParam, headers: writeHeaders },
      responses: { 200: json('Deleted', RemovedSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { goalId } = c.req.valid('param');
      const result = await goals.remove(youOf(c).id, goalId, c.get('expectedVersion'));
      if (result.kind === 'not_found') throw notFound('No such goal');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'savings_goal.deleted', goalId);
      return c.json({ id: goalId }, 200);
    },
  );

  // ---- money set aside -------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/savings-goals/{goalId}/entries', tags: TAGS, summary: 'Set money aside, take it back, or skip the month (MUT-2456, MUT-2458)',
      description: 'Never an expense and never income. An entry is not edited: undo it with DELETE. 409: MONTH_DONE (`details.entryId`: the MONTH or SKIP there), GOAL_CLOSED. 422: SAVED_BELOW_ZERO when more would be out than in. In another currency: 503 FX_RATES_UNAVAILABLE when no reference rate can be read.',
      security: SESSION_ONLY, middleware: [identityIdempotent(store, 'savings-goals.entries.add')] as const,
      request: { params: goalParam, headers: IdempotencyHeaderSchema, body: jsonBody(NewEntrySchema) },
      responses: { 201: json('The entry, and the goal after it', OneGoalSchema.extend({ entry: EntrySchema }).openapi('SavingsGoalEntryAnswer')), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const goal = await goalOf(c, c.req.valid('param').goalId);
      const occurredOn = body.occurredOn ?? today(c);
      assertHappened(c, occurredOn, 'occurredOn');
      const result = await goals.addEntry(youOf(c).id, goal.id, await entryOf(body, goal.currency as Currency, occurredOn), c.get('now')());
      if (result.kind === 'not_found') throw notFound('No such goal');
      if (result.kind === 'closed') throw goalClosed();
      if (result.kind === 'negative') throw belowZero();
      if (result.kind === 'month_done') throw conflict('MONTH_DONE', 'This month is already answered for this goal', { entryId: result.entry.id });
      await audit(c, 'savings_goal.entry_added', goal.id, { kind: body.kind });
      return c.json({ ...(await answer(c, goal.id)).body, entry: entryWire(result.entry, goal.currency) }, 201);
    },
  );

  async function entryOf(body: z.infer<typeof NewEntrySchema>, goalCurrency: Currency, occurredOn: IsoDate): Promise<NewSavingsGoalEntry> {
    if (body.kind === 'SKIP') {
      if (body.amount !== undefined || body.currency !== undefined) throw validationError('AMOUNT_INVALID', 'A skipped month has no amount', { field: 'amount' });
      return { kind: 'SKIP', amountMinor: 0n, occurredOn, original: null };
    }
    if (body.amount === undefined) throw validationError('AMOUNT_INVALID', 'Give an amount', { field: 'amount' });
    const currency = body.currency ?? goalCurrency;
    const sign = body.kind === 'TAKE_OUT' ? -1n : 1n;
    const typed = positive(body.amount, currency, 'amount');
    if (currency === goalCurrency) return { kind: body.kind, amountMinor: sign * typed, occurredOn, original: null };
    const { stored, convert } = await rateFor(goalCurrency, currency);
    const minor = convert(typed);
    if (minor === 0n) throw validationError('AMOUNT_INVALID', 'The amount is nothing in the goal’s currency', { field: 'amount' });
    return { kind: body.kind, amountMinor: sign * minor, occurredOn, original: { currency, amountMinor: sign * typed, ...stored } };
  }

  app.openapi(
    createRoute({
      method: 'delete', path: '/v1/savings-goals/{goalId}/entries/{entryId}', tags: TAGS, summary: 'Undo an entry (MUT-2456)',
      description: '409 GOAL_CLOSED. 422 SAVED_BELOW_ZERO when the money was taken out since.',
      security: SESSION_ONLY, middleware: [identityIdempotent(store, 'savings-goals.entries.delete')] as const,
      request: { params: entryParam, headers: IdempotencyHeaderSchema },
      responses: { 200: json('The goal without it', OneGoalSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { goalId, entryId } = c.req.valid('param');
      const result = await goals.removeEntry(youOf(c).id, goalId, entryId);
      if (result.kind === 'not_found') throw notFound('No such entry');
      if (result.kind === 'closed') throw goalClosed();
      if (result.kind === 'negative') throw belowZero();
      await audit(c, 'savings_goal.entry_removed', goalId);
      return c.json((await answer(c, goalId)).body, 200);
    },
  );

  // ---- bought it -------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/savings-goals/{goalId}/bought', tags: TAGS, summary: 'Bought it: link the real expense and close the goal (MUT-2456, If-Match)',
      description: 'An expense on You (422 NOT_FOUND otherwise), for one goal at most (409 EXPENSE_LINKED). The expense stays in every expense total; what the goal covers of it is not taken from what remains again. 409 GOAL_BOUGHT when the goal already has one.',
      security: SESSION_ONLY, middleware: [ifMatch(), identityIdempotent(store, 'savings-goals.buy')] as const,
      request: { params: goalParam, headers: writeHeaders, body: jsonBody(z.object({ expenseId: z.string().uuid() }).strict().openapi('BuySavingsGoalRequest')) },
      responses: { 200: json('The goal', OneGoalSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { expenseId } = c.req.valid('json');
      const goal = await goalOf(c, c.req.valid('param').goalId);
      const noExpense = () => validationError('NOT_FOUND', 'No such expense', { field: 'expenseId' });
      const expense = await store.expenses.getById(youOf(c).id, expenseId);
      if (!expense) throw noExpense();
      const rate = expense.currency === goal.currency ? null : (await rateFor(goal.currency as Currency, expense.currency as Currency)).stored;
      const result = await goals.buy(youOf(c).id, goal.id, c.get('expectedVersion'), { expenseId, rate }, c.get('now')());
      if (result.kind === 'not_found') throw notFound('No such goal');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      if (result.kind === 'bought') throw goalBought();
      if (result.kind === 'expense_not_found') throw noExpense();
      if (result.kind === 'expense_taken') throw conflict('EXPENSE_LINKED', 'This expense already paid for another goal');
      await audit(c, 'savings_goal.bought', goal.id, { kind: goal.kind });
      return c.json((await answer(c, goal.id)).body, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete', path: '/v1/savings-goals/{goalId}/bought', tags: TAGS, summary: 'Undo Bought it (MUT-2456, If-Match)',
      description: 'The link goes, the expense stays, and the goal is active again, last in the order.',
      security: SESSION_ONLY, middleware: [ifMatch(), identityIdempotent(store, 'savings-goals.unbuy')] as const,
      request: { params: goalParam, headers: writeHeaders },
      responses: { 200: json('The goal', OneGoalSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { goalId } = c.req.valid('param');
      const result = await goals.unbuy(youOf(c).id, goalId, c.get('expectedVersion'), c.get('now')());
      if (result.kind === 'not_found') throw notFound('No such purchase');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'savings_goal.unbought', goalId);
      return c.json((await answer(c, goalId)).body, 200);
    },
  );

  return app;
}
