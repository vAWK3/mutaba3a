import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { parseAmount, todayFor } from '../agreements/compose.js';
import { requireTwoFactor } from '../auth/two-factor-flow.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { claimKeyFor, idempotent } from '../idempotency.js';
import { DAY_CLOSE_METHODS, type ByMethod, type DayCloseFigures } from '../issuing/day-close.js';
import type { DayCloseRecord } from '../issuing/day-close-records.js';
import { issuerPackOf } from '../issuing/issuer-pack.js';
import { formatMoney, type Currency } from '../money.js';
import { csvDocument, type CsvCell } from '../period-pack/index.js';
import type { JsonObject, LedgerStore, Organization } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, IsoDateSchema, type ErrorEnvelopeSchema } from '../schemas.js';
import { DEVICE_ONLY, PERSON_OR_MALAFAT } from './security.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-1274: the day close. The X reads what a close would cover; the close (Z) saves it, numbered, once a business day.
 * A profile's owner or co-owner closes, or a paired device; whoever reads the issued documents reads the closes.
 */

const uuid = z.string().uuid();
const RangeSchema = z
  .object({ from: z.number().int().nullable(), to: z.number().int().nullable().openapi({ description: 'The last number any close has covered; the next close starts after it' }), count: z.number().int() })
  .openapi('DayCloseRange');
const MethodsSchema = z.object({ CASH: AmountSchema, BANK: AmountSchema, CARD: AmountSchema, CHEQUE: AmountSchema, OTHER: AmountSchema }).openapi('DayCloseByMethod');
const TotalsSchema = z
  .object({
    currency: CurrencySchema,
    count: z.number().int().openapi({ description: 'Invoice-receipts and receipts' }),
    gross: AmountSchema,
    net: AmountSchema,
    vat: AmountSchema,
    byMethod: MethodsSchema.openapi({ description: 'Money in, by how it was paid' }),
    creditNotes: z.object({ count: z.number().int(), gross: AmountSchema }),
    refunds: MethodsSchema.openapi({ description: 'Money the credit notes gave back' }),
  })
  .openapi('DayCloseTotals');
const figuresShape = {
  businessDate: IsoDateSchema,
  ranges: z.object({ TAX_INVOICE_RECEIPT: RangeSchema, RECEIPT: RangeSchema, CREDIT_NOTE: RangeSchema }).openapi({ description: 'By number, never by date: a document dated earlier but issued after a close lands in the next one' }),
  totals: z.array(TotalsSchema),
  cash: z
    .object({ currency: CurrencySchema, openingFloat: AmountSchema.nullable(), expected: z.string().openapi({ description: 'Opening float + cash in − cash refunded; negative when more went out than came in' }), counted: AmountSchema.nullable(), difference: z.string().nullable().openapi({ description: 'counted − expected' }) })
    .openapi('DayCloseCash'),
};
const DayCloseSchema = z
  .object({ id: uuid, number: z.number().int().openapi({ description: 'Z number: from 1 per profile, never repeated or skipped' }), closedAt: z.string().datetime(), closedByDeviceId: uuid.nullable(), ...figuresShape })
  .openapi('DayClose');
const DayCloseDraftSchema = z.object({ number: z.null(), ...figuresShape }).openapi('DayCloseDraft');
const DayClosePageSchema = z.object({ items: z.array(DayCloseSchema), nextCursor: z.string().nullable() }).openapi('DayClosePage');
const DayCloseRequestSchema = z
  .object({ openingFloat: AmountSchema.optional().openapi({ description: 'Cash in the drawer at the start, in the profile’s base currency' }), countedCash: AmountSchema.optional().openapi({ description: 'Cash counted now, in the base currency' }) })
  .strict()
  .openapi('DayCloseRequest');
const ListQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  cursor: z.string().regex(/^\d{1,9}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  format: z.enum(['json', 'csv']).default('json').openapi({ description: 'csv: the whole range (not paged), one row per close per currency, UTF-8 with BOM, Hebrew headers' }),
});
const IdParam = z.object({ id: uuid.openapi({ param: { name: 'id', in: 'path' } }) });

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

