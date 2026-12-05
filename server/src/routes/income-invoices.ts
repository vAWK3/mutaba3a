import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { checkFile, storageKey } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { assertScanRoomFor, scanLimitError } from '../expenses/receipts-compose.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { INCOME_INVOICE_DISCARDED, INCOME_INVOICE_EDITED, INCOME_INVOICE_UPLOADED } from '../income-invoices/audit.js';
import { dailyGroupOf, dailyGroupTotals, editedFieldsOf, effectiveFieldsOf, issuerOf, mergedEdits, rateUnusualOf, type EditedFields } from '../income-invoices/fields.js';
import { invoiceInboxProfileOf } from '../income-invoices/gate.js';
import type { InvoiceReader } from '../income-invoices/reading/job.js';
import { suggestionFor } from '../income-invoices/suggest.js';
import type { RateLimiter } from '../rate-limit.js';
import { decodeReceiptCursor, encodeReceiptCursor } from '../receipts/cursor.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import type { IncomeInvoiceCursor, IncomeInvoiceRecord, JsonObject, LedgerStore, Organization, UsageStamp } from '../repositories/ports.js';
import {
  AttachmentDownloadSchema,
  CompleteIncomeInvoiceUploadsRequestSchema,
  CompleteIncomeInvoiceUploadsResponseSchema,
  ErrorEnvelopeSchema,
  IfMatchHeaderSchema,
  IncomeInvoiceCountsSchema,
  IncomeInvoiceIdParamSchema,
  IncomeInvoicePageSchema,
  IncomeInvoiceReadJobRequestSchema,
  IncomeInvoiceReadJobResultSchema,
  IncomeInvoiceSchema,
  ListIncomeInvoicesQuerySchema,
  ReceiptDownloadQuerySchema,
  StartIncomeInvoiceUploadsRequestSchema,
  StartIncomeInvoiceUploadsResponseSchema,
  UpdateIncomeInvoiceRequestSchema,
} from '../schemas.js';
import { requestUsage } from '../usage/request.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * MUT-507 (epic MUT-1294, ADR-446): the invoice inbox. A business that issues invoices in its own POS or ERP keeps a
 * copy of each here; each waits To review, is read in the background, and becomes income only when a person approves it
 * (POST …/approve, slice 5).
 *
 *   POST  /v1/income-invoices/uploads             up to 50 files: each a PENDING_UPLOAD item and a signed PUT URL
 *   POST  /v1/income-invoices/uploads/complete    the uploaded ones go To review (a scan each) and are read; per id
 *   GET   /v1/income-invoices                      a page of one status (To review by default), with the daily totals
 *   GET   /v1/income-invoices/counts               To review, and how many of them are still being read
 *   GET   /v1/income-invoices/{invoiceId}          one item, its suggestion worked out again
 *   GET   /v1/income-invoices/{invoiceId}/file     a signed URL, once its file is scanned clean
 *   PATCH /v1/income-invoices/{invoiceId}          a person's corrections (If-Match); reading never overwrites them
 *   POST  /v1/income-invoices/{invoiceId}/discard  Discarded; the file goes after 30 days, the scan stays counted
 *   POST  /jobs/v1/income-invoices/read            Cloud Tasks: read one item; no body: the sweep and the cleanup
 *
 * Hosted only (mounted in app.ts outside PORTAL_ROUTES, behind INVOICE_INBOX): the signed-out portal has no files and
 * no OCR. Sessions and device sessions only; a Business profile its owner or co-owner holds (income-invoices/gate.ts).
 * Accountants are not offered it (ACCOUNTANT_EXCLUDED_ROUTES). Nothing a document says is logged or audited.
 */
export const INCOME_INVOICE_READ_JOB_PATH = '/jobs/v1/income-invoices/read';

/** A discarded item's file is kept this long, then the cleanup sweep removes it. */
export const DISCARDED_FILE_RETENTION_MS = 30 * 24 * 60 * 60_000;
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

/** An item as the API returns it: the effective fields (`edited ?? read`), never the raw read. */
export function serializeIncomeInvoice(r: IncomeInvoiceRecord) {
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
    suggestion: r.suggestion,
    dailyGroup: dailyGroupOf(r),
    outcome: r.outcome,
    approvedAt: r.approvedAt?.toISOString() ?? null,
    discardedAt: r.discardedAt?.toISOString() ?? null,
  };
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

