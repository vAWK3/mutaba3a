import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { agentWriteGate } from '../auth/billing-gate.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { addDays, addMonths, isIsoDate, monthOf, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { formatMoney, MoneyParseError, parseMoney, type Currency } from '../money.js';
import { soleTraderRefusal } from '../own-withdrawals/access.js';
import { similarIncome } from '../own-withdrawals/similar.js';
import { isBusinessProfile, isYou, memberProfilesOf, notOwner, ownsProfile } from '../personal-profile.js';
import type { JsonObject, LedgerStore, Organization, OwnWithdrawalPatch, OwnWithdrawalRecord, WithdrawalSide } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, IfMatchHeaderSchema, IsoDateSchema } from '../schemas.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * MUT-2452 (epic MUT-2445, ADR-750 d5): Pay yourself. One stored record per withdrawal, read from two sides: money taken
 * out on the business, income on the person's You. The profile in the header is the side. Sole traders only
 * (own-withdrawals/access.ts). It is never an expense and never in the business's profit or VAT, and views across profiles
 * count it as nothing, because the business's income already holds it. Dark behind OWN_WITHDRAWALS (404 off).
 */
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const TAGS = ['Pay yourself'];
const NOTE_MAX = 500;
/** What a list without dates covers, and the longest range one may ask for. */
const DEFAULT_MONTHS_BACK = 12;
const MAX_MONTHS = 36;
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const WithdrawalSchema = z
  .object({
    id: z.string().uuid(),
    business: z.object({ id: z.string().uuid(), name: z.string().nullable() }),
    amount: AmountSchema,
    currency: CurrencySchema,
    occurredOn: IsoDateSchema,
    by: z.object({ name: z.string().nullable().openapi({ description: 'Null once that person has deleted their account.' }), you: z.boolean() }),
    note: z.string().nullable().openapi({ description: 'The person who took the money always sees theirs. Everyone else sees one written on the business, and never one written on You.' }),
    noteShared: z.boolean().nullable().openapi({ description: 'For the person who wrote it: whether the business’s other readers see the note. Null without a note, and for anyone else.' }),
    canEdit: z.boolean().openapi({ description: 'Only the person who took the money, while they still own the business.' }),
    createdAt: z.string().datetime(),
    version: z.number().int(),
  })
  .openapi('OwnWithdrawal');

const NoteSchema = z.string().trim().max(NOTE_MAX);
const NewSchema = z
  .object({
    businessId: z.string().uuid().optional().openapi({ description: 'The business the money left. Needed from You; from the business it is the profile in the header.' }),
    amount: AmountSchema.openapi({ description: 'Above 0.' }),
    currency: CurrencySchema,
    occurredOn: IsoDateSchema.optional().openapi({ description: 'Default today.' }),
    note: NoteSchema.nullable().optional(),
  })
  .strict()
  .openapi('NewOwnWithdrawal');
const PatchSchema = z
  .object({ amount: AmountSchema.optional(), occurredOn: IsoDateSchema.optional(), note: NoteSchema.nullable().optional() })
  .strict()
  .openapi('OwnWithdrawalPatch', { description: 'The business and the currency stay: undo the withdrawal and record another.' });
const SimilarSchema = z
  .array(z.object({ kind: z.enum(['received', 'own_withdrawal']), id: z.string().uuid(), occurredOn: IsoDateSchema }))
  .openapi({ description: 'Income already on You with the same amount and currency within 3 days, nearest first: it may be the same money logged by hand. Nothing is changed or merged.' });

const withdrawalParam = z.object({ withdrawalId: z.string().uuid() });
const listQuery = z.object({
  from: IsoDateSchema.optional().openapi({ description: `Default the first day of the month ${DEFAULT_MONTHS_BACK} months back.` }),
  to: IsoDateSchema.optional().openapi({ description: `Default tomorrow, the latest day one may have. At most ${MAX_MONTHS} months after \`from\`.` }),
});
const writeHeaders = IdempotencyHeaderSchema.merge(IfMatchHeaderSchema);

const notFound = () => new ApiError('NOT_FOUND', 'No such withdrawal');

/** Which side the request reads from, and what finds a record there. */
interface Side {
  side: 'BUSINESS' | 'YOU';
  where: WithdrawalSide;
}

