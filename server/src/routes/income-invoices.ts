import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { checkFile, receiptStorageKey, storageKey } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { assertScanRoomFor, scanLimitError } from '../expenses/receipts-compose.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { approveDaily, approveItem, refusedResult, type ApprovalContext, type ApproveItemResult } from '../income-invoices/approve.js';
import { INCOME_INVOICE_DISCARDED, INCOME_INVOICE_EDITED, INCOME_INVOICE_MOVED, INCOME_INVOICE_UNDONE, INCOME_INVOICE_UPLOADED } from '../income-invoices/audit.js';
import { copyOf, dailyGroupOf, dailyGroupTotals, draftOf, editedFieldsOf, effectiveFieldsOf, issuerOf, mergedEdits, rateUnusualOf, type EditedFields } from '../income-invoices/fields.js';
import { invoiceInboxDenied, invoiceInboxGrantOnly, invoiceInboxProfileOf } from '../income-invoices/gate.js';
import { matchedCustomersOf, type MatchedCustomer } from '../income-invoices/matched-customer.js';
import type { InvoiceReader } from '../income-invoices/reading/job.js';
import { issuerPackOf } from '../issuing/issuer-pack.js';
import { suggestionFor } from '../income-invoices/suggest.js';
import type { RateLimiter } from '../rate-limit.js';
import { decodeReceiptCursor, encodeReceiptCursor } from '../receipts/cursor.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import { LockConflict } from '../repositories/memory.js';
import type { IncomeInvoiceCursor, IncomeInvoiceRecord, IncomeInvoiceStatus, JsonObject, LedgerStore, Organization, ReceiptSuggestion, SuggestedField, UsageStamp } from '../repositories/ports.js';
import {
  ApproveIncomeInvoicesRequestSchema,
  ApproveIncomeInvoicesResponseSchema,
  AttachmentDownloadSchema,
  CompleteIncomeInvoiceUploadsRequestSchema,
  CompleteIncomeInvoiceUploadsResponseSchema,
  ErrorEnvelopeSchema,
  IfMatchHeaderSchema,
  IncomeInvoiceCountsSchema,
  DailyTotalParamSchema,
  IncomeInvoiceIdParamSchema,
  UndoDailyTotalResponseSchema,
  IncomeInvoicePageSchema,
  IncomeInvoiceReadJobRequestSchema,
  IncomeInvoiceReadJobResultSchema,
  IncomeInvoiceSchema,
  ListIncomeInvoicesQuerySchema,
  MAX_INCOME_INVOICE_APPROVALS,
  MoveIncomeInvoiceToReceiptsResponseSchema,
  ReceiptDownloadQuerySchema,
  StartIncomeInvoiceUploadsRequestSchema,
  StartIncomeInvoiceUploadsResponseSchema,
  UpdateIncomeInvoiceRequestSchema,
} from '../schemas.js';
import { requestUsage } from '../usage/request.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * MUT-507 (epic MUT-1294, ADR-448): the invoice inbox. A business that issues invoices in its own POS or ERP keeps a
 * copy of each here; each waits To review, is read in the background, and becomes income only when a person approves it
 * (POST …/approve, slice 5).
 *
 *   POST  /v1/income-invoices/uploads             up to 50 files: each a PENDING_UPLOAD item and a signed PUT URL
 *   POST  /v1/income-invoices/uploads/complete    the uploaded ones go To review (a scan each) and are read; per id
 *   GET   /v1/income-invoices                      a page of one status (To review by default) or ALL, with the daily totals
 *   GET   /v1/income-invoices/counts               To review, and how many of them are still being read
 *   GET   /v1/income-invoices/{invoiceId}          one item, its suggestion worked out again
 *   GET   /v1/income-invoices/{invoiceId}/file     a signed URL, once its file is scanned clean
 *   PATCH /v1/income-invoices/{invoiceId}          a person's corrections (If-Match); reading never overwrites them
 *   POST  /v1/income-invoices/{invoiceId}/discard  Discarded; the file goes after 30 days, the scan stays counted
 *   POST  /v1/income-invoices/approve              up to 50: attach, settle, add, credit, skip, and daily totals; per item
 *   POST  /v1/income-invoices/{invoiceId}/move-to-receipts  a supplier's bill, to the receipts library (a copy of its file)
 *   POST  /jobs/v1/income-invoices/read            Cloud Tasks: read one item; no body: the sweep and the cleanup
 *
 * Hosted only (mounted in app.ts outside PORTAL_ROUTES, behind INVOICE_INBOX): the signed-out portal has no files and
 * no OCR. Sessions and device sessions only; a Business profile its owner or co-owner holds (income-invoices/gate.ts).
 * Accountants are not offered it (ACCOUNTANT_EXCLUDED_ROUTES). Nothing a document says is logged or audited.
 */
export const INCOME_INVOICE_READ_JOB_PATH = '/jobs/v1/income-invoices/read';

/** A discarded item's file is kept this long, then the cleanup sweep removes it. */
export const DISCARDED_FILE_RETENTION_MS = 30 * 24 * 60 * 60_000;
/** MUT-509: `status=ALL`, the portal's and the phone's All list: what is or became income, or moved; never discarded. */
export const INCOME_INVOICE_ALL_STATUSES: readonly IncomeInvoiceStatus[] = ['TO_REVIEW', 'APPROVED', 'MOVED'];

