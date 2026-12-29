import { createHash } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { todayFor, validationError } from '../agreements/compose.js';
import { matchesDeclaredType } from '../attachments/magic-bytes.js';
import type { AppEnv } from '../auth/middleware.js';
import { ownRequestDoor } from '../document-requests/access.js';
import { nameFor } from '../document-requests/asking.js';
import { heldOf, makhzanAnswer } from '../document-requests/answers.js';
import { clientAnswer, freesKey } from '../document-requests/confirming.js';
import { CLIENT_LIST_LIMIT, CLOSED_FOR_DAYS, requestOfClient, requestsOfClient, toSign, type AnsweredOffices, type ClientDocumentRequest } from '../document-requests/client-side.js';
import { isOpen, isSigner, isTooLate, type DocumentRequestRecord } from '../document-requests/records.js';
import { changeKeyFrom, type DocumentRequests } from '../document-requests/service.js';
import { ApiError } from '../errors.js';
import { requestFingerprint, requireKey, runIdempotent, type IdempotentOutcome } from '../idempotency.js';
import { DECLINE_REASONS, MAX_DECLINE_NOTE, MAX_DOCUMENT_BYTES, MAX_DOCUMENT_FILES, type MakhzanRequest } from '../makhzan/contract.js';
import type { Organization, UserRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IsoDateSchema } from '../schemas.js';
import { signedFile } from './business-papers.js';
import { PERSON } from './security.js';

/**
 * MUT-2687 (epic MUT-1840, ADR-801): what accountants' offices ask of the selected profile, for its owners.
 *
 *   GET  /v1/document-requests                                             the open ones, and those closed lately
 *   GET  /v1/document-requests/{requestId}                                 one, read again when it may be old
 *   POST …/{requestId}/documents/{documentId}/files                        MUT-1851: hand a document in; goes to Makhzan in the same call
 *   POST …/{requestId}/decline                                             MUT-1851: won't send; ends the request
 *   POST …/{requestId}/confirmation/code, …/confirmation                   MUT-1851 (MAKH-99): the code before a first answer to an office
 *   POST …/{requestId}/sign-link                                           Makhzan's page, to read and sign; kept nowhere
 *   GET  …/{requestId}/documents/{documentId}/signed-copy                  the sealed PDF MTB3A keeps
 */
const BASE = '/v1/document-requests';
const ONE = `${BASE}/{requestId}`;
const FILES_PATH = `${BASE}/:requestId/documents/:documentId/files`;
export const OWN_DOCUMENT_REQUEST_ENDPOINTS: ReadonlySet<string> = new Set([`GET ${BASE}`, `GET ${BASE}/:requestId`, `POST ${FILES_PATH}`, `POST ${BASE}/:requestId/decline`, `POST ${BASE}/:requestId/confirmation/code`, `POST ${BASE}/:requestId/confirmation`, `POST ${BASE}/:requestId/sign-link`, `GET ${BASE}/:requestId/documents/:documentId/signed-copy`]);

const TAGS = ['Document requests'];
const SINCE = ' MUT-2687 (ADR-801). Since 1.641.0-mut2687.';
const SINCE_SENDING = ' MUT-1851 (ADR-801). Since 1.658.0-mut1851.';
const KEY = 'Send an `Idempotency-Key`; after a refusal (422, or 409 CONFLICT) use a new one.';
const CONFIRM = ' 409 CONFLICT reason CONFIRM_FIRST (`details.ways`, a list that may grow, and the masked `details.email`): this person’s first answer to this office. Nothing was stored; confirm at `…/confirmation`, then send the same again under the same Idempotency-Key. CANNOT_CONFIRM: only the office’s link is left.';
/** The parts' own headers. */
const MULTIPART_SLACK = 64 * 1024;
const SEND = 'own_document_requests.send';
/**
 * A send whose API died never answers, and its key would say "in progress" for ever. No send runs this long (Makhzan has 60
 * seconds), and Makhzan knows the key: sent again, it is stored once.
 */
