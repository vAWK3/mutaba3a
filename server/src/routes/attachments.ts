import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { keyAuth, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { validationError } from '../agreements/compose.js';
import { checkUpload, isDownloadable, storageKey } from '../attachments/rules.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { ApiError } from '../errors.js';
import { identityIdempotent } from '../idempotency.js';
import { isOwnCapture } from '../income/compose.js';
import { isYou } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';
import { AttachmentDownloadSchema, AttachmentIdParamSchema, AttachmentPageSchema, AttachmentSchema, CreateUploadRequestSchema, CreateUploadResponseSchema, ErrorEnvelopeSchema, ListAttachmentsQuerySchema } from '../schemas.js';
import { serializeAttachment } from '../serializers.js';
import { encodeNextCursor, errorResponses, IdempotencyHeaderSchema, notFoundResponse, toPageRequest, validationResponse } from './shared.js';

export interface AttachmentOptions {
  /** Absent in deployments without a bucket: every route answers 503 ATTACHMENTS_NOT_CONFIGURED. */
  storage: AttachmentStorage | null;
  urlTtlSeconds: number;
  /** MUT-56: false only in the signed-out portal, where no scanner exists and files never leave the device. */
  scanning?: boolean;
}

/** /v1/attachments — invoices, receipts and other files behind signed URLs (M6 brief §2, §4). */
export function attachmentRoutes(store: LedgerStore, options: AttachmentOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const notConfigured = { 503: { description: 'No attachments bucket is configured for this deployment', content: { 'application/json': { schema: ErrorEnvelopeSchema } } } } as const;

  function storage(): AttachmentStorage {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  }

  // ---- MUT-2622 (ADR-796): the payslip of money received on your own You -----

  /** Someone else reading a You (a grant held on it) sees no file of its money in. */
  async function hiddenFromReader(c: Context<AppEnv>, paymentId: string | null): Promise<boolean> {
    const { organization } = c.get('auth');
    if (!paymentId || !organization.personalOwnerUserId) return false;
    const identity = c.get('identity') as AppEnv['Variables']['identity'] | undefined;
    if (identity && isYou(organization, identity.user.id)) return false;
    return Boolean((await store.payments.getById(organization.id, paymentId))?.moneyKind);
  }

  /** The caller's own received entry on their own You; anything else is 404. */
  async function ownEntry(c: Context<AppEnv>, incomeId: string) {
    const { organization, user } = sessionAuth(c);
    const payment = c.get('moneyIn') && isYou(organization, user.id) ? await store.payments.getById(organization.id, incomeId) : null;
    if (!payment || payment.status !== 'POSTED' || !isOwnCapture(payment, user.id)) throw new ApiError('NOT_FOUND', 'No such income entry');
    return { organization, user, payment };
  }

  const incomeParam = z.object({ incomeId: z.string().uuid() });
  const PayslipRequestSchema = z.object({ filename: z.string().trim().min(1).max(200), mimeType: z.string(), sizeBytes: z.number().int().positive() }).strict().openapi('PayslipUpload');

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income/{incomeId}/payslip',
      tags: ['Income'],
      summary: 'Start a payslip upload for money you received (MUT-2622)',
      description: 'PDF, JPEG or PNG up to 10 MB, on your own You. PUT the bytes to upload.url with upload.headers, then POST /v1/income/{id}/payslip/{attachmentId}/complete. The file is listed by GET /v1/attachments?paymentId= and scanned as every attachment is.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('capture:write'), identityIdempotent(store, 'income.payslip')] as const,
      request: { params: incomeParam, headers: IdempotencyHeaderSchema, body: { required: true, content: { 'application/json': { schema: PayslipRequestSchema } } } },
      responses: { 201: { description: 'Upload started', content: { 'application/json': { schema: CreateUploadResponseSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const { organization, payment } = await ownEntry(c, c.req.valid('param').incomeId);
      const s = storage();
      const body = c.req.valid('json');
      const now = c.get('now')();
      const check = checkUpload({ ...body, paymentId: payment.id });
      if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`);
      const keyed = await store.attachments.createOwnEntryFile(
        { organizationId: organization.id, kind: 'OTHER', filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, customerId: null, projectId: null, paymentId: payment.id, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: c.get('requestId') },
        now,
      );
      if (!keyed) throw new ApiError('NOT_FOUND', 'No such income entry');
      const upload = await s.signUpload(keyed.storageKey, { mimeType: body.mimeType, sizeBytes: body.sizeBytes, ttlSeconds: options.urlTtlSeconds, now });
      return c.json({ attachment: serializeAttachment(keyed), upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income/{incomeId}/payslip/{attachmentId}/complete',
      tags: ['Income'],
      summary: 'Finish a payslip upload (MUT-2622)',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('capture:write')] as const,
      request: { params: incomeParam.extend({ attachmentId: z.string().uuid() }) },
      responses: { 200: { description: 'READY', content: { 'application/json': { schema: AttachmentSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const { incomeId, attachmentId } = c.req.valid('param');
      const { organization, user, payment } = await ownEntry(c, incomeId);
      const s = storage();
      const attachment = await store.attachments.getById(organization.id, attachmentId);
      if (!attachment || attachment.paymentId !== payment.id) throw new ApiError('NOT_FOUND', 'No such attachment');
      if (attachment.status === 'READY') return c.json(serializeAttachment(attachment), 200);
      const { generation } = await verifyUploadedObject(s, attachment);
      const ready = await store.attachments.completeOwnEntryFile(organization.id, attachment.id, c.get('now')(), generation);
      if (!ready) throw new ApiError('NOT_FOUND', 'No such attachment');
      // Never the file's name: a payslip's can carry the employer's.
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'attachment.uploaded', entityType: 'attachment', entityId: ready.id, metadata: { kind: ready.kind, sizeBytes: ready.sizeBytes, paymentId: ready.paymentId }, requestId: c.get('requestId') });
      return c.json(serializeAttachment(ready), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/attachments/uploads',
      tags: ['Attachments'],
      summary: 'Start an upload: a PENDING_UPLOAD attachment and a short-lived signed PUT URL',
      description: 'PDF, JPEG or PNG up to 10 MB, linked to exactly one of customerId, projectId, paymentId. PUT the bytes to upload.url with upload.headers, then POST /v1/attachments/{id}/complete. The object key never contains the filename.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('attachments:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: CreateUploadRequestSchema } } } },
      responses: { 201: { description: 'Upload started', content: { 'application/json': { schema: CreateUploadResponseSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization, apiKey } = keyAuth(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const check = checkUpload(body);
      if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`);
      await assertTarget(organization.id, check.target);
      const created = await store.attachments.create(
        { organizationId: organization.id, kind: body.kind, filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, customerId: body.customerId ?? null, projectId: body.projectId ?? null, paymentId: body.paymentId ?? null, invoiceNumber: body.invoiceNumber ?? null, invoiceDate: body.invoiceDate ?? null, uploadedByKeyId: apiKey.id, requestId: c.get('requestId') },
        now,
      );
      const keyed = (await store.attachments.setKey(organization.id, created.id, storageKey(organization.id, created.id))) ?? created;
      const upload = await s.signUpload(keyed.storageKey, { mimeType: body.mimeType, sizeBytes: body.sizeBytes, ttlSeconds: options.urlTtlSeconds, now });
      return c.json({ attachment: serializeAttachment(keyed), upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/attachments/{attachmentId}/complete',
      tags: ['Attachments'],
      summary: 'Finish an upload: verify the object and mark the attachment READY',
      description: '422 UPLOAD_INCOMPLETE when no object exists yet; 422 UPLOAD_MISMATCH when its size or content type differ from what was declared. Idempotent once READY.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('attachments:write')] as const,
      request: { params: AttachmentIdParamSchema },
      responses: { 200: { description: 'READY', content: { 'application/json': { schema: AttachmentSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization, apiKey } = keyAuth(c);
      const now = c.get('now')();
      const attachment = await store.attachments.getById(organization.id, c.req.valid('param').attachmentId);
      if (!attachment) throw new ApiError('NOT_FOUND', 'No such attachment');
      if (attachment.status === 'READY') return c.json(serializeAttachment(attachment), 200);
      const { generation } = await verifyUploadedObject(s, attachment);
      const ready = await store.attachments.complete(organization.id, attachment.id, now, generation);
      if (!ready) throw new ApiError('NOT_FOUND', 'No such attachment');
      await store.audit.append({ organizationId: organization.id, actorType: 'API_KEY', actorId: apiKey.id, action: 'attachment.uploaded', entityType: 'attachment', entityId: ready.id, metadata: { kind: ready.kind, filename: ready.filename, sizeBytes: ready.sizeBytes, customerId: ready.customerId, projectId: ready.projectId, paymentId: ready.paymentId }, requestId: c.get('requestId') });
      return c.json(serializeAttachment(ready), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/attachments',
      tags: ['Attachments'],
      summary: 'List READY attachments of a customer, project or payment',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('attachments:read')] as const,
      request: { query: ListAttachmentsQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: AttachmentPageSchema } } }, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      storage();
      const { organization } = c.get('auth');
      const q = c.req.valid('query');
      if (await hiddenFromReader(c, q.paymentId ?? null)) return c.json({ items: [], nextCursor: null }, 200);
      const page = await store.attachments.list(organization.id, { ...(q.customerId ? { customerId: q.customerId } : {}), ...(q.projectId ? { projectId: q.projectId } : {}), ...(q.paymentId ? { paymentId: q.paymentId } : {}), ...(q.kind ? { kind: q.kind } : {}) }, toPageRequest(q));
      return c.json({ items: page.items.map(serializeAttachment), nextCursor: encodeNextCursor(page.nextCursor) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/attachments/{attachmentId}/download',
      tags: ['Attachments'],
      summary: 'A short-lived signed download URL for a READY attachment',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('attachments:read')] as const,
      request: { params: AttachmentIdParamSchema },
      responses: { 200: { description: 'Signed URL', content: { 'application/json': { schema: AttachmentDownloadSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization } = c.get('auth');
      const now = c.get('now')();
      const attachment = await store.attachments.getById(organization.id, c.req.valid('param').attachmentId);
      if (!attachment || (await hiddenFromReader(c, attachment.paymentId))) throw new ApiError('NOT_FOUND', 'No such attachment');
      // MUT-56: served only when uploaded (READY) and scanned clean; the link is pinned to the scanned version.
      if (!isDownloadable(attachment, options.scanning !== false)) throw validationError('ATTACHMENT_NOT_READY', attachment.status === 'READY' ? 'The file has not been checked yet' : 'The upload has not been completed', attachment.status === 'READY' ? { scanStatus: attachment.scanStatus ?? 'PENDING' } : undefined);
      const signed = await s.signDownload(attachment.storageKey, { filename: attachment.filename, mimeType: attachment.mimeType, ttlSeconds: options.urlTtlSeconds, now, generation: attachment.objectGeneration ?? null });
      return c.json({ url: signed.url, expiresAt: signed.expiresAt.toISOString(), filename: attachment.filename, mimeType: attachment.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/attachments/{attachmentId}',
      tags: ['Attachments'],
      summary: 'Delete an attachment (soft delete; the object is removed)',
      security: [{ apiKey: [] }],
      middleware: [requireScope('attachments:write')] as const,
      request: { params: AttachmentIdParamSchema },
      responses: { 204: { description: 'Deleted (or already was)' }, ...notFoundResponse, ...errorResponses, ...notConfigured },
    }),
    async (c) => {
      const s = storage();
      const { organization, apiKey } = keyAuth(c);
      const now = c.get('now')();
      const attachment = await store.attachments.getById(organization.id, c.req.valid('param').attachmentId);
      if (!attachment) {
        // Already deleted (soft) or never existed: idempotent for a known id, 404 otherwise.
        const gone = await store.attachments.softDelete(organization.id, c.req.valid('param').attachmentId, now);
        if (!gone) throw new ApiError('NOT_FOUND', 'No such attachment');
        return c.body(null, 204);
      }
      await store.attachments.softDelete(organization.id, attachment.id, now);
      await s.remove(attachment.storageKey);
      await store.audit.append({ organizationId: organization.id, actorType: 'API_KEY', actorId: apiKey.id, action: 'attachment.deleted', entityType: 'attachment', entityId: attachment.id, metadata: { kind: attachment.kind, filename: attachment.filename }, requestId: c.get('requestId') });
      return c.body(null, 204);
    },
  );

  /** The entity an attachment hangs on must exist in this organization (404 otherwise, like every entity route). */
  async function assertTarget(organizationId: string, target: { customerId: string } | { projectId: string } | { paymentId: string }): Promise<void> {
    if ('customerId' in target) {
      if (!(await store.customers.getById(organizationId, target.customerId))) throw new ApiError('NOT_FOUND', 'No such customer');
    } else if ('projectId' in target) {
      if (!(await store.projects.getById(organizationId, target.projectId))) throw new ApiError('NOT_FOUND', 'No such project');
    } else if (!(await store.payments.getById(organizationId, target.paymentId))) {
      throw new ApiError('NOT_FOUND', 'No such payment');
    }
  }

  return app;
}