export function incomeInvoiceRoutes(store: LedgerStore, options: IncomeInvoiceRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const { storage, reader } = options;
  app.use(INCOME_INVOICE_READ_JOB_PATH, oidcAuth(options.verifier));

  const gate = (c: Context<AppEnv>, write: boolean): Organization => invoiceInboxProfileOf(c, write);

  function audit(c: Context<AppEnv>, action: string, invoiceId: string, metadata?: JsonObject) {
    const { organization, user } = sessionAuth(c);
    // Ids, names of fields and counts only: nothing the document says.
    return store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: 'income_invoice', entityId: invoiceId, ...(metadata ? { metadata } : {}), requestId: c.get('requestId') });
  }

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
      const items = await Promise.all(records.map(async (record) => ({ invoice: serializeIncomeInvoice(record), upload: await signUpload(record, now) })));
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
        'UPLOAD_INCOMPLETE or UPLOAD_MISMATCH when no object matches what was declared yet, NOT_FOUND. The same file already on the profile is kept and flagged `duplicateOf`.',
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
      type Result = z.infer<typeof CompleteIncomeInvoiceUploadsResponseSchema>['results'][number];
      const refused = (id: string, reason: NonNullable<Result['reason']>): Result => ({ id, status: 'refused', reason, duplicateOf: null, invoice: null });
      const results: Result[] = [];
      for (const id of ids) {
        const record = await store.incomeInvoices.getById(organization.id, id);
        if (!record) {
          results.push(refused(id, 'NOT_FOUND'));
          continue;
        }
        if (record.status !== 'PENDING_UPLOAD') {
          results.push({ id, status: 'ready', reason: null, duplicateOf: null, invoice: serializeIncomeInvoice(record) });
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
        } else if (done.kind === 'already') results.push({ id, status: 'ready', reason: null, duplicateOf: null, invoice: serializeIncomeInvoice(done.record) });
        else {
          await audit(c, INCOME_INVOICE_UPLOADED, id, { sizeBytes: done.record.sizeBytes, ...(done.duplicateOf ? { duplicateOf: done.duplicateOf } : {}) });
          await reader.requested(done.record);
          results.push({ id, status: 'ready', reason: null, duplicateOf: done.duplicateOf, invoice: serializeIncomeInvoice(done.record) });
        }
      }
      return c.json({ results, ...(limit ? { limit: limit as z.infer<typeof CompleteIncomeInvoiceUploadsResponseSchema>['limit'] } : {}) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/income-invoices',
      tags: TAG,
      summary: 'The inbox: one status, newest first, with the totals of the day groups on the page (MUT-507)',
      description: 'To review by default. Each item carries its fields as the person sees them, whether it is still being read, the stored suggestion and, for a walk-in sale, its `dailyGroup`; `dailyGroups` totals each group over every To-review item.',
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      request: { query: ListIncomeInvoicesQuerySchema },
      responses: { 200: json('A page', IncomeInvoicePageSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = gate(c, false);
      const q = c.req.valid('query');
      const page = await store.incomeInvoices.list(organization.id, { status: q.status }, { limit: q.limit, cursor: q.cursor ? decodeReceiptCursor(q.cursor) : null });
      const keys = new Set(page.items.map(dailyGroupOf).filter((key): key is string => key !== null));
      const dailyGroups = keys.size > 0 ? dailyGroupTotals(await allToReview(organization.id), keys) : [];
      return c.json(
        { items: page.items.map(serializeIncomeInvoice), nextCursor: page.nextCursor ? encodeReceiptCursor(page.nextCursor) : null, dailyGroups: dailyGroups as z.infer<typeof IncomeInvoicePageSchema>['dailyGroups'] },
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
      return c.json(serializeIncomeInvoice({ ...record, suggestion: fresh }), 200);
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
      return c.json(serializeIncomeInvoice(result.record), 200);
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
      return c.json(serializeIncomeInvoice(result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: INCOME_INVOICE_READ_JOB_PATH,
      tags: TAG,
      summary: 'Read one inbox item (Cloud Tasks), or sweep and clean up (Cloud Scheduler) (MUT-507)',
      description:
        'With `{invoiceId}`: claim the read for 90 s, read the file on the OCR service, store what it says and the suggestion. ' +
        'With no body: ask again for reads whose claim lapsed, give up on those past 3 tries or 30 minutes, remove the files of discarded and moved items past their 30 days, and remove uploads never finished in a day. ' +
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
      if (raw === '') return c.json({ status: 'swept' as const, ...(await reader.sweep()) }, 200);
      const rule = 'The body must be {"invoiceId": "<uuid>"} or empty';
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new ApiError('VALIDATION_FAILED', rule);
      }
      const body = IncomeInvoiceReadJobRequestSchema.safeParse(parsed);
      if (!body.success) throw new ApiError('VALIDATION_FAILED', rule);
      const status = await reader.readOne(body.data.invoiceId);
      return status === 'retry' ? c.json({ status }, 503) : c.json({ status }, 200);
    },
  );

  return app;
}
