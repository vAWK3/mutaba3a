import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { deskGrantsOf } from '../accountants/office.js';
import type { AppEnv } from '../auth/middleware.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { cleanTypeName, copiedTypeName, makhzanOn, MAX_CUSTOM_TYPES } from '../business-papers/custom-types.js';
import { manageUrlFor, readOfficeTypes, savesNewTypes } from '../business-papers/office-types.js';
import { paperKindSpec } from '../business-papers/papers.js';
import { FILE_REQUESTED_DOCUMENT, requestDoor, requestFilingDoor, type RequestActor } from '../document-requests/access.js';
import { isHeld, isOpen, type DocumentRequestRecord, type RequestFileRecord, type RequestItem } from '../document-requests/records.js';
import { changeKeyFrom, paperKindOf, requestIdFrom, type DocumentRequests } from '../document-requests/service.js';
import { ApiError } from '../errors.js';
import { featureOn } from '../feature-grants.js';
import { identityIdempotent, requireKey } from '../idempotency.js';
import { MakhzanRefused, MakhzanUnavailable } from '../makhzan/client.js';
import { REQUEST_LANGUAGES, UPLOAD_DOCUMENT_TYPES, type MakhzanRequest, type NewRequestItem } from '../makhzan/contract.js';
import { isBusinessProfile, profileOwnerOf } from '../personal-profile.js';
import type { AttachmentRecord, BusinessPaperRecord, LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IsoDateSchema, ProfileIdParamSchema } from '../schemas.js';
import { fromLibrary, signedFile } from './business-papers.js';

/**
 * MUT-2398 (epic MUT-1840, ADR-774): an accountant's office asks a client for documents through Makhzan, follows the
 * request and adds what came to the client's business papers. Session only, no X-Mutaba3a-Profile; the client is named in
 * the path (document-requests/access.ts). Without Makhzan configured every route is 404 before authentication (app.ts).
 *
 *   GET  /v1/clients/document-requests                                     the desk: open, overdue, completed per client
 *   GET  /v1/clients/{profileId}/document-requests                         the client's requests
 *   GET  /v1/clients/{profileId}/document-requests/options                 what the drawer offers
 *   GET  /v1/clients/{profileId}/document-requests/usage                   MUT-2591: the office's requests this month
 *   POST /v1/clients/{profileId}/document-requests                         ask
 *   GET  /v1/clients/{profileId}/document-requests/{requestId}             one, read again when it may be old
 *   POST …/{requestId}/link                                                the link, and the code: shown once, kept nowhere
 *   POST …/{requestId}/remind | /cancel
 *   POST …/{requestId}/documents/{documentId}/send-back
 *   GET  …/{requestId}/documents/{documentId}/file                         a signed link to our copy
 *   POST …/{requestId}/documents/{documentId}/add-to-papers                one document
 *   POST …/{requestId}/add-to-papers                                       all those whose place is empty
 */
const BASE = '/v1/clients/{profileId}/document-requests';
const ONE = `${BASE}/{requestId}`;
const DOCUMENT = `${ONE}/documents/{documentId}`;
const honoPath = (path: string) => path.replace(/\{(\w+)\}/g, ':$1');
export const DOCUMENT_REQUEST_ENDPOINTS: ReadonlySet<string> = new Set(
  ([['GET', '/v1/clients/document-requests'], ['GET', BASE], ['POST', BASE], ['GET', `${BASE}/options`], ['GET', `${BASE}/usage`], ['GET', ONE], ['POST', `${ONE}/link`], ['POST', `${ONE}/remind`], ['POST', `${ONE}/cancel`], ['POST', `${ONE}/add-to-papers`], ['POST', `${DOCUMENT}/send-back`], ['GET', `${DOCUMENT}/file`], ['POST', `${DOCUMENT}/add-to-papers`]] as const).map(
    ([method, path]) => `${method} ${honoPath(path)}`,
  ),
);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const SINCE = ' MUT-2398 (ADR-774). Additive since 1.610.0-mut2398.';
const LIST_LIMIT = 100;
const MAX_ITEMS = 20;
const TAGS = ['Document requests'];

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ok = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const body = <T extends z.ZodType>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const NOT_FOUND = errorResponse('Not one of your office’s clients, not a request of your office, or Makhzan is not connected on this server');
const READ_ONLY = errorResponse('READ_ONLY_PROFILE, details.reason ACCOUNTANT_READ_ONLY: this grant only reads');
const DOWN = errorResponse('SERVICE_UNAVAILABLE, details.reason MAKHZAN_UNAVAILABLE: Makhzan did not answer; try again with the same Idempotency-Key');
const KEY = 'Send an `Idempotency-Key`: the same key again never does it twice.';

const RequestParams = ProfileIdParamSchema.extend({ requestId: z.string().uuid().openapi({ param: { name: 'requestId', in: 'path' } }) });
const DocumentParams = RequestParams.extend({ documentId: z.string().uuid().openapi({ param: { name: 'documentId', in: 'path' } }) });
const LabelsSchema = z.object({ he: z.string(), ar: z.string(), en: z.string() });

const PaperPlaceSchema = z
  .object({
    kind: z.string().openapi({ description: 'The business paper it would be.' }),
    current: z.object({ id: z.string().uuid(), savedAt: z.string().datetime() }).nullable().openapi({ description: 'The paper there now; send its id as `replaces`. Null: the place is empty.' }),
    added: z.boolean().openapi({ description: 'The paper there now was added from this document.' }),
  })
  .openapi('RequestedDocumentPaper');
