import { withOpenInquiries } from './inquiries.js';
import { approveReceipt } from '../receipts/approve-core.js';
import { reviewSuggestionOf } from '../expenses/backing.js';
import { isBusinessProfile } from '../personal-profile.js';
import { removeThumbnail } from '../receipts/thumbnails/keys.js';
import { requestUsage } from '../usage/request.js';
import { receiptSourceOf } from './receipt-source.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { todayFor, validationError } from '../agreements/compose.js';
import { auditCheque, chequeFromBody, serializeCheque } from '../cheques/service.js';
import { accountSummaries } from '../payment-accounts/compose.js';
import { isDownloadable } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { ApiError } from '../errors.js';
import { readAll } from '../email/inbound/pipeline.js';
import { inboundViewKey, renderOriginalEmailPdf } from '../email/inbound/original-view.js';
import type { ReceiptReadTrigger } from '../receipts/reading/reader.js';
import { completeLibraryReceipt, MAX_PENDING_LIBRARY_UPLOADS, moveLibraryReceipt, receiptAudit, signReceiptUpload, startLibraryReceipt, type ReceiptActor, type ReceiptDeps } from '../expenses/receipts-compose.js';
import { assertCategoryChoosable, MAX_RECEIPTS_PER_EXPENSE, tooManyReceipts } from '../expenses/compose.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import type { RateLimiter } from '../rate-limit.js';
import { decodeReceiptCursor, encodeReceiptCursor } from '../receipts/cursor.js';
import { receiptLibraryFilter } from '../receipts/library-filter.js';
import { todayIn } from '../dates.js';
import { mintSelection, type SelectionFilterClaim } from '../period-pack/index.js';
import { checkMintBudget, type PeriodDownloadServices } from './period-downloads.js';
import type { ExpenseReceiptRecord, JsonObject, LedgerStore, Organization } from '../repositories/ports.js';
import {
  ApproveReceiptRequestSchema,
  ApproveReceiptResponseSchema,
  AttachmentDownloadSchema,
  CreateLibraryReceiptUploadRequestSchema,
  CreateReceiptUploadResponseSchema,
  ErrorEnvelopeSchema,
  ExpenseReceiptSchema,
  ReceiptDetailSchema,
  FileReceiptRequestSchema,
  FileReceiptResponseSchema,
  IfMatchHeaderSchema,
  ListReceiptsQuerySchema,
  MoveReceiptRequestSchema,
  MoveReceiptResponseSchema,
  ReceiptCountsSchema,
  ReceiptZipTicketRequestSchema,
  ReceiptZipTicketSchema,
  ReceiptDownloadQuerySchema,
  ReceiptDownloadSchema,
  ReceiptIdParamSchema,
  ReceiptPageSchema,
  ReceiptSuggestionSchema,
  RefileReceiptRequestSchema,
  SetReceiptDocumentKindRequestSchema,
  SignedUploadSchema,
  ReceiptDraftFillRequestSchema,
  ReceiptDraftFillSchema,
} from '../schemas.js';
import { expectsAllocationNumber } from '../receipts/extract/merge.js';
import { expenseContextOf, serializeExpense, serializeExpenseReceipt, serializeReceiptLibraryItem } from '../serializers.js';
import { receiptVendorDefaults, suggestedPaymentAccount, withLiveSuggestedCategory } from '../vendors/receipt-defaults.js';
import { booksCheckAccess, BOOKS_CHECK_NEXT_PLAN } from '../books-check/access.js';
import { pairForApprove } from '../books-check/approve-pair.js';
import { firmRoleOf, roleNotPermitted } from '../auth/firm-roles.js';
import { assertReceiptExpenseWritable, type ReceiptChange } from '../expenses/receipt-lock.js';
import { receiptChecksOf } from './books-check.js';
import { liveFindings, loadSubjects } from '../books-check/subjects.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';
import { PERSON, PERSON_OR_MALAFAT } from './security.js';
import { rulesOf } from '../jurisdictions/index.js';

/** MUT-255 decision P3: unfinished library uploads one profile may hold from the last day, before a new one is refused. */
export { MAX_PENDING_LIBRARY_UPLOADS } from '../expenses/receipts-compose.js';
/** MUT-255 decision P3: upload starts per person per minute. */
export const RECEIPT_UPLOAD_POLICY = { perMinute: 30 } as const;