const SEND_LEFT_BEHIND_MS = 5 * 60_000;
const tooLarge = () => new ApiError('PAYLOAD_TOO_LARGE', 'A document is at most 10 MB');
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ok = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const NOT_FOUND = errorResponse('Not an owner of this profile, no such request to it from an office that still has access and is answered in MTB3A (CLIENT_ANSWERS_OFFICES), or CLIENT_ANSWERS or Makhzan is off on this server');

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
    checking: z.boolean().openapi({ description: 'Sent, and being scanned: not the office’s yet, and nothing more to send. MUT-1851, since 1.658.0-mut1851.' }),
    submission: z.number().int().openapi({ description: 'How many times it was sent and passed the scan. Higher than when a sending began: that one, or another, arrived. MUT-1851, since 1.658.0-mut1851.' }),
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
    signerIsYou: z.boolean().openapi({ description: 'The signed-in person is the one who signs, by the address the office gave: offer `…/sign-link` to nobody else. False when it is not known. MUT-1851, since 1.658.0-mut1851.' }),
    documents: z.array(OwnDocumentSchema),
  })
  .openapi('OwnDocumentRequest');
const OwnRequestReadSchema = OwnRequestSchema.extend({ fresh: z.boolean().openapi({ description: 'False: Makhzan did not answer just now, and this is what was last known.' }) }).openapi('OwnDocumentRequestRead');
const SignLinkSchema = z.object({ url: z.string() }).openapi('DocumentRequestSignLink');
const SignedCopySchema = z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi('SignedDocumentCopy');

/** Optional to the parser, so that a missing part gets its own reason from `readFiles`. */
const FilesSchema = z
  .object({ files: z.any().optional().openapi({ type: 'array', items: { type: 'string', format: 'binary' }, description: 'One part for each page or PDF, in order: 1 to 20, PDF or JPEG by content, 10 MB in all. Names are ignored.' }) })
  .openapi('RequestedDocumentFiles', { required: ['files'] });
const DeclineSchema = z
  .object({ reason: z.enum(DECLINE_REASONS), note: z.string().trim().min(1).max(MAX_DECLINE_NOTE).optional().openapi({ description: 'The office reads it.' }) })
  .strict()
  .openapi('DeclineDocumentRequest');

const CodeSentSchema = z
  .object({
    confirmed: z.boolean().openapi({ description: 'True: this person confirmed already, and no code was sent.' }),
    email: z.string().nullable().openapi({ description: 'Where the code went, masked. Null when none was sent.' }),
    minutes: z.number().int().nullable().openapi({ description: 'How long the code works.' }),
  })
  .openapi('DocumentRequestCodeSent');
const ConfirmSchema = z.object({ code: z.string().regex(/^\d{6}$/) }).strict().openapi('ConfirmDocumentRequestAnswer');
const ConfirmedSchema = z.object({ confirmed: z.literal(true) }).openapi('DocumentRequestAnswerConfirmed');

/** The pages in order, checked by content. Whether each opens is Makhzan's to say. */
async function readFiles(form: FormData): Promise<Uint8Array[]> {
  const parts = form.getAll('files');
  const files = parts.flatMap((p) => (typeof p === 'string' ? [] : [p]));
  if (files.length === 0 || files.length < parts.length) throw validationError('FILE_REQUIRED', 'Send the document as `files`', { field: 'files' });
  if (files.length > MAX_DOCUMENT_FILES) throw validationError('TOO_MANY_FILES', 'A document is at most 20 files', { field: 'files' });
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_DOCUMENT_BYTES) throw tooLarge();
  const pages: Uint8Array[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!matchesDeclaredType(bytes, 'application/pdf') && !matchesDeclaredType(bytes, 'image/jpeg')) throw validationError('WRONG_KIND', 'Send a PDF or a JPEG', { field: 'files' });
    pages.push(bytes);
  }
  return pages;
}

const viewOf = ({ row, officeName }: ClientDocumentRequest, today: string, user: UserRecord): z.infer<typeof OwnRequestSchema> => ({
  id: row.id,
  officeName,
  status: row.status as Exclude<DocumentRequestRecord['status'], 'SENDING'>,
  dueOn: row.dueOn,
  overdue: isOpen(row.status) && row.dueOn !== null && row.dueOn < today,
  createdAt: row.createdAt.toISOString(),
  toSign: isOpen(row.status) && toSign(row) !== null,
  signer: row.snapshot.signerName,
  signerIsYou: isSigner(row, user.email),
  documents: row.snapshot.items.map((item) => ({ id: item.id, kind: item.kind, documentType: item.documentType, name: item.name, status: item.status, rejectReason: item.rejectReason, problem: item.problem, checking: item.checking ?? false, submission: item.submission, tooLate: isTooLate(item) })),
});

