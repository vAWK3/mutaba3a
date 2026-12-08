import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { assertNotPostedByBill } from '../bills/posted.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { isIsoDate, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { formatMoney, type Currency } from '../money.js';
import type { LedgerStore, NeedsReceiptCursor, NeedsReceiptItem } from '../repositories/ports.js';
import { ExpenseSchema } from '../schemas.js';
import { expenseContextOf, serializeExpense } from '../serializers.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-1135 (epic MUT-790): what a statement's Confirm left to finish.
 *
 *   GET  /v1/expenses/needs-receipt             expenses made from a statement with no receipt and not marked "No receipt",
 *                                               by statement month; where invoicing is off, also its income with no invoice
 *   POST /v1/expenses/{expenseId}/receipt-waived  sets or clears "No receipt"
 *
 * A receipt attached through the receipts path (MUT-436, `target {kind:'expense'}`) or matched later takes the row off
 * by the query itself. Mounted only with BANK_STATEMENTS, and before the expenses routes so `needs-receipt` is never
 * read as an expense id. Signed in only. A firm's submitter has neither; an accountant reads, never marks.
 */

const MAX_PAGE = 100;

const NeedsReceiptQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  cursor: z.string().max(512).optional(),
});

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
    groups: z.array(z.object({ statementMonth: z.string().openapi({ description: 'YYYY-MM of the statement.' }), items: z.array(ExpenseSchema) })).openapi({
      description: 'Newest statement month first; within one, newest date first. A month may continue on the next page.',
    }),
    needsInvoice: z.array(NeedsInvoiceItemSchema).nullable().openapi({
      description: 'Where invoicing is off for the profile, or it issues its invoices in another system (MUT-1296): income from a statement with no invoice attached, newest first (at most 100, first page only). Null where invoicing is on (its To issue lists them) and on later pages.',
    }),
    nextCursor: z.string().nullable(),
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

export function needsReceiptRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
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
      summary: 'Expenses from a statement that still need a receipt (MUT-1135)',
      description:
        'Expenses a statement’s Confirm made, with no receipt and not marked No receipt, grouped by statement month (newest first). Attaching a receipt (MUT-436 `target {kind:\'expense\'}`) or a receipt matched later takes a row off. ' +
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
      const page = await store.expenses.needsReceipt(organization.id, { limit: q.limit ?? 50, cursor });
      const context = expenseContextOf(organization);
      const firstPage = cursor === null;
      // MUT-1296 (Q9): also while the profile issues its invoices in another system: that money needs one from there.
      const listsInvoices = organization.issuesInvoicesElsewhere === true || !(await invoicingOn(store, organization, c.get('invoicingForAll') ?? false));
      const income = firstPage && listsInvoices ? await store.payments.statementIncomeWithoutInvoice(organization.id, MAX_PAGE) : null;
      return c.json(
        {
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
      method: 'post',
      path: '/v1/expenses/{expenseId}/receipt-waived',
      tags: ['Expenses'],
      summary: 'Mark an expense No receipt, or clear the mark (MUT-1135)',
      description:
        '`{waived: true}` takes the expense off Needs receipt; `false` puts it back. The same value again changes nothing (the version stays). An expense marked No receipt can no longer be undone with its statement’s Confirm. ' +
        '409 POSTED_BY_BILL for an expense a bill payment posted. 403 ROLE_NOT_PERMITTED for a firm’s submitter; 403 READ_ONLY_PROFILE for an accountant.',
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
      // A bill payment's expense is read-only (MUT-308): it changes only through its payment.
      assertNotPostedByBill(expense);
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