export interface DayCloseRouteDeps {
  store: LedgerStore;
  issuingProfile: (c: Context<AppEnv>, access: 'read' | 'settings') => Promise<Organization>;
  /** The invoicing setup issuing itself asks for; 409 while it lacks. */
  assertSetUp: (c: Context<AppEnv>, organization: Organization) => Promise<void>;
  audit: (c: Context<AppEnv>, action: string, entityType: string, entityId: string, metadata?: JsonObject) => Promise<unknown>;
  /** Null while ISSUING_DEVICES is off. */
  device: { profile: (c: Context<AppEnv>) => Promise<Organization>; errors: Record<number, ReturnType<typeof json<typeof ErrorEnvelopeSchema>>> } | null;
}

/** Signed, unlike a stored amount: expected cash and its difference can be below zero. */
const signed = (minor: bigint, currency: Currency) => `${minor < 0n ? '-' : ''}${formatMoney({ minor: minor < 0n ? -minor : minor, currency })}`;

const methodsOut = (m: ByMethod, currency: Currency) => Object.fromEntries(DAY_CLOSE_METHODS.map((k) => [k, formatMoney({ minor: m[k], currency })])) as z.infer<typeof MethodsSchema>;

function figuresOut(f: DayCloseFigures, cash: { currency: Currency; openingFloatMinor: bigint | null; countedCashMinor: bigint | null }) {
  const money = (minor: bigint) => formatMoney({ minor, currency: cash.currency });
  return {
    ranges: f.ranges,
    totals: f.totals.map((t) => {
      const currency = t.currency as Currency;
      const of = (minor: bigint) => formatMoney({ minor, currency });
      return { currency, count: t.count, gross: of(t.grossMinor), net: of(t.netMinor), vat: of(t.vatMinor), byMethod: methodsOut(t.byMethod, currency), creditNotes: { count: t.creditNotes.count, gross: of(t.creditNotes.grossMinor) }, refunds: methodsOut(t.refunds, currency) };
    }),
    cash: {
      currency: cash.currency,
      openingFloat: cash.openingFloatMinor === null ? null : money(cash.openingFloatMinor),
      expected: signed(f.expectedCashMinor, cash.currency),
      counted: cash.countedCashMinor === null ? null : money(cash.countedCashMinor),
      difference: cash.countedCashMinor === null ? null : signed(cash.countedCashMinor - f.expectedCashMinor, cash.currency),
    },
  };
}

const closeOut = (close: DayCloseRecord) => ({
  id: close.id,
  number: close.number,
  businessDate: close.businessDate,
  closedAt: close.closedAt.toISOString(),
  closedByDeviceId: close.closedByDeviceId,
  ...figuresOut(close, { currency: close.cashCurrency as Currency, openingFloatMinor: close.openingFloatMinor, countedCashMinor: close.countedCashMinor }),
});

const CSV_HEADER = ['מספר', 'תאריך', 'מטבע', 'מסמכים', 'ברוטו', 'מע״מ', 'מזומן', 'כרטיס', 'העברה', 'צ׳ק', 'אחר', 'זיכויים', 'החזרים', 'מזומן צפוי', 'מזומן שנספר', 'הפרש'];