/** Unfinished uploads a profile may hold (they are removed after a day) before another start is refused. */
export const MAX_PENDING_INVOICE_UPLOADS = 100;

export interface IncomeInvoiceRouteOptions {
  storage: AttachmentStorage;
  reader: InvoiceReader;
  /** Null: no audience or invoker is configured; the job route answers 503 JOBS_NOT_CONFIGURED. */
  verifier: ReadJobVerifier | null;
  /** The per-person budget for starting uploads (shared with the receipts library's, its own key). */
  uploadLimiter: RateLimiter;
  /** MUT-56: whether files are scanned here; a file is served only once CLEAN when they are. */
  scanning: boolean;
  urlTtlSeconds: number;
  /** MUT-389: the receipts library is on here; move-to-receipts answers 404 otherwise. */
  receiptsLibrary?: boolean;
  /**
   * MUT-1294 (ADR-448 decision 29, INVOICE_INBOX_FOR_ALL): everyone has the inbox. Absent or false: only a person holding
   * the operator's `invoice_inbox` grant; anyone else gets 404, as if the routes were not mounted.
   */
  forAll?: boolean;
  /** MUT-1297 (ADR-458 decision 10): the copies upkeep, run by the same sweep (no new scheduler job). Never throws. */
  upkeep?: () => Promise<unknown>;
}

const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const errorOf = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const TAG = ['Invoice inbox'];

/** MUT-441's wire states of a read: pending while the OCR or the AI read runs. */
function readingOf(r: IncomeInvoiceRecord): 'pending' | 'done' | 'failed' | null {
  if (r.readStatus === 'PENDING' || r.aiReadStatus === 'PENDING') return 'pending';
  if (r.readStatus === 'DONE') return 'done';
  if (r.readStatus === 'FAILED') return 'failed';
  return null;
}

/**
 * An item as the API returns it: the effective fields (`edited ?? read`), never the raw read. MUT-509: with the client
 * approve would use (`matchedCustomersOf`, worked out a page at a time) and the duplicate stored at completion.
 */
export function serializeIncomeInvoice(r: IncomeInvoiceRecord, matchedCustomer: MatchedCustomer) {
  return {
    id: r.id,
    status: r.status,
    version: r.version,
    filename: r.filename,
    mimeType: r.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png',
    sizeBytes: r.sizeBytes,
    uploadBatchId: r.uploadBatchId,
    source: r.source === 'EMAIL' ? ('email' as const) : ('upload' as const),
    createdAt: r.createdAt.toISOString(),
    scanStatus: r.scanStatus,
    reading: readingOf(r),
    readFailReason: r.readFailReason,
    fields: effectiveFieldsOf(r) as z.infer<typeof IncomeInvoiceSchema>['fields'],
    editedFields: editedFieldsOf(r),
    issuer: issuerOf(r),
    billToYou: r.billToYou,
    rateUnusual: rateUnusualOf(r),
    draft: draftOf(r),
    copy: copyOf(r),
    suggestion: r.suggestion,
    matchedCustomer,
    duplicateOf: r.duplicateOf,
    dailyGroup: dailyGroupOf(r),
    outcome: r.outcome,
    approvedAt: r.approvedAt?.toISOString() ?? null,
    discardedAt: r.discardedAt?.toISOString() ?? null,
  };
}

/**
 * MUT-507 review: an item (or a daily total) whose transaction lost a lock race or ran past its limit (LockConflict) was
 * rolled back whole: it is tried once more, then answered refused BUSY, and the items after it still run. Any other
 * error still fails the request (5xx).
 */
async function busyRetried(ids: readonly string[], work: () => Promise<ApproveItemResult[]>): Promise<ApproveItemResult[]> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (err) {
      if (!(err instanceof LockConflict)) throw err;
      if (attempt === 2) return ids.map((id) => refusedResult(id, 'BUSY'));
    }
  }
}

function oidcAuth(verifier: ReadJobVerifier | null): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!verifier) throw new ApiError('JOBS_NOT_CONFIGURED', 'The invoice read job is not configured on this server');
    if (!(await verifier.verify(c.req.header('authorization')))) throw new ApiError('JOB_UNAUTHORIZED', 'Missing or invalid Google OIDC token');
    await next();
  };
}

/** Every To-review item of the profile, for the daily totals (a profile's inbox is small; bounded all the same). */
const DAILY_SCAN_PAGE = 200;
const DAILY_SCAN_MAX = 2_000;

type ApproveBody = z.infer<typeof ApproveIncomeInvoicesRequestSchema>;

