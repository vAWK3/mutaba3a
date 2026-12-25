import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import type { AppEnv } from '../auth/middleware.js';
import { isIsoMonth } from '../dates.js';
import { ApiError } from '../errors.js';
import { displayCategoryNames } from '../expenses/presets.js';
import { identityIdempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { formatMoney, MoneyParseError, parseMoney, type Currency } from '../money.js';
import { readRegular } from '../regular-items/read.js';
import { dueIn, loggedFor, nextDue, REGULAR_INTERVALS, REGULAR_KINDS, SUGGESTION_BASES, type RegularFacts, type RegularKind } from '../regular-items/rules.js';
import { yearlyCostKey, yearlyCostsFor } from '../regular-items/yearly-costs.js';
import type { JsonObject, LedgerStore, RegularItemPatch, RegularItemRecord } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, IfMatchHeaderSchema, IsoMonthSchema } from '../schemas.js';
import { onOwnYou } from './own-you.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, preferredLanguage, validationResponse } from './shared.js';

/**
 * MUT-2462 (epic MUT-2447, ADR-777): what comes in and goes out regularly, on the caller's own You only. Suggestions are
 * read from what was logged and stored only when added; one put away stays away. Dark behind YOUR_YEAR.
 */
const TAGS = ['Your year'];
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const json = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const jsonBody = <T extends z.ZodTypeAny>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });
const writeHeaders = IdempotencyHeaderSchema.merge(IfMatchHeaderSchema);

const MonthSchema = IsoMonthSchema.refine(isIsoMonth, 'A calendar month, YYYY-MM');
const IntervalSchema = z
  .number()
  .int()
  .refine((n) => (REGULAR_INTERVALS as readonly number[]).includes(n), `One of ${REGULAR_INTERVALS.join(', ')}`)
  .openapi({ enum: [...REGULAR_INTERVALS], description: 'Months between two turns: 1 monthly, 2 every two months, 12 once a year.' });
const KeySchema = z.string().max(120).regex(/^(cost|income|pay|yearly):[A-Za-z0-9_:-]+$/);

const facts = {
  kind: z.enum(REGULAR_KINDS),
  currency: CurrencySchema,
  amount: AmountSchema.nullable().openapi({ description: 'Null: not given yet. With `upTo`, the least of the range, which may be 0.' }),
  upTo: AmountSchema.nullable().openapi({ description: 'The most, for income that changes from month to month; null for a single amount.' }),
  intervalMonths: IntervalSchema,
  startMonth: IsoMonthSchema.openapi({ description: 'A month it falls in; the others follow from `intervalMonths`.' }),
  categoryId: z.string().uuid().nullable(),
  vendorId: z.string().uuid().nullable(),
  customerId: z.string().uuid().nullable(),
};
const ItemSchema = z
  .object({
    id: z.string().uuid(),
    ...facts,
    name: z.string().nullable().openapi({ description: 'As typed, else its supplier’s, category’s or customer’s; null when it has none.' }),
    endMonth: IsoMonthSchema.nullable().openapi({ description: 'The last month it may fall in.' }),
    nextMonth: IsoMonthSchema.nullable().openapi({ description: 'The next month it falls in, this one included; null once it ended.' }),
    thisMonth: z.object({ logged: AmountSchema.nullable().openapi({ description: 'What was really logged for it; null when nothing was yet. Count this in place of `amount`, never both.' }) }).nullable().openapi({ description: 'Null in a month it does not fall in.' }),
    version: z.number().int(),
  })
  .openapi('RegularItem');
const SuggestionSchema = z
  .object({ key: z.string(), ...facts, name: z.string().nullable(), basedOn: z.object({ kind: z.enum(SUGGESTION_BASES), months: z.array(IsoMonthSchema) }) })
  .openapi('RegularSuggestion');
