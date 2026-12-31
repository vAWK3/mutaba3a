import { randomUUID } from 'node:crypto';
import { expenseBackingFor } from '../expenses/backing-load.js';
import { chequeFromBody, chequeOf, type ChequeBody } from '../cheques/service.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { assertIsoDate, assertNotAbsurdDate, assertNotTooOld, parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { payablesSummary } from '../bills/aging.js';
import { allocationRefusal, assertBusinessProfile, prepareBillCreate, prepareBillPatch } from '../bills/compose.js';
import { makeBillRefusal, makeBillRefused, prepareBillFromExpense } from '../bills/from-expense.js';
import { decodeBillCursor, decodeBillPaymentCursor, encodeBillCursor, encodeBillPaymentCursor } from '../bills/cursor.js';
import { compareIsoDates, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { accountSummaries, resolvePaymentAccount } from '../payment-accounts/compose.js';
import { assertSameRequest, idempotent, paymentRequestKey } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { formatMoney, type Currency } from '../money.js';
import type { AuditEventInput, BillFilter, BillPaymentView, BillRecord, JsonObject, LedgerStore, NewCheque, Organization, PaymentMethod } from '../repositories/ports.js';
import {
  BillDetailSchema,
  BillIdParamSchema,
  BillPageSchema,
  BillPaymentIdParamSchema,
  BillPaymentPageSchema,
  BillPaymentSchema,
  RecordedBillPaymentSchema,
  BillSchema,
  BILLS_DESCRIPTION,
  CreateBillPaymentRequestSchema,
  CreateBillRequestSchema,
  ExpenseIdParamSchema,
  MakeBillFromExpenseRequestSchema,
  IfMatchHeaderSchema,
  LinkMatchesSchema,
  LinkPaperRequestSchema,
  ListBillPaymentsQuerySchema,
  PaperLinkedSchema,
  ReceiptIdParamSchema,
  ListBillsQuerySchema,
  PayablesQuerySchema,
  PayablesSummarySchema,
  ReverseBillPaymentRequestSchema,
  UpdateBillRequestSchema,
} from '../schemas.js';

import { billSide, linkedOfBillLoad, matchesFor } from '../linked/linked-load.js';
import { MAX_RECEIPTS_PER_EXPENSE, tooManyReceipts } from '../expenses/compose.js';
import { serializeSupplierCreditLine, serializeBill, serializeBillPayment, serializeBillPaymentOnBill, serializeExpenseReceipt, serializePayables } from '../serializers.js';
import { PERSON } from './security.js';
import { amountRangeOf, COUNT_ONLY_CAP, listSearchOf } from '../search/list-search.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const ok = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

/**
 * /v1/bills, /v1/bill-payments and /v1/summaries/payables — what a business owes its vendors and what it paid on it (MUT-308,
 * ADR-360, firm-books §8). Session only (PERSON: no Malafat key, no delegated token), business profiles only (MUT-1448, ADR-480; firm-only before). A bill is a
 * liability, never spend; each payment on it posts the spend as read-only expenses in the same transaction (B5, D7).
 */
export function billRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /** The signed-in person on a business profile (MUT-1448), and the profile's today. */
  function businessAuth(c: Context<AppEnv>) {
    const { organization, user } = sessionAuth(c);
    assertBusinessProfile(organization);
    const now = c.get('now')();
    return { organization, user, now, today: todayFor(organization, now), requestId: c.get('requestId') as string | null };
  }

  function auditRow(organization: Organization, userId: string, requestId: string | null, action: string, entityType: 'bill' | 'bill_payment', entityId: string, metadata?: JsonObject): AuditEventInput {
    return { organizationId: organization.id, actorType: 'USER', actorId: userId, action, entityType, entityId, ...(metadata ? { metadata } : {}), requestId };
  }

  async function mustGetBill(organizationId: string, id: string): Promise<BillRecord> {
    const bill = await store.bills.getById(organizationId, id);
    if (!bill) throw new ApiError('NOT_FOUND', 'No such bill');
    return bill;
  }

  /**
   * MUT-1448 (ADR-480): a recorded payment with its receipt ask: the expenses it posted that still have no receipt and
   * are not marked No receipt (a replay answers what is still missing). The bill's own document never counts.
   */
  async function recorded(organizationId: string, view: BillPaymentView) {
    const posted = view.payment.status === 'POSTED' ? view.allocations.flatMap((a) => (a.expenseId ? [a.expenseId] : [])) : [];
    const missing = await Promise.all(
      posted.map(async (id) => {
        const [expense, proven] = await Promise.all([store.expenses.getById(organizationId, id), store.expenses.getById(organizationId, id, { withReceipt: true })]);
        return expense && !proven && !expense.receiptWaived ? id : null;
      }),
    );
    return { ...serializeBillPayment(view, await accountSummaries(store, organizationId)), cheque: await chequeOfBillPayment(organizationId, view), receiptAsk: { expenseIds: missing.filter((id): id is string => id !== null) } };
  }

  /**
   * MUT-1623 G2: the payments one request wrote with `cheques`, as one answer: the first at the top level, every one in
   * `payments` (each with its cheque), one receipt ask across them. A replay finds the others through the cheques' bundle.
   */
  async function recordedAll(organizationId: string, views: BillPaymentView[]) {
    const each = await Promise.all(views.map((v) => recorded(organizationId, v)));
    const first = each[0]!;
    return { ...first, receiptAsk: { expenseIds: each.flatMap((r) => r.receiptAsk.expenseIds) }, payments: each.map((r) => { const { receiptAsk, ...payment } = r; void receiptAsk; return payment; }) };
  }

  /** The payments written with this one by the same `cheques` request (its cheque's bundle), in the order written; null when it was alone. */
  async function siblingsOf(organizationId: string, view: BillPaymentView): Promise<BillPaymentView[] | null> {
    if (view.payment.method !== 'CHEQUE') return null;
    const own = (await store.cheques.forBillPayments(organizationId, [view.payment.id])).get(view.payment.id);
    if (!own?.bundleId) return null;
    const bundle = (await store.cheques.list(organizationId, { bundleId: own.bundleId }, { limit: 200, cursor: null })).items;
    const views = await Promise.all(bundle.flatMap((ch) => (ch.billPaymentId ? [store.bills.getPayment(organizationId, ch.billPaymentId)] : [])));
    return views.filter((v): v is BillPaymentView => v !== null).sort((a, b) => a.payment.createdAt.getTime() - b.payment.createdAt.getTime() || (a.payment.number < b.payment.number ? -1 : 1));
  }

  /** MUT-1623 G2: each cheque of `cheques` checked, its errors naming it (cheques[i].…), all sharing one bundle. */
  async function chequeParts(c: Context<AppEnv>, organizationId: string, body: { method: PaymentMethod; amount: string; cheque?: unknown; cheques?: ReadonlyArray<ChequeBody & { amount: string }> | undefined }, currency: Currency, amountMinor: bigint, paidOn: IsoDate, today: IsoDate) {
    if (!body.cheques) return undefined;
    if (body.cheque !== undefined) throw validationError('CHEQUE_OR_CHEQUES', 'Send cheque or cheques, not both', { field: 'cheques' });
    const bundleId = randomUUID();
    const parts: Array<{ amountMinor: bigint; cheque: NewCheque }> = [];
    for (const [i, item] of body.cheques.entries()) {
      const { amount, ...fields } = item;
      const part = parseAmount(amount, currency, `cheques[${i}].amount`);
      if (part <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: `cheques[${i}].amount` });
      try {
        parts.push({ amountMinor: part, cheque: (await chequeFromBody(c, store, organizationId, body.method, fields, paidOn, today, bundleId))! });
      } catch (err) {
        const details = err instanceof ApiError ? (err.details as Record<string, unknown> | undefined) : undefined;
        if (err instanceof ApiError && typeof details?.field === 'string') throw new ApiError(err.code, err.message, { ...details, field: details.field.replace(/^cheque\b/, `cheques[${i}]`) });
        throw err;
      }
    }
    const sum = parts.reduce((total, p) => total + p.amountMinor, 0n);
    if (sum !== amountMinor) throw validationError('CHEQUES_SUM_MISMATCH', 'The cheques add up to another amount', { field: 'cheques', cheques: formatMoney({ minor: sum, currency }), amount: body.amount });
    return parts;
  }

  /** MUT-1443: the cheque a bill payment was paid with (read only for that method), or null. */
  async function chequeOfBillPayment(organizationId: string, view: BillPaymentView) {
    return view.payment.method === 'CHEQUE' ? chequeOf(await store.cheques.forBillPayments(organizationId, [view.payment.id]), view.payment.id) : null;
  }

  /** MUT-1800 (ADR-529): the live credits on a bill, and what is left on its vendor's open credits. */
  async function billCredits(organizationId: string, bill: BillRecord) {
    const [on, left] = await Promise.all([store.supplierCredits.ofBill(organizationId, bill.id), store.supplierCredits.leftForVendor(organizationId, bill.vendorId)]);
    return { credits: on.map(serializeSupplierCreditLine), creditLeft: left.map((l) => ({ currency: l.currency as Currency, amount: formatMoney({ minor: l.amountMinor, currency: l.currency as Currency }) })) };
  }

  async function billView(bill: BillRecord, today: string) {
    const ids = await store.bills.receiptIdsOf(bill.organizationId, [bill.id]);
    return serializeBill(bill, today, ids.get(bill.id) ?? []);
  }

  // ---- bills ----

  // MUT-1468 (epic MUT-1402): "Not paid yet" on an expense already logged. Hosted only, as every bills route.

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/{expenseId}/make-bill',
      tags: ['Expenses', 'Bills'],
      summary: 'Make an expense that was not paid yet a bill (MUT-1468)',
      description:
        "One transaction: a Bill with the expense's vendor, amount, currency, VAT split, allocation number, category, title and notes, dated the expense's date and due on `dueDate`; the expense's receipts move to it; the expense is deleted (soft) and audited expense.made_bill. A bill is not spend until paid (ADR-360), so the money leaves the spent totals and shows in payables. Business profiles only (409 CONFLICT, details.reason NOT_A_BUSINESS). 409 CONFLICT, details.reason POSTED_BY_BILL (a bill payment's expense), FROM_STATEMENT (a bank statement row made or matched it), LINKED_TO_CUSTOMER or LINKED_TO_PROJECT (a bill has neither: remove the link first), NOT_APPROVED (a firm's waiting or rejected expense), RECEIPT_NOT_READY (an upload on it is unfinished), VERSION_MISMATCH (If-Match is stale); 409 PERIOD_CLOSED in a closed month; 422 VENDOR_REQUIRED without a vendor; 422 DUE_BEFORE_ISSUE. 403 without bills write (a firm's submitter, an accountant). A retry with the same Idempotency-Key answers the same bill. Since 1.331.0-mut1468.",
      security: PERSON,
      middleware: [requireScope('bills:write'), ifMatch(), idempotent(store, 'expenses.make-bill')] as const,
      request: { params: ExpenseIdParamSchema, headers: IfMatchHeaderSchema.merge(IdempotencyHeaderSchema), body: jsonBody(MakeBillFromExpenseRequestSchema) },
      responses: { 201: ok('The bill', BillSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, today, requestId } = businessAuth(c);
      const expense = await store.expenses.getById(organization.id, c.req.valid('param').expenseId);
      if (!expense) throw new ApiError('NOT_FOUND', 'No such expense');
      if (expense.version !== c.get('expectedVersion')) throw versionMismatch(expense.version);
      const input = await prepareBillFromExpense(store, organization, user.id, today, expense, c.req.valid('json'), now);
      const result = await store.bills.createFromExpense(input, now, (e) => makeBillRefusal(e) === null, (bill) => [
        auditRow(organization, user.id, requestId, 'bill.created', 'bill', bill.id, { currency: bill.currency, dueDate: bill.dueDate, fromExpenseId: expense.id }),
        { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.made_bill', entityType: 'expense', entityId: expense.id, metadata: { billId: bill.id }, requestId },
      ]);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such expense');
      if (result.kind === 'stale') throw versionMismatch(result.currentVersion);
      if (result.kind === 'refused') throw makeBillRefused(makeBillRefusal(result.expense) ?? 'POSTED_BY_BILL');
      if (result.kind === 'receipt_not_ready') throw new ApiError('CONFLICT', 'A receipt on this expense is still uploading', { reason: 'RECEIPT_NOT_READY' });
      return c.json(serializeBill(result.bill, today, result.receiptIds), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bills',
      tags: ['Bills'],
      summary: 'A business’s bills, soonest due first',
      description: BILLS_DESCRIPTION,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { query: ListBillsQuerySchema },
      responses: { 200: ok('A page', BillPageSchema), ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, today } = businessAuth(c);
      const q = c.req.valid('query');
      if (q.dueOnOrBefore) assertIsoDate(q.dueOnOrBefore, 'dueOnOrBefore');
      if (q.from) assertIsoDate(q.from, 'from');
      if (q.to) assertIsoDate(q.to, 'to');
      if (q.from && q.to && q.from > q.to) throw validationError('END_BEFORE_START', 'The range ends before it starts', { field: 'to' });
      const dueTo = q.to ?? q.dueOnOrBefore;
      const filter: BillFilter = {
        ...(q.status ? { status: q.status } : {}),
        ...(q.vendorId ? { vendorId: q.vendorId } : {}),
        ...(q.currency ? { currency: q.currency } : {}),
        ...(q.from ? { dueFrom: q.from } : {}),
        ...(dueTo ? { dueOnOrBefore: dueTo } : {}),
        ...(q.overdue === 'true' ? { overdueAsOf: today } : {}),
        // MUT-2014: the phone's Expenses search finds open bills too.
        ...(listSearchOf(q.q) ? { search: listSearchOf(q.q)! } : {}),
        ...(q.categoryId ? { categoryId: q.categoryId } : {}),
        ...(q.amountMin !== undefined || q.amountMax !== undefined ? { amountRange: amountRangeOf(q) } : {}),
      };
      // MUT-2014: `count=only`: the same rows the pages add up to, capped.
      if (q.count === 'only') return c.json({ items: [], nextCursor: null, count: await store.bills.count(organization.id, filter, COUNT_ONLY_CAP) }, 200);
      const page = await store.bills.list(organization.id, filter, { limit: q.limit, cursor: q.cursor ? decodeBillCursor(q.cursor) : null });
      const [receiptIds, backing] = await Promise.all([store.bills.receiptIdsOf(organization.id, page.items.map((b) => b.id)), expenseBackingFor(store, organization, { bills: page.items })]);
      return c.json({ items: page.items.map((b) => ({ ...serializeBill(b, today, receiptIds.get(b.id) ?? []), ...backing.bill(b) })), nextCursor: page.nextCursor ? encodeBillCursor(page.nextCursor) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bills',
      tags: ['Bills'],
      summary: 'Record a bill the business owes a vendor',
      description: `In its own amount and currency, never converted (ADR-004); the VAT is split out of the amount as an expense's. The vendor is saved to the profile (MUT-254). Not spend: its payments post the spend. ${BILLS_DESCRIPTION}`,
      security: PERSON,
      middleware: [requireScope('bills:write'), idempotent(store, 'bills.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateBillRequestSchema) },
      responses: { 201: ok('Recorded', BillSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, today, requestId } = businessAuth(c);
      const body = c.req.valid('json');
      const input = await prepareBillCreate(store, organization, user.id, today, body, now);
      const result = await store.bills.create(input, now, (bill) => [auditRow(organization, user.id, requestId, 'bill.created', 'bill', bill.id, { currency: bill.currency, dueDate: bill.dueDate, ...(input.receiptId ? { receiptId: input.receiptId } : {}) })]);
      if (result.kind === 'receipt_not_found') throw new ApiError('NOT_FOUND', 'No such receipt', { field: 'receiptId' });
      if (result.kind === 'receipt_already_filed') throw new ApiError('CONFLICT', 'This receipt is already filed', { reason: 'RECEIPT_ALREADY_FILED', receiptId: input.receiptId });
      if (result.kind === 'receipt_not_ready') throw new ApiError('CONFLICT', 'This receipt is still uploading', { reason: 'RECEIPT_NOT_READY', receiptId: input.receiptId });
      // MUT-254 (A2): the vendor was just used, and the bill's category becomes its default. Best effort, as for an expense.
      try {
        await store.vendors.touch(organization.id, result.bill.vendorId, { categoryId: result.bill.categoryId }, now);
      } catch {
        // The bill is saved; a missed touch only leaves the vendor's last use as it was.
      }
      return c.json(serializeBill(result.bill, today, input.receiptId ? [input.receiptId] : []), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bills/{billId}',
      tags: ['Bills'],
      summary: 'A bill with its payments and receipts',
      description: BILLS_DESCRIPTION,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { params: BillIdParamSchema },
      responses: { 200: ok('The bill', BillDetailSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, today } = businessAuth(c);
      const bill = await mustGetBill(organization.id, c.req.valid('param').billId);
      const [receipts, allocations] = await Promise.all([store.bills.receipts(organization.id, bill.id), store.bills.allocationsOfBill(organization.id, bill.id)]);
      const backing = await expenseBackingFor(store, organization, { bills: [bill] });
      return c.json({ ...serializeBill(bill, today, receipts.map((r) => r.id)), ...backing.bill(bill), payments: allocations.map(serializeBillPaymentOnBill), receipts: receipts.map(serializeExpenseReceipt), ...(c.get('supplierCredits') ? await billCredits(organization.id, bill) : {}), ...(c.get('linkedPapers') ? { linked: await linkedOfBillLoad(store, organization.id, bill, receipts, c.get('supplierCredits')) } : {}) }, 200);
    },
  );

  // ---- MUT-2177 (epic MUT-2175, ADR-643): papers from outside MTB3A, linked to a bill ----

  /** The paper routes exist only while LINKED_PAPERS is on. */
  function papersOn(c: Context<AppEnv>): void {
    if (!c.get('linkedPapers')) throw new ApiError('NOT_FOUND', 'Not found');
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bills/{billId}/link-matches',
      tags: ['Bills'],
      summary: 'To-review files that probably belong to this bill (MUT-2177)',
      description: 'The "Matches" group of the link picker: READY To-review files of this profile (credit notes left out) whose supplier agrees and whose number, or amount, or date (within 14 days) agrees, best first, at most 20. It only orders the choices; nothing links without a person\'s tap. 404 while LINKED_PAPERS is off. Since 1.467.0-mut2177.',
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { params: BillIdParamSchema },
      responses: { 200: ok('Ranked files', LinkMatchesSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const { organization } = businessAuth(c);
      const bill = await mustGetBill(organization.id, c.req.valid('param').billId);
      const ranked = await matchesFor(store, organization.id, billSide(bill));
      return c.json({ items: ranked.map((r) => ({ receipt: serializeExpenseReceipt(r.item), matchedBy: r.matchedBy })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bills/{billId}/papers',
      tags: ['Bills'],
      summary: 'Link a paper to a bill: file a To-review receipt on it (MUT-2177)',
      description: `A delivery note, an order or any other file from outside MTB3A, filed beside the bill. It carries no money: the bill's amounts, state and VAT do not change, and it never counts as proof of payment. 409 USE_SUPPLIER_CREDIT while SUPPLIER_CREDITS is on and the file is a credit note (apply it instead); 409 RECEIPT_ALREADY_FILED; 404 RECEIPT_NOT_FOUND or BILL_NOT_FOUND; 422 ATTACHMENT_NOT_READY; 422 TOO_MANY_RECEIPTS past ${MAX_RECEIPTS_PER_EXPENSE} files. 404 while LINKED_PAPERS is off. Audited as bill.paper_linked. Since 1.467.0-mut2177.`,
      security: PERSON,
      middleware: [requireScope('bills:write')] as const,
      request: { params: BillIdParamSchema, body: jsonBody(LinkPaperRequestSchema) },
      responses: { 200: ok('Linked', PaperLinkedSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const { organization, user, requestId } = businessAuth(c);
      const billId = c.req.valid('param').billId;
      const { receiptId } = c.req.valid('json');
      const bill = await mustGetBill(organization.id, billId);
      const file = await store.expenseReceipts.getById(organization.id, receiptId);
      if (!file) throw new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
      if (file.documentKind === 'CREDIT_NOTE' && c.get('supplierCredits')) throw new ApiError('CONFLICT', 'A credit note is applied, not filed on a bill', { reason: 'USE_SUPPLIER_CREDIT' });
      const result = await store.bills.fileReceipt(organization.id, bill.id, receiptId, MAX_RECEIPTS_PER_EXPENSE);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
      if (result.kind === 'bill_not_found') throw new ApiError('NOT_FOUND', 'No such bill', { reason: 'BILL_NOT_FOUND' });
      if (result.kind === 'already_filed') throw new ApiError('CONFLICT', 'This file is already filed', { reason: 'RECEIPT_ALREADY_FILED' });
      if (result.kind === 'not_ready') throw validationError('ATTACHMENT_NOT_READY', 'The upload has not been completed');
      if (result.kind === 'too_many_receipts') throw tooManyReceipts();
      await store.audit.append(auditRow(organization, user.id, requestId, 'bill.paper_linked', 'bill', bill.id, { receiptId, kind: result.receipt.documentKind ?? null }));
      const receipts = await store.bills.receipts(organization.id, bill.id);
      return c.json({ receipt: serializeExpenseReceipt(result.receipt), linked: await linkedOfBillLoad(store, organization.id, bill, receipts, c.get('supplierCredits')) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/bills/{billId}/papers/{receiptId}',
      tags: ['Bills'],
      summary: 'Unlink a paper from a bill: the file goes back to To review (MUT-2177)',
      description: 'The same file, the same row; nothing is deleted. Undo is linking it again (POST /v1/bills/{billId}/papers). 404 NOT_FOUND for a file that is not filed on this bill, and while LINKED_PAPERS is off. Audited as bill.paper_unlinked. Since 1.467.0-mut2177.',
      security: PERSON,
      middleware: [requireScope('bills:write')] as const,
      request: { params: BillIdParamSchema.merge(ReceiptIdParamSchema) },
      responses: { 200: ok('Unlinked', PaperLinkedSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const { organization, user, requestId } = businessAuth(c);
      const { billId, receiptId } = c.req.valid('param');
      const bill = await mustGetBill(organization.id, billId);
      const result = await store.bills.unfileReceipt(organization.id, bill.id, receiptId);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such paper on this bill', { reason: 'RECEIPT_NOT_FOUND' });
      await store.audit.append(auditRow(organization, user.id, requestId, 'bill.paper_unlinked', 'bill', bill.id, { receiptId }));
      const receipts = await store.bills.receipts(organization.id, bill.id);
      return c.json({ receipt: serializeExpenseReceipt(result.receipt), linked: await linkedOfBillLoad(store, organization.id, bill, receipts, c.get('supplierCredits')) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/bills/{billId}',
      tags: ['Bills'],
      summary: 'Change a bill (optimistic, If-Match)',
      description: `Title, reference, notes, category and due date at any time. Vendor, currency, amount, VAT and issue date only while nothing is paid on it: 409 CONFLICT, details.reason BILL_HAS_PAYMENTS (a field sent with its current value is not a change). A currency changes only with its amount (422 AMOUNT_REQUIRED). null clears an optional field. ${BILLS_DESCRIPTION}`,
      security: PERSON,
      middleware: [requireScope('bills:write'), ifMatch()] as const,
      request: { params: BillIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateBillRequestSchema) },
      responses: { 200: ok('Changed', BillSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, today, requestId } = businessAuth(c);
      const body = c.req.valid('json');
      const existing = await mustGetBill(organization.id, c.req.valid('param').billId);
      const expected = c.get('expectedVersion') as number;
      if (existing.version !== expected) throw versionMismatch(existing.version);
      const patch = await prepareBillPatch(store, organization.id, existing, today, body, now);
      const result = await store.bills.update(organization.id, existing.id, expected, patch, now, [auditRow(organization, user.id, requestId, 'bill.updated', 'bill', existing.id, { fields: Object.keys(body) })]);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such bill');
      if (result.kind === 'stale') throw versionMismatch(result.bill.version);
      if (result.kind === 'has_payments') throw new ApiError('CONFLICT', 'Something is paid on this bill; its money can no longer change', { reason: 'BILL_HAS_PAYMENTS' });
      return c.json(await billView(result.bill, today), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/bills/{billId}',
      tags: ['Bills'],
      summary: 'Delete a bill (soft)',
      description: `Only while nothing is paid on it (409 CONFLICT BILL_HAS_PAYMENTS: reverse its payments first) and no supplier credit is applied to it (409 CONFLICT BILL_HAS_CREDITS, MUT-1800: undo the credit first). Its receipt goes back to To review. 204 again for a bill already deleted. ${BILLS_DESCRIPTION}`,
      security: PERSON,
      middleware: [requireScope('bills:write')] as const,
      request: { params: BillIdParamSchema },
      responses: { 204: { description: 'Deleted' }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, requestId } = businessAuth(c);
      const id = c.req.valid('param').billId;
      const result = await store.bills.softDelete(organization.id, id, now, [auditRow(organization, user.id, requestId, 'bill.deleted', 'bill', id)]);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such bill');
      if (result.kind === 'has_payments') throw new ApiError('CONFLICT', 'Something is paid on this bill; reverse its payments first', { reason: 'BILL_HAS_PAYMENTS' });
      if (result.kind === 'has_credits') throw new ApiError('CONFLICT', 'A supplier credit is applied to this bill; remove the credit first', { reason: 'BILL_HAS_CREDITS' });
      return c.body(null, 204);
    },
  );

  // ---- bill payments ----

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bill-payments',
      tags: ['Bills'],
      summary: 'Bill payments, newest paid first',
      description: BILLS_DESCRIPTION,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { query: ListBillPaymentsQuerySchema },
      responses: { 200: ok('A page', BillPaymentPageSchema), ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = businessAuth(c);
      const q = c.req.valid('query');
      const page = await store.bills.listPayments(
        organization.id,
        { ...(q.billId ? { billId: q.billId } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.status ? { status: q.status } : {}) },
        { limit: q.limit, cursor: q.cursor ? decodeBillPaymentCursor(q.cursor) : null },
      );
      const accounts = await accountSummaries(store, organization.id);
      const cheques = await store.cheques.forBillPayments(organization.id, page.items.map((v) => v.payment.id));
      return c.json({ items: page.items.map((v) => ({ ...serializeBillPayment(v, accounts), cheque: chequeOf(cheques, v.payment.id) })), nextCursor: page.nextCursor ? encodeBillPaymentCursor(page.nextCursor) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bill-payments',
      tags: ['Bills'],
      summary: 'Pay bills: posts the spend as read-only expenses',
      description: `Fully allocated, to one vendor's bills in one currency: explicit \`allocations\` (adding up to the amount), or \`vendorId\` for that vendor's open bills oldest due first. Each allocation posts one expense (the payment's date, the allocated amount, the bill's vendor, category and title, and its share of the bill's VAT, D9); the bill itself never counts as spend. 422 VALIDATION_FAILED reasons: ALLOCATIONS_OR_VENDOR, PAYMENT_NOT_FULLY_ALLOCATED, ALLOCATION_EXCEEDS_OUTSTANDING (billId, outstanding), ALLOCATION_EXCEEDS_PAYMENT, ALLOCATION_DUPLICATE, BILL_NOT_FOUND, BILL_NOT_OPEN, BILL_VENDOR_MISMATCH, CURRENCY_MISMATCH, AMOUNT_INVALID, DATE_INVALID. A retry with the same Idempotency-Key records once, after a 5xx too. MUT-1448 (since 1.330.0-mut1448): method may be CARD or CHEQUE, and the answer carries receiptAsk.expenseIds, the posted expenses that still need their receipt (קבלה). MUT-1472 (since 1.337.0-mut1472): paymentAccountId names the card or bank account it was paid from (absent: the kind's default); every posted expense carries it. ${BILLS_DESCRIPTION}`,
      security: PERSON,
      middleware: [requireScope('bills:write'), idempotent(store, 'bills.pay')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateBillPaymentRequestSchema) },
      responses: { 201: ok('Recorded', RecordedBillPaymentSchema), ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, today, requestId } = businessAuth(c);
      const body = c.req.valid('json');
      // MUT-709's rule: an earlier attempt that recorded and then failed (a 5xx releases the key) is answered as it was.
      const request = paymentRequestKey(c);
      const clientRequestKey = request?.value ?? null;
      const earlier = request ? await store.bills.findPaymentByClientRequestKey(organization.id, { prefix: request.prefix }) : null;
      assertSameRequest(request, earlier?.payment.clientRequestKey);
      if (earlier) {
        const all = body.cheques ? await siblingsOf(organization.id, earlier) : null;
        return c.json(all ? await recordedAll(organization.id, all) : await recorded(organization.id, earlier), 201);
      }
      if ((body.allocations === undefined) === (body.vendorId === undefined)) throw validationError('ALLOCATIONS_OR_VENDOR', 'Send allocations or vendorId, one of the two', { field: 'allocations' });
      const paidOn = assertIsoDate(body.paidOn, 'paidOn');
      // Paid money has moved: not after today, not more than ten years back (MUT-227).
      if (compareIsoDates(paidOn, today) > 0) throw validationError('DATE_INVALID', 'paidOn is after today', { field: 'paidOn', bound: 'future' });
      assertNotAbsurdDate(paidOn, today, 'paidOn');
      assertNotTooOld(paidOn, today, 'paidOn');
      const currency = body.currency as Currency;
      const amountMinor = parseAmount(body.amount, currency);
      const allocations = body.allocations ? body.allocations.map((a, i) => ({ billId: a.billId, amountMinor: parseAmount(a.amount, currency, `allocations[${i}].amount`) })) : null;
      // MUT-1472: the card or bank account it was paid from; absent takes the kind's default.
      const paymentAccountId = (await resolvePaymentAccount(store, organization.id, 'billPayment', body.method, body.paymentAccountId, { defaultWhenAbsent: true })) ?? null;
      // MUT-1443: the cheque it was paid with, saved with the payment in one write.
      const parts = await chequeParts(c, organization.id, body, currency, amountMinor, paidOn, today);
      const cheque = parts ? undefined : await chequeFromBody(c, store, organization.id, body.method, body.cheque, paidOn, today);
      const result = await store.bills.recordPayment(
        { organizationId: organization.id, currency, amountMinor, paidOn, method: body.method, reference: body.reference?.trim() || null, notes: body.notes?.trim() || null, allocations, vendorId: body.vendorId ?? null, createdByUserId: user.id, requestId, clientRequestKey, paymentAccountId, ...(cheque ? { cheque } : {}), ...(parts ? { parts } : {}) },
        now,
        (view) => [auditRow(organization, user.id, requestId, 'bill_payment.recorded', 'bill_payment', view.payment.id, { number: view.payment.number, currency: view.payment.currency, billIds: view.allocations.map((a) => a.billId) })],
      );
      if (result.kind === 'refused') throw allocationRefusal(result.error, currency);
      return c.json(parts ? await recordedAll(organization.id, result.views) : await recorded(organization.id, result.view), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bill-payments/{billPaymentId}',
      tags: ['Bills'],
      summary: 'A bill payment with its allocations',
      description: BILLS_DESCRIPTION,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { params: BillPaymentIdParamSchema },
      responses: { 200: ok('The payment', BillPaymentSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = businessAuth(c);
      const view = await store.bills.getPayment(organization.id, c.req.valid('param').billPaymentId);
      if (!view) throw new ApiError('NOT_FOUND', 'No such bill payment');
      return c.json({ ...serializeBillPayment(view, await accountSummaries(store, organization.id)), cheque: await chequeOfBillPayment(organization.id, view) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bill-payments/{billPaymentId}/reverse',
      tags: ['Bills'],
      summary: 'Reverse a bill payment: its bills owe the money again, its expenses are removed',
      description: `Whole and final (B308-10): status REVERSED, every bill it paid reopens by that amount, every expense it posted is deleted, in one write. Record the corrected payment afresh. 409 CONFLICT ALREADY_REVERSED on a reversed one. A replay with the same Idempotency-Key answers the same. ${BILLS_DESCRIPTION}`,
      security: PERSON,
      middleware: [requireScope('bills:write'), idempotent(store, 'bills.reverse')] as const,
      request: { params: BillPaymentIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(ReverseBillPaymentRequestSchema) },
      responses: { 200: ok('Reversed', BillPaymentSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, requestId } = businessAuth(c);
      const id = c.req.valid('param').billPaymentId;
      const result = await store.bills.reversePayment(organization.id, id, c.req.valid('json').reason, now, (view) => [
        auditRow(organization, user.id, requestId, 'bill_payment.reversed', 'bill_payment', view.payment.id, { number: view.payment.number, billIds: view.allocations.map((a) => a.billId) }),
      ]);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such bill payment');
      if (result.kind === 'already_reversed') throw new ApiError('CONFLICT', 'This payment is already reversed', { reason: 'ALREADY_REVERSED', reversedAt: result.view.payment.reversedAt?.toISOString() ?? null });
      return c.json({ ...serializeBillPayment(result.view, await accountSummaries(store, organization.id)), cheque: await chequeOfBillPayment(organization.id, result.view) }, 200);
    },
  );

  // ---- payables ----

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/payables',
      tags: ['Bills'],
      summary: 'What the business owes, per currency, aged by days past due',
      description: `Open bills' outstanding amounts, one block per currency (never summed across currencies, ADR-004), in four buckets: not due (due on or after asOf), 1–30, 31–60 and over 60 days past due. ${BILLS_DESCRIPTION}`,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { query: PayablesQuerySchema },
      responses: { 200: ok('The summary', PayablesSummarySchema), ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, today } = businessAuth(c);
      const q = c.req.valid('query');
      const asOf = q.asOf ? assertIsoDate(q.asOf, 'asOf') : today;
      const open = (await store.bills.openBills(organization.id)).filter((b) => (!q.vendorId || b.vendorId === q.vendorId) && (!q.categoryId || b.categoryId === q.categoryId));
      return c.json(serializePayables(asOf, payablesSummary(open, asOf)), 200);
    },
  );

  return app;
}
