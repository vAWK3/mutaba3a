import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { deskGrantsOf, deskScopeOf } from '../accountants/office.js';
import { gateNow, readOnlyAmong } from '../auth/billing-gate.js';
import { assertClientReadable, type AppEnv } from '../auth/middleware.js';
import { accountantReadOnly } from '../auth/writability.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { cleanTypeName, makhzanOn } from '../business-papers/custom-types.js';
import { readOfficeTypes } from '../business-papers/office-types.js';
import { makhzanAnswer } from '../document-requests/answers.js';
import { clientContact } from '../document-requests/asking.js';
import { asksSame, MAX_BATCH_CLIENTS, MAX_LISTS, NOT_SENT_REASONS, HELD_REASONS, type AskedDocument, type BatchClientRecord, type BatchRecord, type RequestListRecord } from '../document-requests/batches.js';
import { BATCH_JOB, batchJobInput } from '../document-requests/batch-job.js';
import { isOpen, type DocumentRequestRecord } from '../document-requests/records.js';
import { requestIdFrom, type DocumentRequests } from '../document-requests/service.js';
import { ApiError } from '../errors.js';
import { identityIdempotent, requireKey } from '../idempotency.js';
import { MakhzanRefused } from '../makhzan/client.js';
import { REQUEST_LANGUAGES, type MakhzanUsage } from '../makhzan/contract.js';
import { decodeCursor, encodeCursor } from '../pagination.js';
import type { AccountantGrantRecord, LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IsoDateSchema } from '../schemas.js';
import { fromLibrary } from './business-papers.js';
import { askedItems, NewDocumentSchema, NewDocumentsSchema } from './document-requests.js';

/**
 * MUT-2689 (epic MUT-1840, ADR-802): an office's saved document lists, and one ask sent to many clients. Session only, no
 * X-Mutaba3a-Profile: the office is the one the person works in, and every client is checked against their own desk.
 * Without Makhzan configured every route is 404 before authentication (app.ts). Mounted before the routes that name a
 * client in the path.
 *
 *   GET|POST     /v1/clients/document-request-lists
 *   PATCH|DELETE /v1/clients/document-request-lists/{listId}
 *   GET|POST     /v1/clients/document-request-batches                    the batches sent; send one
 *   POST         /v1/clients/document-request-batches/check              before sending: who is reached how
 *   GET          /v1/clients/document-request-batches/{batchId}          what became of each client
 *   POST         /v1/clients/document-request-batches/{batchId}/retry    those not sent
 */
const LISTS = '/v1/clients/document-request-lists';
const LIST = `${LISTS}/{listId}`;
const BATCHES = '/v1/clients/document-request-batches';
const BATCH = `${BATCHES}/{batchId}`;
export const DOCUMENT_REQUEST_BATCH_ENDPOINTS: ReadonlySet<string> = new Set([
  ...['GET', 'POST'].flatMap((method) => [`${method} ${LISTS}`, `${method} ${BATCHES}`]),
  ...['PATCH', 'DELETE'].map((method) => `${method} ${LISTS}/:listId`),
  `POST ${BATCHES}/check`,
  `GET ${BATCHES}/:batchId`,
  `POST ${BATCHES}/:batchId/retry`,
]);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const SINCE = ' MUT-2689 (ADR-802). Additive since 1.642.0-mut2689.';
const TAGS = ['Document requests'];
const PAGE = 20;
/** Clients looked at side by side. */
const SIDE_BY_SIDE = 10;
const KEY = 'Send an `Idempotency-Key`: the same key again never does it twice.';

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ok = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const body = <T extends z.ZodType>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const NOT_FOUND = errorResponse('No office of yours, not one of its lists or batches, or Makhzan is not connected on this server');
const READ_ONLY = errorResponse('READ_ONLY_PROFILE, details.reason ACCOUNTANT_READ_ONLY');
const DOWN = errorResponse('SERVICE_UNAVAILABLE, details.reason MAKHZAN_UNAVAILABLE or DOCUMENT_TYPES_UNAVAILABLE');

const ListParams = z.object({ listId: z.string().uuid().openapi({ param: { name: 'listId', in: 'path' } }) });
const BatchParams = z.object({ batchId: z.string().uuid().openapi({ param: { name: 'batchId', in: 'path' } }) });

const AskedDocumentSchema = z
  .object({
    documentType: z.string().openapi({ description: '`id_card`, `company_registration`, `bank_confirmation` or `custom`.' }),
    typeId: z.string().uuid().nullable().openapi({ description: 'A saved type of the office.' }),
    name: z.string().nullable().openapi({ description: 'The office’s own name for a custom document.' }),
  })
  .openapi('AskedDocument');
const ListSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    documents: z.array(AskedDocumentSchema),
    removed: z.number().int().openapi({ description: 'Saved types of the list that were removed since; they are left out of `documents`.' }),
    updatedAt: z.string().datetime(),
  })
  .openapi('SavedDocumentList');
const NewListSchema = z.object({ name: z.string().max(200).openapi({ description: '1 to 60 characters, once in the office.' }), documents: NewDocumentsSchema }).strict().openapi('NewDocumentRequestList');
const ListPatchSchema = NewListSchema.partial().strict().openapi('DocumentRequestListPatch');

const ClientIdsSchema = z.array(z.string().uuid()).min(1).max(MAX_BATCH_CLIENTS);
const NewBatchSchema = z
  .object({
    listId: z.string().uuid().optional().openapi({ description: 'The saved list it was sent from: only its name is kept with the batch.' }),
    documents: NewDocumentsSchema,
    dueOn: IsoDateSchema.nullable().optional(),
    clients: z.array(z.object({ profileId: z.string().uuid(), language: z.enum(REQUEST_LANGUAGES) }).strict()).min(1).max(MAX_BATCH_CLIENTS),
    askAgain: z.array(z.string().uuid()).max(MAX_BATCH_CLIENTS).optional().openapi({ description: 'Clients to ask although an open request already asks them for one of the documents. Any other such client is left out.' }),
  })
  .strict()
  .openapi('NewDocumentRequestBatch');
const CheckSchema = z.object({ documents: z.array(NewDocumentSchema).max(20), clients: ClientIdsSchema }).strict().openapi('DocumentRequestBatchCheckRequest');
const MonthSchema = z.object({ used: z.number().int(), limit: z.number().int(), nextMonthStartsOn: IsoDateSchema }).openapi('DocumentRequestMonth');
const CheckedSchema = z
  .object({
    clients: z.array(
      z.object({
        profileId: z.string().uuid(),
        name: z.string().nullable().openapi({ description: 'Who the request goes to.' }),
        reach: z.enum(['EMAIL', 'APP', 'LINK', 'NONE']).openapi({ description: 'EMAIL: by email. APP: no email, but an owner has MTB3A on a phone (never a locked business). LINK: a phone number to pass the link on. NONE: none of these.' }),
        canWrite: z.boolean().openapi({ description: 'False: can’t be in the batch.' }),
        openRequestId: z.string().uuid().nullable().openapi({ description: 'An open request of your office for one of the same documents.' }),
      }),
    ),
    month: MonthSchema.nullable().openapi({ description: 'The office’s Makhzan requests this month; null when nothing limits them, or it is not known.' }),
  })
  .openapi('DocumentRequestBatchCheck');

const batchShape = {
  id: z.string().uuid(),
  name: z.string().nullable().openapi({ description: 'The saved list’s name when it was sent from one.' }),
  documents: z.array(AskedDocumentSchema),
  dueOn: IsoDateSchema.nullable(),
  createdAt: z.string().datetime(),
  state: z.enum(['SENDING', 'HELD', 'DONE']).openapi({ description: 'HELD: the rest waits for a retry; `heldReason` says why, null when it stopped by itself.' }),
  heldReason: z.enum(HELD_REASONS).nullable(),
};
const BatchSchema = z
  .object({
    ...batchShape,
    clients: z.array(
      z.object({
        profileId: z.string().uuid(),
        state: z.enum(['WAITING', 'ASKED', 'NOT_SENT']),
        reason: z.enum(NOT_SENT_REASONS).nullable().openapi({ description: 'Why not: ACCESS_ENDED, TYPE_NOT_OFFERED (a saved type was removed), NOT_CONFIRMED (Makhzan may hold it; a retry finds it) or REFUSED.' }),
        request: z.object({ id: z.string().uuid(), status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'DECLINED', 'CANCELLED']), overdue: z.boolean(), delivery: z.enum(['EMAIL', 'LINK']) }).nullable(),
      }),
    ),
  })
  .openapi('DocumentRequestBatch');
const SentBatchSchema = BatchSchema.extend({ leftOut: z.array(z.string().uuid()).openapi({ description: 'Already asked for one of the documents, and not in `askAgain`.' }) }).openapi('SentDocumentRequestBatch');
const count = z.number().int();
const BatchRowSchema = z
  .object({ ...batchShape, clients: count, answered: count.openapi({ description: 'Completed or declined.' }), notAnswered: count, cancelled: count, waiting: count.openapi({ description: 'Not tried yet, or held back.' }), notSent: count })
  .openapi('DocumentRequestBatchRow');