export interface ReceiptRouteOptions {
  /** The M6 attachments bucket, under the expense-receipts prefix (MUT-42 D1). Null: every route answers 503. */
  storage: AttachmentStorage | null;
  urlTtlSeconds: number;
  /** MUT-56: false only in the signed-out portal. */
  scanning?: boolean;
  /** Per-person budget for starting uploads (decision P3). */
  uploadLimiter: RateLimiter;
  /** MUT-441: the server's reader while SERVER_OCR is on; absent = receipts are not read. */
  reading?: ReceiptReadTrigger | null;
  /** MUT-1060 (BOOKS_CHECK): receipts carry the latest books check's open findings (`checks`). */
  booksCheck?: boolean;
  /** MUT-1336: the selection zip's mint (the period download's services and ticket pepper); absent = the route answers 404. */
  zip?: { services: PeriodDownloadServices; pepper: string };
  /** MUT-1143: test seam; default draws the PDF with pdfmake (original-view.ts). */
  renderOriginal?: (raw: Buffer) => Promise<Buffer>;
}

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const notConfigured = { 503: { description: 'No attachments bucket is configured for this deployment', content: { 'application/json': { schema: ErrorEnvelopeSchema } } } } as const;

/**
 * /v1/receipts — the receipts library (MUT-255, epic MUT-252). A receipt is saved the moment it is shared and waits
 * as To review on its profile until it is approved into an expense (or deleted). Hosted only: mounted in app.ts, not
 * in PORTAL_ROUTES, so signed-out local mode has no library (decision P1). Session-only, like every expense route:
 * Malafat's key reaches none of it. The MUT-44 routes under /v1/expenses/{id}/receipts still attach a receipt to an
 * existing expense; those receipts are FILED from the start.
 */