const ListSchema = z
  .object({
    month: IsoMonthSchema,
    items: z.array(ItemSchema),
    suggestions: z.array(SuggestionSchema).openapi({ description: 'From full months only, neither added nor put away.' }),
    yearly: z.array(z.object({ key: z.string(), name: z.string() })).openapi({ description: 'Costs many people have once a year, to tick. No amounts: nothing is known about them.' }),
  })
  .openapi('RegularItems');
const OneSchema = z.object({ item: ItemSchema });

const NewSchema = z
  .object({
    kind: z.enum(REGULAR_KINDS),
    name: z.string().trim().min(1).max(80).nullish(),
    currency: CurrencySchema,
    amount: z.string().nullish().openapi({ description: 'A cost may be added without one.' }),
    upTo: z.string().nullish(),
    intervalMonths: IntervalSchema,
    startMonth: MonthSchema,
    endMonth: MonthSchema.nullish(),
    categoryId: z.string().uuid().nullish(),
    vendorId: z.string().uuid().nullish(),
    customerId: z.string().uuid().nullish(),
    suggestionKey: KeySchema.nullish().openapi({ description: 'The suggestion or yearly cost it is added from.' }),
  })
  .strict()
  .openapi('NewRegularItem');
const PatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).nullable().optional(),
    amount: z.string().nullable().optional(),
    upTo: z.string().nullable().optional(),
    intervalMonths: IntervalSchema.optional(),
    startMonth: MonthSchema.optional(),
    endMonth: MonthSchema.nullable().optional(),
    categoryId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to change')
  .openapi('RegularItemPatch');

const notFound = (what: string) => new ApiError('NOT_FOUND', what);
const versionMismatch = (current: number) => new ApiError('CONFLICT', 'It changed since you read it', { reason: 'VERSION_MISMATCH', currentVersion: current });
const text = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });
const wire = (minor: bigint | null, currency: string) => (minor === null ? null : text(minor, currency));

function minorOf(value: string | null | undefined, currency: Currency, field: string): bigint | null {
  if (value === null || value === undefined) return null;
  try {
    const { minor } = parseMoney(value, currency);
    if (minor >= 0n) return minor;
  } catch (err) {
    if (!(err instanceof MoneyParseError)) throw err;
  }
  throw validationError('INVALID_AMOUNT', 'Not an amount in this currency', { field });
}

/** The table's own checks, answered in words first. */
function assertFacts(item: Pick<RegularFacts, 'kind' | 'amountMinor' | 'upToMinor' | 'startMonth' | 'endMonth'>): void {
  const { amountMinor: from, upToMinor: to } = item;
  if (from === null && item.kind !== 'COST') throw validationError('AMOUNT_REQUIRED', 'Income needs an amount', { field: 'amount' });
  if (to === null ? from === 0n : from === null || to <= from) throw validationError('INVALID_AMOUNT', to === null ? 'The amount is above zero' : 'The most is above the least', { field: to === null ? 'amount' : 'upTo' });
  if (item.endMonth !== null && item.endMonth < item.startMonth) throw validationError('END_BEFORE_START', 'It ends before it starts', { field: 'endMonth' });
}

