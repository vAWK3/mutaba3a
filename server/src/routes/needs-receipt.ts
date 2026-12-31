import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { expenseBackingFor } from '../expenses/backing-load.js';
import type { Context } from 'hono';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { isIsoDate, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { formatMoney, SUPPORTED_CURRENCIES, type Currency } from '../money.js';
import type { LedgerStore, NeedsReceiptCursor, NeedsReceiptItem } from '../repositories/ports.js';
import { ExpenseRowSchema, ExpenseSchema } from '../schemas.js';
import { expenseContextOf, serializeExpense } from '../serializers.js';
import { todayFor } from '../agreements/compose.js';
import { currentPeriod } from '../reminders/periods.js';
import { vatPackFor } from '../vat-periods/pack.js';
import { effectiveKind } from './vat-periods.js';
import { loadVatAtRisk, type VatAtRiskRates } from '../expenses/vat-at-risk-load.js';
import { VAT_AT_RISK_STATES } from '../expenses/vat-at-risk.js';
import { dataFingerprint } from '../books-check/fingerprint.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { assertProfileMatches, assertRange, decodeDateCursor, encodeDateCursor, serializeWithoutCurrencies, WithoutBucketCurrencySchema } from './without-bucket.js';
import { rulesOf } from '../jurisdictions/index.js';

/**
 * MUT-1135 (epic MUT-790): what a statement's Confirm left to finish; MUT-1448 (ADR-480): every paid expense still
 * missing its proof of payment.
 *
 *   GET  /v1/expenses/needs-receipt             expenses with no receipt and not marked "No receipt" on a business profile
 *                                               (a statement's, a bill payment's, a direct one: no start date, MUT-1651), by
 *                                               month; where invoicing is off, also a statement's income with no invoice
 *   POST /v1/expenses/{expenseId}/receipt-waived  sets or clears "No receipt"
 *   POST /v1/expenses/needs-receipt/waive-month  MUT-1651 (D6): "No receipt" on every listed row of one month, one call
 *   POST /v1/expenses/needs-receipt/waive        MUT-2767: "No receipt" on up to 500 chosen rows, all or nothing
 *   POST /v1/expenses/needs-receipt/unwaive      MUT-1651: clears the mark on up to 500 expenses (undo, a single row)
 *   GET  /v1/expenses/without-receipt            MUT-1651 (D7, D8): the marked ones, totals per currency and category + rows
 *
 * A receipt attached through the receipts path (MUT-436, `target {kind:'expense'}`) or matched later takes the row off
 * by the query itself. Mounted whatever BANK_STATEMENTS says (MUT-1448), before the expenses routes so `needs-receipt`
 * is never read as an expense id. Signed in only. A firm's submitter has neither; an accountant reads, never marks.
 */

const MAX_PAGE = 100;

const NeedsReceiptQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  cursor: z.string().max(512).optional(),
  vendorId: z.string().uuid().optional().openapi({ description: 'MUT-1486: only this supplier\'s expenses. The counts stay the profile\'s totals.' }),
  from: z.string().optional().openapi({ description: 'MUT-1486: only expenses dated on or after this day (YYYY-MM-DD, inclusive).' }),
  to: z.string().optional().openapi({ description: 'MUT-1486: only expenses dated on or before this day (YYYY-MM-DD, inclusive).' }),
});

