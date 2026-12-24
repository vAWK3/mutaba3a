import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { z } from 'zod';
import type { AttachmentStorage } from '../attachments/storage.js';
import { requireScope, sessionAuth, type AppEnv, type InvoiceInboxDoor } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { receiptAudit, moveLibraryReceipt, writableTarget, type ReceiptActor, type ReceiptDeps } from '../expenses/receipts-compose.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { approveItem, type ApproveItemRequest } from '../income-invoices/approve.js';
import { invoiceInboxKindAllowed, invoiceInboxProfileOf } from '../income-invoices/gate.js';
import { approvalContextOf, moveInvoiceToReceipt } from './income-invoices.js';
import { formatMoney, type Currency } from '../money.js';
import { ownsProfile } from '../personal-profile.js';
import { approveReceipt } from '../receipts/approve-core.js';
import { confirmAgentExpensePatch } from '../expenses/approval.js';
import { AGENT_EXPENSE_PREFIX } from '../review/sources/agent-expenses.js';
import type { ExpenseReceiptRecord, IncomeInvoiceRecord, LedgerStore } from '../repositories/ports.js';
import { LockConflict } from '../repositories/memory.js';
import { sourceOfId } from '../review/merge.js';
import { invoiceItem } from '../review/sources/income-invoices.js';
import { receiptItem } from '../review/sources/receipts.js';
import { invoiceCopyToProfile, receiptToInvoiceCopy } from '../review/reroute.js';
import type { ReviewItem } from '../review/types.js';
import { MAX_REVIEW_CONFIRMS, ReviewConfirmRequestSchema, ReviewConfirmResponseSchema, ReviewItemIdParamSchema, ReviewItemSchema, ReviewRouteRequestSchema } from '../schemas.js';
import { requestUsage } from '../usage/request.js';
import { invoiceInboxOpenFor } from './review.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-1490 (epic MUT-1402, MUT-1444 plan decisions 5-6): the two writes To review adds, hosted only (files are copied
 * inside the bucket) and behind REVIEW_INBOX with the read model.
 *
 *   POST /v1/review/{itemId}/route   change what an item is (direction, kind) or which profile it is on, without uploading again
 *   POST /v1/review/confirm          confirm clean items together, each through its own source's approval
 */
export const REVIEW_ACTION_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/review/:itemId/route', 'POST /v1/review/confirm']);

export interface ReviewActionOptions {
  storage: AttachmentStorage;
  urlTtlSeconds: number;
  scanning: boolean;
  /** The receipts library is on (RECEIPTS_LIBRARY). */
  receiptsLibrary: boolean;
  invoiceInbox: InvoiceInboxDoor;
}

const TAG = ['To review'];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const changed = (currentVersion: number) => new ApiError('CONFLICT', 'This item changed since you read it; re-read it', { reason: 'REVIEW_ITEM_CHANGED', currentVersion });

type Confirm = z.infer<typeof ReviewConfirmRequestSchema>['items'][number];
type ConfirmResult = z.infer<typeof ReviewConfirmResponseSchema>['results'][number];

