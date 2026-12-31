import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { todayFor } from '../agreements/compose.js';
import type { AppEnv } from '../auth/middleware.js';
import { monthOf } from '../dates.js';
import type { CachedFxRates } from '../fx-rates.js';
import { readRates } from '../fx-reading.js';
import { formatMoney, type Currency } from '../money.js';
import { soleTraderRefusal } from '../own-withdrawals/access.js';
import { isBusinessProfile, ownedOrCoOwnedProfilesOf } from '../personal-profile.js';
import { yearOutlook, YEAR_REASONS, type MonthParts, type Parts, type Range } from '../regular-items/outlook.js';
import { readRegular } from '../regular-items/read.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, IsoMonthSchema } from '../schemas.js';
import { coveredBy } from '../savings-goals/covered.js';
import { planGoal } from '../savings-goals/plan.js';
import { BudgetRatesSchema } from './budgets.js';
import { onOwnYou } from './own-you.js';
import { errorResponses, notFoundResponse } from './shared.js';

/** MUT-2463 (epic MUT-2447, ADR-778): the next 12 months on the caller's own You, and the income they need. Dark behind YOUR_YEAR. */
const RangeSchema = z.object({ from: AmountSchema, to: AmountSchema.nullable().openapi({ description: 'The same as `from` when the figure is known; null when there is no top: at least `from`.' }) }).openapi('AmountRange');
const parts = {
  currency: CurrencySchema,
  everyday: RangeSchema.openapi({ description: 'Everyday spending, and what is paid every month.' }),
  yearly: RangeSchema.openapi({ description: 'What comes less often than every month.' }),
  goals: RangeSchema,
  total: RangeSchema,
};
const PartsSchema = z.object(parts).openapi('YearParts');
const MonthPartsSchema = z
  .object({ ...parts, comesIn: RangeSchema.nullable().openapi({ description: 'Null: nothing says what comes in.' }), left: z.object({ from: AmountSchema, to: AmountSchema }).nullable().openapi({ description: '`comesIn` less `total`, its least first; below 0 when more goes out.' }) })
  .openapi('YearMonthParts');
const YearSchema = z
  .object({
    currency: CurrencySchema.openapi({ description: 'You’s own: the currency of every `base`, and of `payYourself`.' }),
    reasons: z.array(z.enum(YEAR_REASONS)).openapi({ description: 'Why figures are ranges or missing. Empty: every figure is one number.' }),
    monthsUsed: z.number().int().openapi({ description: 'Full months behind everyday spending, 6 at most.' }),
    months: z.array(
      z.object({
        month: IsoMonthSchema,
        currencies: z.array(MonthPartsSchema),
        base: MonthPartsSchema.nullable().openapi({ description: 'Every currency in You’s own, at `rates`; null when a rate is missing.' }),
        costs: z.array(z.object({ itemId: z.string().uuid().nullable(), suggestionKey: z.string().nullable(), currency: CurrencySchema, amount: AmountSchema.nullable(), paid: z.boolean() })).openapi({ description: 'What comes less often than every month and falls here, by its regular item or, when not added yet, its suggestion. `paid`: already logged, so it is in no figure.' }),
        goalsDue: z.array(z.string().uuid()),
        tight: z.boolean().openapi({ description: 'More may go out than comes in. `costs` say why; without any, it is every month’s spending.' }),
      }),
    ),
    needed: z.object({ currencies: z.array(PartsSchema), base: PartsSchema.nullable(), month: RangeSchema.nullable().openapi({ description: '`base.total` ÷ 12, rounded up to 10 units.' }) }).openapi({ description: 'The income the 12 months need.' }),
    payYourself: z.object({ needed: RangeSchema, usual: RangeSchema }).nullable().openapi({ description: 'For an owner: what to take from the business each month to cover the year after other income, and what they take now. The business’s profit is never read. Null for anyone else, or without a rate.' }),
    rates: BudgetRatesSchema.nullable().openapi({ description: 'Behind every `base`; null when there is one currency only, or no rate could be read.' }),
  })
  .openapi('YearOutlook');

