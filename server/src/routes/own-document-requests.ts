import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor } from '../agreements/compose.js';
import type { AppEnv } from '../auth/middleware.js';
import { ownRequestDoor } from '../document-requests/access.js';
import { nameFor } from '../document-requests/asking.js';
import { heldOf, makhzanAnswer } from '../document-requests/answers.js';
import { CLIENT_LIST_LIMIT, CLOSED_FOR_DAYS, requestOfClient, requestsOfClient, toSign, type ClientDocumentRequest } from '../document-requests/client-side.js';
import { isOpen, isTooLate, type DocumentRequestRecord } from '../document-requests/records.js';
import type { DocumentRequests } from '../document-requests/service.js';
import { ApiError } from '../errors.js';
import type { Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IsoDateSchema } from '../schemas.js';
import { signedFile } from './business-papers.js';
import { PERSON } from './security.js';

/**
 * MUT-2687 (epic MUT-1840, ADR-801): what accountants' offices ask of the selected profile, for its owners.
 *
 *   GET  /v1/document-requests                                             the open ones, and those closed lately
 *   GET  /v1/document-requests/{requestId}                                 one, read again when it may be old
 *   POST …/{requestId}/sign-link                                           Makhzan's page, to read and sign; kept nowhere
 *   GET  …/{requestId}/documents/{documentId}/signed-copy                  the sealed PDF MTB3A keeps
 *
 * Sending a file and declining wait for Makhzan's door for the client's app (MAKH-87).
 */
const BASE = '/v1/document-requests';
const ONE = `${BASE}/{requestId}`;
export const OWN_DOCUMENT_REQUEST_ENDPOINTS: ReadonlySet<string> = new Set([`GET ${BASE}`, `GET ${BASE}/:requestId`, `POST ${BASE}/:requestId/sign-link`, `GET ${BASE}/:requestId/documents/:documentId/signed-copy`]);

const TAGS = ['Document requests'];
const SINCE = ' MUT-2687 (ADR-801). Since 1.641.0-mut2687.';
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ok = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const NOT_FOUND = errorResponse('Not an owner of this profile, no such request to it from an office that still has access, or CLIENT_ANSWERS or Makhzan is off on this server');

const RequestParams = z.object({ requestId: z.string().uuid().openapi({ param: { name: 'requestId', in: 'path' } }) });
const DocumentParams = RequestParams.extend({ documentId: z.string().uuid().openapi({ param: { name: 'documentId', in: 'path' } }) });

const OwnDocumentSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(['UPLOAD', 'SIGN']),
    documentType: z.string().openapi({ description: '`id_card`, `company_registration`, `bank_confirmation` or `custom`.' }),
    name: z.string().nullable().openapi({ description: 'The office’s own name for a custom document.' }),
    status: z.enum(['PENDING', 'SUBMITTED', 'REJECTED', 'SIGNED']).openapi({ description: 'REJECTED: needed again.' }),
    rejectReason: z.string().nullable().openapi({ description: 'The office’s words.' }),
    problem: z.string().nullable().openapi({ description: 'Why it opened again by itself: `INFECTED` or `UNSCANNED`.' }),
    tooLate: z.boolean().openapi({ description: 'To sign, and nobody did in time: it can’t be signed any more. MUT-2688.' }),
  })
  .openapi('OwnRequestedDocument');
const OwnRequestSchema = z
  .object({
    id: z.string().uuid(),
    officeName: z.string(),
    status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'DECLINED', 'CANCELLED']),
    dueOn: IsoDateSchema.nullable(),
    overdue: z.boolean(),
    createdAt: z.string().datetime(),
    toSign: z.boolean().openapi({ description: 'A document waits for a signature: `…/sign-link` opens it.' }),
    signer: z.string().nullable().openapi({ description: 'Who signs, by name: Makhzan’s code goes to that person only. Null when nothing is to be signed, or it is not known.' }),
    documents: z.array(OwnDocumentSchema),
  })
  .openapi('OwnDocumentRequest');
const OwnRequestReadSchema = OwnRequestSchema.extend({ fresh: z.boolean().openapi({ description: 'False: Makhzan did not answer just now, and this is what was last known.' }) }).openapi('OwnDocumentRequestRead');
const SignLinkSchema = z.object({ url: z.string() }).openapi('DocumentRequestSignLink');
const SignedCopySchema = z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi('SignedDocumentCopy');

const viewOf = ({ row, officeName }: ClientDocumentRequest, today: string): z.infer<typeof OwnRequestSchema> => ({
  id: row.id,
  officeName,
  status: row.status as Exclude<DocumentRequestRecord['status'], 'SENDING'>,
  dueOn: row.dueOn,
  overdue: isOpen(row.status) && row.dueOn !== null && row.dueOn < today,
  createdAt: row.createdAt.toISOString(),
  toSign: isOpen(row.status) && toSign(row) !== null,
  signer: row.snapshot.signerName,
  documents: row.snapshot.items.map((item) => ({ id: item.id, kind: item.kind, documentType: item.documentType, name: item.name, status: item.status, rejectReason: item.rejectReason, problem: item.problem, tooLate: isTooLate(item) })),
});