export function dayClosesCsv(closes: readonly DayCloseRecord[]): string {
  const rows: CsvCell[][] = [CSV_HEADER];
  for (const close of closes) {
    const out = closeOut(close);
    const empty = { currency: out.cash.currency, count: 0, gross: '0.00', vat: '0.00', byMethod: { CASH: '0.00', BANK: '0.00', CARD: '0.00', CHEQUE: '0.00', OTHER: '0.00' }, creditNotes: { gross: '0.00' }, refunds: { CASH: '0.00', BANK: '0.00', CARD: '0.00', CHEQUE: '0.00', OTHER: '0.00' } };
    // An empty Z still has its row.
    for (const t of out.totals.length ? out.totals : [empty]) {
      const refunded = DAY_CLOSE_METHODS.reduce((sum, m) => sum + parseAmount(t.refunds[m], t.currency as Currency), 0n);
      const isCash = t.currency === out.cash.currency;
      const raw = (value: string | null) => ({ raw: value ?? '' });
      rows.push([
        raw(String(out.number)), raw(out.businessDate), t.currency, raw(String(t.count)), raw(t.gross), raw(t.vat),
        raw(t.byMethod.CASH), raw(t.byMethod.CARD), raw(t.byMethod.BANK), raw(t.byMethod.CHEQUE), raw(t.byMethod.OTHER),
        raw(t.creditNotes.gross), raw(formatMoney({ minor: refunded, currency: t.currency as Currency })),
        raw(isCash ? out.cash.expected : null), raw(isCash ? out.cash.counted : null), raw(isCash ? out.cash.difference : null),
      ]);
    }
  }
  return csvDocument(rows);
}