export function yearOutlookRoutes(store: LedgerStore, deps: { fxRates: CachedFxRates | null }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const youOf = onOwnYou(app, store, '/v1/year-outlook', (c) => c.get('yourYear'));

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/year-outlook', tags: ['Your year'], summary: 'The next 12 months, and the income they need (MUT-2463)',
      description: 'From the month after this one, across financial years. Computed from what is logged now; nothing is stored. With too little to go on it answers 200 with a reason. On the caller’s own You; for anyone else, and for any other credential, 404.',
      security: [{ session: [] }, { deviceSession: [] }],
      responses: { 200: { description: 'The outlook', content: { 'application/json': { schema: YearSchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const you = youOf(c);
      const userId = c.get('identity').user.id;
      const base = you.defaultCurrency as Currency;
      const today = todayFor(you, c.get('now')());
      const ownPay = c.get('ownWithdrawals');
      const [regular, goals, owner] = await Promise.all([readRegular(store, you, userId, today, ownPay), c.get('savingsGoals') ? goalsOf(you, monthOf(today)) : [], ownPay ? ownsSoleBusiness(userId) : false]);
      const covered = goals.flatMap((g) => g.covered ?? []).map((r) => ({ month: r.month, currency: r.currency, amountMinor: r.minor }));
      const live = goals.flatMap((g) => g.live ?? []);

      const used = new Set<string>([...regular.items, ...regular.suggestions, ...regular.logged.spent, ...live].map((r) => r.currency));
      used.delete(base);
      const reading = used.size > 0 ? await readRates(deps.fxRates, base, c.get('reportError')) : null;
      const outlook = yearOutlook({ ...regular, base, covered, goals: live, owner, perBase: (currency) => reading?.rates.find((r) => r.currency === currency)?.rate ?? null });

      const text = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });
      const range = (r: Range, currency: string) => ({ from: text(r.from, currency), to: r.to === null ? null : text(r.to, currency) });
      const partsWire = (p: Parts) => ({ currency: p.currency as Currency, everyday: range(p.everyday, p.currency), yearly: range(p.yearly, p.currency), goals: range(p.goals, p.currency), total: range(p.total, p.currency) });
      const monthWire = (p: MonthParts) => ({ ...partsWire(p), comesIn: p.comesIn && range(p.comesIn, p.currency), left: p.left && { from: text(p.left.from, p.currency), to: text(p.left.to, p.currency) } });
      const { needed, payYourself } = outlook;
      return c.json(
        {
          currency: base,
          reasons: outlook.reasons,
          monthsUsed: outlook.monthsUsed,
          months: outlook.months.map((m) => ({
            month: m.month, currencies: m.currencies.map(monthWire), base: m.base && monthWire(m.base),
            costs: m.costs.map((x) => ({ itemId: x.itemId, suggestionKey: x.suggestionKey, currency: x.currency as Currency, amount: x.amountMinor === null ? null : text(x.amountMinor, x.currency), paid: x.paid })),
            goalsDue: m.goalsDue, tight: m.tight,
          })),
          needed: { currencies: needed.currencies.map(partsWire), base: needed.base && partsWire(needed.base), month: needed.month && range(needed.month, base) },
          payYourself: payYourself && { needed: range(payYourself.needed, base), usual: range(payYourself.usual, base) },
          rates: reading ? { date: reading.date, source: 'ECB' as const, stale: reading.stale, rates: reading.rates.filter((r) => used.has(r.currency)).map(({ currency, rate, source, rateDate }) => ({ currency, rate, ...(source ? { source, rateDate } : {}) })) } : null,
        },
        200,
      );
    },
  );

  /** What each goal paid of its purchase, and for one still saving, what is left once this month's amount is in. */
  async function goalsOf(you: Organization, month: string) {
    const [list, entries] = await Promise.all([store.savingsGoals.list(you.id), store.savingsGoals.entriesOf(you.id)]);
    return Promise.all(
      list.map(async (goal) => {
        const currency = goal.currency as Currency;
        const plan = planGoal({ ...goal, currency, active: goal.status === 'ACTIVE' }, entries.filter((e) => e.goalId === goal.id).map((e) => ({ kind: e.kind, amountMinor: e.amountMinor, month: monthOf(e.occurredOn) })), month);
        const live = goal.status === 'ACTIVE' && plan.monthlyMinor !== null && !plan.reached ? { id: goal.id, currency, targetDate: goal.targetDate, monthlyMinor: goal.monthlyMinor, remainingMinor: plan.remainingMinor - plan.dueNowMinor } : null;
        return { live, covered: await coveredBy(store, you.id, goal, plan.savedMinor) };
      }),
    );
  }

  /** Whether they own or co-own a business whose money they may take as their own: a sole trader's (ADR-750 d5). */
  async function ownsSoleBusiness(userId: string): Promise<boolean> {
    const businesses = (await ownedOrCoOwnedProfilesOf(store, userId)).filter(isBusinessProfile);
    const states = await store.taxIdentities.statesOf(businesses.map((b) => b.id));
    return businesses.some((b) => soleTraderRefusal(states.get(b.id)?.businessType ?? null) === null);
  }

  return app;
}
