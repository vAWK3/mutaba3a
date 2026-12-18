import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { parseAmount, validationError } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { checkFile } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { ApiError } from '../errors.js';
import { MAX_ISSUED_PAPERS, serializePaper } from '../linked/issued-papers.js';
import { rankMatches } from '../matching/document-match.js';
import type { AttachmentRecord, LedgerStore } from '../repositories/ports.js';
import { CreateIssuedPaperRequestSchema, CreateIssuedPaperResponseSchema, IssuedPaperMatchesQuerySchema, IssuedPaperMatchesSchema, IssuedPaperParamSchema, IssuedPaperSchema, IssuedDocumentIdParamSchema } from '../schemas.js';
import { issuingProfileOf } from './issuing.js';
import type { AttachmentOptions } from './attachments.js';
import { PERSON } from './security.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const SINCE = 'Since 1.470.0-mut2176.';
/** How far a paper's date may sit from a document's to count as recent. */
const MATCH_WINDOW_DAYS = 14;
const MATCH_READ = 100;

/**
 * MUT-2176 (epic MUT-2175, ADR-643): outside papers on an issued document, behind LINKED_PAPERS (404 while off). A paper
 * is uploaded straight onto the document (so a person can leave the pane before the upload finishes), taken off it
 * (the file stays, unlinked) and put back (Undo). It carries no money and never enters `chain` or a next step.
 */