/** The request's own shape (422): the count, each id once, and each action's entry. Everything else is per item. */
function assertApprovalShape(items: NonNullable<ApproveBody['items']>, dailyTotals: NonNullable<ApproveBody['dailyTotals']>): void {
  const ids = [...items.map((i) => i.id), ...dailyTotals.flatMap((g) => g.ids)];
  if (ids.length === 0) throw validationError('NOTHING_TO_APPROVE', 'Send at least one item or daily total', { field: 'items' });
  if (ids.length > MAX_INCOME_INVOICE_APPROVALS) throw validationError('TOO_MANY_ITEMS', `At most ${MAX_INCOME_INVOICE_APPROVALS} items in one request`, { field: 'items' });
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw validationError('DUPLICATE_ID', 'Each item at most once in a request', { field: 'items', id });
    seen.add(id);
  }
  items.forEach((item, i) => {
    const needs = item.action === 'attach' ? ['entryKind', 'entryId'] : item.action === 'settle' || item.action === 'credit' ? ['receivableId'] : [];
    for (const field of needs) if ((item as Record<string, unknown>)[field] === undefined) throw validationError('FIELD_REQUIRED', `${item.action} needs ${field}`, { field: `items[${i}].${field}` });
    if (item.customer && item.action !== 'add') throw validationError('FIELD_NOT_ALLOWED', 'customer is for add only', { field: `items[${i}].customer` });
  });
}

/**
 * Move-to-receipts: what was read, as a receipt's suggestion (the person's corrections over the read, each with the
 * read's source where it had one). The issuer of a supplier's bill is the receipt's vendor.
 */
function receiptSuggestionOf(record: IncomeInvoiceRecord): ReceiptSuggestion {
  const read = (record.read ?? {}) as Record<string, unknown>;
  const f = effectiveFieldsOf(record);
  const issuer = issuerOf(record);
  const field = <T>(key: string, value: T | null): SuggestedField<T> | undefined => {
    if (value === null || value === undefined) return undefined;
    const at = read[key] as SuggestedField<unknown> | null | undefined;
    return at && at.value === value ? { value, source: at.source, confidence: at.confidence } : { value, source: at?.source ?? 'ocr', confidence: 1 };
  };
  const party = (read.issuer ?? {}) as { name?: SuggestedField<string> | null; registrationNo?: SuggestedField<string> | null };
  return {
    readerVersion: record.readerVersion ?? 'income-invoice',
    date: field('documentDate', f.documentDate),
    totalMinor: field('grossMinor', f.grossMinor),
    currency: field('currency', f.currency),
    vatMinor: field('vatMinor', f.vatMinor),
    vatRateBasisPoints: field('vatRateBasisPoints', f.vatRateBasisPoints),
    vendorName: issuer.name && party.name ? { ...party.name } : undefined,
    registrationNo: issuer.registrationNo && party.registrationNo ? { ...party.registrationNo } : undefined,
    documentNumber: field('number', f.number),
  };
}

/**
 * A To-review invoice copy becomes a To-review receipt on a copy of its file (MUT-507, MUT-1490): the read and the person's
 * corrections travel as the receipt's suggestion, no second scan is counted (the copy is checked for malware again), and
 * the copy is Moved. The one place that does it: the supplier's bill route and To review's re-route both call it. Storage
 * first, outside any transaction; a failure before the copy is Moved leaves it To review and removes the receipt. `moved` is
 * false when another request had already moved it (the stored receipt is answered).
 */