/** `requests` null: Makhzan is not configured (or CLIENT_ANSWERS is off), and the dark-launch gate answers 404 first. */
export function ownDocumentRequestRoutes({ requests: configured, offices }: { requests: DocumentRequests | null; offices: AnsweredOffices }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const notFound = () => new ApiError('NOT_FOUND', 'Not found');
  const requests = (): DocumentRequests => {
    if (!configured) throw notFound();
    return configured;
  };
  const deps = () => requests().deps;
  async function requestOf(organization: Organization, requestId: string): Promise<ClientDocumentRequest> {
    const found = await requestOfClient(deps().store, organization.id, requestId, offices);
    if (!found) throw notFound();
    return found;
  }
  /** On the client's record only: ids, never the link. */
  const audit = (c: Context<AppEnv>, organizationId: string, actorId: string, action: 'client_sent' | 'client_declined' | 'sign_opened' | 'signed_copy_opened', row: DocumentRequestRecord, documentId?: string) =>
    deps().store.audit.append({ organizationId, actorType: 'USER', actorId, action: `document_request.${action}`, entityType: 'document_request', entityId: row.id, metadata: { officeOrganizationId: row.askingOrganizationId, ...(documentId ? { documentId } : {}) }, requestId: c.get('requestId') ?? null });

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
      const { organization, user } = ownRequestDoor(c);
      const now = deps().now();
      const rows = await requestsOfClient(deps().store, organization.id, now, offices);
      c.header('Cache-Control', 'private, no-store');
      return c.json({ requests: rows.map((r) => viewOf(r, todayFor(organization, now), user)) }, 200);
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
      request: { params: RequestParams, query: z.object({ latest: z.literal('true').optional().openapi({ description: 'Read it from Makhzan now, whatever its age: after a send whose answer was lost. MUT-1851, since 1.658.0-mut1851.' }) }) },
      responses: { 200: ok('The request', OwnRequestReadSchema), 404: NOT_FOUND },
    }),
    async (c) => {
      const { organization, user } = ownRequestDoor(c);
      const { row, officeName } = await requestOf(organization, c.req.valid('param').requestId);
      const { request, fresh } = await requests().opened(row, { latest: c.req.valid('query').latest === 'true' });
      c.header('Cache-Control', 'private, no-store');
      return c.json({ ...viewOf({ row: request, officeName }, todayFor(organization, deps().now()), user), fresh }, 200);
    },
  );

  /**
   * The client's answer, sent on to Makhzan under this person's own key. `print` is what the key goes with, since a
   * multipart body differs each time it is built. Makhzan decides whether it still can be answered: what is kept here may
   * be behind, and after a lost answer it knows the key.
   */
  async function answer(
    c: Context<AppEnv>,
    input: { organization: Organization; user: UserRecord; asked: ClientDocumentRequest; operation: string; print: unknown; audited: 'client_sent' | 'client_declined'; documentId?: string },
    call: (row: DocumentRequestRecord & { makhzanId: string }, by: { id: string; name: string }, key: string) => Promise<MakhzanRequest>,
  ) {
    const { organization, user, operation, audited, documentId } = input;
    const { row, officeName } = input.asked;
    const key = requireKey(c, operation);
    const { userIdempotency } = deps().store;
    const userId = user.id;
    const outcome = await runIdempotent(
      { claim: (args) => userIdempotency.claim({ userId, ...args, ...(operation === SEND ? { staleBefore: new Date(args.at.getTime() - SEND_LEFT_BEHIND_MS) } : {}) }), complete: (args) => userIdempotency.complete({ userId, ...args }), fail: (args) => userIdempotency.fail({ userId, ...args }) },
      { key, operation, fingerprints: [requestFingerprint('POST', c.req.path, JSON.stringify(input.print))], now: deps().now() },
      async (): Promise<IdempotentOutcome> => {
        try {
          if (!row.makhzanId) throw notFound();
          const sent = call({ ...row, makhzanId: row.makhzanId }, { id: userId, name: nameFor(user.displayName, 'MTB3A') }, changeKeyFrom(userId, `${operation}\n${row.id}\n${documentId ?? ''}`, key));
          const kept = await requests().keep(row, await clientAnswer(c, requests(), row, sent));
          await audit(c, organization.id, userId, audited, row, documentId);
          return { status: 200, body: viewOf({ row: kept, officeName }, todayFor(organization, deps().now()), user) };
        } catch (err) {
          // Thrown, the key is free again: the same request goes through under it, once the person confirmed for one.
          if (!(err instanceof ApiError) || err.status >= 500 || freesKey(err)) throw err;
          return { status: err.status, body: err.toEnvelope(c.get('requestId')) };
        }
      },
    );
    if (outcome.replayed) c.header('Idempotent-Replayed', 'true');
    c.header('Cache-Control', 'private, no-store');
    return c.json(outcome.body as never, outcome.status as 200);
  }

  app.use(FILES_PATH, bodyLimit({ maxSize: MAX_DOCUMENT_BYTES + MULTIPART_SLACK, onError: (c) => c.json(tooLarge().toEnvelope(c.get('requestId')), 413) }));
  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/documents/{documentId}/files`,
      tags: TAGS,
      summary: 'Send a document that was asked for',
      description: `The whole document at once; Makhzan has it when this answers 200, and MTB3A’s own copy comes later. A read-only profile is refused (402 SUBSCRIPTION_LAPSED): its owner uses Makhzan’s link. The document then says \`checking\` until it is scanned, and SUBMITTED after; if the scan refuses it, it opens again with \`problem\`. 409 CONFLICT reason ALREADY_SENT: a co-owner, or somebody with the link, sent it first. ${KEY} The same key with the same files sends once, also after a lost answer.${CONFIRM}${SINCE_SENDING}`,
      security: PERSON,
      request: { params: DocumentParams, body: { required: true as const, content: { 'multipart/form-data': { schema: FilesSchema } } } },
      responses: {
        200: ok('The request, with it', OwnRequestSchema),
        404: NOT_FOUND,
        409: errorResponse('CONFLICT, details.reason ALREADY_SENT, REQUEST_CLOSED, NOT_AN_UPLOAD, CONFIRM_FIRST or CANNOT_CONFIRM; or OPERATION_IN_PROGRESS'),
        413: errorResponse('PAYLOAD_TOO_LARGE: over 10 MB'),
        422: errorResponse('VALIDATION_FAILED, details.reason FILE_REQUIRED, TOO_MANY_FILES, WRONG_KIND, UNREADABLE or REQUEST_REFUSED; or IDEMPOTENCY_KEY_REUSED'),
        429: errorResponse('RATE_LIMITED'),
        503: errorResponse('SERVICE_UNAVAILABLE, details.reason MAKHZAN_UNAVAILABLE, MAKHZAN_BUSY, FORBIDDEN (Makhzan does not take answers from MTB3A yet) or BUSINESS_STOPPED: try again with the same Idempotency-Key'),
      },
    }),
    async (c) => {
      const { organization, user } = ownRequestDoor(c);
      const { requestId, documentId } = c.req.valid('param');
      const asked = await requestOf(organization, requestId);
      if (!asked.row.snapshot.items.some((i) => i.id === documentId)) throw notFound();
      const files = await readFiles(await c.req.formData());
      const print = files.map((bytes) => createHash('sha256').update(bytes).digest('hex'));
      return answer(c, { organization, user, asked, operation: SEND, print, audited: 'client_sent', documentId }, (row, by, key) => deps().client.handIn(row.askingOrganizationId, row.makhzanId, documentId, { by, files }, key));
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/decline`,
      tags: TAGS,
      summary: 'Decline a request',
      description: `Ends the whole request; what was sent stays with the office. A document to sign is declined on Makhzan’s page only: 409 CONFLICT reason NOT_AN_UPLOAD. ${KEY}${CONFIRM}${SINCE_SENDING}`,
      security: PERSON,
      request: { params: RequestParams, body: { required: true as const, content: { 'application/json': { schema: DeclineSchema } } } },
      responses: {
        200: ok('The request, declined', OwnRequestSchema),
        404: NOT_FOUND,
        409: errorResponse('CONFLICT, details.reason REQUEST_CLOSED, NOT_AN_UPLOAD, CONFIRM_FIRST or CANNOT_CONFIRM; or OPERATION_IN_PROGRESS'),
        422: errorResponse('VALIDATION_FAILED or IDEMPOTENCY_KEY_REUSED'),
        429: errorResponse('RATE_LIMITED'),
        503: errorResponse('SERVICE_UNAVAILABLE, details.reason MAKHZAN_UNAVAILABLE, MAKHZAN_BUSY, FORBIDDEN (Makhzan does not take answers from MTB3A yet) or BUSINESS_STOPPED: try again with the same Idempotency-Key'),
      },
    }),
    async (c) => {
      const { organization, user } = ownRequestDoor(c);
      const asked = await requestOf(organization, c.req.valid('param').requestId);
      const { reason, note } = c.req.valid('json');
      return answer(c, { organization, user, asked, operation: 'own_document_requests.decline', print: { reason, note: note ?? null }, audited: 'client_declined' }, (row, by, key) => deps().client.decline(row.askingOrganizationId, row.makhzanId, { by, reason, ...(note ? { note } : {}) }, key));
    },
  );

  /** Who confirms is the signed-in person, never what a body says. */
  async function confirming<T>(c: Context<AppEnv>, requestId: string, call: (officeId: string, makhzanId: string, by: { id: string; name: string }) => Promise<T>): Promise<T> {
    const { organization, user } = ownRequestDoor(c);
    const { row } = await requestOf(organization, requestId);
    if (!row.makhzanId) throw notFound();
    c.header('Cache-Control', 'private, no-store');
    return clientAnswer(c, requests(), row, call(row.askingOrganizationId, row.makhzanId, { id: user.id, name: nameFor(user.displayName, 'MTB3A') }));
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/confirmation/code`,
      tags: TAGS,
      summary: 'Send the code that confirms a first answer',
      description: `Makhzan emails a code to the address the office gave for this request; nobody can name another. Only when the person asks for it. After 429 the code sent before still works.${SINCE_SENDING}`,
      security: PERSON,
      request: { params: RequestParams },
      responses: {
        200: ok('Sent, or not needed', CodeSentSchema),
        404: NOT_FOUND,
        409: errorResponse('CONFLICT, details.reason CANNOT_CONFIRM, REQUEST_CLOSED or NOT_AN_UPLOAD'),
        429: errorResponse('RATE_LIMITED, with Retry-After'),
        503: errorResponse('SERVICE_UNAVAILABLE, details.reason MAIL_FAILED, FORBIDDEN, BUSINESS_STOPPED or MAKHZAN_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const sent = await confirming(c, c.req.valid('param').requestId, (officeId, id, by) => deps().client.confirmationCode(officeId, id, by));
      return c.json({ confirmed: sent.confirmed, email: sent.email, minutes: sent.minutes }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/confirmation`,
      tags: TAGS,
      summary: 'Confirm a first answer with the code',
      description: `Then send the same answer again under its own Idempotency-Key. MTB3A keeps and logs the code nowhere.${SINCE_SENDING}`,
      security: PERSON,
      request: { params: RequestParams, body: { required: true as const, content: { 'application/json': { schema: ConfirmSchema } } } },
      responses: {
        200: ok('Confirmed', ConfirmedSchema),
        404: NOT_FOUND,
        409: errorResponse('CONFLICT, details.reason CANNOT_CONFIRM, WAY_NOT_OFFERED (`details.ways`), REQUEST_CLOSED or NOT_AN_UPLOAD'),
        422: errorResponse('VALIDATION_FAILED, details.reason CODE_WRONG (`details.triesLeft`; 0: the code is dead) or CODE_EXPIRED'),
        429: errorResponse('RATE_LIMITED, with Retry-After'),
        503: errorResponse('SERVICE_UNAVAILABLE, details.reason FORBIDDEN, BUSINESS_STOPPED or MAKHZAN_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const { code } = c.req.valid('json');
      return c.json(await confirming(c, c.req.valid('param').requestId, (officeId, id, by) => deps().client.confirm(officeId, id, { by, code })), 200);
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
      const link = await makhzanAnswer(requests(), c.get('requestId'), deps().client.link(row.askingOrganizationId, row.makhzanId, by, false, 'RECIPIENT'), row);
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