export function issuedPaperRoutes(store: LedgerStore, options: AttachmentOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function papersOn(c: Context<AppEnv>): void {
    if (!c.get('linkedPapers')) throw new ApiError('NOT_FOUND', 'Not found');
  }
  function storage(): AttachmentStorage {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  }
  async function documentOf(c: Context<AppEnv>, documentId: string) {
    const organization = await issuingProfileOf(store, c, 'issue');
    const document = await store.issuing.getById(organization.id, documentId);
    if (!document) throw new ApiError('NOT_FOUND', 'No such document');
    return { organization, document };
  }
  function audit(c: Context<AppEnv>, organizationId: string, action: string, documentId: string, metadata: Record<string, string | null>) {
    return store.audit.append({ organizationId, actorType: 'USER', actorId: sessionAuth(c).user.id, action, entityType: 'issued_document', entityId: documentId, metadata, requestId: c.get('requestId') ?? null });
  }
  /** A paper of this document (live, linked to it); 404 otherwise. */
  async function paperOn(organizationId: string, documentId: string, attachmentId: string): Promise<AttachmentRecord> {
    const paper = await store.attachments.getById(organizationId, attachmentId);
    if (!paper || paper.issuedDocumentId !== documentId) throw new ApiError('NOT_FOUND', 'No such paper on this document');
    return paper;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/papers',
      tags: ['Issuing'],
      summary: 'Start an upload of a paper onto an issued document (MUT-2176)',
      description: `A delivery note, an order or any other file from outside MTB3A, linked to this document when the upload starts. PUT the bytes to upload.url, then POST …/papers/{attachmentId}/complete; the row shows as UPLOADING until then. PDF, JPEG or PNG up to 10 MB, at most ${MAX_ISSUED_PAPERS} papers a document (422 TOO_MANY_PAPERS). It carries no money. Needs the right to issue; 404 while LINKED_PAPERS is off. Audited as issued_document.paper_linked. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema, body: jsonBody(CreateIssuedPaperRequestSchema) },
      responses: { 201: json('Upload started', CreateIssuedPaperResponseSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const s = storage();
      const { documentId } = c.req.valid('param');
      const body = c.req.valid('json');
      const { organization } = await documentOf(c, documentId);
      const file = checkFile(body);
      if (!file.ok) throw validationError(file.reason, `Upload refused: ${file.reason}`);
      if ((await store.attachments.countPapers(organization.id, documentId)) >= MAX_ISSUED_PAPERS) throw validationError('TOO_MANY_PAPERS', `A document holds at most ${MAX_ISSUED_PAPERS} papers`);
      const now = c.get('now')();
      const keyed = await store.attachments.createPaper(
        {
          organizationId: organization.id,
          kind: 'OTHER',
          filename: body.filename,
          mimeType: body.mimeType,
          sizeBytes: body.sizeBytes,
          customerId: null,
          projectId: null,
          paymentId: null,
          invoiceNumber: body.number ?? null,
          invoiceDate: body.date ?? null,
          uploadedByKeyId: null,
          requestId: c.get('requestId') ?? null,
          issuedDocumentId: documentId,
          paperKind: body.kind,
          linkedAt: now,
          linkedByUserId: sessionAuth(c).user.id,
        },
        now,
      );
      const upload = await s.signUpload(keyed.storageKey, { mimeType: body.mimeType, sizeBytes: body.sizeBytes, ttlSeconds: options.urlTtlSeconds, now });
      await audit(c, organization.id, 'issued_document.paper_linked', documentId, { attachmentId: keyed.id, kind: body.kind });
      return c.json({ paper: serializePaper(keyed), upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/papers/{attachmentId}/complete',
      tags: ['Issuing'],
      summary: 'Finish a paper upload (MUT-2176)',
      description: `Verifies the object and marks the paper READY (scanned like every attachment, ADR-381). 422 UPLOAD_INCOMPLETE or UPLOAD_MISMATCH as an attachment's. Idempotent once READY. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedPaperParamSchema },
      responses: { 200: json('READY', IssuedPaperSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const s = storage();
      const { documentId, attachmentId } = c.req.valid('param');
      const { organization } = await documentOf(c, documentId);
      const paper = await paperOn(organization.id, documentId, attachmentId);
      if (paper.status === 'READY') return c.json(serializePaper(paper), 200);
      const { generation } = await verifyUploadedObject(s, paper);
      const ready = await store.attachments.completePaper(organization.id, paper.id, c.get('now')(), generation);
      if (!ready) throw new ApiError('NOT_FOUND', 'No such paper on this document');
      return c.json(serializePaper(ready), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/issued-documents/{documentId}/papers/{attachmentId}',
      tags: ['Issuing'],
      summary: 'Unlink a paper from an issued document (MUT-2176)',
      description: `The file and its row stay, unlinked (nothing is deleted); POST …/link puts it back (Undo). 404 for a paper not linked to this document. Audited as issued_document.paper_unlinked. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedPaperParamSchema },
      responses: { 200: json('Unlinked', IssuedPaperSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const { documentId, attachmentId } = c.req.valid('param');
      const { organization } = await documentOf(c, documentId);
      const result = await store.attachments.unlinkPaper(organization.id, attachmentId, documentId);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such paper on this document');
      await audit(c, organization.id, 'issued_document.paper_unlinked', documentId, { attachmentId, kind: result.paper.paperKind ?? null });
      return c.json(serializePaper(result.paper), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/papers/{attachmentId}/link',
      tags: ['Issuing'],
      summary: 'Link an unlinked paper to an issued document again (MUT-2176)',
      description: `Undo of an unlink, or moving a paper to another document: the paper keeps its kind, number and date. 404 for an attachment that is not an unlinked paper of this profile; 422 TOO_MANY_PAPERS. Audited as issued_document.paper_linked. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedPaperParamSchema },
      responses: { 200: json('Linked', IssuedPaperSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const { documentId, attachmentId } = c.req.valid('param');
      const { organization } = await documentOf(c, documentId);
      const stored = await store.attachments.getById(organization.id, attachmentId);
      if (!stored || !stored.paperKind || stored.issuedDocumentId) throw new ApiError('NOT_FOUND', 'No such unlinked paper');
      if ((await store.attachments.countPapers(organization.id, documentId)) >= MAX_ISSUED_PAPERS) throw validationError('TOO_MANY_PAPERS', `A document holds at most ${MAX_ISSUED_PAPERS} papers`);
      const result = await store.attachments.linkPaper(organization.id, attachmentId, { issuedDocumentId: documentId, paperKind: stored.paperKind, number: stored.invoiceNumber, date: stored.invoiceDate, userId: sessionAuth(c).user.id, at: c.get('now')() });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such unlinked paper');
      await audit(c, organization.id, 'issued_document.paper_linked', documentId, { attachmentId, kind: stored.paperKind });
      return c.json(serializePaper(result.paper), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/paper-matches',
      tags: ['Issuing'],
      summary: 'The issued documents a paper probably belongs to (MUT-2176)',
      description: `The "Matches" group of the Link to… picker: the profile's newest issued documents ranked by the shared matcher against what the paper names (party, number, amount, date within ${MATCH_WINDOW_DAYS} days). It only orders the choices; nothing links without a person's tap. At most 20. Needs the right to issue (an accountant's read grant is refused). 404 while LINKED_PAPERS is off. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { query: IssuedPaperMatchesQuerySchema },
      responses: { 200: json('Ranked documents', IssuedPaperMatchesSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      papersOn(c);
      const organization = await issuingProfileOf(store, c, 'issue');
      const q = c.req.valid('query');
      const page = await store.issuing.list(organization.id, {}, { limit: MATCH_READ, cursor: null });
      const target = { party: q.party ?? null, number: q.number ?? null, amountMinor: null, currency: q.currency ?? null, date: q.date ?? null };
      const ranked = rankMatches(
        { ...target, amountMinor: q.currency && q.amount ? parseAmount(q.amount, q.currency) : null },
        page.items,
        (d) => ({ id: d.id, party: typeof d.customer?.name === 'string' ? d.customer.name : null, number: String(d.number), amountMinor: d.grossMinor, currency: d.currency, date: d.documentDate }),
        MATCH_WINDOW_DAYS,
      );
      return c.json({ items: ranked.map((r) => ({ documentId: r.item.id, docType: r.item.docType, number: r.item.number, documentDate: r.item.documentDate, matchedBy: r.matchedBy })) }, 200);
    },
  );

  return app;
}