export function ownWithdrawalRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const rows = store.ownWithdrawals;
  const read = requireScope('budgets:read');
  const write = requireScope('budgets:write');
  for (const path of ['/v1/own-withdrawals', '/v1/own-withdrawals/*']) {
    app.use(path, async (c, next) => {
      if (!c.get('ownWithdrawals')) throw new ApiError('NOT_FOUND', 'Not found');
      await next();
    });
  }

  // ---- who and where ---------------------------------------------------------

  /** Another person's You (an accountant's old grant on it) is no side at all: 404. */
  function sideOf(c: Context<AppEnv>): Side {
    const { organization, user } = sessionAuth(c);
    if (!isYou(organization)) return { side: 'BUSINESS', where: { organizationId: organization.id } };
    if (!isYou(organization, user.id)) throw new ApiError('NOT_FOUND', 'Not found');
    return { side: 'YOU', where: { personUserId: user.id } };
  }
  const today = (c: Context<AppEnv>): IsoDate => todayFor(sessionAuth(c).organization, c.get('now')());

  /** The business, when the caller owns it now: 404 when they can't see it, 403 NOT_OWNER when they only belong to it. */
  async function ownBusiness(c: Context<AppEnv>, businessId: string): Promise<Organization> {
    const { organization, user } = sessionAuth(c);
    const membership = await store.memberships.find(user.id, businessId);
    const business = businessId === organization.id ? organization : membership ? await store.organizations.getById(businessId) : null;
    if (!business) throw new ApiError('NOT_FOUND', 'Profile not found', { reason: 'PROFILE_NOT_FOUND' });
    if (!membership || !ownsProfile(business, user.id, membership.role)) throw notOwner();
    // From You the business is not the profile in the header, so its own lapse is asked about here.
    if (businessId !== organization.id) await agentWriteGate(store, business, c.get('now')(), c.get('billingGate') === true);
    return business;
  }

  /** A business whose owner takes its money as their own. A record made before the type changed stays; a new one is refused. */
  async function assertSoleTrader(business: Organization): Promise<void> {
    if (!isBusinessProfile(business)) throw new ApiError('CONFLICT', 'Only a business pays its owner', { reason: 'NOT_A_BUSINESS' });
    const businessType = (await store.taxIdentities.statesOf([business.id])).get(business.id)?.businessType ?? null;
    const reason = soleTraderRefusal(businessType);
    if (reason === 'BUSINESS_TYPE_MISSING') throw new ApiError('CONFLICT', 'Say what type of business this is first', { reason });
    if (reason) throw new ApiError('CONFLICT', 'Only a sole trader pays themselves this way', { reason, businessType });
  }

  /** The caller's own record on this side, on a business they still own. Someone else's, seen from the business, is 403. */
  async function writable(c: Context<AppEnv>, side: Side, id: string): Promise<OwnWithdrawalRecord> {
    const record = await rows.getById(side.where, id);
    if (!record) throw notFound();
    if (record.personUserId !== sessionAuth(c).user.id) throw new ApiError('READ_ONLY_PROFILE', 'Only the person who took the money can change this', { reason: 'NOT_YOURS' });
    await ownBusiness(c, record.organizationId);
    return record;
  }

  /** On the business, where the money left; codes only. */
  const audit = (c: Context<AppEnv>, action: string, record: OwnWithdrawalRecord, metadata: JsonObject = {}) =>
    store.audit.append({ organizationId: record.organizationId, actorType: 'USER', actorId: sessionAuth(c).user.id, action, entityType: 'own_withdrawal', entityId: record.id, metadata, requestId: c.get('requestId') });

  // ---- wire ------------------------------------------------------------------

  /** Nothing here says which profile is the person's You. */
  async function wire(c: Context<AppEnv>, records: readonly OwnWithdrawalRecord[]) {
    const { user } = sessionAuth(c);
    const businesses = new Map((await store.organizations.getByIds([...new Set(records.map((r) => r.organizationId))])).map((o) => [o.id, o]));
    const people = [...new Set(records.flatMap((r) => (r.personUserId ? [r.personUserId] : [])))];
    const names = new Map(await Promise.all(people.map(async (id) => [id, (await store.users.getById(id))?.displayName ?? null] as const)));
    const held = records.some((r) => r.personUserId === user.id) ? await memberProfilesOf(store, user.id) : [];
    const owned = new Set(held.filter(({ organization, role }) => ownsProfile(organization, user.id, role)).map(({ organization }) => organization.id));
    return records.map((r) => {
      const you = r.personUserId === user.id;
      return {
        id: r.id,
        business: { id: r.organizationId, name: businesses.get(r.organizationId)?.name ?? null },
        amount: formatMoney({ minor: r.amountMinor, currency: r.currency as Currency }),
        currency: r.currency as Currency,
        occurredOn: r.occurredOn,
        by: { name: r.personUserId ? (names.get(r.personUserId) ?? null) : null, you },
        note: you || r.noteFrom === 'BUSINESS' ? r.note : null,
        noteShared: you && r.note !== null ? r.noteFrom === 'BUSINESS' : null,
        canEdit: you && owned.has(r.organizationId),
        createdAt: r.createdAt.toISOString(),
        version: r.version,
      };
    });
  }

  // ---- in --------------------------------------------------------------------

  function amountOf(text: string, currency: Currency): bigint {
    try {
      const { minor } = parseMoney(text, currency);
      if (minor > 0n) return minor;
    } catch (err) {
      if (!(err instanceof MoneyParseError)) throw err;
      throw validationError('AMOUNT_INVALID', err.message, { field: 'amount' });
    }
    throw validationError('AMOUNT_INVALID', 'The amount must be above 0', { field: 'amount' });
  }

  function dayOf(c: Context<AppEnv>, value: string): IsoDate {
    if (!isIsoDate(value)) throw validationError('DATE_INVALID', 'Not a date', { field: 'occurredOn' });
    // A day ahead passes: the phone may be in a timezone where it is already tomorrow.
    if (value > addDays(today(c), 1)) throw validationError('DATE_FUTURE', 'Record money once it is taken', { field: 'occurredOn' });
    return value;
  }

  /** A note belongs to the side it was written on; an empty one is none. */
  const noteOf = (note: string | null | undefined, side: Side['side']) => (note ? { note, noteFrom: side } : { note: null, noteFrom: null });

  // ---- routes ----------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/own-withdrawals', tags: TAGS, summary: 'Money taken out of the business, or what you paid yourself (MUT-2452)',
      description: 'On a business: what each owner took, for its owners, its accountant and its bookkeeper. On your own You: what you took from every business of yours, which is income there. Newest first; totals per currency, never summed across currencies.',
      security: SESSION_ONLY, middleware: [read] as const,
      request: { query: listQuery },
      responses: { 200: json('The withdrawals', z.object({ from: IsoDateSchema, to: IsoDateSchema, items: z.array(WithdrawalSchema), totals: z.array(z.object({ currency: CurrencySchema, total: AmountSchema })) }).openapi('OwnWithdrawalList')), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { side, where } = sideOf(c);
      const query = c.req.valid('query');
      // Up to tomorrow: `dayOf` takes a day ahead.
      const to = query.to ?? addDays(today(c), 1);
      if (!isIsoDate(to)) throw validationError('DATE_INVALID', 'Not a date', { field: 'to' });
      const from = query.from ?? `${addMonths(monthOf(to), -DEFAULT_MONTHS_BACK)}-01`;
      if (!isIsoDate(from)) throw validationError('DATE_INVALID', 'Not a date', { field: 'from' });
      if (from > to) throw validationError('END_BEFORE_START', '`to` is before `from`', { field: 'to' });
      if (monthOf(to) > addMonths(monthOf(from), MAX_MONTHS)) throw validationError('RANGE_TOO_LONG', `A range covers at most ${MAX_MONTHS} months`, { field: 'to', maxMonths: MAX_MONTHS });
      const records = side === 'YOU' && 'personUserId' in where ? await rows.listByPerson(where.personUserId, { from, to }) : await rows.listByBusiness(sessionAuth(c).organization.id, { from, to });
      const totals = new Map<string, bigint>();
      for (const r of records) totals.set(r.currency, (totals.get(r.currency) ?? 0n) + r.amountMinor);
      return c.json({
        from,
        to,
        items: await wire(c, records),
        totals: [...totals].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, minor]) => ({ currency: currency as Currency, total: formatMoney({ minor, currency: currency as Currency }) })),
      }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post', path: '/v1/own-withdrawals', tags: TAGS, summary: 'Pay yourself (MUT-2452)',
      description: 'An owner or co-owner, for themselves only, from the business or from their You. One record: money taken out there, income here. 403 NOT_OWNER. 409: BUSINESS_TYPE_MISSING (ask for the type first), NOT_SOLE_TRADER (a company, a partnership or a nonprofit; `details.businessType`), NOT_A_BUSINESS. `similar` names income on You that may be the same money; the record is made either way.',
      security: SESSION_ONLY, middleware: [write, idempotent(store, 'own-withdrawals.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(NewSchema) },
      responses: { 201: json('The withdrawal', z.object({ withdrawal: WithdrawalSchema, similar: SimilarSchema }).openapi('OwnWithdrawalMade')), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const { side } = sideOf(c);
      const body = c.req.valid('json');
      if (side === 'YOU' && !body.businessId) throw validationError('BUSINESS_REQUIRED', 'Name the business the money left', { field: 'businessId' });
      if (side === 'BUSINESS' && body.businessId && body.businessId !== organization.id) throw validationError('BUSINESS_MISMATCH', 'The business is the profile in the header', { field: 'businessId' });
      const business = await ownBusiness(c, side === 'YOU' ? body.businessId! : organization.id);
      const you = side === 'YOU' ? organization : (await memberProfilesOf(store, user.id)).find((p) => isYou(p.organization, user.id))?.organization;
      if (!you) throw new ApiError('NOT_FOUND', 'Not found');
      const amountMinor = amountOf(body.amount, body.currency);
      const occurredOn = dayOf(c, body.occurredOn ?? today(c));
      await assertSoleTrader(business);
      const made = await rows.create({ organizationId: business.id, personUserId: user.id, amountMinor, currency: body.currency, occurredOn, ...noteOf(body.note, side) }, c.get('now')());
      await audit(c, 'own_withdrawal.recorded', made, { from: side });
      return c.json({ withdrawal: (await wire(c, [made]))[0]!, similar: await similarIncome(store, you.id, user.id, made) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get', path: '/v1/own-withdrawals/{withdrawalId}', tags: TAGS, summary: 'One withdrawal (MUT-2452)',
      security: SESSION_ONLY, middleware: [read] as const,
      request: { params: withdrawalParam },
      responses: { 200: json('The withdrawal', WithdrawalSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const record = await rows.getById(sideOf(c).where, c.req.valid('param').withdrawalId);
      if (!record) throw notFound();
      return c.json((await wire(c, [record]))[0]!, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch', path: '/v1/own-withdrawals/{withdrawalId}', tags: TAGS, summary: 'Correct a withdrawal of yours (MUT-2452, If-Match)',
      description: 'From either side; both follow. Allowed after the business’s type changed. A note belongs to the side it was last written on. 403: NOT_YOURS, or NOT_OWNER once you no longer own the business.',
      security: SESSION_ONLY, middleware: [write, ifMatch(), idempotent(store, 'own-withdrawals.update')] as const,
      request: { params: withdrawalParam, headers: writeHeaders, body: jsonBody(PatchSchema) },
      responses: { 200: json('The withdrawal', WithdrawalSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const side = sideOf(c);
      const body = c.req.valid('json');
      const record = await writable(c, side, c.req.valid('param').withdrawalId);
      const patch: OwnWithdrawalPatch = {
        ...(body.amount !== undefined ? { amountMinor: amountOf(body.amount, record.currency as Currency) } : {}),
        ...(body.occurredOn !== undefined ? { occurredOn: dayOf(c, body.occurredOn) } : {}),
        ...(body.note !== undefined ? noteOf(body.note, side.side) : {}),
      };
      const result = await rows.update(side.where, record.id, c.get('expectedVersion'), patch, c.get('now')());
      if (result.kind === 'not_found') throw notFound();
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'own_withdrawal.changed', result.record, { from: side.side, fields: Object.keys(body).sort() });
      return c.json((await wire(c, [result.record]))[0]!, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete', path: '/v1/own-withdrawals/{withdrawalId}', tags: TAGS, summary: 'Undo a withdrawal of yours (MUT-2452, If-Match)',
      description: 'From either side; it goes from both. 403: NOT_YOURS, or NOT_OWNER once you no longer own the business.',
      security: SESSION_ONLY, middleware: [write, ifMatch(), idempotent(store, 'own-withdrawals.undo')] as const,
      request: { params: withdrawalParam, headers: writeHeaders },
      responses: { 200: json('Undone', z.object({ id: z.string().uuid() }).openapi('OwnWithdrawalUndone')), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const side = sideOf(c);
      const record = await writable(c, side, c.req.valid('param').withdrawalId);
      const result = await rows.remove(side.where, record.id, c.get('expectedVersion'));
      if (result.kind === 'not_found') throw notFound();
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'own_withdrawal.undone', record, { from: side.side });
      return c.json({ id: record.id }, 200);
    },
  );

  return app;
}
