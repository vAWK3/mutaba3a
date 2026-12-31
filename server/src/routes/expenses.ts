import { withOpenInquiries } from './inquiries.js';
import { officeWriterField, officeWritersOf } from '../office-writes/writers.js';

import { expenseBackingFor } from '../expenses/backing-load.js';
import { spendCreditsBetween, withSpendCredits } from '../summaries/spend-credits.js';
import { auditCheque, chequeFromBody, chequeOf, serializeCheque, type ChequeBody } from '../cheques/service.js';
import { requestUsage } from '../usage/request.js';
import { receiptSourceOf } from './receipt-source.js';
import { removeThumbnail } from '../receipts/thumbnails/keys.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { malafatLinkOf } from '../auth/writability.js';
import { isDownloadable } from '../attachments/rules.js';
import { todayFor, validationError } from '../agreements/compose.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { endOfMonth, monthOf, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { RateLimiter } from '../rate-limit.js';
import { assertNotPostedByBill } from '../bills/posted.js';
import { PAID_ANSWER_IN_CLOSED_MONTH } from '../bills/from-expense.js';
import { assertReceiptExpenseWritable } from '../expenses/receipt-lock.js';
import { moveExpense, previewExpenseMove } from '../expenses/expense-move.js';
import { completeExpenseReceipt, receiptAudit, startExpenseReceipt, type ReceiptActor, type ReceiptDeps } from '../expenses/receipts-compose.js';
import { expenseSide, linkedOfExpenseLoad, matchesFor } from '../linked/linked-load.js';
import { assertCategoryChoosable, expenseDate, expensePatch, learnedFromNew, learnedFromPatch, MAX_RECEIPTS_PER_EXPENSE, prepareExpenseCreate, requestedLinks, resolveLinks, touchExpenseVendor, withCategoryForeignKey, withResolvedVendor } from '../expenses/compose.js';
import { decodeExpenseCursor, encodeExpenseCursor } from '../expenses/cursor.js';
import { groupFilter } from '../expenses/groups.js';
import { computeStreak, loggedAtOf } from '../expenses/streak.js';
import { summarizeExpenses } from '../expenses/summary.js';
import { AGENT_EXPENSE_APPROVAL, approvalOf, assertSubmitterMayChange, COUNTED, decisionAuditAction, decisionPatch, decisionRefusal, initialApprovalFor, resubmitPatch } from '../expenses/approval.js';
import { firmRoleOf, roleNotPermitted } from '../auth/firm-roles.js';
import { teamFeaturesOn } from '../firm.js';
import { ownsProfile, profileTypeOf } from '../personal-profile.js';
import { idempotent } from '../idempotency.js';
import { formatMoney, type Currency } from '../money.js';
import { ifMatch } from '../if-match.js';
import { amountRangeOf, cappedCount, listSearchOf } from '../search/list-search.js';
import { aliasOf } from '../bank-statements/person-history.js';
import { STATEMENT_CAPTURE_SOURCE } from '../repositories/ports.js';
import type { AuditEventInput, ExpenseFilter, ExpenseRecord, JsonObject, LedgerStore, NewCheque, Organization, PaymentMethod } from '../repositories/ports.js';
import { accountSummaries, resolveAccountOnChange, resolvePaymentAccount } from '../payment-accounts/compose.js';
import {
  AttachmentDownloadSchema,
  CreateExpenseRequestSchema,
  CreateReceiptUploadRequestSchema,
  CreateReceiptUploadResponseSchema,
  ErrorEnvelopeSchema,
  ExpenseDetailSchema,
  ExpenseIdParamSchema,
  LinkMatchesSchema,
  ExpenseMovePreviewQuerySchema,
  ExpenseMovePreviewSchema,
  MoveExpenseRequestSchema,
  MoveExpenseResponseSchema,
  ExpensePageSchema,
  ExpenseReceiptParamSchema,
  ReceiptDownloadQuerySchema,
  ExpenseReceiptSchema,
  ExpenseSchema,
  ExpenseSummaryQuerySchema,
  ExpenseSummarySchema,
  ExpenseDecisionRequestSchema,
  FirmApprovalRequestSchema,
  FirmApprovalSchema,
  FirmApproversSchema,
  IfMatchHeaderSchema,
  ListExpensesQuerySchema,
  StreakResponseSchema,
  UpdateExpenseRequestSchema,
} from '../schemas.js';
import { expenseContextOf, serializeExpense, serializeExpenseReceipt, serializeSupplierCreditLine } from '../serializers.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, ledgerPageStart, notFoundResponse, requestLanguage, validationResponse, versionMismatch } from './shared.js';
import { PERSON, PERSON_OR_MALAFAT, PERSON_OR_MALAFAT_KEY_READ } from './security.js';
import { DELEGATED_CAPTURE_SOURCE } from '../auth/delegation.js';
import { rulesOf } from '../jurisdictions/index.js';

/** MUT-339: how far back a streak is read; past a year it is shown as a year and more. */
const STREAK_LOOKBACK_DAYS = 400;

export interface ExpenseRouteOptions {
  /** The M6 attachments bucket; receipts use it under their own prefix (MUT-42 D1). Null: receipt routes answer 503. */
  storage: AttachmentStorage | null;
  urlTtlSeconds: number;
  /** MUT-56: false only in the signed-out portal. */
  scanning?: boolean;
  /** MUT-255/389: this app has the receipts library (hosted with RECEIPTS_LIBRARY on), so a deleted expense's READY receipts go back to it. */
  receiptsLibrary: boolean;
  /** MUT-735 (ADR-281): a finished receipt upload is metered as a scan; false in the portal's signed-out mode. */
  metering?: boolean;
  /** MUT-818: the per-person start budget (and the profile's pending cap) for a receipt upload; absent signed out. */
  uploadLimiter?: RateLimiter;
}

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const noContent = { 204: { description: 'Done' } } as const;
const notConfigured = { 503: { description: 'No attachments bucket is configured for this deployment', content: { 'application/json': { schema: ErrorEnvelopeSchema } } } } as const;