const VatPeriodNowSchema = z
  .object({
    period: z.object({ periodKey: z.string(), kind: z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY']), startDate: z.string(), endDate: z.string() }).nullable(),
  })
  .openapi('VatPeriodNow');

const minorString = (description: string) => z.string().regex(/^\d+$/).nullable().openapi({ description });

const FOREIGN_CURRENCIES = SUPPORTED_CURRENCIES.filter((c): c is Exclude<Currency, 'ILS'> => c !== 'ILS') as [Exclude<Currency, 'ILS'>, ...Array<Exclude<Currency, 'ILS'>>];
const VatAtRiskSchema = z
  .object({
    state: z.enum(VAT_AT_RISK_STATES).openapi({
      description:
        'OK: the amounts are given. NOT_REGISTERED: a personal profile or a dealer with no VAT to reclaim (exempt, non-profit); nothing counted. NO_PERIOD: the profile files no VAT; nothing counted. RATE_MISSING: an estimate needed a standard VAT rate that is not known for the expense\u2019s day; `count` is given, the amounts are null (never 0).',
    }),
    period: z
      .object({ key: z.string(), start: z.string().openapi({ format: 'date' }), end: z.string().openapi({ format: 'date' }) })
      .nullable()
      .openapi({ description: 'The VAT period counted: the one whose return is next due (the period that just ended, until its filing due day; after that the one that holds today). Null unless the state is OK or RATE_MISSING.' }),
    count: z.number().int().openapi({ description: 'Expenses on Needs receipt dated in the period that carry VAT that might be lost, `unknownCount` included. Zero-rated, exempt, out-of-scope and Salaries expenses with no VAT recorded are not counted; nor are those marked Without receipt.' }),
    vatMinor: minorString('recordedMinor + estimatedMinor, in minor units of the base currency (ILS agorot). Null unless OK.'),
    recordedMinor: minorString('The VAT recorded on the counted expenses; a foreign currency converted at the official rate of the expense\u2019s day (`fx`). Null unless OK.'),
    estimatedMinor: minorString('Shekel expenses with no VAT recorded, estimated at the standard rate of their day, VAT inside the amount paid. Null unless OK.'),
    unknownCount: z.number().int().openapi({ description: 'Counted expenses with no amount that can be stated: a foreign currency with no VAT recorded, or no official rate for the day. Never priced at 0.' }),
    fx: z
      .array(z.object({ currency: z.enum(FOREIGN_CURRENCIES), date: z.string().openapi({ format: 'date' }), rate: z.string(), source: z.string(), publishedOn: z.string().openapi({ format: 'date' }) }))
      .openapi({ description: 'The official rates the recorded VAT was converted at (ADR-004): shekels per 1 unit, the source (BOI) and the day it was published for the expense\u2019s day.' }),
    later: z.boolean().openapi({ description: 'The profile chose Later for this period\u2019s VAT line (POST /v1/expenses/vat-at-risk/later): clients hide the line until the next period. Books check R17 is not affected.' }),
  })
  .openapi('VatAtRisk');

const VatAtRiskLaterSchema = z
  .object({ periodKey: z.string().max(16).openapi({ description: 'The `period.key` the GET answered (e.g. 2026-M11, 2026-B6, 2026-Y).' }) })
  .strict()
  .openapi('VatAtRiskLaterRequest');
const VatAtRiskLaterResponseSchema = z.object({ periodKey: z.string(), later: z.boolean() }).openapi('VatAtRiskLaterResponse');

/** MUT-1795 (amendment 2): Later on the VAT line, per profile and period; a namespace the Books check engine never emits. */
export const vatLineLaterKey = (periodKey: string): string => `VATLINE:p:${periodKey}`;
const vatLineLaterFingerprint = (periodKey: string): string => dataFingerprint([{ id: periodKey, version: 0 }]);

const NeedsInvoiceItemSchema = z
  .object({
    id: z.string().uuid(),
    amount: z.string(),
    currency: z.enum(SUPPORTED_CURRENCIES),
    occurredOn: z.string().openapi({ format: 'date' }),
    customerId: z.string().uuid().nullable(),
    notes: z.string().nullable(),
    version: z.number().int(),
    statementMonth: z.string(),
  })
  .openapi('NeedsInvoiceItem');

const NeedsReceiptResponseSchema = z
  .object({
    groups: z.array(z.object({ statementMonth: z.string().openapi({ description: 'YYYY-MM: the statement\'s month for a statement\'s expense, else (since 1.330.0-mut1448) the month of the expense\'s date.' }), items: z.array(ExpenseRowSchema) })).openapi({
      description: 'Newest month first; within one, newest date first. A month may continue on the next page.',
    }),
    needsInvoice: z.array(NeedsInvoiceItemSchema).nullable().openapi({
      description: 'Where invoicing is off for the profile, or it issues its invoices in another system (MUT-1296): income from a statement with no invoice attached, newest first (at most 100, first page only; the real total is in `counts`). Null where invoicing is on (its To issue lists them) and on later pages.',
    }),
    nextCursor: z.string().nullable(),
    counts: z
      .object({
        receipts: z.number().int().openapi({ description: 'Every paid expense still needing a receipt, all pages.' }),
        invoices: z.number().int().openapi({ description: 'Every statement income with no invoice, all pages; 0 where invoicing is on.' }),
        byCurrency: z.array(z.object({ currency: z.enum(SUPPORTED_CURRENCIES), count: z.number().int() })).openapi({ description: 'Receipts and invoices together, per currency, the most first. Identical on every page.' }),
      })
      .openapi({ description: 'The real totals (MUT-1402), not the size of this page. Read the first page for the count. Since 1.342.0-mut1402.' }),
  })
  .openapi('NeedsReceiptPage');

const WaiveRequestSchema = z.object({ waived: z.boolean() }).strict().openapi('ReceiptWaivedRequest');
const WaiveResponseSchema = z.object({ id: z.string().uuid(), receiptWaived: z.boolean(), version: z.number().int() }).openapi('ReceiptWaivedResponse');

function encodeCursor(cursor: NeedsReceiptCursor): string {
  return Buffer.from(JSON.stringify([cursor.statementMonth, cursor.occurredOn, cursor.id])).toString('base64url');
}

function decodeCursor(raw: string): NeedsReceiptCursor {
  try {
    const [statementMonth, occurredOn, id] = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown[];
    if (typeof statementMonth === 'string' && /^\d{4}-\d{2}$/.test(statementMonth) && typeof occurredOn === 'string' && isIsoDate(occurredOn) && typeof id === 'string') {
      return { statementMonth, occurredOn: occurredOn as IsoDate, id };
    }
  } catch {
    // Falls through to the refusal.
  }
  throw new ApiError('VALIDATION_FAILED', 'Not a cursor this list gave', { field: 'cursor', reason: 'CURSOR_INVALID' });
}

/** Consecutive items of one month become one group (the list is ordered by month). */
function grouped(items: readonly NeedsReceiptItem[], serialize: (item: NeedsReceiptItem) => z.infer<typeof ExpenseRowSchema>) {
  const groups: Array<{ statementMonth: string; items: Array<z.infer<typeof ExpenseRowSchema>> }> = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.statementMonth === item.statementMonth) last.items.push(serialize(item));
    else groups.push({ statementMonth: item.statementMonth, items: [serialize(item)] });
  }
  return groups;
}