const DocumentSchema = z
  .object({
    id: z.string().uuid(),
    documentType: z.string().openapi({ description: '`id_card`, `company_registration`, `bank_confirmation` or `custom`.' }),
    name: z.string().nullable().openapi({ description: 'The office’s own name for a custom document, as it was asked.' }),
    status: z.enum(['PENDING', 'SUBMITTED', 'REJECTED', 'SIGNED']).openapi({ description: 'REJECTED: sent back, and waiting for the client.' }),
    submission: z.number().int().openapi({ description: 'How many times the client sent it; name it when you send it back or add it.' }),
    rejectReason: z.string().nullable(),
    problem: z.string().nullable().openapi({ description: 'Why it opened again by itself: `INFECTED` or `UNSCANNED`.' }),
    receivedAt: z.string().nullable(),
    file: z
      .object({ state: z.enum(['WAITING', 'CHECKING', 'READY', 'REFUSED']), mimeType: z.string().nullable(), sizeBytes: z.number().int().nullable() })
      .nullable()
      .openapi({ description: 'Our copy of what was sent last; null before. WAITING: being fetched. CHECKING: being scanned. READY: it opens. REFUSED: it will not (infected, or never arrived).' }),
    paper: PaperPlaceSchema.nullable().openapi({ description: 'Null when it can’t be added: a personal client, business papers off, or a document asked for by name only.' }),
  })
  .openapi('RequestedDocument');
const requestShape = {
  id: z.string().uuid(),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'DECLINED', 'CANCELLED']),
  overdue: z.boolean(),
  dueOn: IsoDateSchema.nullable(),
  delivery: z.enum(['EMAIL', 'LINK']),
  notDelivered: z.boolean().openapi({ description: 'The last email did not arrive. Remind sends it again.' }),
  emailWaiting: z.boolean().openapi({ description: 'A daily cap on emails is full; it goes by itself later.' }),
  createdAt: z.string().datetime(),
  sentAt: z.string().nullable(),
  remindedAt: z.string().nullable(),
  linkExpiresAt: z.string().nullable(),
  declineReason: z.string().nullable(),
  declineNote: z.string().nullable(),
};
const RequestSummarySchema = z
  .object({ ...requestShape, documents: z.array(z.object({ id: z.string().uuid(), documentType: z.string(), name: z.string().nullable(), status: DocumentSchema.shape.status })) })
  .openapi('DocumentRequestSummary');
const RequestSchema = z
  .object({ ...requestShape, documents: z.array(DocumentSchema), canWrite: z.boolean(), fresh: z.boolean().openapi({ description: 'False: Makhzan did not answer just now, and this is what was last known.' }) })
  .openapi('DocumentRequest');

const NewDocumentSchema = z
  .object({
    documentType: z.enum(UPLOAD_DOCUMENT_TYPES).optional(),
    typeId: z.string().uuid().optional().openapi({ description: 'One of the office’s saved types.' }),
    name: z.string().max(200).optional().openapi({ description: 'A new type by name, 1 to 60 characters; it is saved for the office’s next requests.' }),
  })
  .strict()
  .openapi('NewRequestedDocument', { description: 'Exactly one of the three.' });
const NewRequestSchema = z
  .object({
    documents: z.array(NewDocumentSchema).min(1).max(MAX_ITEMS),
    recipient: z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254).nullable().optional().openapi({ description: 'Leave it out to copy a link and a code instead.' }) }).strict(),
    language: z.enum(REQUEST_LANGUAGES),
    dueOn: IsoDateSchema.nullable().optional(),
  })
  .strict()
  .openapi('NewDocumentRequest');
const LinkRequestSchema = z.object({ renew: z.boolean().optional().openapi({ description: 'A new link, which ends the one before.' }) }).strict().openapi('DocumentRequestLinkRequest');
const LinkSchema = z
  .object({ url: z.string(), code: z.string().nullable().openapi({ description: 'Only when the client has no email. A new one ends the last: pass it on apart from the link.' }), expiresAt: z.string() })
  .openapi('DocumentRequestLink');
const SendBackSchema = z.object({ submission: z.number().int().min(1), reason: z.string().trim().min(1).max(300) }).strict().openapi('SendDocumentBackRequest');
const AddSchema = z
  .object({ submission: z.number().int().min(1), replaces: z.string().uuid().nullable().openapi({ description: 'The paper you saw there (`paper.current.id`), or null when the place was empty.' }) })
  .strict()
  .openapi('AddToPapersRequest');
const AddedSchema = z.object({ paperId: z.string().uuid(), kind: z.string(), replaced: z.boolean() }).openapi('AddedToPapers');
const AddedAllSchema = z
  .object({
    added: z.array(z.object({ documentId: z.string().uuid(), paperId: z.string().uuid(), kind: z.string() })),
    skipped: z.array(z.object({ documentId: z.string().uuid(), reason: z.enum(['PLACE_TAKEN', 'NOT_READY', 'NO_PLACE', 'TYPE_CAP']) })),
  })
  .openapi('AllAddedToPapers');
const SignedUrlSchema = z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi('RequestedDocumentDownload');
const OptionsSchema = z
  .object({
    canSend: z.boolean().openapi({ description: 'This grant may write, and Makhzan is on for the office.' }),
    recipient: z.object({ name: z.string().nullable(), email: z.string().nullable(), phone: z.string().nullable() }),
    language: z.enum(REQUEST_LANGUAGES),
    documents: z.array(z.object({ documentType: z.enum(UPLOAD_DOCUMENT_TYPES), labels: LabelsSchema })),
    types: z.array(z.object({ id: z.string().uuid(), name: z.string() })).nullable().openapi({ description: 'The office’s saved types; null when Makhzan did not answer (the built-in ones still work).' }),
    manageUrl: z.string().nullable().openapi({ description: 'Makhzan’s page where types are renamed and removed; only for who it lets in.' }),
  })
  .openapi('DocumentRequestOptions');
