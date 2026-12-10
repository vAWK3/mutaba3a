import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { isIsoDate, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { formatMoney, type Currency } from '../money.js';
import type { LedgerStore, NeedsReceiptCursor, NeedsReceiptItem } from '../repositories/ports.js';
import { ExpenseSchema } from '../schemas.js';
import { expenseContextOf, serializeExpense } from '../serializers.js';
import { todayFor } from '../agreements/compose.js';
import { currentPeriod } from '../reminders/periods.js';
import { vatPackFor } from '../vat-periods/pack.js';
import { effectiveKind } from './vat-periods.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-1135 (epic MUT-790): what a statement's Confirm left to finish; MUT-1448 (ADR-480): every paid expense still
 * missing its proof of payment.
 *
 *   GET  /v1/expenses/needs-receipt             paid expenses with no receipt and not marked "No receipt" (a statement's,
 *                                               a bill payment's, a direct one entered since NEEDS_RECEIPT_SINCE), by
 *                                               month; where invoicing is off, also a statement's income with no invoice
 *   POST /v1/expenses/{expenseId}/receipt-waived  sets or clears "No receipt"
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

const NeedsInvoiceItemSchema = z
  .object({
    id: z.string().uuid(),
    amount: z.string(),
    currency: z.enum(['ILS', 'USD', 'EUR', 'JOD']),
    occurredOn: z.string().openapi({ format: 'date' }),
    customerId: z.string().uuid().nullable(),
    notes: z.string().nullable(),
    version: z.number().int(),
    statementMonth: z.string(),
  })
  .openapi('NeedsInvoiceItem');

const NeedsReceiptResponseSchema = z
  .object({
    groups: z.array(z.object({ statementMonth: z.string().openapi({ description: 'YYYY-MM: the statement\'s month for a statement\'s expense, else (since 1.330.0-mut1448) the month of the expense\'s date.' }), items: z.array(ExpenseSchema) })).openapi({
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
        byCurrency: z.array(z.object({ currency: z.enum(['ILS', 'USD', 'EUR', 'JOD']), count: z.number().int() })).openapi({ description: 'Receipts and invoices together, per currency, the most first. Identical on every page.' }),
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
function grouped(items: readonly NeedsReceiptItem[], serialize: (item: NeedsReceiptItem) => z.infer<typeof ExpenseSchema>) {
  const groups: Array<{ statementMonth: string; items: Array<z.infer<typeof ExpenseSchema>> }> = [];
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

export interface NeedsReceiptOptions {
  /** MUT-1448 (NEEDS_RECEIPT_SINCE): direct expenses entered from this instant are listed; null = none are. */
  directSince: Date | null;
}

export function needsReceiptRoutes(store: LedgerStore, options: NeedsReceiptOptions = { directSince: null }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function assertRole(c: Context<AppEnv>): void {
    const { firmRole } = sessionAuth(c);
    if (firmRole === 'SUBMITTER') throw roleNotPermitted(firmRole, { action: 'bank-statements' });
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/needs-receipt',
      tags: ['Expenses'],
      summary: 'Paid expenses that still need a receipt (MUT-1135, MUT-1448)',
      description:
        'Paid expenses with no receipt attached and not marked No receipt, grouped by month (newest first): those a statement’s Confirm made, those a bill payment posted (the bill’s own document never counts), and (since 1.330.0-mut1448) direct expenses entered since the switch date. Rejected expenses never list. Attaching a receipt (MUT-436 `target {kind:\'expense\'}`) or a receipt matched later takes a row off. ' +
        'Where invoicing is off, or the profile issues its invoices in another system (MUT-1296), `needsInvoice` lists the statement’s income with no invoice attached. 403 ROLE_NOT_PERMITTED for a firm’s submitter.',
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
      const page = await store.expenses.needsReceipt(
        organization.id,
        { limit: q.limit ?? 50, cursor },
        { directSince: options.directSince },
        { ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.from ? { from: q.from as IsoDate } : {}), ...(q.to ? { to: q.to as IsoDate } : {}) },
      );
      const context = expenseContextOf(organization);
      const firstPage = cursor === null;
      // MUT-1296 (Q9): also while the profile issues its invoices in another system: that money needs one from there.
      const listsInvoices = organization.issuesInvoicesElsewhere === true || !(await invoicingOn(store, organization, c.get('invoicingForAll') ?? false));
      const income = firstPage && listsInvoices ? await store.payments.statementIncomeWithoutInvoice(organization.id, MAX_PAGE) : null;
      const receiptCounts = await store.expenses.needsReceiptCounts(organization.id, { directSince: options.directSince });
      const incomeCounts = listsInvoices ? await store.payments.statementIncomeWithoutInvoiceCounts(organization.id) : [];
      const byCurrency = tallyCounts([...receiptCounts, ...incomeCounts]);
      return c.json(
        {
          counts: { receipts: sum(receiptCounts), invoices: sum(incomeCounts), byCurrency: byCurrency.map((x) => ({ currency: x.currency as Currency, count: x.count })) },
          groups: grouped(page.items, (item) => serializeExpense(item.expense, context)),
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