const sum = (counts: ReadonlyArray<{ count: number }>) => counts.reduce((n, x) => n + x.count, 0);

/** Merges per-currency counts: the most first, ties by code. */
function tallyCounts(counts: ReadonlyArray<{ currency: string; count: number }>): Array<{ currency: string; count: number }> {
  const merged = new Map<string, number>();
  for (const { currency, count } of counts) merged.set(currency, (merged.get(currency) ?? 0) + count);
  return [...merged].map(([currency, count]) => ({ currency, count })).sort((x, y) => y.count - x.count || (x.currency < y.currency ? -1 : 1));
}

/** MUT-1651 (D6): the waive and its undo are one call; the undo is capped like the other batch writes. */
const MAX_UNWAIVE = 500;

const WaiveMonthRequestSchema = z
  .object({
    profileId: z.string().uuid().optional().openapi({ description: 'The profile the request is on; 422 PROFILE_MISMATCH when it names another.' }),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).openapi({ description: 'YYYY-MM, the month group as Needs receipt lists it: a statement\u2019s month, else the month of the expense\u2019s date.' }),
  })
  .strict()
  .openapi('WaiveNeedsReceiptMonthRequest');
const WaiveMonthResponseSchema = z.object({ ids: z.array(z.string().uuid()).openapi({ description: 'The expenses it marked, for the undo.' }) }).openapi('WaiveNeedsReceiptMonthResponse');
const WaiveChosenRequestSchema = z
  .object({ ids: z.array(z.string().uuid()).min(1).max(MAX_UNWAIVE) })
  .strict()
  .openapi('WaiveReceiptsRequest');