/** `requests` null: Makhzan is not configured (or CLIENT_ANSWERS is off), and the dark-launch gate answers 404 first. */
export function ownDocumentRequestRoutes({ requests: configured }: { requests: DocumentRequests | null }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const notFound = () => new ApiError('NOT_FOUND', 'Not found');
  const requests = (): DocumentRequests => {
    if (!configured) throw notFound();
    return configured;
  };
  const deps = () => requests().deps;
  async function requestOf(organization: Organization, requestId: string): Promise<ClientDocumentRequest> {
    const found = await requestOfClient(deps().store, organization.id, requestId);
    if (!found) throw notFound();
    return found;
  }
  /** On the client's record only: ids, never the link. */
  const audit = (c: Context<AppEnv>, organizationId: string, actorId: string, action: 'sign_opened' | 'signed_copy_opened', row: DocumentRequestRecord) =>
    deps().store.audit.append({ organizationId, actorType: 'USER', actorId, action: `document_request.${action}`, entityType: 'document_request', entityId: row.id, metadata: { officeOrganizationId: row.askingOrganizationId }, requestId: c.get('requestId') ?? null });

  app.openapi(
    createRoute({
      method: 'get',
      path: BASE,
      tags: TAGS,
      summary: 'What accountants’ offices ask of this profile',
      description: `Open requests and those closed in the last ${CLOSED_FOR_DAYS} days, newest first, at most ${CLIENT_LIST_LIMIT}. Owners and co-owners only. An office whose access ended is left out. From what MTB3A holds; Makhzan is not asked.${SINCE}`,
      security: PERSON,
      responses: { 200: ok('The requests', z.object({ requests: z.array(OwnRequestSchema) }).openapi('OwnDocumentRequestList')), 404: NOT_FOUND },
    }),
    async (c) => {
      const { organization } = ownRequestDoor(c);
      const now = deps().now();
      const rows = await requestsOfClient(deps().store, organization.id, now);
      c.header('Cache-Control', 'private, no-store');
      return c.json({ requests: rows.map((r) => viewOf(r, todayFor(organization, now))) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: ONE,
      tags: TAGS,
      summary: 'One request to this profile',
      description: `An open request last read over a minute ago is read from Makhzan again; when Makhzan does not answer, what was last known comes with \`fresh: false\`.${SINCE}`,
      security: PERSON,
      request: { params: RequestParams },
      responses: { 200: ok('The request', OwnRequestReadSchema), 404: NOT_FOUND },
    }),
    async (c) => {
      const { organization } = ownRequestDoor(c);
      const { row, officeName } = await requestOf(organization, c.req.valid('param').requestId);
      const { request, fresh } = await requests().opened(row);
      c.header('Cache-Control', 'private, no-store');
      return c.json({ ...viewOf({ row: request, officeName }, todayFor(organization, deps().now())), fresh }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/sign-link`,
      tags: TAGS,
      summary: 'Open the document to sign',
      description: `Makhzan’s page, where the document is read and signed; Makhzan sends the code to the signer itself. Open it at once: MTB3A keeps and logs it nowhere. 409 CONFLICT reason NOTHING_TO_SIGN when no document waits for a signature.${SINCE}`,
      security: PERSON,
      request: { params: RequestParams },
      responses: { 200: ok('The page', SignLinkSchema), 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason NOTHING_TO_SIGN, TOO_LATE or REQUEST_CLOSED'), 503: errorResponse('SERVICE_UNAVAILABLE, details.reason MAKHZAN_UNAVAILABLE') },
    }),
    async (c) => {
      const { organization, user } = ownRequestDoor(c);
      const { row } = await requestOf(organization, c.req.valid('param').requestId);
      if (isOpen(row.status) && row.snapshot.items.some(isTooLate)) throw new ApiError('CONFLICT', 'It can’t be signed any more', { reason: 'TOO_LATE' });
      if (!row.makhzanId || !isOpen(row.status) || !toSign(row)) throw new ApiError('CONFLICT', 'No document waits for a signature', { reason: 'NOTHING_TO_SIGN' });
      const by = { id: user.id, name: nameFor(user.displayName, 'MTB3A') };
      const link = await makhzanAnswer(requests(), c.get('requestId'), deps().client.link(row.askingOrganizationId, row.makhzanId, by, false), row);
      // A code is only for a request without an email, which a signature never is. It must not reach the client's app.
      if (link.code !== undefined) deps().logger.error({ event: 'makhzan_code_with_sign_link', documentRequestId: row.id }, 'makhzan returned a code with a link to sign; it was dropped');
      await audit(c, organization.id, user.id, 'sign_opened', row);
      c.header('Cache-Control', 'no-store');
      return c.json({ url: link.url }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${ONE}/documents/{documentId}/signed-copy`,
      tags: TAGS,
      summary: 'Your copy of a signed document',
      description: `A short-lived signed link to the sealed PDF MTB3A keeps. Signed documents only. 409 CONFLICT reason FILE_NOT_READY until it has arrived and is scanned.${SINCE}`,
      security: PERSON,
      request: { params: DocumentParams },
      responses: { 200: ok('The link', SignedCopySchema), 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason FILE_NOT_READY') },
    }),
    async (c) => {
      const { organization, user } = ownRequestDoor(c);
      const { requestId, documentId } = c.req.valid('param');
      const { row } = await requestOf(organization, requestId);
      const item = row.snapshot.items.find((i) => i.id === documentId && i.kind === 'SIGN' && i.status === 'SIGNED');
      const { store, storage, now } = deps();
      if (!item || !storage) throw notFound();
      const held = heldOf(await store.documentRequests.filesOf(organization.id, row.id), item);
      if (!held?.attachment) throw new ApiError('CONFLICT', 'The file is not ready yet', { reason: 'FILE_NOT_READY' });
      const signed = await signedFile(storage, held.attachment, now());
      await audit(c, organization.id, user.id, 'signed_copy_opened', row);
      c.header('Cache-Control', 'no-store');
      return c.json(signed, 200);
    },
  );

  return app;
}