export function receiptRoutes(store: LedgerStore, options: ReceiptRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function storage(): AttachmentStorage {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  }

  function audit(c: Context<AppEnv>, action: string, entityType: 'expense' | 'expense_receipt', entityId: string, metadata?: JsonObject) {
    const auth = sessionAuth(c);
    return receiptAudit(store, { organizationId: auth.organization.id, userId: auth.user.id, requestId: c.get('requestId') })(action, entityType, entityId, metadata);
  }

  async function mustGet(organizationId: string, id: string): Promise<ExpenseReceiptRecord> {
    const receipt = await store.expenseReceipts.getById(organizationId, id);
    if (!receipt) throw new ApiError('NOT_FOUND', 'No such receipt');
    return receipt;
  }

  const receiptDeps: ReceiptDeps = { store, storage: options.storage, urlTtlSeconds: options.urlTtlSeconds, reading: options.reading ?? null };

  function receiptActor(c: Context<AppEnv>): ReceiptActor {
    const { organization, user } = sessionAuth(c);
    // MUT-735 (ADR-281): the library is hosted only, so a finished upload is always metered as a scan.
    return { organization, userId: user.id, requestId: c.get('requestId'), now: c.get('now')(), audit: (...args) => audit(c, ...args), usage: requestUsage(store, c, organization), canUpgrade: c.get('planCheckout'), source: receiptSourceOf(c) };
  }

  /**
   * MUT-1060: the latest report's open findings on these receipts, by receipt id; null while BOOKS_CHECK is off and for a
   * firm's submitter (no access). One access read and one findings read for the whole page.
   */
  async function checksFor(c: Context<AppEnv>, receiptIds: readonly string[]): Promise<((id: string) => ReturnType<typeof receiptChecksOf>) | null> {
    if (!options.booksCheck) return null;
    const { organization, firmRole } = sessionAuth(c);
    const access = await booksCheckAccess(store, organization, firmRole, c.get('now')());
    if (access === 'none') return null;
    const findings = await store.booksCheck.openFindingsForReceipts(organization.id, receiptIds);
    // MUT-1219: the other side of every finding on the page, from one read per table.
    const subjects = access === 'full' ? await loadSubjects(store, organization.id, findings, options.scanning !== false) : undefined;
    // MUT-2089: a finding whose other record was deleted since the run is no check of this receipt any more.
    const live = subjects ? liveFindings(findings, subjects) : findings;
    return (id) => receiptChecksOf(live, id, access, subjects);
  }

  /**
   * MUT-1219 (AC10): approve's `fileWith`, allowed with the full books check only (403 PLAN_REQUIRED on counts, as the
   * books check's own fixes; 422 NOT_IN_PAIR while BOOKS_CHECK is off, as there is no finding to name them).
   */
  async function pairOf(c: Context<AppEnv>, receiptId: string, fileWith: readonly string[]) {
    const { organization, firmRole } = sessionAuth(c);
    if (!options.booksCheck) throw new ApiError('VALIDATION_FAILED', 'These receipts are not one payment’s documents in the books check', { field: 'fileWith', reason: 'NOT_IN_PAIR' });
    const access = await booksCheckAccess(store, organization, firmRole, c.get('now')());
    if (access === 'none') throw roleNotPermitted('SUBMITTER', { action: 'books-check' });
    if (access !== 'full') throw new ApiError('PLAN_REQUIRED', 'Fixing the books check comes with Solo, Business or Firm', { feature: 'booksCheck', nextPlan: BOOKS_CHECK_NEXT_PLAN });
    return pairForApprove({ store, organizationId: organization.id }, receiptId, fileWith);
  }

  /** GET /v1/receipts/{id}'s answer for one receipt (refile answers the same shape, MUT-1328). */
  async function receiptDetail(c: Context<AppEnv>, receipt: ExpenseReceiptRecord) {
    const { organization } = sessionAuth(c);
    // MUT-557 (D4): the review marks the allocation number as needed, on a firm profile only (as its form shows it).
    const rules = await rulesOf(store, organization.id);
    const allocationNumberExpected = expenseContextOf(organization, rules).firm && receipt.suggested !== null && !receipt.suggested.allocationNumber && expectsAllocationNumber(receipt.suggested, rules);
    const checks = await checksFor(c, [receipt.id]);
    return { ...serializeExpenseReceipt(receipt), ...reviewSuggestField(organization, receipt), suggested: await withLiveSuggestedCategory(store, organization.id, receipt.suggested), vendorDefaults: await receiptVendorDefaults(store, organization, receipt), suggestedPaymentAccount: await suggestedPaymentAccount(store, organization.id, receipt), allocationNumberExpected, ...(checks ? { checks: checks(receipt.id) } : {}) };
  }

  /** MUT-1327/1328 (ADR-461): the receipt's expense may change (bill payment, a submitter's approved row, closed month). */
  function assertExpenseWritable(c: Context<AppEnv>, expenseId: string | null, mode: ReceiptChange = 'remove') {
    const { organization, membershipRole } = sessionAuth(c);
    return assertReceiptExpenseWritable(store, organization, firmRoleOf(organization, membershipRole), expenseId, mode);
  }

  function signUpload(receipt: ExpenseReceiptRecord, now: Date) {
    return signReceiptUpload(receiptDeps, receipt, now);
  }

  /** 409 naming where the receipt is filed, so a client whose first answer was lost can still open the expense. */
  async function alreadyFiled(organizationId: string, receiptId: string): Promise<ApiError> {
    const filed = await store.expenseReceipts.getById(organizationId, receiptId);
    return new ApiError('CONFLICT', 'This receipt is already filed', { reason: 'RECEIPT_ALREADY_FILED', expenseId: filed?.expenseId ?? null });
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/uploads',
      tags: ['Receipts'],
      summary: 'Start a library upload: a To-review receipt with no expense, and a short-lived signed PUT URL',
      description: `PDF, JPEG or PNG up to 10 MB. PUT the bytes to upload.url with upload.headers, then POST /v1/receipts/{receiptId}/complete; if the URL expired first (a replayed request answers the original), POST …/upload-url for a fresh one. 429 (reason TOO_MANY_PENDING_UPLOADS) when the profile already holds ${MAX_PENDING_LIBRARY_UPLOADS} unfinished uploads from the last 24 hours; 429 past ${RECEIPT_UPLOAD_POLICY.perMinute} starts a minute per person. Either 429 leaves the Idempotency-Key free, so the same request can be sent again with it.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'receipts.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateLibraryReceiptUploadRequestSchema) },
      responses: { 201: { description: 'Upload started', content: { 'application/json': { schema: CreateReceiptUploadResponseSchema } } }, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const body = c.req.valid('json');
      try {
        const { receipt, upload } = await startLibraryReceipt({ ...receiptDeps, uploadLimiter: options.uploadLimiter }, receiptActor(c), body);
        return c.json({ receipt: serializeExpenseReceipt(receipt), upload }, 201);
      } catch (err) {
        const retryAfter = err instanceof ApiError ? (err.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds : undefined;
        if (retryAfter !== undefined) c.header('Retry-After', String(retryAfter));
        throw err;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/{receiptId}/upload-url',
      tags: ['Receipts'],
      summary: 'A fresh signed PUT URL for an unfinished upload',
      description: 'For a client whose URL expired before it sent the bytes (signed URLs live minutes; a phone may retry hours later). 422 UPLOAD_ALREADY_COMPLETE once READY.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ReceiptIdParamSchema },
      responses: { 200: { description: 'A new URL', content: { 'application/json': { schema: SignedUploadSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const receipt = await mustGet(organization.id, c.req.valid('param').receiptId);
      if (receipt.status === 'READY') throw validationError('UPLOAD_ALREADY_COMPLETE', 'This receipt is already uploaded');
      return c.json(await signUpload(receipt, c.get('now')()), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/{receiptId}/complete',
      tags: ['Receipts'],
      summary: 'Finish an upload: verify the object and mark the receipt READY',
      description: '422 UPLOAD_INCOMPLETE when no object exists yet; 422 UPLOAD_MISMATCH when its size or content type differ from what was declared. Idempotent once READY.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ReceiptIdParamSchema },
      responses: { 200: { description: 'READY', content: { 'application/json': { schema: ExpenseReceiptSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      // A receipt started on an expense (MUT-44) completes through that expense's route, which checks the expense is
      // live and has room; finishing it here would skip both (review finding: MAX_RECEIPTS_PER_EXPENSE bypass).
      return c.json(serializeExpenseReceipt(await completeLibraryReceipt(receiptDeps, receiptActor(c), c.req.valid('param').receiptId)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receipts',
      tags: ['Receipts'],
      summary: "The profile's receipts library, newest upload first or by invoice date",
      description:
        'READY receipts only. filingStatus TO_REVIEW is the review queue. uploadedFrom/uploadedTo (from/to, deprecated) are inclusive upload days in the profile timezone; invoiceFrom/invoiceTo inclusive invoice dates (the filed expense\'s or bill\'s date, else the date read), leaving out receipts with none; invoice=none lists exactly those. sort=invoice_desc|invoice_asc puts receipts with no invoice date last. The first page (no cursor) carries matchingCount. 400 names the field: a day that is no day, an end before its start, invoice=none with an invoice range, a cursor from another sort.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ListReceiptsQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: ReceiptPageSchema } } }, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      const page = await store.expenseReceipts.list(organization.id, receiptLibraryFilter(q), { limit: q.limit, ...(q.sort ? { sort: q.sort } : {}), cursor: q.cursor ? decodeReceiptCursor(q.cursor, q.sort) : null });
      const checks = await checksFor(c, page.items.map((r) => r.id));
      return c.json(
        {
          items: await withOpenInquiries(c, store, organization.id, page.items.map((r) => ({ ...serializeReceiptLibraryItem(r), ...reviewSuggestField(organization, r), ...(checks ? { checks: checks(r.id) } : {}) })), (r) => (r.expenseId ? { type: 'expense', id: r.expenseId } : null)),
          nextCursor: page.nextCursor ? encodeReceiptCursor(page.nextCursor) : null,
          ...(page.matchingCount !== undefined ? { matchingCount: page.matchingCount } : {}),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/zip-ticket',
      tags: ['Receipts'],
      summary: 'Start a zip of chosen receipts, or of every receipt matching the library filters',
      description:
        'MUT-1336 (ADR-248 addendum). `{ ids }` (1–200, no repeats) or `{ filter }` (the list\'s filters): a 120-second ticket for POST /v1/period-downloads/stream, which streams `mtb3a-receipts-<date>-<count>.zip` (one date range in the filter: `mtb3a-receipts-<from>_<to>.zip`): `receipts/<date>-<vendor or file name>-<n>.<ext>` and index.csv last. Checked here, before any file is read: an id the profile does not have 404 NOT_FOUND (details.reason RECEIPT_NOT_FOUND); over 200 files or the period download\'s byte cap 422 VALIDATION_FAILED (details.reason SELECTION_TOO_LARGE, { count, bytes, maxCount, maxBytes }); nothing downloadable 422 (NOTHING_TO_DOWNLOAD). Receipts not scanned clean are left out and counted in `skipped`. Needs `expenses:read` only, as GET /v1/receipts/{id}/download does (a firm submitter has no `attachments` scope). Read-only viewers and lapsed profiles download; a firm submitter zips only their own uploads. Shares the period downloads\' 30 starts an hour. Since 1.322.0-mut1336.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { body: jsonBody(ReceiptZipTicketRequestSchema) },
      responses: { 200: { description: 'The ticket', content: { 'application/json': { schema: ReceiptZipTicketSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const zip = options.zip;
      if (!zip) throw new ApiError('NOT_FOUND', 'Not found');
      const auth = sessionAuth(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      await checkMintBudget(c, zip.services.mintLimiter, `user:${auth.user.id}`);
      const request = 'ids' in body ? { ids: body.ids } : { filter: receiptLibraryFilter(body.filter) as SelectionFilterClaim };
      const minted = await mintSelection(store, {
        pepper: zip.pepper,
        request,
        kind: auth.access === 'accountant' ? 'accountant' : 'member',
        organization: auth.organization,
        sub: auth.user.id,
        sid: auth.session?.id ?? null,
        gid: auth.via?.grantId ?? null,
        lang: auth.user.locale,
        now,
        today: todayIn(auth.organization.timezone, now),
        scanning: options.scanning !== false,
        limits: zip.services.limits,
      });
      return c.json(minted, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receipts/counts',
      tags: ['Receipts'],
      summary: 'How many READY receipts wait To review, and how many are filed',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'Counts', content: { 'application/json': { schema: ReceiptCountsSchema } } }, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      return c.json(await store.expenseReceipts.countByFilingStatus(organization.id, { unknown: false }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receipts/{receiptId}',
      tags: ['Receipts'],
      summary: 'One receipt, with what was read and what was approved',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReceiptIdParamSchema },
      responses: { 200: { description: 'The receipt, with its vendor\'s defaults (MUT-303)', content: { 'application/json': { schema: ReceiptDetailSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const receipt = await mustGet(organization.id, c.req.valid('param').receiptId);
      return c.json(await receiptDetail(c, receipt), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receipts/{receiptId}/download',
      tags: ['Receipts'],
      summary: 'A short-lived signed download URL for a READY receipt, or for its thumbnail',
      description: '`disposition=inline` (MUT-260) signs a URL that displays the file instead of saving it, for the portal\'s preview. The response type is always the stored one: PDF, JPEG or PNG.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReceiptIdParamSchema, query: ReceiptDownloadQuerySchema },
      responses: { 200: { description: 'Signed URL', content: { 'application/json': { schema: ReceiptDownloadSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization } = sessionAuth(c);
      const receipt = await mustGet(organization.id, c.req.valid('param').receiptId);
      // MUT-56: served only when uploaded (READY) and scanned clean; the link is pinned to the scanned version.
      if (!isDownloadable(receipt, options.scanning !== false)) throw validationError('ATTACHMENT_NOT_READY', receipt.status === 'READY' ? 'The file has not been checked yet' : 'The upload has not been completed', receipt.status === 'READY' ? { scanStatus: receipt.scanStatus ?? 'PENDING' } : undefined);
      const { disposition, variant } = c.req.valid('query');
      if (variant === 'thumbnail') {
        // MUT-1332: the server-made preview, always inline; a WebP the API wrote itself, beside the scanned original.
        if (receipt.thumbnailStatus !== 'READY' || !receipt.thumbnailKey) throw new ApiError('NOT_FOUND', 'This receipt has no preview', { reason: 'THUMBNAIL_UNAVAILABLE' });
        const filename = `${receipt.filename.replace(/\.[^.]*$/, '')}.webp`;
        const thumb = await s.signDownload(receipt.thumbnailKey, { filename, mimeType: 'image/webp', ttlSeconds: options.urlTtlSeconds, now: c.get('now')(), disposition: 'inline' });
        return c.json({ url: thumb.url, expiresAt: thumb.expiresAt.toISOString(), filename, mimeType: 'image/webp' as const }, 200);
      }
      const signed = await s.signDownload(receipt.storageKey, { filename: receipt.filename, mimeType: receipt.mimeType, ttlSeconds: options.urlTtlSeconds, now: c.get('now')(), disposition, generation: receipt.objectGeneration ?? null });
      return c.json({ url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: receipt.filename, mimeType: receipt.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receipts/{receiptId}/original-email',
      tags: ['Receipts'],
      summary: 'A short-lived signed URL of the original email behind a receipt that came by email (MUT-1143)',
      description:
        'The kept email drawn as a text-only PDF (subject, sender and date when known, body as text); never the .eml and never HTML, so nothing in it loads or runs. ' +
        'Same access as the receipt\'s own download. 404 for a receipt that was uploaded, for an email no longer kept, and while EMAIL_RECEIPTS is off. Additive since 1.313.0-mut1143.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReceiptIdParamSchema },
      responses: { 200: { description: 'Signed URL of a PDF', content: { 'application/json': { schema: AttachmentDownloadSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization } = sessionAuth(c);
      const receipt = await mustGet(organization.id, c.req.valid('param').receiptId);
      // Scoped to this profile in the query: another profile's email (a receipt moved here) is never reachable through this one.
      const email = receipt.source === 'EMAIL' && receipt.inboundEmailId ? await store.inboundEmails.keptOriginal(organization.id, receipt.inboundEmailId) : null;
      if (!email) throw new ApiError('NOT_FOUND', 'No original email for this receipt');
      const viewKey = inboundViewKey(organization.id, email.id);
      if (!(await s.head(viewKey))) {
        const raw = await readAll(await s.read(email.rawStorageKey));
        if (!raw) throw new ApiError('NOT_FOUND', 'No original email for this receipt');
        await s.write(viewKey, await (options.renderOriginal ?? renderOriginalEmailPdf)(raw), 'application/pdf');
      }
      const filename = 'original-email.pdf';
      const signed = await s.signDownload(viewKey, { filename, mimeType: 'application/pdf', ttlSeconds: options.urlTtlSeconds, now: c.get('now')(), disposition: 'inline', generation: null });
      return c.json({ url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename, mimeType: 'application/pdf' as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/draft-fill',
      tags: ['Receipts'],
      summary: 'Fill a category and/or customer on several To-review receipts, without filing any (MUT-970)',
      description:
        'Each receipt is changed on its own at the version sent; the others still apply when one is refused (NOT_FOUND, VERSION_CONFLICT or FILED). Nothing is recorded as an expense: each receipt is still reviewed, and its draft wins over what was read. 422 for an unknown or archived category or customer, before any change. Since 1.532.0-mut970.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: jsonBody(ReceiptDraftFillRequestSchema) },
      responses: { 200: { description: 'Per receipt', content: { 'application/json': { schema: ReceiptDraftFillSchema } } }, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const { items, categoryId, customerId } = c.req.valid('json');
      if (categoryId) await assertCategoryChoosable(store, organization.id, categoryId);
      if (customerId) {
        const customer = await store.customers.getById(organization.id, customerId);
        if (!customer || customer.archivedAt) throw validationError('CUSTOMER_NOT_FOUND', 'No such customer in this profile', { field: 'customerId' });
      }
      const draft = { ...(categoryId ? { categoryId } : {}), ...(customerId ? { customerId } : {}) };
      const results: Array<{ id: string; status: 'updated' | 'refused'; reason: 'NOT_FOUND' | 'VERSION_CONFLICT' | 'FILED' | null; version: number | null }> = [];
      for (const { id, version } of items) {
        // Read first: a submitter's view holds only their own rows.
        const held = await store.expenseReceipts.getById(organization.id, id);
        const result = held ? await store.expenseReceipts.setDraft(organization.id, id, version, draft) : { kind: 'not_found' as const };
        if (result.kind === 'updated') results.push({ id, status: 'updated', reason: null, version: result.record.version });
        else if (result.kind === 'stale') results.push({ id, status: 'refused', reason: 'VERSION_CONFLICT', version: result.record.version });
        else results.push({ id, status: 'refused', reason: result.kind === 'filed' ? 'FILED' : 'NOT_FOUND', version: null });
      }
      return c.json({ results, updated: results.filter((r) => r.status === 'updated').length }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/receipts/{receiptId}/suggestion',
      tags: ['Receipts'],
      summary: "Add to what was read off the receipt (optimistic, If-Match)",
      description:
        "To-review receipts only: 409 CONFLICT RECEIPT_ALREADY_FILED once filed. Fills only the fields the stored suggestion lacks; a field already there (the server's reading, or an earlier client's) is never replaced (since 1.84.0-mut441, MUT-441 R7). The same rule applies to the suggestion sent with approve and file. Unknown fields in the suggestion are dropped, not refused.",
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), ifMatch()] as const,
      request: { params: ReceiptIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(ReceiptSuggestionSchema) },
      responses: { 200: { description: 'Updated', content: { 'application/json': { schema: ExpenseReceiptSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const result = await store.expenseReceipts.setSuggested(organization.id, c.req.valid('param').receiptId, c.get('expectedVersion'), c.req.valid('json'));
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receipt');
      if (result.kind === 'filed') throw await alreadyFiled(organization.id, c.req.valid('param').receiptId);
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      return c.json(serializeExpenseReceipt(result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/receipts/{receiptId}',
      tags: ['Receipts'],
      summary: 'Say what kind of document a To-review receipt is (optimistic, If-Match)',
      description:
        "MUT-1421: `documentKind` as the person says it; `documentKindSource` becomes PERSON and a later read never overwrites it. To-review receipts only: 409 CONFLICT RECEIPT_ALREADY_FILED once filed. A change that keeps the direction (receipt, bill, tax invoice) is this field edit; one that flips it is POST /v1/review/{id}/route.",
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), ifMatch()] as const,
      request: { params: ReceiptIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(SetReceiptDocumentKindRequestSchema) },
      responses: { 200: { description: 'Updated', content: { 'application/json': { schema: ExpenseReceiptSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const receiptId = c.req.valid('param').receiptId;
      const result = await store.expenseReceipts.setDocumentKind(organization.id, receiptId, c.get('expectedVersion'), c.req.valid('json').documentKind);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receipt');
      if (result.kind === 'filed') throw await alreadyFiled(organization.id, receiptId);
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      return c.json(serializeExpenseReceipt(result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/{receiptId}/approve',
      tags: ['Receipts'],
      summary: 'Approve a To-review receipt: record its expense and file the receipt on it, in one transaction',
      description:
        'The body is an expense, checked exactly as POST /v1/expenses checks one; its `cheque` and `paymentAccountId` are recorded with it, and a refused cheque saves nothing (since 1.576.0-mut2410). 409 CONFLICT RECEIPT_ALREADY_FILED, with details.expenseId, when the receipt is already filed (a replay with the same Idempotency-Key answers the first 201 instead); 422 ATTACHMENT_NOT_READY before the upload completes — a 4xx answer is stored under its Idempotency-Key, so retry that one with a new key.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'receipts.approve')] as const,
      request: { params: ReceiptIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(ApproveReceiptRequestSchema) },
      responses: { 201: { description: 'Approved', content: { 'application/json': { schema: ApproveReceiptResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization, user } = sessionAuth(c);
      const receiptId = c.req.valid('param').receiptId;
      const body = c.req.valid('json');
      // MUT-1219 (AC10): the pair's other documents, checked against the books check's open finding before any write.
      const pair = body.fileWith ? await pairOf(c, receiptId, body.fileWith) : null;
      const now = c.get('now')();
      const done = await approveReceipt({
        store, organization, userId: user.id, requestId: c.get('requestId'), now, receiptId, body, pair, notices: c.get('approvalNotices'),
        // MUT-2410: the cheque is refused exactly as POST /v1/expenses refuses it, before anything is written.
        chequeFor: (expense) => chequeFromBody(c, store, organization.id, expense.paidWith, body.cheque, expense.occurredOn, todayFor(organization, now)),
      });
      if (done.cheque) await auditCheque(store, c, organization.id, user.id, 'cheque.recorded', done.cheque);
      const context = { ...expenseContextOf(organization, await rulesOf(store, organization.id)), accounts: await accountSummaries(store, organization.id) };
      return c.json({ expense: { ...serializeExpense(done.expense, context), ...(done.cheque ? { cheque: serializeCheque(done.cheque) } : {}) }, receipt: serializeExpenseReceipt(done.receipt), firstEmailApproval: done.firstEmailApproval, ...(pair ? { filedWith: done.filedWith.map(serializeExpenseReceipt) } : {}) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/{receiptId}/file',
      tags: ['Receipts'],
      summary: 'File a To-review receipt onto an expense that already exists (MUT-389)',
      description: `For the expense typed by hand and the receipt scanned later. No expense is created and none of its fields change; nothing is approved. Answers the expense with its receipts. 409 CONFLICT RECEIPT_ALREADY_FILED, with details.expenseId, when the receipt is already filed (a replay with the same Idempotency-Key answers the first 200 instead); 404 for a receipt or expense that is not this profile's, or a deleted expense, with details.reason RECEIPT_NOT_FOUND or EXPENSE_NOT_FOUND saying which; 422 ATTACHMENT_NOT_READY before the upload completes; 422 TOO_MANY_RECEIPTS once the expense holds ${MAX_RECEIPTS_PER_EXPENSE}. A 4xx answer is stored under its Idempotency-Key, so retry that one with a new key.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'receipts.file')] as const,
      request: { params: ReceiptIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(FileReceiptRequestSchema) },
      responses: { 200: { description: 'Filed', content: { 'application/json': { schema: FileReceiptResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const receiptId = c.req.valid('param').receiptId;
      const body = c.req.valid('json');
      const result = await store.expenseReceipts.fileOntoExpense(
        { organizationId: organization.id, receiptId, expenseId: body.expenseId, maxReceipts: MAX_RECEIPTS_PER_EXPENSE, ...(body.suggested ? { suggested: body.suggested } : {}) },
      );
      // Two different 404s, so the attach screen knows whether to refresh the library or pick another expense.
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
      if (result.kind === 'already_filed') throw await alreadyFiled(organization.id, receiptId);
      if (result.kind === 'not_ready') throw validationError('ATTACHMENT_NOT_READY', 'The upload has not been completed');
      if (result.kind === 'expense_not_found') throw new ApiError('NOT_FOUND', 'No such expense', { reason: 'EXPENSE_NOT_FOUND' });
      if (result.kind === 'too_many_receipts') throw tooManyReceipts();
      await audit(c, 'expense_receipt.filed', 'expense_receipt', result.receipt.id, { expenseId: result.expense.id, mode: 'existing' });
      const receipts = await store.expenseReceipts.listByExpense(organization.id, result.expense.id);
      return c.json({ expense: { ...serializeExpense(result.expense, expenseContextOf(organization, await rulesOf(store, organization.id))), receipts: receipts.map(serializeExpenseReceipt) }, receipt: serializeExpenseReceipt(result.receipt) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/{receiptId}/move',
      tags: ['Receipts'],
      summary: 'Move a To-review receipt to another of your profiles (MUT-503)',
      description:
        'The receipt keeps its id, upload day, suggestion and reading state; its file is copied inside the bucket to the other profile and removed from this one. An approval left by a deleted expense is cleared, since its category belongs to this profile. 422 SAME_PROFILE for this profile; 404 PROFILE_NOT_FOUND for a profile you are not on; 402 SUBSCRIPTION_LAPSED when that profile is read-only or locked; 404 RECEIPT_NOT_FOUND; 409 CONFLICT RECEIPT_ALREADY_FILED (details.expenseId) for a filed receipt; 409 CONFLICT RECEIPT_FILE_MISSING when its file is gone; 422 ATTACHMENT_NOT_READY before the upload completes. A retry with the same Idempotency-Key moves once; a 4xx is stored under it, so retry that one with a new key.',
      // MUT-593 (ADR-254 D9): its destination is another profile, outside any Malafat tenant, so never delegated.
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'receipts.move')] as const,
      request: { params: ReceiptIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(MoveReceiptRequestSchema) },
      responses: { 200: { description: 'Moved', content: { 'application/json': { schema: MoveReceiptResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const result = await moveLibraryReceipt(receiptDeps, receiptActor(c), c.req.valid('param').receiptId, c.req.valid('json').profileId, { billingGate: c.get('billingGate') === true, reportError: c.get('reportError') });
      return c.json({ receipt: serializeExpenseReceipt(result.receipt), fromProfileId: result.fromProfileId }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/receipts/{receiptId}',
      tags: ['Receipts'],
      summary: 'Delete a receipt (soft; the object is removed)',
      description:
        'Any filing status: a filed receipt leaves its expense. 204 again for a receipt already deleted; 404 for an id this profile never had. ' +
        'MUT-1327 (since 1.319.0-mut1328): a receipt on an expense that may not change is refused as an edit of that expense is: 409 PERIOD_CLOSED in a closed month, 409 CONFLICT POSTED_BY_BILL for a bill payment\'s expense, 403 ROLE_NOT_PERMITTED for a submitter\'s approved expense.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ReceiptIdParamSchema },
      responses: { 204: { description: 'Deleted (or already was)' }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization } = sessionAuth(c);
      const now = c.get('now')();
      const receiptId = c.req.valid('param').receiptId;
      const receipt = await store.expenseReceipts.getById(organization.id, receiptId);
      if (!receipt) {
        // Already deleted (soft) or never existed: idempotent for a known id, 404 otherwise.
        if (!(await store.expenseReceipts.softDelete(organization.id, receiptId, now))) throw new ApiError('NOT_FOUND', 'No such receipt');
        return c.body(null, 204);
      }
      await assertExpenseWritable(c, receipt.expenseId);
      await store.expenseReceipts.softDelete(organization.id, receipt.id, now);
      await s.remove(receipt.storageKey);
      await removeThumbnail(s, receipt);
      await audit(c, 'expense_receipt.deleted', 'expense_receipt', receipt.id, { expenseId: receipt.expenseId });
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipts/{receiptId}/refile',
      tags: ['Receipts'],
      summary: 'Move a receipt onto another expense of this profile, or back to To review (MUT-1328)',
      description:
        '`expenseId` files the receipt (filed or To review) onto that expense; null sends it back to To review. The receipt keeps its id, file, suggestion and approval; no expense field changes. ' +
        `Answers the receipt as GET /v1/receipts/{receiptId} does. The same place again changes nothing (200). 404 NOT_FOUND with details.reason RECEIPT_NOT_FOUND or EXPENSE_NOT_FOUND (an expense of another profile is not found here); ` +
        `the receipt's current expense and the target are each checked as an edit of that expense: 409 PERIOD_CLOSED in a closed month, 409 CONFLICT POSTED_BY_BILL for taking a receipt off a bill payment's expense (attaching one is allowed since 1.330.0-mut1448), 403 ROLE_NOT_PERMITTED for a submitter's approved expense; ` +
        `422 ATTACHMENT_NOT_READY before the upload completes; 422 TOO_MANY_RECEIPTS once the target holds ${MAX_RECEIPTS_PER_EXPENSE}. Audited as expense_receipt.refiled. Since 1.319.0-mut1328.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ReceiptIdParamSchema, body: jsonBody(RefileReceiptRequestSchema) },
      responses: { 200: { description: 'Refiled (or already there)', content: { 'application/json': { schema: ReceiptDetailSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = sessionAuth(c);
      const receiptId = c.req.valid('param').receiptId;
      const targetId = c.req.valid('json').expenseId;
      const current = await store.expenseReceipts.getById(organization.id, receiptId);
      if (!current) throw new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
      if (current.expenseId !== targetId) {
        await assertExpenseWritable(c, current.expenseId);
        if (targetId && !(await assertExpenseWritable(c, targetId, 'attach'))) throw new ApiError('NOT_FOUND', 'No such expense', { reason: 'EXPENSE_NOT_FOUND' });
      }
      // The store checks the closed months again under the organization row's lock, so a close racing this lands first or after.
      const result = await store.expenseReceipts.refile({ organizationId: organization.id, receiptId, expenseId: targetId, maxReceipts: MAX_RECEIPTS_PER_EXPENSE });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
      if (result.kind === 'expense_not_found') throw new ApiError('NOT_FOUND', 'No such expense', { reason: 'EXPENSE_NOT_FOUND' });
      if (result.kind === 'not_ready') throw validationError('ATTACHMENT_NOT_READY', 'The upload has not been completed');
      if (result.kind === 'too_many_receipts') throw tooManyReceipts();
      if (result.changed) await audit(c, 'expense_receipt.refiled', 'expense_receipt', result.receipt.id, { fromExpenseId: result.fromExpenseId, toExpenseId: targetId });
      return c.json(await receiptDetail(c, result.receipt), 200);
    },
  );

  return app;
}

/**
 * MUT-2029 (D3, recommended A, pending Basel): a business profile's To-review scan read as a supplier's bill or tax
 * invoice with no proof of payment is offered as To pay. Absent on a personal profile, null on any other receipt.
 */
function reviewSuggestField(organization: Pick<Organization, 'personalOwnerUserId' | 'profileType'>, r: Pick<ExpenseReceiptRecord, 'filingStatus' | 'documentKind'>): { suggest: 'BILL' | null } | Record<string, never> {
  if (!isBusinessProfile(organization)) return {};
  return { suggest: r.filingStatus === 'TO_REVIEW' ? reviewSuggestionOf(true, r.documentKind) : null };
}