export function registerDayCloseRoutes(app: OpenAPIHono<AppEnv>, { store, issuingProfile, assertSetUp, audit, device }: DayCloseRouteDeps): void {
  const baseOf = async (organization: Organization) => (await issuerPackOf(store, organization.id)).currency.base as Currency;
  const draftOf = async (c: Context<AppEnv>, organization: Organization) => {
    const currency = await baseOf(organization);
    const figures = await store.dayCloses.draft(organization.id, { currency, openingFloatMinor: null });
    return { number: null, businessDate: todayFor(organization, c.get('now')()), ...figuresOut(figures, { currency, openingFloatMinor: null, countedCashMinor: null }) };
  };

  async function close(c: Context<AppEnv>, organization: Organization, body: z.infer<typeof DayCloseRequestSchema>, key: string, closedByDeviceId: string | null) {
    await assertSetUp(c, organization);
    const currency = await baseOf(organization);
    const { user } = sessionAuth(c);
    const now = c.get('now')();
    const result = await store.dayCloses.close(
      {
        organizationId: organization.id,
        businessDate: todayFor(organization, now),
        closedByUserId: user.id,
        closedByDeviceId,
        cash: { currency, openingFloatMinor: body.openingFloat === undefined ? null : parseAmount(body.openingFloat, currency, 'openingFloat') },
        countedCashMinor: body.countedCash === undefined ? null : parseAmount(body.countedCash, currency, 'countedCash'),
        requestKey: claimKeyFor(c.get('auth'), key),
      },
      now,
    );
    if (result.kind === 'already_closed') {
      throw new ApiError('DAY_ALREADY_CLOSED', 'This day is already closed', { number: result.number, closedAt: result.closedAt.toISOString() });
    }
    if (result.created) {
      const { id, number, businessDate, ranges } = result.close;
      await audit(c, 'issued_day_close.closed', 'issued_day_close', id, { number, businessDate, counts: Object.fromEntries(Object.entries(ranges).map(([type, r]) => [type, r.count])) });
    }
    return closeOut(result.close);
  }

  const getOne = async (organization: Organization, id: string) => {
    const found = await store.dayCloses.getById(organization.id, id);
    if (!found) throw new ApiError('NOT_FOUND', 'No such day close');
    return closeOut(found);
  };

  const CLOSE_DESCRIPTION =
    'Covers every invoice-receipt, receipt and credit note numbered since the previous close. Once a business day (409 DAY_ALREADY_CLOSED with `details.number` and `details.closedAt`); the same Idempotency-Key returns the same close. An empty day still closes. A saved close is never changed or removed. 409 CONFLICT `details.reason` ISSUING_SETUP_INCOMPLETE until the invoicing setup is in. Since 1.538.0-mut1274.';

  // `current` before `{id}`.
  app.openapi(
    createRoute({
      method: 'get', path: '/v1/issuing/day-closes/current', tags: ['Issuing'], summary: 'What a day close would cover now (the X)', security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The figures; nothing is saved', DayCloseDraftSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => c.json(await draftOf(c, await issuingProfile(c, 'read')), 200),
  );
  app.openapi(
    createRoute({
      method: 'post', path: '/v1/issuing/day-closes', tags: ['Issuing'], summary: 'Close the day (Z)', description: `${CLOSE_DESCRIPTION} Owner or co-owner.`, security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), requireTwoFactor(store), idempotent(store, 'issued_day_close.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(DayCloseRequestSchema) },
      responses: { 201: json('Closed', DayCloseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => c.json(await close(c, await issuingProfile(c, 'settings'), c.req.valid('json'), c.req.valid('header')['idempotency-key'], null), 201),
  );
  app.openapi(
    createRoute({
      method: 'get', path: '/v1/issuing/day-closes', tags: ['Issuing'], summary: 'The day closes, newest first, or as CSV', security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: ListQuerySchema },
      responses: { 200: { description: 'A page, or the CSV', content: { 'application/json': { schema: DayClosePageSchema }, 'text/csv': { schema: { type: 'string' } } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const q = c.req.valid('query');
      const filter = { ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) };
      if (q.format === 'csv') {
        const all: DayCloseRecord[] = [];
        let before: number | undefined;
        do {
          const page = await store.dayCloses.list(organization.id, { ...filter, ...(before ? { before } : {}), limit: 100 });
          all.push(...page);
          before = page.length === 100 ? page.at(-1)!.number : undefined;
        } while (before);
        c.header('Content-Disposition', 'attachment; filename="day-closes.csv"');
        c.header('Content-Type', 'text/csv; charset=utf-8');
        return c.body(dayClosesCsv(all.reverse()), 200) as never;
      }
      const rows = await store.dayCloses.list(organization.id, { ...filter, ...(q.cursor ? { before: Number(q.cursor) } : {}), limit: q.limit + 1 });
      const items = rows.slice(0, q.limit);
      return c.json({ items: items.map(closeOut), nextCursor: rows.length > q.limit ? String(items.at(-1)!.number) : null }, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'get', path: '/v1/issuing/day-closes/{id}', tags: ['Issuing'], summary: 'A day close', security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IdParam },
      responses: { 200: json('The close', DayCloseSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => c.json(await getOne(await issuingProfile(c, 'read'), c.req.valid('param').id), 200),
  );

  if (!device) return;
  app.openapi(
    createRoute({
      method: 'get', path: '/v1/issuing-device/day-closes/current', tags: ['Partner devices'], summary: 'The X, from a paired device (MUT-1274)', security: DEVICE_ONLY,
      responses: { 200: json('The figures; nothing is saved', DayCloseDraftSchema), ...notFoundResponse, ...conflictResponse, ...device.errors },
    }),
    async (c) => c.json(await draftOf(c, await device.profile(c)), 200),
  );
  app.openapi(
    createRoute({
      method: 'post', path: '/v1/issuing-device/day-closes', tags: ['Partner devices'], summary: 'Close the day from a paired device (MUT-1274)', description: CLOSE_DESCRIPTION, security: DEVICE_ONLY,
      middleware: [idempotent(store, 'issued_day_close.create_device')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(DayCloseRequestSchema) },
      responses: { 201: json('Closed', DayCloseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...device.errors },
    }),
    async (c) => {
      const organization = await device.profile(c);
      return c.json(await close(c, organization, c.req.valid('json'), c.req.valid('header')['idempotency-key'], sessionAuth(c).device!.id), 201);
    },
  );
  app.openapi(
    createRoute({
      method: 'get', path: '/v1/issuing-device/day-closes/{id}', tags: ['Partner devices'], summary: 'A day close, from a paired device (MUT-1274)', security: DEVICE_ONLY,
      request: { params: IdParam },
      responses: { 200: json('The close', DayCloseSchema), ...notFoundResponse, ...validationResponse, ...conflictResponse, ...device.errors },
    }),
    async (c) => c.json(await getOne(await device.profile(c), c.req.valid('param').id), 200),
  );
}