const WaiveChosenResponseSchema = z.object({ ids: z.array(z.string().uuid()).openapi({ description: 'The expenses it marked, for the undo; one already marked is left out.' }) }).openapi('WaiveReceiptsResponse');
const UnwaiveRequestSchema = z
  .object({ ids: z.array(z.string().uuid()).min(1).max(MAX_UNWAIVE) })
  .strict()
  .openapi('UnwaiveReceiptsRequest');
const UnwaiveResponseSchema = z.object({ ids: z.array(z.string().uuid()).openapi({ description: 'The expenses that carried the mark and no longer do.' }) }).openapi('UnwaiveReceiptsResponse');

const WithoutReceiptQuerySchema = z.object({
  profileId: z.string().uuid().optional().openapi({ description: 'The profile the request is on; 422 PROFILE_MISMATCH when it names another.' }),
  from: z.string().optional().openapi({ description: 'Only expenses dated on or after this day (YYYY-MM-DD, inclusive).' }),
  to: z.string().optional().openapi({ description: 'Only expenses dated on or before this day (YYYY-MM-DD, inclusive).' }),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  cursor: z.string().max(512).optional(),
});
const WithoutReceiptResponseSchema = z
  .object({
    currencies: z.array(WithoutBucketCurrencySchema).openapi({ description: 'Per currency, most rows first; never summed across currencies. Empty when nothing is marked. Identical on every page.' }),
    items: z.array(ExpenseSchema).openapi({ description: 'The marked expenses, newest date first, then id. A page of them.' }),
    nextCursor: z.string().nullable(),
  })
  .openapi('WithoutReceiptBucket');

/** MUT-1795 (VAT_AT_RISK_ENABLED): the VAT at risk; null = off (the route answers 404 FEATURE_OFF). */
export interface NeedsReceiptVatAtRisk {
  rates: VatAtRiskRates;
}