/**
 * /v1/expenses and /v1/summaries/expenses — a hosted profile's expenses (MUT-42).
 * Session-only: Malafat's key reaches none of it (hosted-portal.md §5). Written
 * by the signed-in person, audited as USER, in the original currency.
 */
export function expenseRoutes(store: LedgerStore, options: ExpenseRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  const chequeExists = (chequeId: string) => new ApiError('CONFLICT', 'This expense already has its cheque', { reason: 'CHEQUE_EXISTS', chequeId });

  /**
   * MUT-2409: the cheque a PATCH carries, checked before anything is written, against the method and the date the edit
   * leaves (paidWith CHEQUE, else 422 CHEQUE_METHOD_MISMATCH); an expense that has one is 409 CHEQUE_EXISTS (correct it
   * with PATCH /v1/cheques/{id}).
   */
  async function patchCheque(c: Context<AppEnv>, organization: Organization, expense: ExpenseRecord, merged: { paidWith?: PaymentMethod | null | undefined; occurredOn: IsoDate }, body: ChequeBody | undefined): Promise<NewCheque | undefined> {
    const cheque = await chequeFromBody(c, store, organization.id, merged.paidWith ?? null, body, merged.occurredOn, todayFor(organization, c.get('now')()));
    const existing = cheque ? (await store.cheques.forExpenses(organization.id, [expense.id])).get(expense.id) : undefined;
    if (existing) throw chequeExists(existing.id);
    return cheque;
  }

  /**
   * MUT-1443 (ADR-493): the checked cheque of a PATCH, recorded after the row is written: `cheque` on the answer only
   * when the request carried one. Only two PATCHes at once can still meet a refusal here.
   */
  async function attachExpenseCheque(c: Context<AppEnv>, organization: Organization, expense: ExpenseRecord, cheque: NewCheque | undefined): Promise<{ cheque?: ReturnType<typeof serializeCheque> }> {
    if (!cheque) return {};
    const { user } = sessionAuth(c);
    const attached = await store.cheques.attach(organization.id, { expenseId: expense.id }, cheque, user.id, c.get('now')());
    if (attached.kind === 'exists') throw chequeExists(attached.record.id);
    if (attached.kind !== 'created') throw validationError('CHEQUE_METHOD_MISMATCH', 'Only an expense paid directly by cheque takes a cheque', { field: 'cheque' });
    await auditCheque(store, c, organization.id, user.id, 'cheque.recorded', attached.record);
    return { cheque: serializeCheque(attached.record) };
  }

  /** MUT-1472: the expense context with the profile's payment accounts, so each row carries its account's summary. */
  async function contextWithAccounts(organization: Organization) {
    return { ...expenseContextOf(organization, await rulesOf(store, organization.id)), accounts: await accountSummaries(store, organization.id) };
  }

  function storage(): AttachmentStorage {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  }

  function audit(c: Context<AppEnv>, action: string, entityType: 'expense' | 'expense_receipt', entityId: string, metadata?: JsonObject) {
    const auth = sessionAuth(c);
    return receiptAudit(store, { organizationId: auth.organization.id, userId: auth.user.id, requestId: c.get('requestId') })(action, entityType, entityId, metadata);
  }

  const receiptDeps: ReceiptDeps = { store, storage: options.storage, urlTtlSeconds: options.urlTtlSeconds };

  function receiptActor(c: Context<AppEnv>): ReceiptActor {
    const { organization, user } = sessionAuth(c);
    return { organization, userId: user.id, requestId: c.get('requestId'), now: c.get('now')(), audit: (...args) => audit(c, ...args), usage: options.metering ? requestUsage(store, c, organization) : undefined, canUpgrade: c.get('planCheckout'), source: receiptSourceOf(c) };
  }

  async function mustGet(organizationId: string, id: string): Promise<ExpenseRecord> {
    const expense = await store.expenses.getById(organizationId, id);
    if (!expense) throw new ApiError('NOT_FOUND', 'No such expense');
    return expense;
  }

  async function mustGetReceipt(organizationId: string, expenseId: string, receiptId: string) {
    await mustGet(organizationId, expenseId);
    const receipt = await store.expenseReceipts.getById(organizationId, receiptId);
    if (!receipt || receipt.expenseId !== expenseId) throw new ApiError('NOT_FOUND', 'No such receipt');
    return receipt;
  }

  /**
   * MUT-717 (ADR-367): the organization a read answers for. A session is its own profile's; Malafat's key reads only the
   * firm its integration is connected to, whoever owns its money (MUT-2672; never a profile that merely holds a key), and only through `expenses:read`.
   */
  async function readerOrganization(c: Context<AppEnv>): Promise<Organization> {
    const auth = c.get('auth');
    if (auth.kind === 'session') return auth.organization;
    if (!(await malafatLinkOf(store, auth.organization.id)).connected) throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'This operation does not accept this kind of credential');
    return auth.organization;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses',
      tags: ['Expenses'],
      summary: 'List expenses, newest first',
      security: PERSON_OR_MALAFAT_KEY_READ,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ListExpensesQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: ExpensePageSchema } } }, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await readerOrganization(c);
      const q = c.req.valid('query');
      const filter: ExpenseFilter = {
        ...(q.from ? { from: expenseDate(q.from) } : {}),
        ...(q.to ? { to: expenseDate(q.to) } : {}),
        ...(q.currency ? { currency: q.currency } : {}),
        ...(q.categoryId ? { categoryId: q.categoryId } : {}),
        ...(q.customerId ? { customerId: q.customerId } : {}),
        ...(q.projectId ? { projectId: q.projectId } : {}),
        ...(q.linked === 'none' ? { unlinked: true } : {}),
        // MUT-307: the To approve queue (PENDING), or one state; absent = every state.
        ...(q.approval ? { approval: q.approval } : {}),
        // MUT-1652 (D1): the document-first list, only expenses with a receipt or bill on them; MUT-2069: or on the bill they paid.
        ...(q.receipt === 'with' ? { withDocument: true } : {}),
        // MUT-1988: search and filters over the full history.
        ...(listSearchOf(q.q) ? { search: listSearchOf(q.q)! } : {}),
        ...(q.paidWith?.length ? { paidWith: q.paidWith } : {}),
        ...(q.vendorId ? { vendorId: q.vendorId } : {}),
        ...(q.paymentAccountId ? { paymentAccountId: q.paymentAccountId } : {}),
        ...(q.amountMin !== undefined || q.amountMax !== undefined ? { amountRange: amountRangeOf(q) } : {}),
      };
      // MUT-267: a group's members (or its left-out expenses inside its window); 404 for a group this profile does not have.
      if (q.groupMembership && !q.groupId) throw validationError('GROUP_ID_REQUIRED', '`groupMembership` needs `groupId`', { field: 'groupMembership' });
      if (q.groupId) {
        const group = await store.expenseGroups.getById(organization.id, q.groupId);
        if (!group) throw new ApiError('NOT_FOUND', 'No such expense group');
        filter.group = groupFilter(group, q.groupMembership ?? 'member');
      }
      // MUT-1988: `count=only`: the same rows the pages add up to (the store guard narrows both the same way), capped.
      if (q.count === 'only') return c.json({ items: [], nextCursor: null, count: cappedCount((await store.expenses.totalsByCurrency(organization.id, filter)).reduce((n, t) => n + t.count, 0)) }, 200);
      const cursor = await ledgerPageStart(q, decodeExpenseCursor, (id) => store.expenses.getById(organization.id, id), 'No such expense');
      const page = await store.expenses.list(organization.id, filter, { limit: q.limit, cursor });
      const context = await contextWithAccounts(organization);
      // MUT-1664: the receipt each row shows, one query for the page.
      const ids = page.items.map((e) => e.id);
      // MUT-1725: "Added by ‹office›" on the rows an accountant's office wrote (one read for the page).
      // MUT-2029: each row's supplier documents, proof and deductible VAT (business profiles only).
      const [firstReceipts, writers, backing] = await Promise.all([store.expenseReceipts.firstReadyByExpenseIds(organization.id, ids), officeWritersOf(store, organization.id, 'expense', ids), expenseBackingFor(store, organization, { expenses: page.items })]);
      const items = page.items.map((e) => ({ ...serializeExpense(e, context), ...backing.expense(e), ...officeWriterField(writers, e.id), firstReceipt: firstReceipts.get(e.id) ?? null }));
      return c.json({ items: await withOpenInquiries(c, store, organization.id, items, (e) => ({ type: 'expense', id: e.id })), nextCursor: page.nextCursor ? encodeExpenseCursor(page.nextCursor) : null }, 200);
    },
  );

  // MUT-339: before /v1/expenses/{expenseId}, so "streak" is never read as an id.
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/streak',
      tags: ['Expenses'],
      summary: 'This personal profile’s logging streak',
      description:
        'MUT-339 (ADR-177): consecutive days, in the profile’s timezone, on which the profile logged an entry — an expense, money received or an Owed, by when it was logged (createdAt; a capture’s capturedAt within 48 hours). Live rows by the entries feed’s rules; conversions don’t count. Alive through yesterday (D3). Only on a personal profile the caller owns: 409 CONFLICT, details.reason NOT_PERSONAL, elsewhere.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'Streak', content: { 'application/json': { schema: StreakResponseSchema } } }, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, membershipRole } = sessionAuth(c);
      if (profileTypeOf(organization) !== 'PERSONAL' || !ownsProfile(organization, user.id, membershipRole)) {
        throw new ApiError('CONFLICT', 'Streaks are for your own personal profile', { reason: 'NOT_PERSONAL' });
      }
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const since = new Date(now.getTime() - STREAK_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
      const days = await store.entries.loggedDays(organization.id, since, organization.timezone);
      return c.json({ today, ...computeStreak(days, today, organization.timezone) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/{expenseId}',
      tags: ['Expenses'],
      summary: 'An expense with its receipts',
      security: PERSON_OR_MALAFAT_KEY_READ,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ExpenseIdParamSchema },
      responses: { 200: { description: 'The expense', content: { 'application/json': { schema: ExpenseDetailSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await readerOrganization(c);
      const expense = await mustGet(organization.id, c.req.valid('param').expenseId);
      const receipts = await store.expenseReceipts.listByExpense(organization.id, expense.id);
      // MUT-1443: a cheque-paid expense carries its cheque.
      const cheque = expense.paidWith === 'CHEQUE' ? chequeOf(await store.cheques.forExpenses(organization.id, [expense.id]), expense.id) : null;
      const writers = await officeWritersOf(store, organization.id, 'expense', [expense.id]);
      // MUT-1800 (ADR-529): the supplier credits set against it, while SUPPLIER_CREDITS is on.
      const credits = c.get('supplierCredits') ? { credits: (await store.supplierCredits.ofExpense(organization.id, expense.id)).map(serializeSupplierCreditLine) } : {};
      const backing = await expenseBackingFor(store, organization, { expenses: [expense] });
      return c.json({ ...serializeExpense(expense, await contextWithAccounts(organization)), ...backing.expense(expense), ...officeWriterField(writers, expense.id), cheque, receipts: receipts.map(serializeExpenseReceipt), ...credits, ...(c.get('linkedPapers') ? { linked: await linkedOfExpenseLoad(store, organization.id, expense.id, receipts, c.get('supplierCredits')) } : {}) }, 200);
    },
  );

  // MUT-2177 (epic MUT-2175, ADR-643): the "Matches" group of the link picker. Linking itself is the existing file / refile.
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/{expenseId}/link-matches',
      tags: ['Expenses'],
      summary: 'To-review files that probably belong to this expense (MUT-2177)',
      description: 'READY To-review files of this profile (credit notes left out) whose supplier agrees and whose amount or date (within 14 days) agrees, best first, at most 20. It only orders the picker; nothing links without a person\'s tap (file it with POST /v1/receipts/{receiptId}/file). 404 while LINKED_PAPERS is off. Since 1.467.0-mut2177.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ExpenseIdParamSchema },
      responses: { 200: { description: 'Ranked files', content: { 'application/json': { schema: LinkMatchesSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      if (!c.get('linkedPapers')) throw new ApiError('NOT_FOUND', 'Not found');
      const { organization } = sessionAuth(c);
      const expense = await mustGet(organization.id, c.req.valid('param').expenseId);
      const ranked = await matchesFor(store, organization.id, expenseSide(expense));
      return c.json({ items: ranked.map((r) => ({ receipt: serializeExpenseReceipt(r.item), matchedBy: r.matchedBy })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses',
      tags: ['Expenses'],
      summary: 'Record an expense',
      description: 'In its original amount and currency, never converted. Personal versus firm-associated is the profile, optionally narrowed by customerId/projectId; with projectId alone the customer is the project\'s. `cheque` is saved with the expense: a refused cheque saves nothing (since 1.567.0-mut2409).',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'expenses.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateExpenseRequestSchema) },
      responses: { 201: { description: 'Recorded', content: { 'application/json': { schema: ExpenseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, via, membershipRole } = sessionAuth(c);
      // MUT-1443: the cheque is its own row, never part of the expense's.
      const { cheque: chequeBody, ...body } = c.req.valid('json');
      const now = c.get('now')();
      // MUT-596: what Malafat records as the person reads "(via Malafat)"; the server says so, never the caller.
      // MUT-307 (§5.1): a submitter's expense waits for approval where the firm requires it.
      const approval = initialApprovalFor(firmRoleOf(organization, membershipRole), organization);
      // MUT-1472: the card or bank account that paid; absent takes the kind's default when paidWith names one.
      const paymentAccountId = await resolvePaymentAccount(store, organization.id, 'expense', body.paidWith, body.paymentAccountId, { defaultWhenAbsent: true });
      const prepared = { ...(await prepareExpenseCreate(store, organization.id, user.id, todayFor(organization, now), body)), ...(via ? { captureSource: DELEGATED_CAPTURE_SOURCE } : {}), approval, ...(paymentAccountId ? { paymentAccountId } : {}) };
      // MUT-2409: a refused cheque saves nothing, so it is checked before the vendor (which may be created) and the row.
      const cheque = await chequeFromBody(c, store, organization.id, prepared.paidWith, chequeBody, prepared.occurredOn, todayFor(organization, now));
      const input = await withResolvedVendor(store, organization.id, prepared, body.vendorDetails, now);
      // MUT-339 (S4): kept as when it was logged on the phone, within 48 hours.
      const expense = await withCategoryForeignKey(() => store.expenses.create(input, loggedAtOf(body.capturedAt, now), { cheque }));
      await touchExpenseVendor(store, expense, now, learnedFromNew(expense));
      await audit(c, 'expense.created', 'expense', expense.id, { currency: expense.currency, occurredOn: input.occurredOn, ...(body.captureSource ? { captureSource: body.captureSource } : {}) });
      const recorded = cheque ? (await store.cheques.forExpenses(organization.id, [expense.id])).get(expense.id) : undefined;
      if (recorded) await auditCheque(store, c, organization.id, user.id, 'cheque.recorded', recorded);
      await c.get('approvalNotices').submitted(organization, expense, now);
      return c.json({ ...serializeExpense(expense, await contextWithAccounts(organization)), ...(recorded ? { cheque: serializeCheque(recorded) } : {}) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/expenses/{expenseId}',
      tags: ['Expenses'],
      summary: 'Change an expense (optimistic, If-Match)',
      description: 'Any field. A currency changes only together with its amount (422 AMOUNT_REQUIRED), and the amount is read in the merged currency\'s digits. null clears an optional field. An archived category may stay on a row but cannot be newly chosen. `cheque` is checked before anything is written: a refused one leaves the expense unchanged (since 1.567.0-mut2409).',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), ifMatch()] as const,
      request: { params: ExpenseIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateExpenseRequestSchema) },
      responses: { 200: { description: 'Changed', content: { 'application/json': { schema: ExpenseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, membershipRole } = sessionAuth(c);
      const role = firmRoleOf(organization, membershipRole);
      // MUT-1443: the cheque is its own row, never part of the expense's; MUT-2409: checked before any write.
      const { cheque: chequeBody, ...body } = c.req.valid('json');
      const existing = await mustGet(organization.id, c.req.valid('param').expenseId);
      // MUT-308 (D7): a bill payment's expense changes only through its payment.
      assertNotPostedByBill(existing);
      // MUT-307 (§4.2 own): a submitter's approved row is the firm's now.
      assertSubmitterMayChange(existing, role, organization);
      // MUT-272: stale is a 409 before the body's business rules run (zod schema validation still runs first). The
      // amount is parsed in the row's current currency, which a newer version may have changed (JOD → USD would make a
      // stale "13.456" look like a bad amount). The store's version check below still covers a write after this read.
      if (existing.version !== c.get('expectedVersion')) throw versionMismatch(existing.version);
      const now = c.get('now')();
      // MUT-1443: the cheque alone ("Add cheque details") changes nothing on the row.
      if (Object.keys(body).length === 0) return c.json({ ...serializeExpense(existing, await contextWithAccounts(organization)), ...(await attachExpenseCheque(c, organization, existing, await patchCheque(c, organization, existing, existing, chequeBody))) }, 200);
      // MUT-1472: the account the row ends with (a method change with none named moves to the new kind's default).
      const account = await resolveAccountOnChange(store, organization.id, 'expense', { method: existing.paidWith ?? null, paymentAccountId: existing.paymentAccountId ?? null }, { method: body.paidWith, paymentAccountId: body.paymentAccountId });
      // MUT-1468: a payment answer alone changes no money, so it is taken in a closed month too (from-expense.ts);
      // MUT-1472: with the account that paid.
      const answerKeys = Object.keys(body);
      if (PAID_ANSWER_IN_CLOSED_MONTH && answerKeys.length > 0 && answerKeys.every((k) => k === 'paidWith' || k === 'paymentAccountId')) {
        const paidWith = body.paidWith !== undefined ? body.paidWith : (existing.paidWith ?? null);
        const cheque = await patchCheque(c, organization, existing, { paidWith, occurredOn: existing.occurredOn }, chequeBody);
        const answered = await store.expenses.setPaidWith(organization.id, existing.id, c.get('expectedVersion'), paidWith, now, undefined, account);
        if (answered.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such expense');
        if (answered.kind === 'stale') throw versionMismatch(answered.record.version);
        await audit(c, 'expense.updated', 'expense', answered.record.id, { fields: account === undefined ? ['paidWith'] : ['paidWith', 'paymentAccountId'], version: answered.record.version, paidWith: answered.record.paidWith ?? null });
        return c.json({ ...serializeExpense(answered.record, await contextWithAccounts(organization)), ...(await attachExpenseCheque(c, organization, answered.record, cheque)) }, 200);
      }
      const checked = expensePatch(await rulesOf(store, organization.id), existing, todayFor(organization, now), body);
      if (account !== undefined) checked.paymentAccountId = account;
      const links = requestedLinks(existing, body);
      if (links) Object.assign(checked, await resolveLinks(store, organization.id, links));
      if (checked.categoryId && checked.categoryId !== existing.categoryId) await assertCategoryChoosable(store, organization.id, checked.categoryId);
      const cheque = await patchCheque(c, organization, existing, { paidWith: checked.paidWith !== undefined ? checked.paidWith : existing.paidWith, occurredOn: checked.occurredOn ?? existing.occurredOn }, chequeBody);
      // MUT-254: last, after every check (A2); only a sent `vendor` re-links.
      // MUT-307 (DR9): a submitter saving their rejected row resubmits it (back to waiting, reason cleared).
      const patch = { ...(await withResolvedVendor(store, organization.id, checked, body.vendorDetails, now)), ...resubmitPatch(existing, role, user.id) };
      // MUT-272: a currency move rewrites the amount too, so the audit keeps both sides of it. Built before the
      // write, so nothing that can throw runs after it commits.
      const money = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });
      const currencyMove =
        patch.currency !== undefined && patch.currency !== existing.currency
          ? { currency: { from: existing.currency, to: patch.currency }, amount: { from: money(existing.amountMinor, existing.currency), to: money(patch.amountMinor!, patch.currency) } }
          : {};
      // MUT-881 (ADR-096): the row that keeps a currency move's old amount commits with the edit, or neither does.
      const auditFor = (record: ExpenseRecord): AuditEventInput[] => [
        { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.updated', entityType: 'expense', entityId: record.id, metadata: { fields: Object.keys(body), version: record.version, ...currencyMove, ...(patch.approval ? { resubmitted: true } : {}) }, requestId: c.get('requestId') },
      ];
      const result = await withCategoryForeignKey(() => store.expenses.update(organization.id, existing.id, c.get('expectedVersion'), patch, now, undefined, { auditFor }));
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such expense');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      // MUT-2525: only a resubmission is news; another edit of a waiting row says nothing again.
      if (patch.approval === 'PENDING') await c.get('approvalNotices').submitted(organization, result.record, now);
      // MUT-2768: renaming the vendor of an expense a statement made teaches the person's own name for the bank's text.
      if (body.vendor !== undefined && existing.captureSource === STATEMENT_CAPTURE_SOURCE && existing.createdByUserId === user.id && existing.vendor) {
        const alias = aliasOf(existing.vendor, result.record.vendor, true);
        if (alias) await store.vendorAliases.learn(user.id, alias, now).catch(() => undefined);
      }
      const learning = learnedFromPatch(existing, result.record, body);
      if (body.vendor !== undefined || body.categoryId !== undefined || learning.currency || learning.vat) await touchExpenseVendor(store, result.record, now, learning);
      return c.json({ ...serializeExpense(result.record, await contextWithAccounts(organization)), ...(await attachExpenseCheque(c, organization, result.record, cheque)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/expenses/{expenseId}',
      tags: ['Expenses'],
      summary: 'Delete an expense (soft)',
      description: '204 again for an expense already deleted; 404 for an id this profile never had. Where the receipts library is on (RECEIPTS_LIBRARY, MUT-255/389), its READY receipts stay, back under To review in the library, and an unfinished upload is deleted with its file. Where it is off (the production default until MUT-260/258) and in the signed-out portal, every receipt is deleted with its file. An expense an agent added that still waits To review (MUT-2236) is deleted with every receipt and its file.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ExpenseIdParamSchema },
      responses: { ...noContent, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, membershipRole } = sessionAuth(c);
      const now = c.get('now')();
      // MUT-308 (D7): a bill payment's expense goes only with its payment's reversal.
      const live = await store.expenses.getById(organization.id, c.req.valid('param').expenseId);
      if (live) assertNotPostedByBill(live);
      // MUT-307 (§4.2 own, DR9): a submitter deletes their waiting or rejected rows, not an approved one.
      if (live) assertSubmitterMayChange(live, firmRoleOf(organization, membershipRole), organization);
      // MUT-2236 (D5): an agent's expense still waiting To review goes with its receipts; nothing of it was ever in the books.
      const waiting = live ? approvalOf(live) === AGENT_EXPENSE_APPROVAL : false;
      const deleted = await store.expenses.softDelete(organization.id, c.req.valid('param').expenseId, now, options.receiptsLibrary && !waiting ? 'unlink' : 'remove');
      if (!deleted) throw new ApiError('NOT_FOUND', 'No such expense');
      if (deleted.changed) {
        if (options.storage) for (const r of deleted.removedReceipts) if (r.storageKey) await options.storage.remove(r.storageKey).then(() => removeThumbnail(options.storage!, r));
        await audit(c, 'expense.deleted', 'expense', deleted.record.id, { pendingReceiptsRemoved: deleted.removedReceipts.length });
      }
      return c.body(null, 204);
    },
  );

  // ---- MUT-589 (ADR-255): move a saved expense, with its receipts, to another of the person's profiles ----

  const MOVE_REFUSALS =
    '422 SAME_PROFILE for this profile; 404 EXPENSE_NOT_FOUND; 403 READ_ONLY_PROFILE reason NOT_OWNER on a profile you belong to but do not own (a firm, or a business profile someone else owns that you are not a co-owner of); 403 READ_ONLY_PROFILE reason MALAFAT_PROFILE when Malafat is the writer of record of either profile; 404 PROFILE_NOT_FOUND for a profile you are not on; 402 SUBSCRIPTION_LAPSED when either profile is read-only or locked.';

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/{expenseId}/move-preview',
      tags: ['Expenses'],
      summary: 'What moving an expense to another of your profiles would change (MUT-589)',
      description: `The move's own gates, in its order, so a refusal shows before the person confirms. ${MOVE_REFUSALS} Changes are listed in the request's language (Accept-Language, else the user's). Creates nothing.`,
      // MUT-593 (ADR-254 D9): the destination is another profile, outside any Malafat tenant, so never delegated.
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ExpenseIdParamSchema, query: ExpenseMovePreviewQuerySchema },
      responses: { 200: { description: 'The preview', content: { 'application/json': { schema: ExpenseMovePreviewSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const preview = await previewExpenseMove(receiptDeps, receiptActor(c), c.req.valid('param').expenseId, c.req.valid('query').profileId, { billingGate: c.get('billingGate') === true, lang: requestLanguage(c) });
      return c.json(preview, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/{expenseId}/move',
      tags: ['Expenses'],
      summary: 'Move an expense, with its receipts, to another of your profiles (MUT-589)',
      description: `The expense keeps its id, amount, currency, date, title, notes and typed vendor (ADR-004). Its category is matched by name on the target, then by the same preset in either language, then the target's Other, else none; its vendor is found or created on the target; its client and matter are cleared; its VAT and allocation number are kept only on a firm; its group marks are dropped (membership on the target follows its date). Every receipt on it moves too: same id, its file copied inside the bucket and removed from this profile. ${MOVE_REFUSALS} 409 CONFLICT VERSION_MISMATCH (details.currentVersion) when expectedVersion is stale or a receipt was filed onto it meanwhile: load the preview again. 409 CONFLICT RECEIPT_NOT_READY while an upload on it is unfinished (one left unfinished for over 24 hours is abandoned: the move deletes it). Answers the changes applied. A retry with the same Idempotency-Key moves once; a 4xx is stored under it, so retry that one with a new key.`,
      // MUT-593 (ADR-254 D9): the destination is another profile, outside any Malafat tenant, so never delegated.
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'expenses.move')] as const,
      request: { params: ExpenseIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(MoveExpenseRequestSchema) },
      responses: { 200: { description: 'Moved', content: { 'application/json': { schema: MoveExpenseResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const moved = await moveExpense(receiptDeps, receiptActor(c), c.req.valid('param').expenseId, body.profileId, body.expectedVersion, {
        billingGate: c.get('billingGate') === true,
        reportError: c.get('reportError'),
        lang: requestLanguage(c),
      });
      return c.json({ expense: { ...serializeExpense(moved.expense, expenseContextOf(moved.target, await rulesOf(store, moved.target.id))), receipts: moved.receipts.map(serializeExpenseReceipt) }, fromProfileId: moved.fromProfileId, changes: moved.changes }, 200);
    },
  );

  // ---- receipts: the M6 upload flow, on the same bucket and TTL ----

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/{expenseId}/receipts',
      tags: ['Expenses'],
      summary: 'Start a receipt upload: a PENDING_UPLOAD receipt and a short-lived signed PUT URL',
      description: `PDF, JPEG or PNG up to 10 MB; at most ${MAX_RECEIPTS_PER_EXPENSE} per expense. PUT the bytes to upload.url with upload.headers, then POST …/receipts/{receiptId}/complete. The object key never contains the filename. 429 (Retry-After) when this person starts too many uploads in a minute, or reason TOO_MANY_PENDING_UPLOADS when the profile already holds too many unfinished ones (MUT-818); either leaves the Idempotency-Key free, so the same request can be sent again with it.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ExpenseIdParamSchema, body: jsonBody(CreateReceiptUploadRequestSchema) },
      responses: { 201: { description: 'Upload started', content: { 'application/json': { schema: CreateReceiptUploadResponseSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const body = c.req.valid('json');
      try {
        const { receipt, upload } = await startExpenseReceipt(options.uploadLimiter ? { ...receiptDeps, uploadLimiter: options.uploadLimiter } : receiptDeps, receiptActor(c), c.req.valid('param').expenseId, body);
        return c.json({ receipt: serializeExpenseReceipt(receipt), upload }, 201);
      } catch (err) {
        // MUT-818: the same budget as the library's start; a 429 leaves the Idempotency-Key free.
        const retryAfter = err instanceof ApiError ? (err.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds : undefined;
        if (retryAfter !== undefined) c.header('Retry-After', String(retryAfter));
        throw err;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/{expenseId}/receipts/{receiptId}/complete',
      tags: ['Expenses'],
      summary: 'Finish a receipt upload: verify the object and mark the receipt READY',
      description: '422 UPLOAD_INCOMPLETE when no object exists yet; 422 UPLOAD_MISMATCH when its size or content type differ from what was declared. Idempotent once READY.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ExpenseReceiptParamSchema },
      responses: { 200: { description: 'READY', content: { 'application/json': { schema: ExpenseReceiptSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const { expenseId, receiptId } = c.req.valid('param');
      return c.json(serializeExpenseReceipt(await completeExpenseReceipt(receiptDeps, receiptActor(c), expenseId, receiptId)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expenses/{expenseId}/receipts/{receiptId}/download',
      tags: ['Expenses'],
      summary: 'A short-lived signed download URL for a READY receipt',
      security: PERSON_OR_MALAFAT_KEY_READ,
      description: '`disposition=inline` (MUT-575, as the library route since MUT-260) signs a URL that displays the file instead of saving it, for the desk\'s preview. The default `attachment` saves it.',
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ExpenseReceiptParamSchema, query: ReceiptDownloadQuerySchema },
      responses: { 200: { description: 'Signed URL', content: { 'application/json': { schema: AttachmentDownloadSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const organization = await readerOrganization(c);
      const { expenseId, receiptId } = c.req.valid('param');
      const receipt = await mustGetReceipt(organization.id, expenseId, receiptId);
      // MUT-56: served only when uploaded (READY) and scanned clean; the link is pinned to the scanned version.
      if (!isDownloadable(receipt, options.scanning !== false)) throw validationError('ATTACHMENT_NOT_READY', receipt.status === 'READY' ? 'The file has not been checked yet' : 'The upload has not been completed', receipt.status === 'READY' ? { scanStatus: receipt.scanStatus ?? 'PENDING' } : undefined);
      const { disposition } = c.req.valid('query');
      const signed = await s.signDownload(receipt.storageKey, { filename: receipt.filename, mimeType: receipt.mimeType, ttlSeconds: options.urlTtlSeconds, now: c.get('now')(), disposition, generation: receipt.objectGeneration ?? null });
      return c.json({ url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: receipt.filename, mimeType: receipt.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/expenses/{expenseId}/receipts/{receiptId}',
      tags: ['Expenses'],
      summary: 'Delete a receipt (soft; the object is removed)',
      description: "MUT-1327 (since 1.319.0-mut1328): refused as an edit of the expense is: 409 PERIOD_CLOSED in a closed month, 409 CONFLICT POSTED_BY_BILL for a bill payment's expense, 403 ROLE_NOT_PERMITTED for a submitter's approved expense.",
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ExpenseReceiptParamSchema },
      responses: { ...noContent, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization, membershipRole } = sessionAuth(c);
      const { expenseId, receiptId } = c.req.valid('param');
      const receipt = await mustGetReceipt(organization.id, expenseId, receiptId);
      // MUT-1327 (ADR-461): refused as an edit of the expense is (bill payment, a submitter's approved row, closed month).
      await assertReceiptExpenseWritable(store, organization, firmRoleOf(organization, membershipRole), expenseId);
      await store.expenseReceipts.softDelete(organization.id, receipt.id, c.get('now')());
      await s.remove(receipt.storageKey);
      await removeThumbnail(s, receipt);
      await audit(c, 'expense_receipt.deleted', 'expense_receipt', receipt.id, { expenseId });
      return c.body(null, 204);
    },
  );

  // ---- MUT-307 (firm-books §5): approval ----

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/{expenseId}/decision',
      tags: ['Expenses'],
      summary: 'Approve or reject an expense waiting for approval (MUT-307)',
      description:
        'An OWNER or BOOKKEEPER of a firm decides a PENDING expense (403 ROLE_NOT_PERMITTED, details.action expenses:approve, for any other role; 409 CONFLICT NOT_FIRM on a profile without team features). `reason` is required to reject (422 VALIDATION_FAILED, details.reason REASON_REQUIRED). 409 CONFLICT NOT_PENDING when it is not waiting (already decided, or never needed approval); 409 VERSION_MISMATCH when If-Match is stale. Approved rows count in every money total from then on; a rejected row stays with its submitter, who can edit it (back to waiting) or delete it.',
      security: PERSON,
      middleware: [requireScope('expenses:write'), ifMatch()] as const,
      request: { params: ExpenseIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(ExpenseDecisionRequestSchema) },
      responses: { 200: { description: 'Decided', content: { 'application/json': { schema: ExpenseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, membershipRole } = sessionAuth(c);
      const refusal = decisionRefusal(organization, firmRoleOf(organization, membershipRole));
      if (refusal) throw refusal;
      const body = c.req.valid('json');
      const existing = await mustGet(organization.id, c.req.valid('param').expenseId);
      if (existing.version !== c.get('expectedVersion')) throw versionMismatch(existing.version);
      const now = c.get('now')();
      const patch = decisionPatch(existing, body.decision, body.reason ?? null, user.id, now);
      // The store's version check makes two approvers' decisions on one row land once: the second is stale.
      const result = await store.expenses.update(organization.id, existing.id, c.get('expectedVersion'), patch, now);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such expense');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, decisionAuditAction(body.decision), 'expense', result.record.id, { version: result.record.version, ...(body.decision === 'REJECTED' ? { rejected: true } : {}) });
      await c.get('approvalNotices').decided(organization, result.record, now);
      return c.json(serializeExpense(result.record, expenseContextOf(organization, await rulesOf(store, organization.id))), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/firm/approval',
      tags: ['Expenses'],
      summary: 'Turn expense approval on or off for the selected firm (MUT-307, OWNER only)',
      description:
        'While on, a SUBMITTER’s new expense waits for an OWNER or BOOKKEEPER to approve it, and only approved expenses count in money totals. Turning it off decides nothing: waiting expenses stay waiting until someone decides them. 403 ROLE_NOT_PERMITTED (details.action firm:approval) for any role but OWNER; 409 CONFLICT NOT_FIRM on a profile without team features. Answers the setting; the same body again is a no-op.',
      security: PERSON,
      request: { body: jsonBody(FirmApprovalRequestSchema) },
      responses: { 200: { description: 'The setting', content: { 'application/json': { schema: FirmApprovalSchema } } }, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, membershipRole } = sessionAuth(c);
      if (!teamFeaturesOn(organization)) throw new ApiError('CONFLICT', 'This profile has no team features', { reason: 'NOT_FIRM' });
      const role = firmRoleOf(organization, membershipRole);
      if (role !== 'OWNER') throw roleNotPermitted(role ?? 'SUBMITTER', { action: 'firm:approval' });
      const result = await store.organizations.setRequireApproval(organization.id, c.req.valid('json').requireApproval, c.get('now')(), { actorId: user.id, requestId: c.get('requestId') });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Profile not found');
      return c.json({ requireApproval: result.organization.requireApproval === true }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/firm/approvers',
      tags: ['Expenses'],
      summary: 'Who approves expenses on the selected firm, by name (MUT-2525)',
      description:
        'APPROVAL_NOTICES only (404 off). The owners, co-owners and bookkeepers, active people, by name; every member reads it, a SUBMITTER included, so the phone can say who their expense waits for. Names only: no ids, emails or roles (GET /v1/members stays closed to a SUBMITTER). 409 CONFLICT NOT_FIRM on a profile without team features. Since 1.605.0-mut2525.',
      security: PERSON,
      responses: { 200: { description: 'Approvers', content: { 'application/json': { schema: FirmApproversSchema } } }, ...notFoundResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const notices = c.get('approvalNotices');
      if (!notices.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const { organization } = sessionAuth(c);
      if (!teamFeaturesOn(organization)) throw new ApiError('CONFLICT', 'This profile has no team features', { reason: 'NOT_FIRM' });
      const names = (await notices.approversOf(organization)).map((a) => a.name).sort((a, b) => a.localeCompare(b));
      return c.json({ items: names.map((name) => ({ name })) }, 200);
    },
  );

  // ---- the summary (D3): its own operation, because the organization summary is shared with Malafat ----

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/expenses',
      tags: ['Expenses'],
      summary: 'Expenses per currency for a date range, by category and by client',
      description: 'Defaults to this month in the organization timezone; from and to are inclusive. One block per currency — never summed across currencies. customerId null = spending linked to no client. MUT-717: customerId and projectId narrow it to one client or matter; Malafat’s key reads it on a connected firm (scope expenses:read). MUT-1810 (since 1.405.0-mut1810): supplier credits applied to expenses come off the totals on the credit note\'s date (never counted as expenses); a total can read negative.',
      security: PERSON_OR_MALAFAT_KEY_READ,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ExpenseSummaryQuerySchema },
      responses: { 200: { description: 'Summary', content: { 'application/json': { schema: ExpenseSummarySchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await readerOrganization(c);
      const q = c.req.valid('query');
      const today = todayFor(organization, c.get('now')());
      const from = q.from ? expenseDate(q.from) : `${monthOf(today)}-01`;
      const to = q.to ? expenseDate(q.to) : endOfMonth(today);
      if (from > to) throw validationError('END_BEFORE_START', '`to` is before `from`', { field: 'to' });
      const expenses: ExpenseRecord[] = [];
      let cursor = null;
      do {
        // MUT-307 (§5.2): a money total counts approved rows only.
        const page = await store.expenses.list(organization.id, { from, to, ...COUNTED, ...(q.customerId ? { customerId: q.customerId } : {}), ...(q.projectId ? { projectId: q.projectId } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.categoryId ? { categoryId: q.categoryId } : {}) }, { limit: 200, cursor });
        expenses.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      // MUT-1810: supplier credits applied to expenses come off spend on the credit note's date.
      const credits = await spendCreditsBetween(store, organization.id, from, to);
      return c.json({ from, to, currencies: summarizeExpenses(withSpendCredits(expenses, credits, { customerId: q.customerId, projectId: q.projectId, vendorId: q.vendorId, categoryId: q.categoryId })) }, 200);
    },
  );

  return app;
}