export function regularItemRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const items = store.regularItems;
  const youOf = onOwnYou(app, store, '/v1/regular-items', (c) => c.get('yourYear'));

  /** Codes only: never a name, an amount or a month. */
  const audit = (c: Context<AppEnv>, action: string, entityId: string, metadata: JsonObject = {}) =>
    store.audit.append({ organizationId: youOf(c).id, actorType: 'USER', actorId: c.get('identity').user.id, action, entityType: 'regular_item', entityId, metadata, requestId: c.get('requestId') });

  function language(c: Context<AppEnv>) {
    const lang = preferredLanguage(c.req.header('accept-language')) ?? c.get('identity').user.locale;
    c.header('Vary', 'Accept-Language', { append: true });
    c.header('Content-Language', lang);
    return lang;
  }

  async function readAll(c: Context<AppEnv>) {
    const you = youOf(c);
    const { month, items: list, suggestions, gone, categories, logged: money } = await readRegular(store, you, c.get('identity').user.id, todayFor(you, c.get('now')()), c.get('ownWithdrawals'));
    const lang = language(c);
    const shown = [...list, ...suggestions];
    const ids = (key: 'vendorId' | 'customerId') => [...new Set(shown.flatMap((s) => s[key] ?? []))];
    const [vendors, customers] = await Promise.all([store.vendors.listByIds(you.id, ids('vendorId')), Promise.all(ids('customerId').map((id) => store.customers.getById(you.id, id)))]);
    const names = new Map<string, string>([...displayCategoryNames(categories, lang).map((k) => [k.id, k.name] as const), ...vendors.map((v) => [v.id, v.canonicalName] as const), ...customers.flatMap((x) => (x ? [[x.id, x.name] as const] : []))]);
    const nameOf = (f: RegularFacts) => names.get(f.vendorId ?? f.customerId ?? f.categoryId ?? '') ?? null;
    const logged = loggedFor(list, money, month);
    const shape = (f: RegularFacts) => ({ kind: f.kind as RegularKind, currency: f.currency as Currency, amount: wire(f.amountMinor, f.currency), upTo: wire(f.upToMinor, f.currency), intervalMonths: f.intervalMonths, startMonth: f.startMonth, categoryId: f.categoryId, vendorId: f.vendorId, customerId: f.customerId });
    const itemWire = (i: RegularItemRecord, at: number) => ({ id: i.id, ...shape(i), name: i.name ?? nameOf(i), endMonth: i.endMonth, nextMonth: nextDue(i, month), thisMonth: dueIn(i, month) ? { logged: wire(logged.get(at)?.minor ?? null, i.currency) } : null, version: i.version });
    return {
      month,
      items: list.map(itemWire),
      suggestions: suggestions.map((s) => ({ key: s.key, ...shape(s), name: nameOf(s), basedOn: s.basedOn })),
      yearly: yearlyCostsFor(you.timezone).map((y) => ({ key: yearlyCostKey(y), name: y.name[lang] })).filter((y) => !gone.has(y.key)),
    };
  }

  const one = async (c: Context<AppEnv>, id: string) => {
    const item = (await readAll(c)).items.find((i) => i.id === id);
    if (!item) throw notFound('No such item');
    return { item };
  };

  /** What it names is on the same You. */
  async function assertOwn(c: Context<AppEnv>, f: { categoryId?: string | null | undefined; vendorId?: string | null | undefined; customerId?: string | null | undefined }): Promise<void> {
    const you = youOf(c).id;
    if (f.categoryId && !(await store.expenseCategories.getById(you, f.categoryId))) throw notFound('No such category');
    if (f.vendorId && (await store.vendors.listByIds(you, [f.vendorId])).length === 0) throw notFound('No such supplier');
    if (f.customerId && !(await store.customers.getById(you, f.customerId))) throw notFound('No such customer');
  }

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/regular-items', tags: TAGS, summary: 'What comes in and goes out regularly, and what to add (MUT-2462)',
      description: 'On the caller’s own You; for anyone else, and for any other credential, 404. Names follow Accept-Language.',
      security: SESSION_ONLY, responses: { 200: json('The items and suggestions', ListSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => c.json(await readAll(c), 200),
  );

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/regular-items', tags: TAGS, summary: 'Add a regular income or cost (MUT-2462)',
      description: 'No limit on how many, whatever the plan. 409 ALREADY_ADDED (`details.itemId`) when its suggestion was added before.',
      security: SESSION_ONLY, middleware: [identityIdempotent(store, 'regular-items.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(NewSchema) },
      responses: { 201: json('The item', OneSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const item = {
        kind: body.kind, name: body.name ?? null, currency: body.currency, amountMinor: minorOf(body.amount, body.currency, 'amount'), upToMinor: minorOf(body.upTo, body.currency, 'upTo'),
        intervalMonths: body.intervalMonths, startMonth: body.startMonth, endMonth: body.endMonth ?? null,
        categoryId: body.categoryId ?? null, vendorId: body.vendorId ?? null, customerId: body.customerId ?? null, suggestionKey: body.suggestionKey ?? null,
      };
      assertFacts(item);
      await assertOwn(c, item);
      const result = await items.create(youOf(c).id, item, c.get('now')());
      if (result.kind === 'taken') throw new ApiError('CONFLICT', 'This was already added', { reason: 'ALREADY_ADDED', itemId: result.record.id });
      await audit(c, 'regular_item.created', result.record.id, { kind: item.kind, suggested: item.suggestionKey !== null });
      return c.json(await one(c, result.record.id), 201);
    },
  );

  const itemParam = z.object({ itemId: z.string().uuid() });

  app.openapi(
    createRoute({
      method: 'patch', path: '/v1/regular-items/{itemId}', tags: TAGS, summary: 'Change a regular income or cost (MUT-2462, If-Match)',
      security: SESSION_ONLY, middleware: [ifMatch(), identityIdempotent(store, 'regular-items.update')] as const,
      request: { params: itemParam, headers: writeHeaders, body: jsonBody(PatchSchema) },
      responses: { 200: json('The item', OneSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { itemId } = c.req.valid('param');
      const { amount, upTo, ...rest } = c.req.valid('json');
      const item = await items.getById(youOf(c).id, itemId);
      if (!item) throw notFound('No such item');
      const currency = item.currency as Currency;
      const patch: RegularItemPatch = { ...(rest as RegularItemPatch), ...(amount === undefined ? {} : { amountMinor: minorOf(amount, currency, 'amount') }), ...(upTo === undefined ? {} : { upToMinor: minorOf(upTo, currency, 'upTo') }) };
      assertFacts({ ...item, ...patch });
      await assertOwn(c, { categoryId: rest.categoryId });
      const result = await items.update(youOf(c).id, itemId, c.get('expectedVersion'), patch, c.get('now')());
      if (result.kind === 'not_found') throw notFound('No such item');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'regular_item.updated', itemId, { fields: Object.keys(c.req.valid('json')).sort() });
      return c.json(await one(c, itemId), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete', path: '/v1/regular-items/{itemId}', tags: TAGS, summary: 'Remove a regular income or cost (MUT-2462, If-Match)',
      description: 'The suggestion it was added from is put away with it. What was logged stays as it is.',
      security: SESSION_ONLY, middleware: [ifMatch(), identityIdempotent(store, 'regular-items.delete')] as const,
      request: { params: itemParam, headers: writeHeaders },
      responses: { 200: json('Removed', z.object({ id: z.string().uuid() }).openapi('RegularItemRemoved')), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { itemId } = c.req.valid('param');
      const result = await items.remove(youOf(c).id, itemId, c.get('expectedVersion'), c.get('now')());
      if (result.kind === 'not_found') throw notFound('No such item');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'regular_item.deleted', itemId);
      return c.json({ id: itemId }, 200);
    },
  );

  const DismissedSchema = z.object({ key: KeySchema, dismissed: z.boolean() }).strict().openapi('RegularDismissal');

  app.openapi(
    createRoute({
      method: 'put', path: '/v1/regular-items/dismissed', tags: TAGS, summary: 'Put a suggestion away, or bring it back (MUT-2462)',
      description: 'By a suggestion’s or a yearly cost’s `key`. Repeating it changes nothing.',
      security: SESSION_ONLY, middleware: [identityIdempotent(store, 'regular-items.dismiss')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(DismissedSchema) },
      responses: { 200: json('As it is now', DismissedSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const body = c.req.valid('json');
      await items.setDismissed(youOf(c).id, body.key, body.dismissed, c.get('now')());
      return c.json(body, 200);
    },
  );

  return app;
}