export function needsReceiptRoutes(store: LedgerStore, vatAtRisk: NeedsReceiptVatAtRisk | null = null): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function assertRole(c: Context<AppEnv>): void {
    const { firmRole } = sessionAuth(c);
    if (firmRole === 'SUBMITTER') throw roleNotPermitted(firmRole, { action: 'bank-statements' });
  }

  /**
   * MUT-1656 (ADR-258): an accountant who only reads sees how many paid expenses miss a receipt, never which. One who
   * writes for the client sees the rows (ADR-512, Basel 2026-12-11 and 2026-12-15).
   */
  const seesRows = (c: Context<AppEnv>): boolean => {
    const { access, writingFor } = sessionAuth(c);
    return access !== 'accountant' || writingFor !== undefined;
  };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/needs-receipt',
      tags: ['Expenses'],
      summary: 'Paid expenses that still need a receipt (MUT-1135, MUT-1448)',
      description:
        'Paid expenses with no receipt attached and not marked No receipt, grouped by month (newest first): those a statement’s Confirm made, those a bill payment posted (the bill’s own document never counts), and direct expenses (since 1.330.0-mut1448 those entered since a switch date; since 1.361.0-mut1651 every one, whenever it was entered). Business profiles only: a personal profile lists nothing. Rejected expenses never list. Attaching a receipt (MUT-436 `target {kind:\'expense\'}`) or a receipt matched later takes a row off. ' +
        'Where invoicing is off, or the profile issues its invoices in another system (MUT-1296), `needsInvoice` lists the statement’s income with no invoice attached. 403 ROLE_NOT_PERMITTED for a firm’s submitter. An accountant who only reads the profile gets `counts` with no rows (`groups` empty, `needsInvoice` null).',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: NeedsReceiptQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: NeedsReceiptResponseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertRole(c);
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      const cursor = q.cursor ? decodeCursor(q.cursor) : null;
      for (const key of ['from', 'to'] as const) if (q[key] !== undefined && !isIsoDate(q[key]!)) throw new ApiError('VALIDATION_FAILED', `${key} is not a date (YYYY-MM-DD)`, { field: key });
      if (q.from && q.to && q.from > q.to) throw new ApiError('VALIDATION_FAILED', 'The range ends before it starts', { reason: 'END_BEFORE_START', field: 'to' });
      const rows = seesRows(c);
      const page = !rows ? { items: [], nextCursor: null } : await store.expenses.needsReceipt(
        organization.id,
        { limit: q.limit ?? 50, cursor },
        { ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.from ? { from: q.from as IsoDate } : {}), ...(q.to ? { to: q.to as IsoDate } : {}) },
      );
      const context = expenseContextOf(organization, await rulesOf(store, organization.id));
      const firstPage = cursor === null;
      // MUT-1296 (Q9): also while the profile issues its invoices in another system: that money needs one from there.
      const listsInvoices = organization.issuesInvoicesElsewhere === true || !(await invoicingOn(store, organization, c.get('invoicingForAll') ?? false, c.get('malafatFirmIssuing') ?? false));
      const income = rows && firstPage && listsInvoices ? await store.payments.statementIncomeWithoutInvoice(organization.id, MAX_PAGE) : null;
      const receiptCounts = await store.expenses.needsReceiptCounts(organization.id);
      const incomeCounts = listsInvoices ? await store.payments.statementIncomeWithoutInvoiceCounts(organization.id) : [];
      const byCurrency = tallyCounts([...receiptCounts, ...incomeCounts]);
      // MUT-1664: the receipt each row shows (a bill-only expense shows its bill), one query for the page.
      const firstReceipts = await store.expenseReceipts.firstReadyByExpenseIds(organization.id, page.items.map((i) => i.expense.id));
      // MUT-2029: each row's supplier documents and deductible VAT (a bill-only row shows its bill, not proof).
      const backing = await expenseBackingFor(store, organization, { expenses: page.items.map((i) => i.expense) });
      return c.json(
        {
          counts: { receipts: sum(receiptCounts), invoices: sum(incomeCounts), byCurrency: byCurrency.map((x) => ({ currency: x.currency as Currency, count: x.count })) },
          groups: grouped(page.items, (item) => ({ ...serializeExpense(item.expense, context), ...backing.expense(item.expense), firstReceipt: firstReceipts.get(item.expense.id) ?? null })),
          needsInvoice: income
            ? income.map(({ payment: p, statementMonth }) => ({
                id: p.id,
                amount: formatMoney({ minor: p.amountMinor, currency: p.currency as Currency }),
                currency: p.currency as Currency,
                occurredOn: p.receivedOn,
                customerId: p.customerId,
                notes: p.notes,
                version: p.version,
                statementMonth,
              }))
            : null,
          nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/needs-receipt/waive-month',
      tags: ['Expenses'],
      summary: 'Mark every Needs receipt row of one month No receipt (MUT-1651)',
      description:
        'Marks every row Needs receipt lists under `month` `receiptWaived`, in one transaction, and answers their ids so the caller can undo it with POST /v1/expenses/needs-receipt/unwaive. One audit entry for the call, not one per row. The same guard as the single mark: it changes no money, so a closed month does not refuse it. Business profiles only: a personal profile answers no ids. 403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant. Since 1.361.0-mut1651.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: WaiveMonthRequestSchema } } } },
      responses: { 200: { description: 'The ids it marked', content: { 'application/json': { schema: WaiveMonthResponseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertRole(c);
      const { organization, user } = sessionAuth(c);
      const { month, profileId } = c.req.valid('json');
      assertProfileMatches(profileId, organization.id);
      const ids = await store.expenses.waiveNeedsReceiptMonth(organization.id, month, c.get('now')());
      if (ids.length > 0) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.receipt_waived_month', entityType: 'expense', entityId: null, metadata: { month, count: ids.length }, requestId: c.get('requestId') });
      }
      return c.json({ ids }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/needs-receipt/waive',
      tags: ['Expenses'],
      summary: 'Mark chosen Needs receipt rows No receipt (MUT-2767)',
      description:
        'Marks the expenses of `ids` (1 to 500) `receiptWaived`, all or nothing in one transaction, and answers the ones it marked so the caller can undo it with POST /v1/expenses/needs-receipt/unwaive. One already marked is left alone, so a repeat changes nothing. 404 with `id` when one is not a live expense of this profile; 409 NOT_IN_NEEDS_RECEIPT with `id` when one no longer needs a receipt (a receipt was attached since); nothing is marked in either case. It changes no money, so a closed month does not refuse it. One audit entry for the call. 403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant. Since 1.665.0-mut2767.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: WaiveChosenRequestSchema } } } },
      responses: { 200: { description: 'The ids it marked', content: { 'application/json': { schema: WaiveChosenResponseSchema } } }, ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertRole(c);
      const { organization, user } = sessionAuth(c);
      const result = await store.expenses.waiveReceipts(organization.id, c.req.valid('json').ids, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such expense', { id: result.id });
      if (result.kind === 'not_listed') throw new ApiError('CONFLICT', 'This expense no longer needs a receipt', { reason: 'NOT_IN_NEEDS_RECEIPT', id: result.id });
      if (result.ids.length > 0) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.receipts_waived', entityType: 'expense', entityId: null, metadata: { count: result.ids.length }, requestId: c.get('requestId') });
      }
      return c.json({ ids: result.ids }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/needs-receipt/unwaive',
      tags: ['Expenses'],
      summary: 'Clear No receipt on several expenses at once (MUT-1651)',
      description:
        'Clears `receiptWaived` on the live expenses of `ids` (1 to 500) that carry it: the undo of the month mark, and a single row’s Needs a receipt. An id that is not marked, not live or not this profile’s is left out of the answer. One audit entry for the call. 403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant. Since 1.361.0-mut1651.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: UnwaiveRequestSchema } } } },
      responses: { 200: { description: 'The ids it cleared', content: { 'application/json': { schema: UnwaiveResponseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertRole(c);
      const { organization, user } = sessionAuth(c);
      const { ids } = c.req.valid('json');
      const changed = await store.expenses.unwaiveReceipts(organization.id, ids, c.get('now')());
      if (changed.length > 0) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.receipt_unwaived', entityType: 'expense', entityId: null, metadata: { count: changed.length }, requestId: c.get('requestId') });
      }
      return c.json({ ids: changed }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/without-receipt',
      tags: ['Expenses'],
      summary: 'The Without receipt bucket: marked No receipt, by currency and category (MUT-1651)',
      description:
        'Business expenses marked No receipt that still have no proof-of-payment receipt (rejected ones never count): per currency the total, the count and the category shares (largest first, uncategorised last), never summed across currencies (ADR-004), plus a page of the rows, newest date first. `from` and `to` bound the expense’s own date. A personal profile answers empty. Not offered to an accountant (ADR-258): the desk’s client row carries the totals. 403 ROLE_NOT_PERMITTED for a firm’s submitter. Since 1.361.0-mut1651.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: WithoutReceiptQuerySchema },
      responses: { 200: { description: 'The bucket', content: { 'application/json': { schema: WithoutReceiptResponseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertRole(c);
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      assertProfileMatches(q.profileId, organization.id);
      const range = assertRange(q);
      const cursor = q.cursor ? decodeDateCursor(q.cursor) : null;
      const [summaries, page] = await Promise.all([
        store.expenses.withoutReceiptSummaries([organization.id], range),
        store.expenses.withoutReceiptItems(organization.id, { limit: q.limit ?? 50, cursor }, range),
      ]);
      const context = expenseContextOf(organization, await rulesOf(store, organization.id));
      return c.json(
        {
          currencies: serializeWithoutCurrencies(summaries.get(organization.id) ?? []),
          items: page.items.map((e) => serializeExpense(e, context)),
          nextCursor: page.nextCursor ? encodeDateCursor(page.nextCursor) : null,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/vat-period',
      tags: ['Expenses'],
      summary: 'The VAT period the profile files for now, for the Date filter\'s VAT period preset (MUT-1486)',
      description:
        'The period that holds today, by the profile\'s own rhythm: what its accountant or owner chose, else its business type\'s default (Israel: monthly, 2-monthly or yearly). `period` is null while the profile files no VAT (no rhythm, or none). Before the expenses routes, so `vat-period` is never read as an expense id. 403 ROLE_NOT_PERMITTED for a firm\'s submitter.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The period', content: { 'application/json': { schema: VatPeriodNowSchema } } }, ...errorResponses },
    }),
    async (c) => {
      assertRole(c);
      const { organization } = sessionAuth(c);
      const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
      const pack = vatPackFor(view?.country ?? null);
      const kind = view ? effectiveKind(view) : 'NONE';
      const period = kind === 'NONE' ? null : currentPeriod(kind, todayFor(organization, c.get('now')()), pack.vat.periods.latestEnded);
      return c.json({ period: period ? { periodKey: period.key, kind: period.kind, startDate: period.startDate, endDate: period.endDate } : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/vat-at-risk',
      tags: ['Expenses'],
      summary: 'The VAT that might be lost on expenses still needing a receipt, for the VAT period (MUT-1795)',
      description:
        'Counts the expenses on Needs receipt dated in the VAT period whose return is next due, and the VAT on them: recorded VAT (a foreign currency converted at the official rate of its day) and, apart, an estimate for shekel expenses with no VAT recorded. Amounts are in minor units of the base currency, as strings. The accountant reads it; 403 ROLE_NOT_PERMITTED for a firm\u2019s submitter. 404 NOT_FOUND (reason FEATURE_OFF) while VAT_AT_RISK_ENABLED is off. Before the expenses routes, so `vat-at-risk` is never read as an expense id.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The VAT at risk', content: { 'application/json': { schema: VatAtRiskSchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      if (!vatAtRisk) throw new ApiError('NOT_FOUND', 'Not found', { reason: 'FEATURE_OFF' });
      assertRole(c);
      const { organization } = sessionAuth(c);
      const risk = await loadVatAtRisk(store, vatAtRisk.rates, organization, c.get('now')());
      const later = risk.period ? (await store.booksCheck.dismissals(organization.id)).some((d) => d.subjectKey === vatLineLaterKey(risk.period!.key) && d.dataFingerprint === vatLineLaterFingerprint(risk.period!.key)) : false;
      const str = (v: bigint | null) => (v === null ? null : v.toString());
      return c.json(
        {
          state: risk.state,
          period: risk.period,
          count: risk.count,
          vatMinor: str(risk.vatMinor),
          recordedMinor: str(risk.recordedMinor),
          estimatedMinor: str(risk.estimatedMinor),
          unknownCount: risk.unknownCount,
          fx: risk.fx.map((f) => ({ ...f, currency: f.currency as Exclude<Currency, 'ILS'> })),
          later,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/vat-at-risk/later',
      tags: ['Expenses'],
      summary: 'Set Later on the VAT line for one VAT period (MUT-1795)',
      description:
        'Hides the VAT-at-risk line for `periodKey` on every device of the profile. Idempotent. A preference only: Books check R17 is not affected. 422 VALIDATION_FAILED for a key that names no period. 403 ROLE_NOT_PERMITTED for a firm\u2019s submitter; an accountant reads only (403). 404 NOT_FOUND (reason FEATURE_OFF) while VAT_AT_RISK_ENABLED is off.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: VatAtRiskLaterSchema } } } },
      responses: { 200: { description: 'Set', content: { 'application/json': { schema: VatAtRiskLaterResponseSchema } } }, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      if (!vatAtRisk) throw new ApiError('NOT_FOUND', 'Not found', { reason: 'FEATURE_OFF' });
      assertRole(c);
      const { organization, user } = sessionAuth(c);
      const { periodKey } = c.req.valid('json');
      const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
      if (!vatPackFor(view?.country ?? null).vat.periods.fromKey(periodKey)) throw new ApiError('VALIDATION_FAILED', 'Not a VAT period', { field: 'periodKey', reason: 'PERIOD_KEY_INVALID' });
      await store.booksCheck.dismiss(organization.id, vatLineLaterKey(periodKey), vatLineLaterFingerprint(periodKey), user.id, c.get('now')());
      return c.json({ periodKey, later: true }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/expenses/vat-at-risk/later',
      tags: ['Expenses'],
      summary: 'Clear Later on the VAT line for one VAT period (MUT-1795)',
      description:
        'Shows again the VAT-at-risk line for `periodKey` on every device of the profile (the Undo of Later). Idempotent. A preference only: Books check R17 is not affected. 422 VALIDATION_FAILED for a key that names no period. 403 ROLE_NOT_PERMITTED for a firm\u2019s submitter; an accountant reads only (403). 404 NOT_FOUND (reason FEATURE_OFF) while VAT_AT_RISK_ENABLED is off.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: VatAtRiskLaterSchema } } } },
      responses: { 200: { description: 'Clear', content: { 'application/json': { schema: VatAtRiskLaterResponseSchema } } }, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      if (!vatAtRisk) throw new ApiError('NOT_FOUND', 'Not found', { reason: 'FEATURE_OFF' });
      assertRole(c);
      const { organization } = sessionAuth(c);
      const { periodKey } = c.req.valid('json');
      const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
      if (!vatPackFor(view?.country ?? null).vat.periods.fromKey(periodKey)) throw new ApiError('VALIDATION_FAILED', 'Not a VAT period', { field: 'periodKey', reason: 'PERIOD_KEY_INVALID' });
      await store.booksCheck.undismiss(organization.id, vatLineLaterKey(periodKey));
      return c.json({ periodKey, later: false }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/{expenseId}/receipt-waived',
      tags: ['Expenses'],
      summary: 'Mark an expense No receipt, or clear the mark (MUT-1135)',
      description:
        '`{waived: true}` takes the expense off Needs receipt; `false` puts it back. The same value again changes nothing (the version stays). An expense marked No receipt can no longer be undone with its statement’s Confirm. ' +
        'A bill payment’s expense may be marked too (since 1.330.0-mut1448: the mark is not money, so ADR-360 d3 still holds). 403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: z.object({ expenseId: z.string().uuid() }), body: { required: true, content: { 'application/json': { schema: WaiveRequestSchema } } } },
      responses: { 200: { description: 'Marked', content: { 'application/json': { schema: WaiveResponseSchema } } }, ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      assertRole(c);
      const { organization, user } = sessionAuth(c);
      const { expenseId } = c.req.valid('param');
      const { waived } = c.req.valid('json');
      const expense = await store.expenses.getById(organization.id, expenseId);
      if (!expense) throw new ApiError('NOT_FOUND', 'No such expense');
      // MUT-1448 (ADR-480): a bill payment's expense is read-only in money (MUT-308), but "No receipt" is not money, so
      // it may be marked like any other paid expense on Needs receipt.
      const result = await store.expenses.setReceiptWaived(organization.id, expenseId, waived, c.get('now')());
      if (!result) throw new ApiError('NOT_FOUND', 'No such expense');
      if (result.changed) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.receipt_waived', entityType: 'expense', entityId: expenseId, metadata: { waived }, requestId: c.get('requestId') });
      }
      return c.json({ id: result.record.id, receiptWaived: result.record.receiptWaived ?? false, version: result.record.version }, 200);
    },
  );

  return app;
}