const UsageSchema = z
  .object({
    used: z.number().int(),
    limit: z.number().int().openapi({ description: 'Requests a month. The office’s, over all its clients.' }),
    nextMonthStartsOn: IsoDateSchema,
    planUrl: z.string().nullable().openapi({ description: 'Makhzan’s plan page, to open in a new tab; only with `mayChange`. Null: there is nothing bigger to offer, or no page.' }),
    mayChange: z.boolean().openapi({ description: 'This person owns the office, so may change its Makhzan plan.' }),
  })
  .openapi('DocumentRequestUsage');
const DeskSchema = z
  .object({ clients: z.array(z.object({ profileId: z.string().uuid(), open: z.number().int(), overdue: z.number().int(), completed: z.number().int(), declined: z.number().int(), notDelivered: z.number().int() })) })
  .openapi('ClientDocumentRequestCounts');

export interface DocumentRequestRouteOptions {
  /** Null: Makhzan is not configured, and the dark-launch gate answers 404 first. */
  requests: DocumentRequests | null;
  /** Beneath every guard: requestDoor is the check. */
  store: LedgerStore;
  accountantPlan: AccountantPlanConfig;
}

export function documentRequestRoutes(options: DocumentRequestRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const notFound = () => new ApiError('NOT_FOUND', 'Not found');
  const requests = (): DocumentRequests => {
    if (!options.requests) throw notFound();
    return options.requests;
  };
  const deps = () => requests().deps;
  const door = (c: Context<AppEnv>, profileId: string, access: 'read' | 'write') => requestDoor(c, { store: deps().store, plan: options.accountantPlan }, profileId, access);
  const typeDeps = (c: Context<AppEnv>) => ({ store: deps().store, library: deps().library, now: c.get('now') });
  const actorOf = (actor: RequestActor) => ({ id: actor.user.id, name: ([...actor.user.displayName.trim()].slice(0, 120).join('') || 'MTB3A') });

  async function rowOf(actor: RequestActor, requestId: string): Promise<DocumentRequestRecord & { makhzanId: string }> {
    const row = await deps().store.documentRequests.get(actor.organization.id, actor.officeId, requestId);
    if (!row?.makhzanId) throw notFound();
    return { ...row, makhzanId: row.makhzanId };
  }
  function itemOf(row: DocumentRequestRecord, documentId: string): RequestItem {
    const item = row.snapshot.items.find((i) => i.id === documentId);
    if (!item) throw notFound();
    return item;
  }

  /** Written twice: the client's record names the office (as its other views, with offices on), the office's own names the person. Ids and codes only. */
  async function audit(c: Context<AppEnv>, actor: RequestActor, action: string, requestId: string, metadata: Record<string, string | number | boolean> = {}) {
    const common = { actorType: 'USER' as const, action: `document_request.${action}`, entityType: 'document_request', entityId: requestId, requestId: c.get('requestId') ?? null };
    const { audit: log } = deps().store;
    await log.append({ ...common, organizationId: actor.organization.id, actorId: c.get('accountantOffice') === true ? null : actor.user.id, metadata: { ...metadata, officeOrganizationId: actor.officeId } });
    await log.append({ ...common, organizationId: actor.officeId, actorId: actor.user.id, metadata: { ...metadata, clientId: actor.organization.id } });
  }

  /** Makhzan's refusal or silence as this API's answer; never its own text. */
  async function fromMakhzan<T>(c: Context<AppEnv>, call: Promise<T>, row?: DocumentRequestRecord): Promise<T> {
    try {
      return await call;
    } catch (err) {
      const { logger } = deps();
      if (err instanceof MakhzanUnavailable) {
        logger.warn({ event: 'makhzan_unavailable', reason: err.reason, requestId: c.get('requestId') }, 'makhzan unavailable');
        throw new ApiError('SERVICE_UNAVAILABLE', 'Makhzan can’t be reached right now', { reason: 'MAKHZAN_UNAVAILABLE' });
      }
      if (!(err instanceof MakhzanRefused)) throw err;
      const conflict = (message: string) => new ApiError('CONFLICT', message, { reason: err.code, ...err.details });
      switch (err.code) {
        case 'NOT_FOUND':
          throw notFound();
        case 'IDEMPOTENCY_CONFLICT':
          throw new ApiError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request');
        // 503, so that our own key is released and the same request can be sent again.
        case 'IDEMPOTENCY_IN_FLIGHT':
          throw new ApiError('SERVICE_UNAVAILABLE', 'The same request is still being worked on', { reason: 'MAKHZAN_BUSY' });
        case 'RATE_LIMITED':
          throw new ApiError('RATE_LIMITED', 'Too many requests; try again shortly', { retryAfterSeconds: err.details.retryAfterSeconds ?? 60 });
        case 'NOT_ENTITLED':
          throw new ApiError('CONFLICT', 'Makhzan is not on for your office', { reason: 'REQUESTS_OFF' });
        case 'MONTHLY_LIMIT':
          throw conflict('This month’s Makhzan requests are used up');
        case 'TYPE_NOT_OFFERED':
        case 'NO_EMAIL':
        case 'NOT_SENT':
        case 'REMINDED':
          throw conflict('Makhzan did not take this');
        case 'REQUEST_CLOSED':
        case 'SIGNED':
        case 'DOCUMENT_CHANGED':
          // What the person saw is old: read it again, so the next look is right.
          if (row) await requests().reread(row).catch(() => {});
          throw conflict('The request changed since you read it');
        default:
          logger.warn({ event: 'makhzan_refused', code: err.code, status: err.status, requestId: c.get('requestId') }, 'makhzan refused a request');
          throw validationError('REQUEST_REFUSED', 'Makhzan did not take this request');
      }
    }
  }

  // ---- What a request looks like ----

  const head = (row: DocumentRequestRecord, today: string) => ({
    id: row.id,
    status: row.status as Exclude<DocumentRequestRecord['status'], 'SENDING'>,
    overdue: isOpen(row.status) && row.dueOn !== null && row.dueOn < today,
    dueOn: row.dueOn,
    delivery: row.byEmail ? ('EMAIL' as const) : ('LINK' as const),
    notDelivered: isOpen(row.status) && row.mailFailed,
    emailWaiting: isOpen(row.status) && row.snapshot.mailWaiting,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.snapshot.sentAt,
    remindedAt: row.snapshot.remindedAt,
    linkExpiresAt: row.snapshot.linkExpiresAt,
    declineReason: row.snapshot.declineReason,
    declineNote: row.snapshot.declineNote,
  });

  interface Held {
    file: RequestFileRecord;
    attachment: AttachmentRecord | null;
  }
  const heldOf = (files: readonly Held[], item: RequestItem): Held | null => (isHeld(item) ? (files.find((f) => f.file.itemId === item.id && f.file.submission === item.submission) ?? null) : null);
  function fileView(held: Held | null) {
    if (!held) return null;
    const { file, attachment } = held;
    const scan = attachment?.scanStatus ?? 'PENDING';
    const state = file.state === 'WANTED' ? 'WAITING' : file.state !== 'STORED' || !attachment || scan === 'INFECTED' || scan === 'FAILED' ? 'REFUSED' : scan === 'CLEAN' ? 'READY' : 'CHECKING';
    return { state: state as 'WAITING' | 'CHECKING' | 'READY' | 'REFUSED', mimeType: attachment?.mimeType ?? null, sizeBytes: attachment?.sizeBytes ?? null };
  }

  /** The client's current papers by kind; null where documents can't be added (a personal client, business papers off). */
  async function papersOf(c: Context<AppEnv>, actor: RequestActor): Promise<Map<string, BusinessPaperRecord> | null> {
    const { store } = deps();
    if (!isBusinessProfile(actor.organization) || !(await featureOn(c, store, 'business_papers'))) return null;
    return new Map((await store.businessPapers.current(actor.organization.id)).map((p) => [p.kind, p]));
  }

  async function view(c: Context<AppEnv>, actor: RequestActor, row: DocumentRequestRecord, fresh = true) {
    const { store, now } = deps();
    const [files, papers] = await Promise.all([store.documentRequests.filesOf(actor.organization.id, row.id), papersOf(c, actor)]);
    const office = (await store.organizations.getById(actor.officeId)) ?? actor.organization;
    const documents = row.snapshot.items.map((item) => {
      const held = heldOf(files, item);
      const kind = papers ? paperKindOf(actor.officeId, item) : null;
      const current = kind ? (papers?.get(kind) ?? null) : null;
      return {
        id: item.id,
        documentType: item.documentType,
        name: item.name,
        status: item.status,
        submission: item.submission,
        rejectReason: item.rejectReason,
        problem: item.problem,
        receivedAt: item.receivedAt,
        file: fileView(held),
        paper: kind ? { kind, current: current ? { id: current.id, savedAt: current.createdAt.toISOString() } : null, added: current !== null && held?.file.paperId === current.id } : null,
      };
    });
    return { ...head(row, todayFor(office, now())), documents, canWrite: actor.canWrite, fresh };
  }

  // ---- Reading ----

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/document-requests',
      tags: TAGS,
      summary: 'Document requests across your clients',
      description: `Per client on your desk that your office ever asked: open, overdue (open past its date), completed and declined requests, and those whose email did not arrive. Clients never asked are left out. From what MTB3A holds; Makhzan is not asked.${SINCE}`,
      security: SESSION_ONLY,
      responses: { 200: ok('The clients', DeskSchema), 404: NOT_FOUND },
    }),
    async (c) => {
      const { store, now } = deps();
      const grants = await deskGrantsOf(store, c.get('identity').user.id, c.get('accountantOffice') === true);
      const byOffice = new Map<string, string[]>();
      for (const g of grants) if (g.status === 'ACTIVE' && g.officeOrganizationId) byOffice.set(g.officeOrganizationId, [...(byOffice.get(g.officeOrganizationId) ?? []), g.organizationId]);
      const counts = await Promise.all(
        [...byOffice].map(async ([officeId, clientIds]) => {
          const office = await store.organizations.getById(officeId);
          return office ? store.documentRequests.counts(officeId, clientIds, todayFor(office, now())) : [];
        }),
      );
      return c.json({ clients: counts.flat().map(({ organizationId, ...n }) => ({ profileId: organizationId, ...n })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: BASE,
      tags: TAGS,
      summary: 'Your office’s document requests to a client',
      description: `Newest first, at most ${LIST_LIMIT}. Only your office’s: never another accountant’s. From what MTB3A holds; Makhzan is not asked.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: ok('The requests', z.object({ requests: z.array(RequestSummarySchema) }).openapi('DocumentRequestList')), 404: NOT_FOUND },
    }),
    async (c) => {
      const actor = await door(c, c.req.valid('param').profileId, 'read');
      const { store, now } = deps();
      const office = (await store.organizations.getById(actor.officeId)) ?? actor.organization;
      const today = todayFor(office, now());
      const rows = await store.documentRequests.listFor(actor.organization.id, actor.officeId, LIST_LIMIT);
      return c.json({ requests: rows.map((row) => ({ ...head(row, today), documents: row.snapshot.items.map(({ id, documentType, name, status }) => ({ id, documentType, name, status })) })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BASE}/options`,
      tags: TAGS,
      summary: 'What a new request can ask this client for',
      description: `The built-in documents, the office’s saved types, and the client’s own name, email and phone to start from.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: ok('The options', OptionsSchema), 404: NOT_FOUND },
    }),
    async (c) => {
      const actor = await door(c, c.req.valid('param').profileId, 'read');
      const { store, now } = deps();
      const canSend = actor.canWrite && (await makhzanOn(store, actor.officeId, now()));
      const ownerId = profileOwnerOf(actor.organization);
      const [owner, list] = await Promise.all([ownerId ? store.users.getById(ownerId) : null, canSend ? fromLibrary(deps().logger, readOfficeTypes(typeDeps(c), actor.officeId)).catch(() => null) : null]);
      return c.json(
        {
          canSend,
          recipient: { name: owner?.displayName ?? null, email: owner?.email ?? null, phone: owner?.phone ?? null },
          language: REQUEST_LANGUAGES.find((l) => l === owner?.locale) ?? 'ar',
          documents: UPLOAD_DOCUMENT_TYPES.map((documentType) => ({ documentType, labels: paperKindSpec(paperKindOf(actor.officeId, { kind: 'UPLOAD', documentType, typeId: null })!)!.labels })),
          types: list ? list.types.filter((t) => !t.removed).map(({ id, name }) => ({ id, name })) : null,
          manageUrl: await manageUrlFor(typeDeps(c), actor.officeId, actor.user.id, list?.manageUrl ?? null),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BASE}/usage`,
      tags: TAGS,
      summary: 'How many of your office’s Makhzan requests are left this month',
      description: 'Asked of Makhzan each time; the count is the office’s, over all its clients. 204: nothing to show, because Makhzan limits nobody, did not answer or is not on for the office, or this grant only reads. MUT-2591. Additive since 1.621.0-mut2591.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: ok('This month', UsageSchema), 204: { description: 'Nothing to show' }, 404: NOT_FOUND },
    }),
    async (c) => {
      const actor = await door(c, c.req.valid('param').profileId, 'read');
      const { store, client, now, logger } = deps();
      if (!actor.canWrite || !(await makhzanOn(store, actor.officeId, now()))) return c.body(null, 204);
      const usage = await client.usage(actor.officeId).catch((err: unknown) => {
        if (!(err instanceof MakhzanUnavailable || err instanceof MakhzanRefused)) throw err;
        logger.warn({ event: 'makhzan_usage_not_read', reason: err instanceof MakhzanUnavailable ? err.reason : err.code, requestId: c.get('requestId') }, 'makhzan usage not read');
        return null;
      });
      if (!usage || usage.limit === null) return c.body(null, 204);
      const mayChange = (await store.memberships.find(actor.user.id, actor.officeId))?.role === 'OWNER';
      return c.json({ used: usage.used, limit: usage.limit, nextMonthStartsOn: usage.nextMonthStartsOn, planUrl: mayChange ? usage.planUrl : null, mayChange }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: ONE,
      tags: TAGS,
      summary: 'One document request',
      description: `An open request last read over a minute ago is read from Makhzan again; when Makhzan does not answer, what was last known comes with \`fresh: false\`.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: RequestParams },
      responses: { 200: ok('The request', RequestSchema), 404: NOT_FOUND },
    }),
    async (c) => {
      const { profileId, requestId } = c.req.valid('param');
      const actor = await door(c, profileId, 'read');
      const { request, fresh } = await requests().opened(await rowOf(actor, requestId));
      return c.json(await view(c, actor, request, fresh), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${DOCUMENT}/file`,
      tags: TAGS,
      summary: 'Open a document the client sent',
      description: `A short-lived signed link to MTB3A’s own copy, once it is scanned and clean (409 CONFLICT reason FILE_NOT_READY before). Audited.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: DocumentParams },
      responses: { 200: ok('The link', SignedUrlSchema), 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason FILE_NOT_READY') },
    }),
    async (c) => {
      const { profileId, requestId, documentId } = c.req.valid('param');
      const actor = await door(c, profileId, 'read');
      const row = await rowOf(actor, requestId);
      const { store, storage, now } = deps();
      const held = heldOf(await store.documentRequests.filesOf(actor.organization.id, row.id), itemOf(row, documentId));
      if (!held || !storage) throw notFound();
      if (!held.attachment) throw new ApiError('CONFLICT', 'The file is not ready yet', { reason: 'FILE_NOT_READY' });
      const signed = await signedFile(storage, held.attachment, now());
      await audit(c, actor, 'document_opened', row.id);
      c.header('Cache-Control', 'no-store');
      return c.json(signed, 200);
    },
  );

  // ---- Asking ----

  /** The documents as Makhzan takes them. A typed name is saved in the office's list first (business-papers/office-types.ts `savesNewTypes`). */
  async function itemsOf(actor: RequestActor, documents: ReadonlyArray<z.infer<typeof NewDocumentSchema>>): Promise<NewRequestItem[]> {
    const { library, logger } = deps();
    const invalid = (field: string) => validationError('TYPE_NAME_INVALID', 'A name is 1 to 60 characters', { field });
    // Checked whole before the first name is saved.
    const asked = documents.map((d, i) => {
      if ([d.documentType, d.typeId, d.name].filter((v) => v !== undefined).length !== 1) throw validationError('DOCUMENT_INVALID', 'Name one document type, one saved type or one new name', { field: `documents.${i}` });
      const name = d.name === undefined ? null : cleanTypeName(d.name);
      if (d.name !== undefined && !name) throw invalid(`documents.${i}.name`);
      return { ...d, name };
    });
    const items: NewRequestItem[] = [];
    for (const d of asked) {
      if (d.documentType) items.push({ kind: 'UPLOAD', documentType: d.documentType });
      else if (d.typeId) items.push({ kind: 'UPLOAD', documentType: 'custom', typeId: d.typeId });
      else if (await fromLibrary(logger, savesNewTypes(async () => (await library.list(actor.officeId)).manageUrl))) items.push({ kind: 'UPLOAD', documentType: 'custom', typeId: (await fromLibrary(logger, library.add(actor.officeId, d.name!))).id });
      else items.push({ kind: 'UPLOAD', documentType: 'custom', name: d.name! });
    }
    const keys = items.map((i) => ('typeId' in i ? i.typeId : 'name' in i ? i.name : i.documentType));
    if (new Set(keys).size !== keys.length) throw validationError('DOCUMENT_TWICE', 'A document is asked for twice', { field: 'documents' });
    return items;
  }

  /** How the office looks to the client. */
  async function lookOf(officeId: string, language: 'ar' | 'he' | 'en') {
    const { store } = deps();
    const [office, brand] = await Promise.all([store.organizations.getById(officeId), store.businessBrand.get(officeId)]);
    if (!office) throw notFound();
    const local = brand?.locales.find((l) => l.locale === language);
    const line = local?.tagline?.trim();
    const cut = (s: string) => [...s].slice(0, 120).join('');
    return { name: cut(local?.firmName?.trim() || office.name), ...(line ? { line: cut(line) } : {}), ...(brand?.brandColor && /^#[0-9a-f]{6}$/i.test(brand.brandColor) ? { colour: brand.brandColor } : {}) };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: BASE,
      tags: TAGS,
      summary: 'Ask a client for documents',
      description: `Makhzan makes the request and, when \`recipient.email\` is given, emails the client. Without an email, call \`…/link\` next for the link and the code to pass on. Needs a grant that writes and Makhzan on for the office (409 CONFLICT reason REQUESTS_OFF). 409 reason TYPE_NOT_OFFERED: a saved type was removed; read the options again. 409 reason MONTHLY_LIMIT, with \`used\`, \`limit\` and \`nextMonthStartsOn\` (since 1.621.0-mut2591): the office’s Makhzan requests this month are used up; the same key works after a bigger plan or in the next month. ${KEY}${SINCE}`,
      security: SESSION_ONLY,
      middleware: [identityIdempotent(options.store, 'document_requests.create')] as const,
      request: { params: ProfileIdParamSchema, body: body(NewRequestSchema) },
      responses: { 201: ok('Asked', RequestSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUESTS_OFF, TYPE_NOT_OFFERED, TYPE_LIST_FULL or MONTHLY_LIMIT'), 422: errorResponse('VALIDATION_FAILED, details.reason DOCUMENT_INVALID, DOCUMENT_TWICE, TYPE_NAME_INVALID, DUE_DATE_PAST or REQUEST_REFUSED'), 429: errorResponse('RATE_LIMITED'), 503: DOWN },
    }),
    async (c) => {
      const actor = await door(c, c.req.valid('param').profileId, 'write');
      const { store, now, logger } = deps();
      if (!(await makhzanOn(store, actor.officeId, now()))) throw new ApiError('CONFLICT', 'Makhzan is not on for your office', { reason: 'REQUESTS_OFF' });
      const input = c.req.valid('json');
      const office = (await store.organizations.getById(actor.officeId)) ?? actor.organization;
      if (input.dueOn && input.dueOn < todayFor(office, now())) throw validationError('DUE_DATE_PAST', 'The date has passed', { field: 'dueOn' });
      const business = await lookOf(actor.officeId, input.language);
      const items = await itemsOf(actor, input.documents);
      const result = await fromMakhzan(
        c,
        requests()
          .send({
            id: requestIdFrom(actor.user.id, requireKey(c, 'document_requests.create')),
            organizationId: actor.organization.id,
            officeId: actor.officeId,
            userId: actor.user.id,
            request: { sentBy: actorOf(actor), business, language: input.language, recipient: { name: input.recipient.name, ...(input.recipient.email ? { email: input.recipient.email } : {}) }, ...(input.dueOn ? { dueOn: input.dueOn } : {}), items },
          })
          .catch(async (err: unknown) => {
            // Our copies are behind: bring them up to the list before the person chooses again.
            if (err instanceof MakhzanRefused && err.code === 'TYPE_NOT_OFFERED') await fromLibrary(logger, readOfficeTypes(typeDeps(c), actor.officeId)).catch(() => {});
            throw err;
          }),
      );
      if (result.kind === 'conflict') throw new ApiError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request');
      await audit(c, actor, 'sent', result.request.id, { documents: items.length, delivery: result.request.byEmail ? 'EMAIL' : 'LINK' });
      return c.json(await view(c, actor, result.request), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/link`,
      tags: TAGS,
      summary: 'The link to pass on, and the code when the client has no email',
      description: `Show both once and keep neither; MTB3A keeps and logs neither. Every call makes a new code and ends the last one; the link stays the same until \`renew\` or its end. No Idempotency-Key: nothing of this answer may be stored. Never put the code in the same message as the link.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: RequestParams, body: body(LinkRequestSchema) },
      responses: { 200: ok('The link', LinkSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUEST_CLOSED'), 503: DOWN },
    }),
    async (c) => {
      const { profileId, requestId } = c.req.valid('param');
      const actor = await door(c, profileId, 'write');
      const row = await rowOf(actor, requestId);
      const renew = c.req.valid('json').renew ?? false;
      const link = await fromMakhzan(c, deps().client.link(actor.officeId, row.makhzanId, actorOf(actor), renew), row);
      await audit(c, actor, 'link_taken', row.id, { renewed: renew });
      c.header('Cache-Control', 'no-store');
      return c.json({ url: link.url, code: link.code ?? null, expiresAt: link.expiresAt }, 200);
    },
  );

  // ---- Following ----

  /** A change Makhzan makes: sent under this person's key, its answer kept, recorded, shown. */
  async function change(c: Context<AppEnv>, params: { profileId: string; requestId: string }, action: string, audited: string, call: (row: DocumentRequestRecord & { makhzanId: string }, actor: RequestActor, key: string) => Promise<MakhzanRequest>) {
    const actor = await door(c, params.profileId, 'write');
    const row = await rowOf(actor, params.requestId);
    const read = await fromMakhzan(c, call(row, actor, changeKeyFrom(actor.user.id, `${action}\n${row.id}`, requireKey(c, `document_requests.${action}`))), row);
    const kept = await requests().keep(row, read);
    await audit(c, actor, audited, row.id);
    return view(c, actor, kept);
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/remind`,
      tags: TAGS,
      summary: 'Email the client again',
      description: `Requests sent by email only, once in 24 hours unless the last email did not arrive: 409 CONFLICT reason REMINDED (\`retryAfterSeconds\`), NO_EMAIL, NOT_SENT or REQUEST_CLOSED. ${KEY}${SINCE}`,
      security: SESSION_ONLY,
      middleware: [identityIdempotent(options.store, 'document_requests.remind')] as const,
      request: { params: RequestParams },
      responses: { 200: ok('Reminded', RequestSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REMINDED, NO_EMAIL, NOT_SENT or REQUEST_CLOSED'), 503: DOWN },
    }),
    async (c) => c.json(await change(c, c.req.valid('param'), 'remind', 'reminded', (row, actor, key) => deps().client.remind(actor.officeId, row.makhzanId, actorOf(actor), key)), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/cancel`,
      tags: TAGS,
      summary: 'Cancel an open request',
      description: `Its link stops working. 409 CONFLICT reason REQUEST_CLOSED when it is completed, declined or cancelled. What already came stays here. ${KEY}${SINCE}`,
      security: SESSION_ONLY,
      middleware: [identityIdempotent(options.store, 'document_requests.cancel')] as const,
      request: { params: RequestParams },
      responses: { 200: ok('Cancelled', RequestSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUEST_CLOSED or SIGNED'), 503: DOWN },
    }),
    async (c) => c.json(await change(c, c.req.valid('param'), 'cancel', 'cancelled', (row, actor, key) => deps().client.cancelRequest(actor.officeId, row.makhzanId, actorOf(actor), key)), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${DOCUMENT}/send-back`,
      tags: TAGS,
      summary: 'Send one document back with a reason',
      description: `The client reads the reason as written and sends the document again; a completed request opens again. \`submission\` is the one you looked at: 409 CONFLICT reason DOCUMENT_CHANGED when the client sent it again since. ${KEY}${SINCE}`,
      security: SESSION_ONLY,
      middleware: [identityIdempotent(options.store, 'document_requests.send_back')] as const,
      request: { params: DocumentParams, body: body(SendBackSchema) },
      responses: { 200: ok('Sent back', RequestSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason DOCUMENT_CHANGED or REQUEST_CLOSED'), 422: errorResponse('VALIDATION_FAILED'), 503: DOWN },
    }),
    async (c) => {
      const params = c.req.valid('param');
      const { submission, reason } = c.req.valid('json');
      const sent = await change(c, params, `send_back\n${params.documentId}`, 'document_sent_back', async (row, actor, key) => {
        const item = itemOf(row, params.documentId);
        return deps().client.sendBack(actor.officeId, row.makhzanId, item.id, { by: actorOf(actor), submission, reason }, key);
      });
      return c.json(sent, 200);
    },
  );

  // ---- Adding to the client's business papers ----

  type Added = { kind: 'added'; paperId: string; paperKind: string; replaced: boolean } | { kind: 'skipped'; reason: 'PLACE_TAKEN' | 'NOT_READY' | 'NO_PLACE' | 'TYPE_CAP'; current: BusinessPaperRecord | null };

  /** One document into its place, only while the paper there is `replaces`. The client's copy of the type comes with it. */
  async function add(c: Context<AppEnv>, actor: RequestActor, row: DocumentRequestRecord, item: RequestItem, replaces: string | null, files: readonly Held[]): Promise<Added> {
    const { store, now } = deps();
    const kind = paperKindOf(actor.officeId, item);
    if (!kind) return { kind: 'skipped', reason: 'NO_PLACE', current: null };
    const held = heldOf(files, item);
    if (!held?.attachment || fileView(held)?.state !== 'READY') return { kind: 'skipped', reason: 'NOT_READY', current: null };
    const currentPaper = async () => (await store.businessPapers.current(actor.organization.id)).find((p) => p.kind === kind) ?? null;
    const current = await currentPaper();
    // The same tap twice: it is there already.
    if (current && held.file.paperId === current.id) return { kind: 'added', paperId: current.id, paperKind: kind, replaced: false };
    if ((current?.id ?? null) !== replaces) return { kind: 'skipped', reason: 'PLACE_TAKEN', current };
    const personId = c.get('accountantOffice') === true ? null : actor.user.id;
    if (item.typeId && !(await store.businessPapers.types(actor.organization.id)).some((t) => t.kind === kind)) {
      const type = await store.businessPapers.saveType({ id: randomUUID(), organizationId: actor.organization.id, kind, askingOrganizationId: actor.officeId, libraryTypeId: item.typeId, name: copiedTypeName(item.name ?? ''), removedAt: null, createdByUserId: personId, createdAt: now() }, MAX_CUSTOM_TYPES);
      if (type.kind === 'cap') return { kind: 'skipped', reason: 'TYPE_CAP', current: null };
    }
    const result = await requests().addToPapers({ file: held.file, attachment: held.attachment, kind, expectedPaperId: replaces, userId: personId, requestId: c.get('requestId') ?? null });
    if (result.kind === 'changed') return { kind: 'skipped', reason: 'PLACE_TAKEN', current: await currentPaper() };
    await audit(c, actor, 'document_added_to_papers', row.id, { permission: FILE_REQUESTED_DOCUMENT, paperId: result.paper.id, kind, replaced: result.replaced });
    return { kind: 'added', paperId: result.paper.id, paperKind: kind, replaced: result.replaced };
  }

  /** Who may, and on a client that has business papers. */
  async function filing(c: Context<AppEnv>, profileId: string, requestId: string) {
    const { store, storage } = deps();
    const actor = await requestFilingDoor(c, { store, plan: options.accountantPlan }, profileId);
    if (!storage || !(await papersOf(c, actor))) throw notFound();
    const row = await rowOf(actor, requestId);
    return { actor, row, files: await store.documentRequests.filesOf(actor.organization.id, row.id) };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: `${DOCUMENT}/add-to-papers`,
      tags: TAGS,
      summary: 'Add a received document to the client’s business papers',
      description: `\`replaces\` names the paper you saw in its place, null when it was empty. Another one there now, or gone: 409 CONFLICT reason PAPER_CHANGED with \`current\` ({ id, savedAt } or null), and nothing is saved. The paper before is kept 30 days. The document stays on the request. 404 for a personal client and where business papers are off. The one write an accountant has in business papers, recorded with who did it. ${KEY}${SINCE}`,
      security: SESSION_ONLY,
      middleware: [identityIdempotent(options.store, 'document_requests.add_to_papers')] as const,
      request: { params: DocumentParams, body: body(AddSchema) },
      responses: { 201: ok('Added', AddedSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason PAPER_CHANGED, DOCUMENT_CHANGED, FILE_NOT_READY or TYPE_CAP') },
    }),
    async (c) => {
      const { profileId, requestId, documentId } = c.req.valid('param');
      const { submission, replaces } = c.req.valid('json');
      const { actor, row, files } = await filing(c, profileId, requestId);
      const item = itemOf(row, documentId);
      if (item.submission !== submission) throw new ApiError('CONFLICT', 'The client sent it again since', { reason: 'DOCUMENT_CHANGED' });
      const result = await add(c, actor, row, item, replaces, files);
      if (result.kind === 'added') return c.json({ paperId: result.paperId, kind: result.paperKind, replaced: result.replaced }, 201);
      switch (result.reason) {
        case 'NO_PLACE':
          throw notFound();
        case 'NOT_READY':
          throw new ApiError('CONFLICT', 'The file is not ready yet', { reason: 'FILE_NOT_READY' });
        case 'TYPE_CAP':
          throw new ApiError('CONFLICT', `At most ${MAX_CUSTOM_TYPES} custom types`, { reason: 'TYPE_CAP', max: MAX_CUSTOM_TYPES });
        case 'PLACE_TAKEN':
          throw new ApiError('CONFLICT', 'Another paper is there now', { reason: 'PAPER_CHANGED', current: result.current ? { id: result.current.id, savedAt: result.current.createdAt.toISOString() } : null });
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${ONE}/add-to-papers`,
      tags: TAGS,
      summary: 'Add every received document whose place is empty',
      description: `Never replaces a paper: a document whose place is taken is skipped and named. ${KEY}${SINCE}`,
      security: SESSION_ONLY,
      middleware: [identityIdempotent(options.store, 'document_requests.add_all_to_papers')] as const,
      request: { params: RequestParams },
      responses: { 200: ok('What was added and what was not', AddedAllSchema), 403: READ_ONLY, 404: NOT_FOUND },
    }),
    async (c) => {
      const { profileId, requestId } = c.req.valid('param');
      const { actor, row, files } = await filing(c, profileId, requestId);
      const out: z.infer<typeof AddedAllSchema> = { added: [], skipped: [] };
      for (const item of row.snapshot.items.filter(isHeld)) {
        const result = await add(c, actor, row, item, null, files);
        if (result.kind === 'added') out.added.push({ documentId: item.id, paperId: result.paperId, kind: result.paperKind });
        else out.skipped.push({ documentId: item.id, reason: result.reason });
      }
      return c.json(out, 200);
    },
  );

  return app;
}