export function reviewActionRoutes(store: LedgerStore, rawStore: LedgerStore, options: ReviewActionOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  // The copies are written on the unguarded store: the read-job writes (`finishRead`) and the target profile's rows are not the
  // request's own profile. Every permission was checked on the guarded `store` first (the item's read, the gate, `writableTarget`).
  const deps = { store: rawStore, storage: options.storage, scanning: options.scanning };
  const receiptDeps: ReceiptDeps = { store, storage: options.storage, urlTtlSeconds: options.urlTtlSeconds, reading: null };

  function receiptActor(c: Context<AppEnv>): ReceiptActor {
    const { organization, user } = sessionAuth(c);
    return { organization, userId: user.id, requestId: c.get('requestId'), now: c.get('now')(), audit: receiptAudit(store, { organizationId: organization.id, userId: user.id, requestId: c.get('requestId') }), usage: requestUsage(store, c, organization), canUpgrade: c.get('planCheckout') };
  }

  /** The invoice inbox for this caller: its door, then its own gate (kind of profile, owner, payments:write); 404 where it is closed. */
  async function invoiceGate(c: Context<AppEnv>) {
    if (!(await invoiceInboxOpenFor(store, sessionAuth(c).user.id, options.invoiceInbox))) throw new ApiError('NOT_FOUND', 'Not found');
    return invoiceInboxProfileOf(c, true);
  }

  async function audit(c: Context<AppEnv>, action: string, entityId: string, metadata: Record<string, string | boolean | null>) {
    const { organization, user } = sessionAuth(c);
    await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: 'review_item', entityId, metadata, requestId: c.get('requestId') });
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/review/{itemId}/route',
      tags: TAG,
      summary: 'Change what a To-review item is, or which profile it is on, without uploading it again',
      description:
        'A receipt to IN becomes an invoice copy; an invoice copy to OUT becomes a receipt; either to another profile of yours. One change per request (422 ROUTE_ONE_CHANGE). The file is copied once inside the bucket, what was read and what you corrected travel, the old record leaves, and the scan is never counted again. If-Match is the item\'s `version`: 409 REVIEW_ITEM_CHANGED when it moved (`details.currentVersion`). A receipt to an invoice copy follows the invoice inbox\'s own gate (its refusals as they are); an invoice copy to OUT needs the receipts library. Statements, entries and batches cannot be routed (409 REVIEW_ITEM_NOT_ROUTABLE). Answers the new row.',
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'review.route'), ifMatch()] as const,
      request: { params: ReviewItemIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(ReviewRouteRequestSchema) },
      responses: { 200: { description: 'Routed', content: { 'application/json': { schema: ReviewItemSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const itemId = c.req.valid('param').itemId;
      const body = c.req.valid('json');
      const version = c.get('expectedVersion');
      const now = c.get('now')();
      const found = sourceOfId(itemId);
      if (!found || (found.source.prefix !== 'receipt' && found.source.prefix !== 'invoice')) throw new ApiError('CONFLICT', 'This item cannot be routed', { reason: 'REVIEW_ITEM_NOT_ROUTABLE' });
      const toOther = body.profileId !== undefined && body.profileId !== organization.id;
      if (body.profileId === organization.id && !body.direction && !body.kind) throw new ApiError('VALIDATION_FAILED', 'The item is already on this profile', { reason: 'SAME_PROFILE' });
      // MUT-1421: a kind that keeps the direction (a receipt, a bill, a tax invoice: money out) is a field edit on the same receipt, not a move.
      const documentKind = body.kind === 'RECEIPT' || body.kind === 'BILL' || body.kind === 'TAX_INVOICE' || body.kind === 'CREDIT_NOTE' ? body.kind : undefined;
      if (body.kind && body.kind !== 'INVOICE_COPY' && !documentKind) throw new ApiError('CONFLICT', 'That kind cannot be set', { reason: 'KIND_NOT_SUPPORTED' });
      if (documentKind && documentKind !== 'RECEIPT' && found.source.prefix !== 'receipt') throw new ApiError('CONFLICT', 'That kind cannot be set on money in', { reason: 'KIND_NOT_SUPPORTED' });
      const direction = body.direction ?? (body.kind === 'INVOICE_COPY' ? 'IN' : body.kind === 'RECEIPT' && found.source.prefix === 'invoice' ? 'OUT' : undefined);
      const kindEdit = found.source.prefix === 'receipt' && documentKind !== undefined && !body.direction && !toOther;
      if (body.direction && body.kind && direction !== body.direction) throw new ApiError('VALIDATION_FAILED', 'direction and kind disagree', { reason: 'DIRECTION_KIND_MISMATCH' });
      if (!direction && !toOther && !kindEdit) throw new ApiError('VALIDATION_FAILED', 'Nothing to change', { reason: 'NOTHING_TO_ROUTE' });
      if (direction && toOther) throw new ApiError('VALIDATION_FAILED', 'Change the direction or the profile, not both at once', { reason: 'ROUTE_ONE_CHANGE' });
      const actor = { organization, userId: user.id, now };

      let made: ReviewItem;
      let from: string;
      let to: string;
      if (found.source.prefix === 'receipt') {
        if (!options.receiptsLibrary) throw new ApiError('NOT_FOUND', 'Not found');
        const receipt = await store.expenseReceipts.getById(organization.id, found.uuid);
        if (!receipt) throw new ApiError('NOT_FOUND', 'No such item');
        if (receipt.filingStatus !== 'TO_REVIEW' || receipt.status !== 'READY') throw changed(receipt.version);
        if (receipt.version !== version) throw changed(receipt.version);
        if (kindEdit) {
          const edited = await store.expenseReceipts.setDocumentKind(organization.id, receipt.id, version, documentKind!);
          if (edited.kind === 'stale') throw changed(edited.record.version);
          if (edited.kind !== 'updated') throw new ApiError('NOT_FOUND', 'No such item');
          made = receiptItem(edited.record);
          [from, to] = [receiptItem(receipt).kind, receiptItem(edited.record).kind];
        } else if (toOther) {
          const moved = await moveLibraryReceipt(receiptDeps, receiptActor(c), receipt.id, body.profileId!, { billingGate: c.get('billingGate') === true, reportError: c.get('reportError') });
          made = receiptItem(moved.receipt);
          [from, to] = ['RECEIPT', 'RECEIPT'];
        } else if (direction === 'IN') {
          await invoiceGate(c);
          made = invoiceItem(await receiptToInvoiceCopy(deps, actor, receipt));
          [from, to] = ['RECEIPT', 'INVOICE_COPY'];
        } else {
          made = receiptItem(receipt);
          [from, to] = ['RECEIPT', 'RECEIPT'];
        }
      } else {
        await invoiceGate(c);
        const record = await store.incomeInvoices.getById(organization.id, found.uuid);
        if (!record || record.status === 'PENDING_UPLOAD') throw new ApiError('NOT_FOUND', 'No such item');
        if (record.status !== 'TO_REVIEW') throw changed(record.version);
        if (record.version !== version) throw changed(record.version);
        if (toOther) {
          const target = await writableTarget(receiptDeps, receiptActor(c), body.profileId!, c.get('billingGate') === true);
          const membership = await store.memberships.find(user.id, target.id);
          if (!invoiceInboxKindAllowed(target) || !ownsProfile(target, user.id, membership?.role ?? null)) throw new ApiError('PROFILE_KIND_NOT_ALLOWED', 'The invoice inbox is for Business profiles you own');
          made = invoiceItem(await invoiceCopyToProfile(deps, actor, record, target));
          [from, to] = ['INVOICE_COPY', 'INVOICE_COPY'];
        } else if (direction === 'OUT') {
          if (!options.receiptsLibrary) throw new ApiError('NOT_FOUND', 'Not found');
          const done = await moveInvoiceToReceipt({ store, storage: options.storage }, { organization, userId: user.id, requestId: c.get('requestId'), now }, record);
          const receipt = await store.expenseReceipts.getById(organization.id, done.receiptId);
          if (!receipt) throw new ApiError('CONFLICT', 'The receipt could not be completed', { reason: 'REROUTE_FAILED' });
          made = receiptItem(receipt);
          [from, to] = ['INVOICE_COPY', 'RECEIPT'];
        } else {
          made = invoiceItem(record);
          [from, to] = ['INVOICE_COPY', 'INVOICE_COPY'];
        }
      }
      await audit(c, 'review.item_rerouted', made.id, { from: itemId, fromKind: from, toKind: to, changedProfile: toOther });
      return c.json(made, 200);
    },
  );

  async function confirmOne(c: Context<AppEnv>, item: Confirm, batchKey: string): Promise<ConfirmResult> {
    const { organization, user } = sessionAuth(c);
    const refused = (reason: NonNullable<ConfirmResult['reason']>, details?: Record<string, unknown>): ConfirmResult => ({ id: item.id, status: 'refused', reason, entry: null, ...(details ? { details } : {}) });
    const found = sourceOfId(item.id);
    if (!found) return refused('NOT_FOUND');
    const now = c.get('now')();
    if (found.source.prefix === 'receipt') {
      if (!options.receiptsLibrary) return refused('NOT_FOUND');
      const receipt: ExpenseReceiptRecord | null = await store.expenseReceipts.getById(organization.id, found.uuid);
      if (!receipt || receipt.status !== 'READY') return refused('NOT_FOUND');
      if (receipt.filingStatus !== 'TO_REVIEW' || receipt.version !== item.version) return refused('REVIEW_ITEM_CHANGED', { currentVersion: receipt.version });
      // A bill (חשבונית עסקה) is not paid yet: it becomes a Bill with its due date and supplier, which a person chooses in its own review.
      if (receipt.documentKind === 'BILL') return refused('REVIEW_ITEM_OPENS_ONLY', { why: 'BILL' });
      // MUT-1799: a supplier's credit note is never a purchase; it opens its own review.
      if (receipt.documentKind === 'CREDIT_NOTE') return refused('REVIEW_ITEM_OPENS_ONLY', { why: 'CREDIT_NOTE' });
      const row = receiptItem(receipt);
      if (row.readState === 'READING' || row.missing.length > 0) return refused('REVIEW_ITEM_INCOMPLETE', { missing: row.missing, readState: row.readState });
      const s = receipt.suggested!;
      const currency = s.currency!.value as Currency;
      const body = {
        occurredOn: s.date!.value,
        amount: formatMoney({ minor: BigInt(s.totalMinor!.value), currency }),
        currency,
        vendor: s.vendorName!.value,
        // MUT-970: what the person filled in wins over what was read.
        ...(receipt.draft?.categoryId ? { categoryId: receipt.draft.categoryId } : s.categoryId?.value ? { categoryId: s.categoryId.value } : {}),
        ...(receipt.draft?.customerId ? { customerId: receipt.draft.customerId } : {}),
      };
      try {
        const done = await approveReceipt({ store, organization, userId: user.id, requestId: c.get('requestId'), now, receiptId: receipt.id, body: body as never, pair: null, notices: c.get('approvalNotices') });
        return { id: item.id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: done.expense.id } };
      } catch (err) {
        if (err instanceof ApiError) return refused('REVIEW_ITEM_REFUSED', { code: err.code, ...(err.details ? { reason: (err.details as { reason?: unknown }).reason } : {}) });
        throw err;
      }
    }
    if (found.source.prefix === 'invoice') {
      try {
        await invoiceGate(c);
      } catch (err) {
        if (err instanceof ApiError) return refused('REVIEW_ITEM_REFUSED', { code: err.code });
        throw err;
      }
      const record: IncomeInvoiceRecord | null = await store.incomeInvoices.getById(organization.id, found.uuid);
      if (!record || record.status === 'PENDING_UPLOAD') return refused('NOT_FOUND');
      if (record.status !== 'TO_REVIEW' || record.version !== item.version) return refused('REVIEW_ITEM_CHANGED', { currentVersion: record.version });
      const row = invoiceItem(record);
      if (record.billToYou) return refused('REVIEW_ITEM_OPENS_ONLY', { why: 'BILL_TO_YOU' });
      if (row.readState === 'READING' || row.missing.length > 0) return refused('REVIEW_ITEM_INCOMPLETE', { missing: row.missing, readState: row.readState });
      const request = approveRequestOf(record);
      if (!request) return refused('REVIEW_ITEM_OPENS_ONLY', { why: 'NEEDS_A_CHOICE', suggested: record.suggestion?.action ?? null });
      const ctx = await approvalContextOf(store, { organization, user, now, requestId: c.get('requestId'), batchKey: `${batchKey}:${record.id}`, requireClean: options.scanning });
      let result;
      try {
        result = await approveItem(ctx, request);
      } catch (err) {
        if (err instanceof LockConflict) return refused('REVIEW_ITEM_REFUSED', { code: 'BUSY' });
        throw err;
      }
      if (result.status !== 'approved') return refused('REVIEW_ITEM_REFUSED', { code: result.reason ?? 'REFUSED', ...(result.details ?? {}) });
      return { id: item.id, status: 'confirmed', reason: null, entry: result.entry ? { kind: result.entry.kind === 'OWED' ? 'OWED' : 'RECEIVED', id: result.entry.id } : null };
    }
    if (found.source.prefix === AGENT_EXPENSE_PREFIX) return confirmAgentExpense(c, item, found.uuid, refused);
    // Statements, unsorted entries and batches open their own review: a person chooses rows, a profile or a client there.
    return refused('REVIEW_ITEM_OPENS_ONLY', { why: found.source.prefix });
  }

  /**
   * MUT-2236 (ADR-708, D5): Confirm on an expense an agent added. Only its own person, in their own session: a delegated
   * call (Malafat acting as the person) is refused, an MCP token never reaches this route (PERSON only), and another
   * member's id answers NOT_FOUND. The row enters the books as it is; the person's approval rule applies from here.
   */
  async function confirmAgentExpense(c: Context<AppEnv>, item: Confirm, expenseId: string, refused: (reason: NonNullable<ConfirmResult['reason']>, details?: Record<string, unknown>) => ConfirmResult): Promise<ConfirmResult> {
    const { organization, user, via } = sessionAuth(c);
    if (via) return refused('REVIEW_ITEM_REFUSED', { code: 'PERSON_ONLY' });
    const expense = await store.expenses.getById(organization.id, expenseId);
    if (!expense || expense.createdByUserId !== user.id) return refused('NOT_FOUND');
    const now = c.get('now')();
    const patch = expense.version === item.version ? await confirmAgentExpensePatch(store, expense, organization, user.id) : null;
    if (!patch) return refused('REVIEW_ITEM_CHANGED', { currentVersion: expense.version });
    try {
      const result = await store.expenses.update(organization.id, expense.id, item.version, patch, now);
      if (result.kind === 'not_found') return refused('NOT_FOUND');
      if (result.kind === 'stale') return refused('REVIEW_ITEM_CHANGED', { currentVersion: result.record.version });
      await c.get('approvalNotices').submitted(organization, result.record, now);
    } catch (err) {
      if (err instanceof ApiError) return refused('REVIEW_ITEM_REFUSED', { code: err.code, ...(err.details ? { reason: (err.details as { reason?: unknown }).reason } : {}) });
      throw err;
    }
    await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.review_confirmed', entityType: 'expense', entityId: expense.id, metadata: { approval: patch.approval ?? null, captureSource: expense.captureSource ?? null }, requestId: c.get('requestId') });
    return { id: item.id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: expense.id } };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/review/confirm',
      tags: TAG,
      summary: 'Confirm clean To-review items together, each through its own approval',
      description: `At most ${MAX_REVIEW_CONFIRMS} items \`{id, version}\`. Each is its own transaction and answers on its own: a receipt is approved into an expense from what it read; an expense an agent added (MUT-2236) enters the books as it is, for its own person only and never on a delegated call; an invoice copy is approved the way its suggestion says (add, attach or settle) with no choice left to make. A row whose \`missing\` is not empty is refused REVIEW_ITEM_INCOMPLETE (\`details.missing\`); a stale version REVIEW_ITEM_CHANGED; statements, unsorted entries, batches and copies that need a choice REVIEW_ITEM_OPENS_ONLY. The same Idempotency-Key answers the same.`,
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'review.confirm')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(ReviewConfirmRequestSchema) },
      responses: { 200: { description: 'Per item', content: { 'application/json': { schema: ReviewConfirmResponseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { items } = c.req.valid('json');
      const batchKey = c.req.valid('header')['idempotency-key'];
      const results: ConfirmResult[] = [];
      for (const item of items) results.push(await confirmOne(c, item, batchKey));
      return c.json({ results, confirmed: results.filter((r) => r.status === 'confirmed').length }, 200);
    },
  );

  return app;
}

/**
 * What an invoice copy's own suggestion would approve with no further choice: add (a new Owed or Received), attach to its one
 * candidate, settle its one candidate Owed. Anything else (a daily total, a credit, a duplicate, a bill) needs a person.
 */
export function approveRequestOf(record: IncomeInvoiceRecord): ApproveItemRequest | null {
  const s = record.suggestion;
  if (!s || s.action === 'add') return { id: record.id, action: 'add' };
  const only = s.candidates.length === 1 ? s.candidates[0]! : null;
  if (s.action === 'attach' && only) return { id: record.id, action: 'attach', entryKind: only.entryKind, entryId: only.entryId };
  if (s.action === 'settle' && only) return { id: record.id, action: 'settle', receivableId: only.entryId };
  return null;
}