export async function moveInvoiceToReceipt(
  deps: { store: LedgerStore; storage: AttachmentStorage },
  actor: { organization: Organization; userId: string; requestId: string; now: Date },
  record: IncomeInvoiceRecord,
): Promise<{ invoice: IncomeInvoiceRecord; receiptId: string; moved: boolean }> {
  const { store, storage } = deps;
  const { organization, now } = actor;
  const id = record.id;
  const f = effectiveFieldsOf(record);
  const created = await store.expenseReceipts.create(
    { organizationId: organization.id, expenseId: null, filename: record.filename, mimeType: record.mimeType, sizeBytes: record.sizeBytes, receivedOn: f.documentDate ?? todayFor(organization, now), suggested: receiptSuggestionOf(record), uploadedByUserId: actor.userId, requestId: actor.requestId },
    now,
  );
  const key = receiptStorageKey(organization.id, created.id);
  const receipt = (await store.expenseReceipts.setKey(organization.id, created.id, key)) ?? created;
  // A failure before the item is Moved leaves it To review: the receipt goes, and so does its copy.
  const undo = async () => {
    await store.expenseReceipts.softDelete(organization.id, receipt.id, now).catch(() => undefined);
    await storage.remove(key).catch(() => undefined);
  };
  let moved: Awaited<ReturnType<LedgerStore['incomeInvoices']['markMoved']>>;
  try {
    // Storage first, outside any transaction. A copy is a new object: the receipt is scanned again (PENDING) and,
    // with no read asked and no usage stamp, never read or counted a second time.
    await storage.copy(record.storageKey, key);
    const { generation } = await verifyUploadedObject(storage, { storageKey: key, sizeBytes: record.sizeBytes, mimeType: record.mimeType });
    await store.expenseReceipts.complete(organization.id, receipt.id, now, undefined, null, generation);
    moved = await store.incomeInvoices.markMoved(organization.id, id, receipt.id, now, new Date(now.getTime() + DISCARDED_FILE_RETENTION_MS));
  } catch (err) {
    await undo();
    throw err;
  }
  if (moved.kind !== 'updated') {
    await undo();
    if (moved.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such invoice in the inbox');
    if (moved.kind === 'not_reviewable' && moved.record.status === 'MOVED' && moved.record.outcome?.receiptId) return { invoice: moved.record, receiptId: moved.record.outcome.receiptId, moved: false };
    throw new ApiError('CONFLICT', 'This invoice is no longer To review', { reason: 'NOT_REVIEWABLE', status: moved.record.status });
  }
  return { invoice: moved.record, receiptId: receipt.id, moved: true };
}

/** The context an approval runs in (MUT-507 slice 5): the issuer's payment terms and jurisdiction pack, who and when. Shared by the approve route and To review's bulk confirm (MUT-1490). */
export async function approvalContextOf(
  store: LedgerStore,
  o: { organization: Organization; user: { id: string; locale: ApprovalContext['locale'] }; now: Date; requestId: string; batchKey: string; requireClean: boolean },
): Promise<ApprovalContext> {
  const issuer = await store.issuing.getIssuer(o.organization.id);
  return {
    store,
    organization: o.organization,
    userId: o.user.id,
    locale: o.user.locale,
    now: o.now,
    today: todayFor(o.organization, o.now),
    requestId: o.requestId,
    batchKey: o.batchKey,
    requireClean: o.requireClean,
    issuer: { paymentTermsDays: issuer?.paymentTermsDays ?? null, dealerType: issuer?.dealerType ?? null },
    pack: await issuerPackOf(store, o.organization.id),
    numbersSeen: new Map(),
  };
}

export function incomeInvoiceRoutes(store: LedgerStore, options: IncomeInvoiceRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const { storage, reader } = options;
  app.use(INCOME_INVOICE_READ_JOB_PATH, oidcAuth(options.verifier));
  // MUT-1339: the operator's deny wins over the grant and over INVOICE_INBOX_FOR_ALL.
  const denied = invoiceInboxDenied(store);
  app.use('/v1/income-invoices', denied);
  app.use('/v1/income-invoices/*', denied);
  if (!options.forAll) {
    // The read job is not a person's (MUT-1297: the rule is shared with the copies address's routes).
    const grantOnly = invoiceInboxGrantOnly(store);
    app.use('/v1/income-invoices', grantOnly);
    app.use('/v1/income-invoices/*', grantOnly);
  }

  const gate = (c: Context<AppEnv>, write: boolean): Organization => invoiceInboxProfileOf(c, write);

  function audit(c: Context<AppEnv>, action: string, invoiceId: string, metadata?: JsonObject) {
    const { organization, user } = sessionAuth(c);
    // Ids, names of fields and counts only: nothing the document says.
    return store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: 'income_invoice', entityId: invoiceId, ...(metadata ? { metadata } : {}), requestId: c.get('requestId') });
  }

  /** MUT-509: items as the API returns them, their matched clients read once for all of them. */
  async function serialized(organizationId: string, records: readonly IncomeInvoiceRecord[]) {
    const matched = await matchedCustomersOf(store, organizationId, records, () => issuerPackOf(store, organizationId));
    return records.map((r) => serializeIncomeInvoice(r, matched.get(r.id) ?? null));
  }
  const serializedOne = async (organizationId: string, record: IncomeInvoiceRecord) => (await serialized(organizationId, [record]))[0]!;

  async function mustGet(organizationId: string, id: string): Promise<IncomeInvoiceRecord> {
    const record = await store.incomeInvoices.getById(organizationId, id);
    if (!record || record.status === 'PENDING_UPLOAD') throw new ApiError('NOT_FOUND', 'No such invoice in the inbox');
    return record;
  }

  function notReviewable(record: IncomeInvoiceRecord): ApiError {
    return new ApiError('CONFLICT', 'This invoice is no longer To review', { reason: 'NOT_REVIEWABLE', status: record.status });
  }

  /** The per-person start budget, then the profile's unfinished uploads: a 429 either way, so the key stays free. */
  async function assertUploadBudget(c: Context<AppEnv>, organization: Organization, files: number, now: Date): Promise<void> {
    const { user } = sessionAuth(c);
    const decision = await options.uploadLimiter.check(`income-invoice-upload:${user.id}`, now);
    if (!decision.allowed) {
      c.header('Retry-After', String(decision.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many uploads; try again shortly', { retryAfterSeconds: decision.retryAfterSeconds });
    }
    const pending = await store.incomeInvoices.list(organization.id, { status: 'PENDING_UPLOAD' }, { cursor: null, limit: MAX_PENDING_INVOICE_UPLOADS });
    if (pending.items.length + files > MAX_PENDING_INVOICE_UPLOADS) {
      throw new ApiError('RATE_LIMITED', `This profile already has ${pending.items.length} unfinished uploads; finish them or wait a day`, { reason: 'TOO_MANY_PENDING_UPLOADS' });
    }
  }

  async function signUpload(record: IncomeInvoiceRecord, now: Date) {
    const upload = await storage.signUpload(record.storageKey, { mimeType: record.mimeType, sizeBytes: record.sizeBytes, ttlSeconds: options.urlTtlSeconds, now });
    return { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income-invoices/uploads',
      tags: TAG,
      summary: 'Start uploading invoices issued elsewhere: each a To-review-to-be item and a signed PUT URL (MUT-507)',
      description:
        'Up to 50 files, each a PDF, JPEG or PNG of at most 10 MB. PUT each file’s bytes to its upload.url with upload.headers, then POST …/uploads/complete with the ids. ' +
        'Each finished file counts one scan: 409 PLAN_LIMIT (with `gift: "available"` when the over-cap gift can be taken) when the month’s scans can’t hold them all, and nothing is started. ' +
        `429 past the per-person start budget, or when the profile holds ${MAX_PENDING_INVOICE_UPLOADS} unfinished uploads (reason TOO_MANY_PENDING_UPLOADS); either leaves the Idempotency-Key free. ` +
        'A Business profile its owner or co-owner holds: 403 PROFILE_KIND_NOT_ALLOWED on a Personal profile or a firm.',
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'income-invoices.uploads')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(StartIncomeInvoiceUploadsRequestSchema) },
      responses: {
        201: json('Started', StartIncomeInvoiceUploadsResponseSchema),
        409: errorOf('PLAN_LIMIT'),
        503: errorOf('ATTACHMENTS_NOT_CONFIGURED'),
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const organization = gate(c, true);
      const { user } = sessionAuth(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      body.files.forEach((file, i) => {
        const check = checkFile(file);
        if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`, { field: `files[${i}]` });
      });
      await assertUploadBudget(c, organization, body.files.length, now);
      const stamp = await requestUsage(store, c, organization)();
      await assertScanRoomFor(store, stamp, body.files.length, { now, canUpgrade: c.get('planCheckout') ?? false });
      const records = await store.incomeInvoices.startUploads({
        organizationId: organization.id,
        uploadedByUserId: user.id,
        uploadBatchId: body.uploadBatchId ?? null,
        files: body.files.map((file) => {
          const attachmentId = randomUUID();
          return { id: randomUUID(), attachmentId, storageKey: storageKey(organization.id, attachmentId), filename: file.filename, mimeType: file.mimeType, sizeBytes: file.sizeBytes, contentSha256: file.sha256 };
        }),
        at: now,
      });
      const invoices = await serialized(organization.id, records);
      const items = await Promise.all(records.map(async (record, i) => ({ invoice: invoices[i]!, upload: await signUpload(record, now) })));
      return c.json({ items }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income-invoices/uploads/complete',
      tags: TAG,
      summary: 'Finish uploads: each uploaded file goes To review, counts one scan, and is read in the background (MUT-507)',
      description:
        'Answers per id. `ready`: To review and being read (also for an id finished before: a retry never counts a second scan). ' +
        '`refused` with a reason: PLAN_LIMIT when the month’s scans ran out partway (`limit` carries the refusal’s details; the item stays unfinished and is removed after a day), ' +
        'UPLOAD_INCOMPLETE or UPLOAD_MISMATCH when no object matches what was declared yet, NOT_FOUND. The same file already on the profile is kept and flagged `duplicateOf` (also stored on the item, MUT-509).',
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'income-invoices.complete')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CompleteIncomeInvoiceUploadsRequestSchema) },
      responses: { 200: json('Per id', CompleteIncomeInvoiceUploadsResponseSchema), 503: errorOf('ATTACHMENTS_NOT_CONFIGURED'), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, true);
      const now = c.get('now')();
      const ids = [...new Set(c.req.valid('json').ids)];
      const usage = requestUsage(store, c, organization);
      let stamp: UsageStamp | null = null;
      let limit: Record<string, unknown> | undefined;
      type Result = Omit<z.infer<typeof CompleteIncomeInvoiceUploadsResponseSchema>['results'][number], 'invoice'> & { record: IncomeInvoiceRecord | null };
      const refused = (id: string, reason: NonNullable<Result['reason']>): Result => ({ id, status: 'refused', reason, duplicateOf: null, record: null });
      const ready = (record: IncomeInvoiceRecord): Result => ({ id: record.id, status: 'ready', reason: null, duplicateOf: record.duplicateOf, record });
      const results: Result[] = [];
      for (const id of ids) {
        const record = await store.incomeInvoices.getById(organization.id, id);
        if (!record) {
          results.push(refused(id, 'NOT_FOUND'));
          continue;
        }
        if (record.status !== 'PENDING_UPLOAD') {
          results.push(ready(record));
          continue;
        }
        let generation: string | null;
        try {
          // Storage first, outside any transaction: no network I/O under a database lock.
          ({ generation } = await verifyUploadedObject(storage, record));
        } catch (err) {
          const reason = err instanceof ApiError ? (err.details as { reason?: string } | undefined)?.reason : undefined;
          if (reason === 'UPLOAD_INCOMPLETE' || reason === 'UPLOAD_MISMATCH') {
            results.push(refused(id, reason));
            continue;
          }
          throw err;
        }
        stamp ??= await usage();
        const done = await store.incomeInvoices.complete({ organizationId: organization.id, id, at: now, generation, usage: stamp });
        if (done.kind === 'not_found') results.push(refused(id, 'NOT_FOUND'));
        else if (done.kind === 'plan_limit') {
          results.push(refused(id, 'PLAN_LIMIT'));
          limit = (scanLimitError(stamp, { now, canUpgrade: c.get('planCheckout') ?? false }, done.used, done.cap).details ?? {}) as Record<string, unknown>;
        } else if (done.kind === 'already') results.push(ready(done.record));
        else {
          await audit(c, INCOME_INVOICE_UPLOADED, id, { sizeBytes: done.record.sizeBytes, ...(done.duplicateOf ? { duplicateOf: done.duplicateOf } : {}) });
          await reader.requested(done.record);
          results.push({ ...ready(done.record), duplicateOf: done.duplicateOf });
        }
      }
      // MUT-509: serialized together, so the matched clients are read once for the whole request.
      const records = results.flatMap((r) => (r.record ? [r.record] : []));
      const invoices = new Map((await serialized(organization.id, records)).map((invoice) => [invoice.id, invoice]));
      const answered = results.map(({ record, ...rest }) => ({ ...rest, invoice: record ? invoices.get(record.id)! : null }));
      return c.json({ results: answered, ...(limit ? { limit: limit as z.infer<typeof CompleteIncomeInvoiceUploadsResponseSchema>['limit'] } : {}) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/income-invoices',
      tags: TAG,
      summary: 'The inbox: one status, or ALL, newest first, with the totals of the day groups on the page (MUT-507, MUT-509)',
      description:
        'To review by default. `ALL` (MUT-509): To review, Approved and Moved together, never Discarded, in the same order and paging. ' +
        'Each item carries its fields as the person sees them, whether it is still being read, the stored suggestion, the client approve would use (`matchedCustomer`), the earlier copy of the same file (`duplicateOf`) and, for a walk-in sale, its `dailyGroup`; `dailyGroups` totals each group over every To-review item.',
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      request: { query: ListIncomeInvoicesQuerySchema },
      responses: { 200: json('A page', IncomeInvoicePageSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, false);
      const q = c.req.valid('query');
      const status = q.status === 'ALL' ? INCOME_INVOICE_ALL_STATUSES : q.status;
      const page = await store.incomeInvoices.list(organization.id, { status }, { limit: q.limit, cursor: q.cursor ? decodeReceiptCursor(q.cursor) : null });
      const keys = new Set(page.items.map(dailyGroupOf).filter((key): key is string => key !== null));
      const [dailyGroups, items] = await Promise.all([keys.size > 0 ? allToReview(organization.id).then((all) => dailyGroupTotals(all, keys)) : [], serialized(organization.id, page.items)]);
      return c.json(
        { items, nextCursor: page.nextCursor ? encodeReceiptCursor(page.nextCursor) : null, dailyGroups: dailyGroups as z.infer<typeof IncomeInvoicePageSchema>['dailyGroups'] },
        200,
      );
    },
  );

  async function allToReview(organizationId: string): Promise<IncomeInvoiceRecord[]> {
    const all: IncomeInvoiceRecord[] = [];
    let cursor: IncomeInvoiceCursor | null = null;
    do {
      const page = await store.incomeInvoices.list(organizationId, { status: 'TO_REVIEW' }, { cursor, limit: DAILY_SCAN_PAGE });
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && all.length < DAILY_SCAN_MAX);
    return all;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/income-invoices/counts',
      tags: TAG,
      summary: 'How many invoices wait To review, and how many of them are still being read (MUT-507)',
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      responses: { 200: json('Counts', IncomeInvoiceCountsSchema), ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, false);
      return c.json(await store.incomeInvoices.counts(organization.id), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/income-invoices/{invoiceId}',
      tags: TAG,
      summary: 'One inbox item, its suggestion worked out again (MUT-507)',
      description: 'A To-review item that is read gets fresh candidates (the stored suggestion may be older than an entry added since). Nothing is written.',
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      request: { params: IncomeInvoiceIdParamSchema },
      responses: { 200: json('The item', IncomeInvoiceSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, false);
      const record = await mustGet(organization.id, c.req.valid('param').invoiceId);
      const fresh = record.status === 'TO_REVIEW' && record.readStatus === 'DONE' ? await suggestionFor(store, record, todayFor(organization, c.get('now')())) : record.suggestion;
      return c.json(await serializedOne(organization.id, { ...record, suggestion: fresh }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/income-invoices/{invoiceId}/file',
      tags: TAG,
      summary: 'A short-lived signed URL for an inbox item’s file, once scanned clean (MUT-507)',
      description: '422 ATTACHMENT_NOT_READY (with `scanStatus`) until the file is checked; 404 once a discarded item’s file was removed. `disposition=inline` displays it.',
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      request: { params: IncomeInvoiceIdParamSchema, query: ReceiptDownloadQuerySchema },
      responses: { 200: json('Signed URL', AttachmentDownloadSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, false);
      const record = await mustGet(organization.id, c.req.valid('param').invoiceId);
      if (!record.storageKey) throw new ApiError('NOT_FOUND', 'This file was removed', { reason: 'FILE_REMOVED' });
      if (options.scanning && record.scanStatus !== 'CLEAN') throw validationError('ATTACHMENT_NOT_READY', 'The file has not been checked yet', { scanStatus: record.scanStatus });
      const signed = await storage.signDownload(record.storageKey, { filename: record.filename, mimeType: record.mimeType, ttlSeconds: options.urlTtlSeconds, now: c.get('now')(), disposition: c.req.valid('query').disposition, generation: record.objectGeneration });
      return c.json({ url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: record.filename, mimeType: record.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/income-invoices/{invoiceId}',
      tags: TAG,
      summary: 'Correct what was read (If-Match on `version`) (MUT-507)',
      description: 'Only the fields sent change (null clears one), laid over earlier corrections. A later read never overwrites them. 409 CONFLICT NOT_REVIEWABLE once the item is no longer To review.',
      security: PERSON,
      middleware: [requireScope('payments:write'), ifMatch()] as const,
      request: { params: IncomeInvoiceIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateIncomeInvoiceRequestSchema) },
      responses: { 200: json('Updated', IncomeInvoiceSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, true);
      const id = c.req.valid('param').invoiceId;
      const sent = c.req.valid('json') as EditedFields;
      const current = await mustGet(organization.id, id);
      const result = await store.incomeInvoices.saveEdited(organization.id, id, c.get('expectedVersion'), mergedEdits(current.edited, sent), c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such invoice in the inbox');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      if (result.kind === 'not_reviewable') throw notReviewable(result.record);
      await audit(c, INCOME_INVOICE_EDITED, id, { fields: Object.keys(sent).sort() });
      return c.json(await serializedOne(organization.id, result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income-invoices/{invoiceId}/discard',
      tags: TAG,
      summary: 'Discard an inbox item (MUT-507)',
      description: 'Discarded at once; its file is removed after 30 days. The scan it took stays counted. Discarding again answers the same. 409 CONFLICT NOT_REVIEWABLE once approved or moved.',
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'income-invoices.discard')] as const,
      request: { params: IncomeInvoiceIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: json('Discarded', IncomeInvoiceSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, true);
      const id = c.req.valid('param').invoiceId;
      const now = c.get('now')();
      const before = await mustGet(organization.id, id);
      const result = await store.incomeInvoices.discard(organization.id, id, now, new Date(now.getTime() + DISCARDED_FILE_RETENTION_MS));
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such invoice in the inbox');
      if (result.kind === 'not_reviewable') throw notReviewable(result.record);
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      if (before.status !== 'DISCARDED') await audit(c, INCOME_INVOICE_DISCARDED, id);
      return c.json(await serializedOne(organization.id, result.record), 200);
    },
  );

  // ---- Slice 5: approve, and move a supplier's bill to receipts ----------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income-invoices/approve',
      tags: TAG,
      summary: 'Approve inbox invoices into income, one or many; each answered on its own (MUT-507)',
      description:
        `At most ${MAX_INCOME_INVOICE_APPROVALS} items, single items and daily totals’ ids together. Each item, and each daily total, is its own transaction, so one refusal never stops the rest. ` +
        'attach links the document to an existing Owed or Received; settle records the Received a receipt for an earlier tax invoice pays; add records an Owed (a tax invoice: due on the document’s due date, else the issuer’s payment terms, else the 15th of next month) or a paid Owed (an invoice-receipt or a receipt) with the document’s own net, VAT and rate; credit credits an open Owed by a credit note. ' +
        'A daily total records a day’s walk-in sales of one currency (its receipts, or its Z report) as one paid Owed under the walk-in client. ' +
        'Only a file scanned clean is approved (NOT_SCANNED). An item approved before answers `approved` with its stored outcome. The same Idempotency-Key answers the same.',
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'income-invoices.approve')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(ApproveIncomeInvoicesRequestSchema) },
      responses: { 200: json('Per item', ApproveIncomeInvoicesResponseSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, true);
      const { user } = sessionAuth(c);
      const body = c.req.valid('json');
      const items = body.items ?? [];
      const dailyTotals = body.dailyTotals ?? [];
      assertApprovalShape(items, dailyTotals);
      const now = c.get('now')();
      const ctx = await approvalContextOf(store, { organization, user, now, requestId: c.get('requestId'), batchKey: c.req.valid('header')['idempotency-key'], requireClean: options.scanning });
      const results: ApproveItemResult[] = [];
      for (const item of items) results.push(...(await busyRetried([item.id], async () => [await approveItem(ctx, item)])));
      for (const group of dailyTotals) results.push(...(await busyRetried([...new Set(group.ids)], () => approveDaily(ctx, group))));
      return c.json({ results: results as z.infer<typeof ApproveIncomeInvoicesResponseSchema>['results'], approved: results.filter((r) => r.status === 'approved').length }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income-invoices/daily-totals/{receivableId}/undo',
      tags: TAG,
      summary: 'Take a daily total back to To review (MUT-2793)',
      description:
        'All or nothing: the payment is reversed as an undone capture, the Owed is deleted, the files leave both entries and every receipt of the total is To review again. '
        + 'A repeat answers the same and writes nothing. 409 CONFLICT ENTRY_CHANGED once the Owed or its payment was changed, credited, written off or matched to a statement; INVOICED once a document or an invoice stands for it; 409 PERIOD_CLOSED in a closed month. 404 for an entry that is no daily total.',
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'income-invoices.undo-daily')] as const,
      request: { params: DailyTotalParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: json('Its receipts, To review again', UndoDailyTotalResponseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, true);
      const { user } = sessionAuth(c);
      const { receivableId } = c.req.valid('param');
      const base = { organizationId: organization.id, actorType: 'USER' as const, actorId: user.id, requestId: c.get('requestId') };
      const result = await store.incomeInvoiceApprovals.undoDaily({
        organizationId: organization.id,
        receivableId,
        at: c.get('now')(),
        audit: ({ invoiceIds, paymentId }) => invoiceIds.map((id) => ({ ...base, action: INCOME_INVOICE_UNDONE, entityType: 'income_invoice', entityId: id, metadata: { receivableId, paymentId } })),
      });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such daily total');
      if (result.kind === 'refused') throw new ApiError('CONFLICT', result.reason === 'INVOICED' ? 'This total has an invoice now' : 'This total was changed since', { reason: result.reason });
      const invoices = [];
      for (const record of result.records) invoices.push(await serializedOne(organization.id, record));
      return c.json({ invoices }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income-invoices/{invoiceId}/move-to-receipts',
      tags: TAG,
      summary: 'Move a supplier’s bill from the inbox to the receipts library (MUT-507)',
      description:
        'For an item read as issued to this business (`billToYou`): a To-review receipt on a copy of its file, with what was read carried over, and no second scan counted (the copy is checked for malware again). The item is then Moved; its file goes after 30 days. ' +
        'Moving again answers the same. 409 CONFLICT NOT_BILL_TO_YOU for anything else, NOT_REVIEWABLE once approved or discarded. 404 where the receipts library is off.',
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'income-invoices.move-to-receipts')] as const,
      request: { params: IncomeInvoiceIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: json('Moved', MoveIncomeInvoiceToReceiptsResponseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      if (!options.receiptsLibrary) throw new ApiError('NOT_FOUND', 'Not found');
      const organization = gate(c, true);
      const { user } = sessionAuth(c);
      const id = c.req.valid('param').invoiceId;
      const now = c.get('now')();
      const record = await mustGet(organization.id, id);
      if (record.status === 'MOVED' && record.outcome?.receiptId) return c.json({ invoice: await serializedOne(organization.id, record), receiptId: record.outcome.receiptId }, 200);
      if (record.status !== 'TO_REVIEW') throw notReviewable(record);
      if (!record.billToYou) throw new ApiError('CONFLICT', 'Only a bill issued to this business moves to receipts', { reason: 'NOT_BILL_TO_YOU' });
      if (options.scanning && record.scanStatus === 'INFECTED') throw new ApiError('CONFLICT', 'This file did not pass the malware check', { reason: 'FILE_INFECTED' });

      const done = await moveInvoiceToReceipt({ store, storage }, { organization, userId: user.id, requestId: c.get('requestId'), now }, record);
      if (done.moved) await audit(c, INCOME_INVOICE_MOVED, id, { receiptId: done.receiptId });
      return c.json({ invoice: await serializedOne(organization.id, done.invoice), receiptId: done.receiptId }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: INCOME_INVOICE_READ_JOB_PATH,
      tags: TAG,
      summary: 'Read one inbox item (Cloud Tasks), or sweep and clean up (Cloud Scheduler) (MUT-507)',
      description:
        'With `{invoiceId, phase: "ai"}`: the AI read of an item whose OCR read ended (a task of its own). '
        + 'With `{invoiceId}`: claim the read for 90 s, read the file on the OCR service, store what it says and the suggestion. ' +
        'With no body: ask again for reads whose claim lapsed, give up on those past 3 tries or 30 minutes, remove the files of discarded and moved items past their 30 days, and remove uploads never finished in a day. ' +
        'MUT-1297: also the invoice copies\' upkeep (stuck emails filed again, held ones filed while there is room or expired after 31 days, rows dropped after 30). ' +
        'Google OIDC only.',
      security: [{ googleOidc: [] }],
      request: { body: { required: false, content: { 'application/json': { schema: IncomeInvoiceReadJobRequestSchema } } } },
      responses: {
        200: json('An end state, or the sweep ran', IncomeInvoiceReadJobResultSchema),
        401: errorOf('JOB_UNAUTHORIZED'),
        422: errorOf('VALIDATION_FAILED'),
        503: { description: 'retry: the OCR service timed out or is unavailable; or JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: IncomeInvoiceReadJobResultSchema.or(ErrorEnvelopeSchema) } } },
      },
    }),
    async (c) => {
      const raw = (await c.req.text()).trim();
      if (raw === '') {
        const swept = await reader.sweep();
        if (options.upkeep) await options.upkeep();
        return c.json({ status: 'swept' as const, ...swept }, 200);
      }
      const rule = 'The body must be {"invoiceId": "<uuid>"} or empty';
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new ApiError('VALIDATION_FAILED', rule);
      }
      const body = IncomeInvoiceReadJobRequestSchema.safeParse(parsed);
      if (!body.success) throw new ApiError('VALIDATION_FAILED', rule);
      const status = body.data.phase === 'ai' ? await reader.readAi(body.data.invoiceId) : await reader.readOne(body.data.invoiceId);
      return status === 'retry' ? c.json({ status }, 503) : c.json({ status }, 200);
    },
  );

  return app;
}