export interface DocumentRequestBatchRouteOptions {
  /** Null: Makhzan is not configured, and the dark-launch gate answers 404 first. */
  requests: DocumentRequests | null;
  /** Beneath every guard: officeDoor is the check. */
  store: LedgerStore;
  accountantPlan: AccountantPlanConfig;
}

interface OfficeActor {
  user: UserRecord;
  office: Organization;
}

/** In order, a few at a time. */
async function mapSome<T, R>(rows: readonly T[], each: (row: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < rows.length; i += SIDE_BY_SIDE) out.push(...(await Promise.all(rows.slice(i, i + SIDE_BY_SIDE).map(each))));
  return out;
}

export function documentRequestBatchRoutes({ requests: configured, store, accountantPlan }: DocumentRequestBatchRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const notFound = () => new ApiError('NOT_FOUND', 'Not found');
  const requests = (): DocumentRequests => {
    if (!configured) throw notFound();
    return configured;
  };
  const batches = store.documentRequestBatches;
  const officeOn = (c: Context<AppEnv>) => c.get('accountantOffice') === true;

  /** The office the person works in, with a desk of their own there. */
  async function officeDoor(c: Context<AppEnv>, access: 'read' | 'write'): Promise<OfficeActor> {
    requests();
    const { user } = c.get('identity');
    const seat = officeOn(c) ? await store.accountantGrants.officeMembershipOf(user.id) : null;
    if (seat && !(await deskScopeOf(store, user.id, seat.officeId, seat.role))) throw notFound();
    const officeId = seat?.officeId ?? (await store.accountantGrants.officeOf(user.id));
    const office = officeId ? await store.organizations.getById(officeId) : null;
    if (!office) throw notFound();
    if (access === 'write' && c.get('accountantWrite') !== true) throw accountantReadOnly();
    return { user, office };
  }

  /** The clients on the person's desk whose requests this office makes. */
  async function deskOf(c: Context<AppEnv>, { user, office }: OfficeActor): Promise<Map<string, AccountantGrantRecord>> {
    const grants = await deskGrantsOf(store, user.id, officeOn(c));
    return new Map(grants.filter((g) => g.status === 'ACTIVE' && g.officeOrganizationId === office.id).map((g) => [g.organizationId, g]));
  }
  async function mayWrite(c: Context<AppEnv>, user: UserRecord, grant: AccountantGrantRecord | undefined): Promise<boolean> {
    if (!grant?.canWrite || c.get('accountantWrite') !== true) return false;
    try {
      await assertClientReadable(store, accountantPlan, grant, user.id, c.get('now')());
      return true;
    } catch (err) {
      if (err instanceof ApiError) return false;
      throw err;
    }
  }

  /**
   * MUT-2700: the office's lists. For who keeps them: an owner of the office, or a member who may write to at least one
   * client on their desk. Read or write is set per client; a member has none of their own in the office.
   */
  async function listDoor(c: Context<AppEnv>, access: 'read' | 'write'): Promise<OfficeActor> {
    const actor = await officeDoor(c, access);
    if (access === 'write' && !(await keepsLists(c, actor))) throw accountantReadOnly();
    await assertOn(c, actor.office.id);
    return actor;
  }
  async function keepsLists(c: Context<AppEnv>, actor: OfficeActor): Promise<boolean> {
    if (actor.office.ownerUserId === actor.user.id || (await store.memberships.find(actor.user.id, actor.office.id))?.role === 'OWNER') return true;
    for (const grant of (await deskOf(c, actor)).values()) if (await mayWrite(c, actor.user, grant)) return true;
    return false;
  }

  /** This month at Makhzan; null when it limits nobody or is too old to say. */
  async function monthOf(c: Context<AppEnv>, officeId: string) {
    const usage: MakhzanUsage | null = await makhzanAnswer(
      requests(),
      c.get('requestId'),
      requests()
        .deps.client.usage(officeId)
        .catch((err: unknown) => {
          if (err instanceof MakhzanRefused) return null;
          throw err;
        }),
    );
    return usage && usage.limit !== null ? { used: usage.used, limit: usage.limit, nextMonthStartsOn: usage.nextMonthStartsOn } : null;
  }
  async function assertMonthTakes(c: Context<AppEnv>, officeId: string, wanted: number) {
    const month = await monthOf(c, officeId);
    if (month && wanted > month.limit - month.used) throw new ApiError('CONFLICT', 'More clients than requests left this month', { reason: 'MONTHLY_LIMIT', ...month });
  }
  async function assertOn(c: Context<AppEnv>, officeId: string) {
    if (!(await makhzanOn(store, officeId, c.get('now')()))) throw new ApiError('CONFLICT', 'Makhzan is not on for your office', { reason: 'REQUESTS_OFF' });
  }
  const typesOf = async (c: Context<AppEnv>, officeId: string) =>
    new Map((await fromLibrary(requests().deps.logger, readOfficeTypes({ store, library: requests().deps.library, now: c.get('now') }, officeId))).types.filter((t) => !t.removed).map((t) => [t.id, t.name]));

  /** The documents to keep; a new name is saved in the office's list first, and a saved type must still be there. */
  async function documentsOf(c: Context<AppEnv>, officeId: string, documents: z.infer<typeof NewDocumentsSchema>): Promise<AskedDocument[]> {
    const items = await askedItems(requests().deps, officeId, documents);
    const types = items.some((i) => 'typeId' in i) ? await typesOf(c, officeId) : new Map<string, string>();
    return items.map((i) => {
      if (!('typeId' in i)) return { documentType: i.documentType, typeId: null, name: 'name' in i ? i.name : null };
      const name = types.get(i.typeId);
      if (name === undefined) throw new ApiError('CONFLICT', 'A saved type was removed', { reason: 'TYPE_NOT_OFFERED' });
      return { documentType: 'custom', typeId: i.typeId, name };
    });
  }

  // ---- Saved lists ----

  /** As they read now: a saved type under its name today, a removed one left out and counted. */
  async function listViews(c: Context<AppEnv>, officeId: string, lists: readonly RequestListRecord[]): Promise<Array<z.infer<typeof ListSchema>>> {
    const types = lists.some((l) => l.documents.some((d) => d.typeId)) ? await typesOf(c, officeId) : new Map<string, string>();
    return lists.map((l) => {
      const documents = l.documents.flatMap((d) => (d.typeId === null ? [d] : types.has(d.typeId) ? [{ ...d, name: types.get(d.typeId)! }] : []));
      return { id: l.id, name: l.name, documents, removed: l.documents.length - documents.length, updatedAt: l.updatedAt.toISOString() };
    });
  }
  const listName = (raw: string): string => {
    const name = cleanTypeName(raw.replace(/\s+/g, ' '));
    if (!name) throw validationError('LIST_NAME_INVALID', 'A name is 1 to 60 characters', { field: 'name' });
    return name;
  };
  const kept = (documents: readonly AskedDocument[]): AskedDocument[] => documents.map((d) => (d.typeId ? { ...d, name: null } : d));
  const nameTaken = () => new ApiError('CONFLICT', 'The office has a list of this name', { reason: 'LIST_NAME_TAKEN' });
  const auditOffice = (c: Context<AppEnv>, { user, office }: OfficeActor, action: string, entityType: string, entityId: string, metadata: Record<string, number> = {}) =>
    store.audit.append({ organizationId: office.id, actorType: 'USER', actorId: user.id, action, entityType, entityId, metadata, requestId: c.get('requestId') ?? null });

  app.openapi(
    createRoute({
      method: 'get', path: LISTS, tags: TAGS, security: SESSION_ONLY,
      summary: 'Your office’s saved document lists',
      description: `By name; everyone who works in the office sees them all. Changing them takes an owner of the office, or a member who may write to at least one client on their desk (403 otherwise). 409 REQUESTS_OFF while document requests are not on for the office. Both since 1.646.0-mut2700.${SINCE}`,
      responses: { 200: ok('The lists', z.object({ lists: z.array(ListSchema) }).openapi('DocumentRequestLists')), 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUESTS_OFF'), 503: DOWN },
    }),
    async (c) => {
      const { office } = await listDoor(c, 'read');
      return c.json({ lists: await listViews(c, office.id, await batches.listsOf(office.id)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post', path: LISTS, tags: TAGS, security: SESSION_ONLY,
      summary: 'Save a document list',
      description: `At most ${MAX_LISTS} an office. ${KEY}${SINCE}`,
      middleware: [identityIdempotent(store, 'document_request_lists.create')] as const,
      request: { body: body(NewListSchema) },
      responses: { 201: ok('Saved', ListSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUESTS_OFF, LIST_NAME_TAKEN, LISTS_FULL (`max`), TYPE_NOT_OFFERED or TYPE_LIST_FULL'), 422: errorResponse('VALIDATION_FAILED, details.reason LIST_NAME_INVALID, DOCUMENT_INVALID, DOCUMENT_TWICE or TYPE_NAME_INVALID'), 503: DOWN },
    }),
    async (c) => {
      const actor = await listDoor(c, 'write');
      const input = c.req.valid('json');
      const name = listName(input.name);
      const id = requestIdFrom(actor.user.id, `list\n${requireKey(c, 'document_request_lists.create')}`);
      const documents = kept(await documentsOf(c, actor.office.id, input.documents));
      const at = c.get('now')();
      const saved = await batches.createList({ id, organizationId: actor.office.id, name, documents, createdByUserId: actor.user.id, createdAt: at, updatedAt: at });
      if (saved.kind === 'taken') throw nameTaken();
      if (saved.kind === 'full') throw new ApiError('CONFLICT', 'The office has as many lists as it can', { reason: 'LISTS_FULL', max: MAX_LISTS });
      await auditOffice(c, actor, 'document_request_list.created', 'document_request_list', id, { documents: documents.length });
      return c.json((await listViews(c, actor.office.id, [saved.list]))[0]!, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch', path: LIST, tags: TAGS, security: SESSION_ONLY,
      summary: 'Change a document list',
      description: `\`documents\` replaces them all. Batches already sent keep what they asked for. ${KEY}${SINCE}`,
      middleware: [identityIdempotent(store, 'document_request_lists.update')] as const,
      request: { params: ListParams, body: body(ListPatchSchema) },
      responses: { 200: ok('Changed', ListSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUESTS_OFF, LIST_NAME_TAKEN, TYPE_NOT_OFFERED or TYPE_LIST_FULL'), 422: errorResponse('VALIDATION_FAILED, details.reason LIST_NAME_INVALID, DOCUMENT_INVALID, DOCUMENT_TWICE or TYPE_NAME_INVALID'), 503: DOWN },
    }),
    async (c) => {
      const actor = await listDoor(c, 'write');
      const { listId } = c.req.valid('param');
      const input = c.req.valid('json');
      if (!(await batches.getList(actor.office.id, listId))) throw notFound();
      const name = input.name === undefined ? undefined : listName(input.name);
      const documents = input.documents && kept(await documentsOf(c, actor.office.id, input.documents));
      const saved = await batches.updateList(actor.office.id, listId, { ...(name === undefined ? {} : { name }), ...(documents ? { documents } : {}) }, c.get('now')());
      if (saved.kind === 'taken') throw nameTaken();
      if (saved.kind === 'missing') throw notFound();
      await auditOffice(c, actor, 'document_request_list.changed', 'document_request_list', listId, { documents: saved.list.documents.length });
      return c.json((await listViews(c, actor.office.id, [saved.list]))[0]!, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete', path: LIST, tags: TAGS, security: SESSION_ONLY,
      summary: 'Delete a document list',
      description: `Batches sent from it stay.${SINCE}`,
      request: { params: ListParams },
      responses: { 204: { description: 'Deleted' }, 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUESTS_OFF') },
    }),
    async (c) => {
      const actor = await listDoor(c, 'write');
      const { listId } = c.req.valid('param');
      if (!(await batches.deleteList(actor.office.id, listId))) throw notFound();
      await auditOffice(c, actor, 'document_request_list.deleted', 'document_request_list', listId);
      return c.body(null, 204);
    },
  );

  // ---- Before sending ----

  /** Per client, an open request of the office for one of the documents: the newest. */
  async function askedAlready(officeId: string, clientIds: readonly string[], documents: ReadonlyArray<z.infer<typeof NewDocumentSchema>>): Promise<Map<string, string>> {
    const wanted = documents.map((d): AskedDocument => ({ documentType: d.documentType ?? 'custom', typeId: d.typeId ?? null, name: d.name ?? null }));
    const found = new Map<string, string>();
    if (wanted.length === 0) return found;
    for (const r of await batches.openRequests(officeId, clientIds)) if (!found.has(r.organizationId) && r.snapshot.items.some((i) => i.kind === 'UPLOAD' && wanted.some((d) => asksSame(d, i)))) found.set(r.organizationId, r.id);
    return found;
  }

  app.openapi(
    createRoute({
      method: 'post', path: `${BATCHES}/check`, tags: TAGS, security: SESSION_ONLY,
      summary: 'Look at a batch before sending it',
      description: `Sends and saves nothing. How each client is reached, never the address itself. A client that is not on your desk answers as one you can’t write to.${SINCE}`,
      request: { body: body(CheckSchema) },
      responses: { 200: ok('The clients', CheckedSchema), 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUESTS_OFF'), 503: DOWN },
    }),
    async (c) => {
      const actor = await officeDoor(c, 'read');
      await assertOn(c, actor.office.id);
      const { documents, clients } = c.req.valid('json');
      const desk = await deskOf(c, actor);
      const ids = [...new Set(clients)];
      const known = ids.filter((id) => desk.has(id));
      const [asked, organizations, month] = await Promise.all([askedAlready(actor.office.id, known, documents), store.organizations.getByIds(known), monthOf(c, actor.office.id)]);
      const byId = new Map(organizations.map((o) => [o.id, o]));
      const { tellClient } = requests().deps;
      const unpaid = await readOnlyAmong(store, known, gateNow(c));
      const rows = await mapSome(ids, async (profileId) => {
        const organization = byId.get(profileId);
        if (!organization) return { profileId, name: null, reach: 'NONE' as const, canWrite: false, openRequestId: null };
        const contact = await clientContact(store, organization);
        const reach = contact.email ? ('EMAIL' as const) : (await tellClient?.reaches(profileId, actor.office.id)) ? ('APP' as const) : contact.phone ? ('LINK' as const) : ('NONE' as const);
        return { profileId, name: contact.name, reach, canWrite: !unpaid.has(profileId) && (await mayWrite(c, actor.user, desk.get(profileId))), openRequestId: asked.get(profileId) ?? null };
      });
      return c.json({ clients: rows, month }, 200);
    },
  );

  // ---- Sending and following ----

  const sendingNow = async (batch: BatchRecord): Promise<boolean> => ['QUEUED', 'RUNNING'].includes((await store.backgroundJobs.find(batch.organizationId, BATCH_JOB, batch.id))?.status ?? '');
  const enqueue = (c: Context<AppEnv>, batch: BatchRecord) => store.backgroundJobs.enqueue({ id: randomUUID(), kind: BATCH_JOB, organizationId: batch.organizationId, key: batch.id, input: batchJobInput(batch.id), at: c.get('now')() });

  /** What the batch says of itself; the state is the whole batch's, whoever looks. */
  async function headOf(batch: BatchRecord, clients: readonly BatchClientRecord[]) {
    const state = !clients.some((r) => r.state === 'WAITING') ? ('DONE' as const) : !batch.heldReason && (await sendingNow(batch)) ? ('SENDING' as const) : ('HELD' as const);
    return { id: batch.id, name: batch.name, documents: batch.documents, dueOn: batch.dueOn, createdAt: batch.createdAt.toISOString(), state, heldReason: state === 'HELD' ? batch.heldReason : null };
  }
  const requestsById = async (officeId: string, clients: readonly BatchClientRecord[]) => new Map((await batches.requestsOf(officeId, clients.filter((r) => r.state === 'ASKED').map((r) => r.requestId))).map((r) => [r.id, r]));

  async function batchView(c: Context<AppEnv>, { user, office }: OfficeActor, batch: BatchRecord, desk: ReadonlyMap<string, unknown>): Promise<z.infer<typeof BatchSchema>> {
    const all = await batches.clientsOf(office.id, batch.id);
    // Whoever sent it still reads who was not reached, after a client's access ended; nothing of that client but its id.
    const seen = all.filter((r) => desk.has(r.organizationId) || batch.createdByUserId === user.id);
    if (seen.length === 0) throw notFound();
    const byId = await requestsById(office.id, seen.filter((r) => desk.has(r.organizationId)));
    const today = todayFor(office, c.get('now')());
    const view = (r: DocumentRequestRecord | undefined) => (r ? { id: r.id, status: r.status as Exclude<DocumentRequestRecord['status'], 'SENDING'>, overdue: isOpen(r.status) && r.dueOn !== null && r.dueOn < today, delivery: r.byEmail ? ('EMAIL' as const) : ('LINK' as const) } : null);
    return { ...(await headOf(batch, all)), clients: seen.map((r) => ({ profileId: r.organizationId, state: r.state, reason: r.reason, request: view(byId.get(r.requestId)) })) };
  }

  app.openapi(
    createRoute({
      method: 'post', path: BATCHES, tags: TAGS, security: SESSION_ONLY,
      summary: 'Ask many clients for the same documents',
      description: `1 to ${MAX_BATCH_CLIENTS} clients, each with a request, a link and a code of their own. Answers at once and sends in the background; one client’s failure stops no other. An email goes to who has one; for a client without one, take the link and the code from that request’s \`/link\`: a batch never shows them. A client with an open request for one of the documents is left out unless named in \`askAgain\`. All or nothing at the start: 422 CLIENTS_NOT_WRITABLE (\`profileIds\`), 409 MONTHLY_LIMIT (\`used\`, \`limit\`, \`nextMonthStartsOn\`) and nothing is sent. ${KEY}${SINCE}`,
      middleware: [identityIdempotent(store, 'document_request_batches.create')] as const,
      request: { body: body(NewBatchSchema) },
      responses: { 201: ok('Being sent', SentBatchSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason REQUESTS_OFF, MONTHLY_LIMIT, ALREADY_ASKED (every client was left out), TYPE_NOT_OFFERED or TYPE_LIST_FULL'), 422: errorResponse('VALIDATION_FAILED, details.reason CLIENTS_NOT_WRITABLE, CLIENT_TWICE, DUE_DATE_PAST, DOCUMENT_INVALID, DOCUMENT_TWICE or TYPE_NAME_INVALID'), 503: DOWN },
    }),
    async (c) => {
      const actor = await officeDoor(c, 'write');
      const { user, office } = actor;
      const input = c.req.valid('json');
      const id = requestIdFrom(user.id, `batch\n${requireKey(c, 'document_request_batches.create')}`);
      const desk = await deskOf(c, actor);
      const known = await batches.get(office.id, id);
      if (known) {
        // The first try died between saving and answering.
        await enqueue(c, known);
        const there = new Set((await batches.clientsOf(office.id, id)).map((r) => r.organizationId));
        return c.json({ ...(await batchView(c, actor, known, desk)), leftOut: input.clients.map((r) => r.profileId).filter((p) => !there.has(p)) }, 201);
      }
      await assertOn(c, office.id);
      const now = c.get('now')();
      if (input.dueOn && input.dueOn < todayFor(office, now)) throw validationError('DUE_DATE_PAST', 'The date has passed', { field: 'dueOn' });
      const ids = input.clients.map((r) => r.profileId);
      if (new Set(ids).size !== ids.length) throw validationError('CLIENT_TWICE', 'A client is named twice', { field: 'clients' });
      const unpaid = await readOnlyAmong(store, ids.filter((p) => desk.has(p)), gateNow(c));
      const writable = await mapSome(ids, async (p) => !unpaid.has(p) && (await mayWrite(c, user, desk.get(p))));
      const refused = ids.filter((_, i) => !writable[i]);
      if (refused.some((p) => unpaid.has(p))) c.set('refusedForNow', true);
      if (refused.length > 0) throw validationError('CLIENTS_NOT_WRITABLE', 'You can’t write to some of these clients', { field: 'clients', profileIds: refused });
      const list = input.listId ? await batches.getList(office.id, input.listId) : null;
      if (input.listId && !list) throw notFound();
      const asked = await askedAlready(office.id, ids, input.documents);
      const again = new Set(input.askAgain ?? []);
      const leftOut = ids.filter((p) => asked.has(p) && !again.has(p));
      const clients = input.clients.filter((r) => !leftOut.includes(r.profileId));
      if (clients.length === 0) throw new ApiError('CONFLICT', 'Every client has been asked already', { reason: 'ALREADY_ASKED' });
      await assertMonthTakes(c, office.id, clients.length);
      const documents = await documentsOf(c, office.id, input.documents);
      const batch = await batches.create(
        { id, organizationId: office.id, name: list?.name ?? null, documents, dueOn: input.dueOn ?? null, heldReason: null, createdByUserId: user.id, createdAt: now },
        clients.map((r, position) => ({ batchId: id, organizationId: r.profileId, position, language: r.language, state: 'WAITING', reason: null, requestId: requestIdFrom(r.profileId, `batch\n${id}`), userId: user.id })),
      );
      if (!batch) throw new ApiError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request');
      await enqueue(c, batch);
      await auditOffice(c, actor, 'document_request_batch.sent', 'document_request_batch', id, { clients: clients.length, documents: documents.length });
      requests().deps.events?.emit('doc_request_batch_sent', { clients: clients.length, documents: documents.length });
      return c.json({ ...(await batchView(c, actor, batch, desk)), leftOut }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get', path: BATCHES, tags: TAGS, security: SESSION_ONLY,
      summary: 'The batches your office sent',
      description: `Newest first, ${PAGE} a page (\`cursor\` = \`nextCursor\`). Only clients on your desk are counted, and a batch with none of them is left out.${SINCE}`,
      request: { query: z.object({ cursor: z.string().max(200).optional() }) },
      responses: { 200: ok('The batches', z.object({ items: z.array(BatchRowSchema), nextCursor: z.string().nullable() }).openapi('DocumentRequestBatchPage')), 404: NOT_FOUND, 422: errorResponse('VALIDATION_FAILED: the cursor') },
    }),
    async (c) => {
      const actor = await officeDoor(c, 'read');
      const { cursor } = c.req.valid('query');
      const desk = await deskOf(c, actor);
      const rows = await batches.list(actor.office.id, [...desk.keys()], { before: cursor ? decodeCursor(cursor) : null, limit: PAGE + 1 });
      const page = rows.slice(0, PAGE);
      const items = await mapSome(page, async (batch) => {
        const all = await batches.clientsOf(actor.office.id, batch.id);
        const seen = all.filter((r) => desk.has(r.organizationId));
        const byId = await requestsById(actor.office.id, seen);
        const asked = seen.flatMap((r) => byId.get(r.requestId)?.status ?? []);
        const of = (...statuses: string[]) => asked.filter((s) => statuses.includes(s)).length;
        return {
          ...(await headOf(batch, all)),
          clients: seen.length,
          answered: of('COMPLETED', 'DECLINED'),
          notAnswered: of('PENDING', 'IN_PROGRESS'),
          cancelled: of('CANCELLED'),
          waiting: seen.filter((r) => r.state === 'WAITING').length,
          notSent: seen.filter((r) => r.state === 'NOT_SENT').length,
        };
      });
      return c.json({ items, nextCursor: rows.length > PAGE ? encodeCursor(page.at(-1)!) : null }, 200);
    },
  );

  async function batchOf(officeId: string, id: string): Promise<BatchRecord> {
    const batch = await batches.get(officeId, id);
    if (!batch) throw notFound();
    return batch;
  }

  app.openapi(
    createRoute({
      method: 'get', path: BATCH, tags: TAGS, security: SESSION_ONLY,
      summary: 'What became of each client of a batch',
      description: `In the order they were sent. Clients that are not on your desk are left out, except for who sent the batch.${SINCE}`,
      request: { params: BatchParams },
      responses: { 200: ok('The batch', BatchSchema), 404: NOT_FOUND },
    }),
    async (c) => {
      const actor = await officeDoor(c, 'read');
      return c.json(await batchView(c, actor, await batchOf(actor.office.id, c.req.valid('param').batchId), await deskOf(c, actor)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post', path: `${BATCH}/retry`, tags: TAGS, security: SESSION_ONLY,
      summary: 'Send again to those not asked',
      description: `Clients already asked are never asked again. ${KEY}${SINCE}`,
      middleware: [identityIdempotent(store, 'document_request_batches.retry')] as const,
      request: { params: BatchParams },
      responses: { 200: ok('Being sent', BatchSchema), 403: READ_ONLY, 404: NOT_FOUND, 409: errorResponse('CONFLICT, details.reason STILL_SENDING, NOTHING_TO_SEND, REQUESTS_OFF or MONTHLY_LIMIT'), 422: errorResponse('VALIDATION_FAILED, details.reason DUE_DATE_PAST'), 503: DOWN },
    }),
    async (c) => {
      const actor = await officeDoor(c, 'write');
      const { user, office } = actor;
      const batch = await batchOf(office.id, c.req.valid('param').batchId);
      const desk = await deskOf(c, actor);
      const all = await batches.clientsOf(office.id, batch.id);
      if (!all.some((r) => desk.has(r.organizationId)) && batch.createdByUserId !== user.id) throw notFound();
      if (await sendingNow(batch)) throw new ApiError('CONFLICT', 'The batch is still being sent', { reason: 'STILL_SENDING' });
      const left = all.filter((r) => r.state !== 'ASKED' && desk.has(r.organizationId));
      const unpaid = await readOnlyAmong(store, left.map((r) => r.organizationId), gateNow(c));
      const writable = await mapSome(left, async (r) => !unpaid.has(r.organizationId) && (await mayWrite(c, user, desk.get(r.organizationId))));
      const mine = left.filter((_, i) => writable[i]).map((r) => r.organizationId);
      if (mine.length === 0 && unpaid.size > 0) c.set('refusedForNow', true);
      if (mine.length === 0) throw new ApiError('CONFLICT', 'Nobody is left to ask', { reason: 'NOTHING_TO_SEND' });
      if (batch.dueOn && batch.dueOn < todayFor(office, c.get('now')())) throw validationError('DUE_DATE_PAST', 'The date has passed', { field: 'dueOn' });
      await assertOn(c, office.id);
      // A colleague's clients still waiting go on too.
      await assertMonthTakes(c, office.id, all.filter((r) => r.state === 'WAITING' || mine.includes(r.organizationId)).length);
      await batches.again(office.id, batch.id, mine, user.id);
      await enqueue(c, batch);
      await auditOffice(c, actor, 'document_request_batch.retried', 'document_request_batch', batch.id, { clients: mine.length });
      return c.json(await batchView(c, actor, await batchOf(office.id, batch.id), desk), 200);
    },
  );

  return app;
}
