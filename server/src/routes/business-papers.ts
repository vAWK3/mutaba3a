import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { featureOn } from '../feature-grants.js';
import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { requireScope, sessionAuth, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { sessionDigest } from '../auth/sessions.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { cleanTypeName, copiedTypeName, CUSTOM_KIND_PATTERN, customKindOf, isCustomKind, makhzanOn, MAX_CUSTOM_TYPES, offeredTypes, TYPE_NAME_MAX } from '../business-papers/custom-types.js';
import { manageUrlFor, readOfficeTypes, savesNewTypes, withOfficeType } from '../business-papers/office-types.js';
import { DocumentTypeRefused, type DocumentTypeLibrary } from '../business-papers/type-library.js';
import type { Logger } from '../logger.js';
import { businessPaperStorageKey, checkPaperFile, DEFAULT_LINK_EXPIRY_DAYS, KEEP_OLD_VERSIONS_DAYS, LINK_EXPIRY_DAYS, MAX_LIVE_LINKS, PAPER_DOWNLOAD_TTL_SECONDS, PAPER_KIND_IDS, PAPER_KINDS, paperKindOffered, paperKindSpec, paperState } from '../business-papers/papers.js';
import { ApiError } from '../errors.js';
import { MakhzanUnavailable } from '../makhzan/client.js';
import { rulesOf } from '../jurisdictions/index.js';
import { linkToken, linkUrl } from '../links/token.js';
import { notOwner, ownsProfile, profileTypeOf } from '../personal-profile.js';
import type { AttachmentRecord, BusinessPaperLinkRecord, BusinessPaperRecord, LedgerStore } from '../repositories/ports.js';
import { IsoDateSchema } from '../schemas.js';
import { PERSON } from './security.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-2012 (epic MUT-2005, ADR-656): a profile's standard business papers, behind BUSINESS_PAPERS (404 while off). One
 * current file per kind (the jurisdiction pack's list), an optional expiry with reminders (routes/business-papers-sweep.ts),
 * earlier versions kept 30 days, and share links that serve the version shared (routes/business-paper-links.ts for the
 * visitor). Owners and co-owners write; an accountant reads; other members (staff) are refused: the papers include the
 * owner's ID. Business profiles only. Signed in only, so outside PORTAL_ROUTES (local mode has no file scan).
 */
export interface BusinessPaperRouteOptions {
  store: LedgerStore;
  /** MUT-2400: beneath the guard, for what a route has checked itself: the office's type, on the client's profile. */
  baseStore: LedgerStore;
  /** MUT-2400: Makhzan's list of custom types; null = none are offered. */
  library: DocumentTypeLibrary | null;
  logger: Pick<Logger, 'warn'>;
  storage: AttachmentStorage | null;
  settings: SessionSettings;
  uploadTtlSeconds: number;
}

export const BUSINESS_PAPER_LINK_PURPOSE = 'business-paper-link';
export const BUSINESS_PAPER_PAGE = '/bp';
const SINCE = 'Since 1.477.0-mut2005.';
const DAY_MS = 86_400_000;
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const KindSchema = z.enum(PAPER_KIND_IDS).openapi('BusinessPaperKind', { description: 'A standard paper of the jurisdiction pack (Israel first).' });
const TYPES_SINCE = 'Since 1.603.0-mut2400.';
const CustomKindSchema = z.string().regex(CUSTOM_KIND_PATTERN).openapi('BusinessPaperCustomKind', { description: 'MUT-2400: a custom document type the profile uses.' });
const AnyKindSchema = z.union([KindSchema, CustomKindSchema]);
const KindParamSchema = z.object({ kind: AnyKindSchema });
const LabelsSchema = z.object({ he: z.string(), ar: z.string(), en: z.string() });
const FileSchema = z
  .object({
    name: z.string(),
    mimeType: z.string(),
    sizeBytes: z.number().int(),
    ready: z.boolean().openapi({ description: 'Uploaded, scanned and clean: it can be opened and shared.' }),
  })
  .openapi('BusinessPaperFile');
const VersionSchema = z
  .object({ id: z.string().uuid(), issuedOn: IsoDateSchema.nullable(), expiresOn: IsoDateSchema.nullable(), savedAt: z.string().datetime(), endedAt: z.string().datetime().nullable().openapi({ description: 'History only: when it was replaced or removed.' }), file: FileSchema.nullable() })
  .openapi('BusinessPaperVersion');
const PaperRowSchema = z
  .object({
    kind: KindSchema,
    labels: LabelsSchema,
    expires: z.enum(['typical', 'never']).openapi({ description: 'typical: the paper usually carries an expiry (ask for the date first).' }),
    state: z.enum(['ok', 'expiring', 'expired', 'missing']).openapi({ description: 'expiring: within 30 days of its expiry; expired: from the day after it; missing: no file.' }),
    paper: VersionSchema.nullable(),
  })
  .openapi('BusinessPaperRow');
const CustomRowSchema = z
  .object({ kind: CustomKindSchema, name: z.string(), labels: LabelsSchema.openapi({ description: 'The name in every language, so a row reads like a fixed one.' }), expires: z.enum(['typical', 'never']), state: z.enum(['ok', 'expiring', 'expired', 'missing']), paper: VersionSchema.nullable() })
  .openapi('BusinessPaperCustomRow');
const linkShape = { id: z.string().uuid(), url: z.string(), expiresAt: z.string().datetime(), createdAt: z.string().datetime(), openCount: z.number().int(), lastOpenedAt: z.string().datetime().nullable() };
const LinkSchema = z.object({ ...linkShape, kind: KindSchema }).openapi('BusinessPaperLink');
const CustomLinkSchema = z.object({ ...linkShape, kind: CustomKindSchema }).openapi('BusinessPaperCustomLink');
const AnyLinkSchema = z.object({ ...linkShape, kind: AnyKindSchema }).openapi('BusinessPaperAnyLink');
const TypesSchema = z
  .object({
    items: z.array(z.object({ id: z.string().openapi({ description: "Makhzan's id of the type." }), name: z.string(), kind: CustomKindSchema, used: z.boolean().openapi({ description: 'Already on this client.' }) })),
    manageUrl: z.string().nullable().openapi({ description: "Makhzan's page where types are renamed and removed; null where there is none yet." }),
  })
  .openapi('BusinessPaperTypes');
const AddTypeRequestSchema = z
  .object({ name: z.string().max(200).optional().openapi({ description: `A new name, up to ${TYPE_NAME_MAX} characters; the same name (letter case aside) is the same type.` }), typeId: z.string().min(1).max(200).optional().openapi({ description: 'One from GET /v1/business-papers/types.' }) })
  .strict()
  .openapi('BusinessPaperTypeRequest');
const AddedTypeSchema = z.object({ kind: CustomKindSchema, name: z.string() }).openapi('BusinessPaperTypeAdded');
const UploadRequestSchema = z.object({ filename: z.string().min(1).max(200), mimeType: z.string().max(100), sizeBytes: z.number().int() }).openapi('BusinessPaperUploadRequest');
const PutRequestSchema = z
  .object({ attachmentId: z.string().uuid().openapi({ description: 'The file from POST …/upload, completed.' }), issuedOn: IsoDateSchema.nullable().optional(), expiresOn: IsoDateSchema.nullable().optional() })
  .strict()
  .openapi('BusinessPaperPutRequest');
const PatchRequestSchema = z.object({ issuedOn: IsoDateSchema.nullable().optional(), expiresOn: IsoDateSchema.nullable().optional() }).strict().openapi('BusinessPaperPatchRequest');
const LinkRequestSchema = z
  .object({ expiresInDays: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional().openapi({ description: `1, 7 or 30; ${DEFAULT_LINK_EXPIRY_DAYS} when absent.` }) })
  .strict()
  .openapi('BusinessPaperLinkRequest');
const SignedUrlSchema = z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi('BusinessPaperDownload');

export const serializeFile = (f: AttachmentRecord | null) => (f ? { name: f.filename, mimeType: f.mimeType, sizeBytes: f.sizeBytes, ready: f.status === 'READY' && f.scanStatus === 'CLEAN' } : null);

export function businessPaperRoutes(options: BusinessPaperRouteOptions): OpenAPIHono<AppEnv> {
  const { store, settings } = options;
  const app = new OpenAPIHono<AppEnv>();
  const off = () => new ApiError('NOT_FOUND', 'Not found');

  function storage(): AttachmentStorage {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  }

  /** The profile, when BUSINESS_PAPERS is on and it is a business; `write` also needs an owner or co-owner. */
  async function profileOf(c: Context<AppEnv>, access: 'read' | 'write') {
    if (!(await featureOn(c, store, 'business_papers'))) throw off();
    const { organization, user, membershipRole, access: door } = sessionAuth(c);
    if (profileTypeOf(organization) === 'PERSONAL') throw off();
    const owner = door !== 'accountant' && ownsProfile(organization, user.id, membershipRole);
    if (access === 'write' ? !owner : !owner && door !== 'accountant') throw notOwner();
    return { organization, user };
  }

  const audit = (c: Context<AppEnv>, organizationId: string, action: string, entityId: string, kind: string) =>
    store.audit.append({ organizationId, actorType: 'USER', actorId: sessionAuth(c).user.id, action, entityType: 'business_paper', entityId, metadata: { kind }, requestId: c.get('requestId') ?? null });

  const version = async (organizationId: string, p: BusinessPaperRecord) => ({
    id: p.id,
    issuedOn: p.issuedOn,
    expiresOn: p.expiresOn,
    savedAt: p.createdAt.toISOString(),
    endedAt: (p.replacedAt ?? p.deletedAt)?.toISOString() ?? null,
    file: serializeFile(await store.businessPapers.fileOf(organizationId, p.attachmentId)),
  });

  /** MUT-2400: the profile's copy of a custom kind; null for a fixed one, 404 for a kind the profile doesn't use. */
  async function typeOf(organizationId: string, kind: string) {
    if (!isCustomKind(kind)) return null;
    const type = (await store.businessPapers.types(organizationId)).find((t) => t.kind === kind);
    if (!type) throw new ApiError('NOT_FOUND', 'No paper of this kind');
    return type;
  }

  /** MUT-2400: a type no longer offered takes a new file only while it still holds one; so does a kind the country doesn't have (MUT-2754). */
  async function assertFillable(c: Context<AppEnv>, organizationId: string, kind: string) {
    const type = await typeOf(organizationId, kind);
    const spec = paperKindSpec(kind);
    if (spec && spec.needs === undefined) return;
    if ((await store.businessPapers.current(organizationId)).some((p) => p.kind === kind)) return;
    if (spec ? !paperKindOffered(spec, (await rulesOf(store, organizationId)).offers) : type && !(await offeredTypes({ store: options.baseStore, library: options.library }, [type], c.get('now')())).has(kind)) throw new ApiError('NOT_FOUND', 'No paper of this kind');
  }

  /**
   * MUT-2400: the types of the business that asks exist only for an accountant who may write in this client's books, when
   * Makhzan is on for that business (an accountant with no business of their own has none). Anyone else, the client's
   * owner included: 404.
   */
  async function askingOffice(c: Context<AppEnv>) {
    if (!(await featureOn(c, store, 'business_papers'))) throw off();
    const { organization, user, access: door, writingFor } = sessionAuth(c);
    const officeId = door === 'accountant' ? writingFor?.officeId : null;
    const { library, baseStore } = options;
    if (profileTypeOf(organization) === 'PERSONAL' || !officeId || !library || !(await makhzanOn(baseStore, officeId, c.get('now')()))) throw off();
    return { organization, user, officeId, library };
  }

  const typeDeps = (c: Context<AppEnv>, library: DocumentTypeLibrary) => ({ store: options.baseStore, library, now: c.get('now') });

  const linkView = (c: Context<AppEnv>, l: BusinessPaperLinkRecord) => ({
    id: l.id,
    kind: l.kind,
    url: linkUrl(setupLinkOrigin(settings.portalOrigin, c.req.url), BUSINESS_PAPER_PAGE, linkToken(settings.pepper, BUSINESS_PAPER_LINK_PURPOSE, l.id)),
    expiresAt: l.expiresAt.toISOString(),
    createdAt: l.createdAt.toISOString(),
    openCount: l.openCount,
    lastOpenedAt: l.lastOpenedAt?.toISOString() ?? null,
  });

  const datesValid = (issuedOn: string | null | undefined, expiresOn: string | null | undefined) => {
    if (issuedOn && expiresOn && expiresOn < issuedOn) throw validationError('EXPIRES_BEFORE_ISSUED', 'The expiry is before the issue date', { field: 'expiresOn' });
  };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/business-papers',
      tags: ['Business papers'],
      summary: "The profile's business papers, one row per kind",
      description: `MUT-2012 (flag BUSINESS_PAPERS). Every kind of the pack in its order, with the current file or none, its dates and state in the profile's day. Owners and co-owners; an accountant reads. ${SINCE} MUT-2400: \`custom\` holds the custom types this profile uses, apart so that an older app reads \`items\` as before; absent when there are none. ${TYPES_SINCE}`,
      security: PERSON,
      middleware: [requireScope('attachments:read')] as const,
      responses: { 200: json('The papers', z.object({ items: z.array(PaperRowSchema), custom: z.array(CustomRowSchema).optional() }).openapi('BusinessPapers')), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'read');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const current = new Map((await store.businessPapers.current(organization.id)).map((p) => [p.kind, p]));
      const row = async (kind: string) => {
        const p = current.get(kind) ?? null;
        return { state: paperState(p, today), paper: p ? await version(organization.id, p) : null };
      };
      const { offers } = await rulesOf(store, organization.id);
      const kinds = PAPER_KINDS.filter((spec) => current.has(spec.kind) || paperKindOffered(spec, offers));
      const items = await Promise.all(kinds.map(async (spec) => ({ kind: spec.kind, labels: spec.labels, expires: spec.expires, ...(await row(spec.kind)) })));
      // MUT-2400: a type shows while it holds a paper; empty, only while offered, and to an accountant only their own office's.
      const types = await store.businessPapers.types(organization.id);
      const offered = await offeredTypes({ store: options.baseStore, library: options.library }, types, now);
      const { access: door, writingFor } = sessionAuth(c);
      const shown = types.filter((t) => current.has(t.kind) || (offered.has(t.kind) && (door !== 'accountant' || t.askingOrganizationId === writingFor?.officeId)));
      const custom = await Promise.all(shown.map(async (t) => ({ kind: t.kind, name: t.name, labels: { he: t.name, ar: t.name, en: t.name }, expires: 'typical' as const, ...(await row(t.kind)) })));
      return c.json({ items, ...(custom.length > 0 ? { custom } : {}) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/business-papers/types',
      tags: ['Business papers'],
      summary: "The accountant's own custom document types, to pick one for this client",
      description: `MUT-2400 (ADR-766). The types of the accountant's office (Makhzan's list), for an accountant whose grant can write and whose office has Makhzan on; anyone else, the client's owner included: 404. Removed types are left out. MUT-2398: \`manageUrl\` only for an owner of the office with a linked Barmajiyat account, null for anyone else. ${TYPES_SINCE}`,
      security: PERSON,
      middleware: [requireScope('attachments:read')] as const,
      responses: { 200: json('The types', TypesSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, officeId, library } = await askingOffice(c);
      const used = new Set((await store.businessPapers.types(organization.id)).map((t) => t.kind));
      const list = await fromLibrary(options.logger, readOfficeTypes(typeDeps(c, library), officeId));
      const items = list.types
        .filter((t) => !t.removed)
        .map((t) => ({ id: t.id, name: t.name, kind: customKindOf(officeId, t.id), used: used.has(customKindOf(officeId, t.id)) }));
      return c.json({ items, manageUrl: await manageUrlFor(typeDeps(c, library), officeId, user.id, list.manageUrl) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/business-papers/types',
      tags: ['Business papers'],
      summary: 'Add a custom document type to this client, saving it for reuse',
      description: `MUT-2400 (ADR-766). Give \`name\` (saved in the office's list, or the one already of that name) or \`typeId\` from the list: it is put on this client in the same step (201; 200 when it was there). At most ${MAX_CUSTOM_TYPES} per client (409 CONFLICT reason TYPE_CAP). 422 TYPE_NAME_INVALID. An accountant whose grant can write and whose office has Makhzan on; else 404 (403 for a grant that only reads). 409 CONFLICT reason TYPE_LIST_FULL (\`max\`) when the office's own list is full. 503 reason DOCUMENT_TYPES_UNAVAILABLE. ${TYPES_SINCE}`,
      security: PERSON,
      request: { body: jsonBody(AddTypeRequestSchema) },
      responses: { 200: json('Already on the client', AddedTypeSchema), 201: json('Added', AddedTypeSchema), ...notFoundResponse, ...validationResponse, 409: json('TYPE_CAP, or TYPE_LIST_FULL', z.object({})), ...errorResponses },
    }),
    async (c) => {
      const { organization, user, officeId, library } = await askingOffice(c);
      const { name, typeId } = c.req.valid('json');
      if ((name === undefined) === (typeId === undefined)) throw validationError('TYPE_NAME_INVALID', 'Give a name or a type', { field: 'name' });
      const clean = name === undefined ? null : cleanTypeName(name);
      if (name !== undefined && !clean) throw nameInvalid();
      const deps = typeDeps(c, library);
      if (clean && !(await fromLibrary(options.logger, savesNewTypes(async () => (await library.list(officeId)).manageUrl)))) throw new ApiError('CONFLICT', 'New types are not saved yet', { reason: 'TYPE_SAVING_OFF' });
      const now = c.get('now')();
      const result = await fromLibrary(
        options.logger,
        withOfficeType(deps, officeId, clean ? { name: clean } : { typeId: typeId! }, (type, ticket) =>
          options.baseStore.businessPapers.saveType(
            { id: randomUUID(), organizationId: organization.id, kind: customKindOf(officeId, type.id), askingOrganizationId: officeId, libraryTypeId: type.id, name: copiedTypeName(type.name), removedAt: null, createdByUserId: user.id, createdAt: now },
            MAX_CUSTOM_TYPES,
            ticket,
          ),
        ),
      );
      if (!result) throw new ApiError('NOT_FOUND', 'No such type');
      if (result.kind === 'cap') throw new ApiError('CONFLICT', `At most ${MAX_CUSTOM_TYPES} custom types`, { reason: 'TYPE_CAP', max: MAX_CUSTOM_TYPES });
      const { kind } = result.type;
      if (result.added) {
        // As the office's other views of a client: with offices on, the client's record names the office, not the person.
        const office = c.get('accountantOffice') === true;
        await options.baseStore.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: office ? null : user.id, action: 'business_paper.type_added', entityType: 'business_paper_type', entityId: result.type.id, metadata: { kind, officeOrganizationId: officeId }, requestId: c.get('requestId') ?? null });
      }
      return c.json({ kind, name: result.type.name }, result.added ? 201 : 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/business-papers/{kind}/upload',
      tags: ['Business papers'],
      summary: 'Start a paper file upload',
      description: `MUT-2012. PDF, JPEG, PNG or HEIC up to 15 MB. PUT the bytes to upload.url, then POST /v1/business-papers/files/{fileId}/complete, then PUT /v1/business-papers/{kind} with it. Owners and co-owners. ${SINCE}`,
      security: PERSON,
      request: { params: KindParamSchema, body: jsonBody(UploadRequestSchema) },
      responses: { 201: json('Started', z.object({ fileId: z.string().uuid(), upload: z.object({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()), expiresAt: z.string().datetime() }) }).openapi('BusinessPaperUpload')), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'write');
      await assertFillable(c, organization.id, c.req.valid('param').kind);
      const s = storage();
      const body = c.req.valid('json');
      const check = checkPaperFile(body);
      if (!check.ok) throw validationError(check.reason, `Upload refused: ${check.reason}`);
      const id = randomUUID();
      const now = c.get('now')();
      const file = await store.businessPapers.startFile({ id, organizationId: organization.id, filename: body.filename, mimeType: body.mimeType, sizeBytes: body.sizeBytes, storageKey: businessPaperStorageKey(organization.id, id), requestId: c.get('requestId') ?? null, at: now });
      const upload = await s.signUpload(file.storageKey, { mimeType: file.mimeType, sizeBytes: file.sizeBytes, ttlSeconds: options.uploadTtlSeconds, now });
      return c.json({ fileId: file.id, upload: { url: upload.url, method: 'PUT' as const, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() } }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/business-papers/files/{fileId}/complete',
      tags: ['Business papers'],
      summary: 'Finish a paper file upload',
      description: `MUT-2012. Verifies the object (422 UPLOAD_INCOMPLETE or UPLOAD_MISMATCH as an attachment's) and queues its scan; it can be opened and shared once clean. Idempotent. ${SINCE}`,
      security: PERSON,
      request: { params: z.object({ fileId: z.string().uuid() }) },
      responses: { 200: json('Uploaded', FileSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'write');
      const file = await store.businessPapers.getFile(organization.id, c.req.valid('param').fileId);
      if (!file) throw new ApiError('NOT_FOUND', 'No such file');
      if (file.status === 'READY') return c.json(serializeFile(file)!, 200);
      const { generation } = await verifyUploadedObject(storage(), file);
      const done = await store.businessPapers.completeFile(organization.id, file.id, c.get('now')(), generation);
      if (!done) throw new ApiError('NOT_FOUND', 'No such file');
      return c.json(serializeFile(done)!, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/business-papers/{kind}',
      tags: ['Business papers'],
      summary: "Save a file as the kind's current paper",
      description: `MUT-2012. The completed file (attachmentId) becomes the current paper (201); the one before stays in the history (200, replaced). 422 FILE_NOT_FOUND for a file that is not an uploaded paper file of this profile or is already another paper's; 422 EXPIRES_BEFORE_ISSUED. Owners and co-owners. Audited as business_paper.saved. ${SINCE}`,
      security: PERSON,
      request: { params: KindParamSchema, body: jsonBody(PutRequestSchema) },
      responses: { 200: json('Replaced', VersionSchema), 201: json('Saved', VersionSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = await profileOf(c, 'write');
      const { kind } = c.req.valid('param');
      const body = c.req.valid('json');
      datesValid(body.issuedOn, body.expiresOn);
      await assertFillable(c, organization.id, kind);
      const result = await store.businessPapers.put({ id: randomUUID(), organizationId: organization.id, kind, attachmentId: body.attachmentId, issuedOn: body.issuedOn ?? null, expiresOn: body.expiresOn ?? null, userId: user.id, at: c.get('now')() });
      if (result.kind === 'file_not_found') throw validationError('FILE_NOT_FOUND', 'Upload the file first', { field: 'attachmentId' });
      await audit(c, organization.id, 'business_paper.saved', result.paper.id, kind);
      return c.json(await version(organization.id, result.paper), result.replaced ? 200 : 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/business-papers/{kind}',
      tags: ['Business papers'],
      summary: "Change the current paper's dates",
      description: `MUT-2012. A new expiry starts its reminders again. 404 when the kind has no paper. ${SINCE}`,
      security: PERSON,
      request: { params: KindParamSchema, body: jsonBody(PatchRequestSchema) },
      responses: { 200: json('Changed', VersionSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'write');
      const { kind } = c.req.valid('param');
      const body = c.req.valid('json');
      await typeOf(organization.id, kind);
      const current = (await store.businessPapers.current(organization.id)).find((p) => p.kind === kind);
      if (!current) throw new ApiError('NOT_FOUND', 'No paper of this kind');
      datesValid(body.issuedOn === undefined ? current.issuedOn : body.issuedOn, body.expiresOn === undefined ? current.expiresOn : body.expiresOn);
      const paper = await store.businessPapers.patch({ organizationId: organization.id, kind, ...(body.issuedOn !== undefined ? { issuedOn: body.issuedOn } : {}), ...(body.expiresOn !== undefined ? { expiresOn: body.expiresOn } : {}), at: c.get('now')() });
      if (!paper) throw new ApiError('NOT_FOUND', 'No paper of this kind');
      return c.json(await version(organization.id, paper), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/business-papers/{kind}',
      tags: ['Business papers'],
      summary: 'Remove the current paper',
      description: `MUT-2012. Kept ${KEEP_OLD_VERSIONS_DAYS} days for the undo (POST …/restore), then removed with its file. Links already made keep serving it until they end. Audited as business_paper.removed. ${SINCE}`,
      security: PERSON,
      request: { params: KindParamSchema },
      responses: { 200: json('Removed', VersionSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'write');
      const { kind } = c.req.valid('param');
      await typeOf(organization.id, kind);
      const paper = await store.businessPapers.remove({ organizationId: organization.id, kind, at: c.get('now')() });
      if (!paper) throw new ApiError('NOT_FOUND', 'No paper of this kind');
      await audit(c, organization.id, 'business_paper.removed', paper.id, kind);
      return c.json(await version(organization.id, paper), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/business-papers/{kind}/restore',
      tags: ['Business papers'],
      summary: 'Undo removing a paper',
      description: `MUT-2012. The kind's last removed paper, within ${KEEP_OLD_VERSIONS_DAYS} days, while the kind has no current one (409 CONFLICT reason PAPER_EXISTS). 404 when there is none to restore. ${SINCE}`,
      security: PERSON,
      request: { params: KindParamSchema },
      responses: { 200: json('Restored', VersionSchema), ...notFoundResponse, 409: json('PAPER_EXISTS', z.object({})), ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'write');
      const { kind } = c.req.valid('param');
      const now = c.get('now')();
      await typeOf(organization.id, kind);
      const result = await store.businessPapers.restore({ organizationId: organization.id, kind, since: new Date(now.getTime() - KEEP_OLD_VERSIONS_DAYS * DAY_MS), at: now });
      if (result.kind === 'conflict') throw new ApiError('CONFLICT', 'This kind already has a paper', { reason: 'PAPER_EXISTS' });
      if (result.kind === 'gone') throw new ApiError('NOT_FOUND', 'Nothing to restore');
      return c.json(await version(organization.id, result.paper), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/business-papers/{kind}/history',
      tags: ['Business papers'],
      summary: "A kind's earlier versions",
      description: `MUT-2012. Replaced or removed versions of the last ${KEEP_OLD_VERSIONS_DAYS} days, newest first. Owners, co-owners and an accountant. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('attachments:read')] as const,
      request: { params: KindParamSchema },
      responses: { 200: json('The versions', z.object({ items: z.array(VersionSchema) })), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'read');
      await typeOf(organization.id, c.req.valid('param').kind);
      const items = await Promise.all((await store.businessPapers.history(organization.id, c.req.valid('param').kind)).map((p) => version(organization.id, p)));
      return c.json({ items }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/business-papers/{kind}/file',
      tags: ['Business papers'],
      summary: "Open the current paper's file",
      description: `MUT-2012. A signed link to the file, working ${PAPER_DOWNLOAD_TTL_SECONDS} seconds, only once it is scanned and clean (409 CONFLICT reason FILE_NOT_READY before). Owners, co-owners and an accountant. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('attachments:read')] as const,
      request: { params: KindParamSchema },
      responses: { 200: json('The link', SignedUrlSchema), ...notFoundResponse, 409: json('FILE_NOT_READY', z.object({})), ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'read');
      await typeOf(organization.id, c.req.valid('param').kind);
      const paper = (await store.businessPapers.current(organization.id)).find((p) => p.kind === c.req.valid('param').kind);
      if (!paper) throw new ApiError('NOT_FOUND', 'No paper of this kind');
      const file = await store.businessPapers.fileOf(organization.id, paper.attachmentId);
      return c.json(await signedFile(storage(), file, c.get('now')()), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/business-papers/{kind}/links',
      tags: ['Business papers'],
      summary: 'Share the current paper by link',
      description: `MUT-2012. A link (\`/bp#token\`) to the current version as it is now: a later replacement does not change what it shows. It ends after ${LINK_EXPIRY_DAYS.join(', ')} days (${DEFAULT_LINK_EXPIRY_DAYS} by default) or when turned off. ${MAX_LIVE_LINKS} live links per profile (409 CONFLICT reason LINK_CAP). 404 when the kind has no paper; 409 FILE_NOT_READY before the scan. No PIN. Owners and co-owners. ${SINCE}`,
      security: PERSON,
      request: { params: KindParamSchema, body: jsonBody(LinkRequestSchema) },
      responses: { 201: json('Made', AnyLinkSchema), ...notFoundResponse, ...validationResponse, 409: json('LINK_CAP or FILE_NOT_READY', z.object({})), ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = await profileOf(c, 'write');
      const { kind } = c.req.valid('param');
      const days = c.req.valid('json').expiresInDays ?? DEFAULT_LINK_EXPIRY_DAYS;
      await typeOf(organization.id, kind);
      const paper = (await store.businessPapers.current(organization.id)).find((p) => p.kind === kind);
      if (!paper) throw new ApiError('NOT_FOUND', 'No paper of this kind');
      const file = await store.businessPapers.fileOf(organization.id, paper.attachmentId);
      if (!file || file.status !== 'READY' || file.scanStatus !== 'CLEAN') throw new ApiError('CONFLICT', 'The file is not ready yet', { reason: 'FILE_NOT_READY' });
      const now = c.get('now')();
      const id = randomUUID();
      const result = await store.businessPapers.createLink({ id, organizationId: organization.id, paperId: paper.id, kind, tokenDigest: sessionDigest(settings.pepper, linkToken(settings.pepper, BUSINESS_PAPER_LINK_PURPOSE, id)), expiresAt: new Date(now.getTime() + days * DAY_MS), createdByUserId: user.id, at: now }, MAX_LIVE_LINKS);
      if (result.kind === 'cap') throw new ApiError('CONFLICT', `At most ${MAX_LIVE_LINKS} live links`, { reason: 'LINK_CAP', max: MAX_LIVE_LINKS });
      await audit(c, organization.id, 'business_paper.shared', paper.id, kind);
      return c.json(linkView(c, result.link), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/business-papers/links',
      tags: ['Business papers'],
      summary: 'The live share links',
      description: `MUT-2012. Not turned off and not ended, newest first, with their opens. Owners and co-owners. ${SINCE}`,
      security: PERSON,
      responses: { 200: json('The links', z.object({ items: z.array(LinkSchema), custom: z.array(CustomLinkSchema).optional().openapi({ description: `MUT-2400: links to custom types' papers, apart so that an older app reads \`items\` as before. ${TYPES_SINCE}` }) })), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'write');
      const links = await store.businessPapers.liveLinks(organization.id, c.get('now')());
      const custom = links.filter((l) => isCustomKind(l.kind));
      return c.json({ items: links.filter((l) => !isCustomKind(l.kind)).map((l) => linkView(c, l)), ...(custom.length > 0 ? { custom: custom.map((l) => linkView(c, l)) } : {}) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/business-paper-links/{linkId}',
      tags: ['Business papers'],
      summary: 'Turn a share link off',
      description: `MUT-2012. For good; 404 when unknown or already off. Owners and co-owners. ${SINCE}`,
      security: PERSON,
      request: { params: z.object({ linkId: z.string().uuid() }) },
      responses: { 200: json('Turned off', AnyLinkSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await profileOf(c, 'write');
      const link = await store.businessPapers.revokeLink({ organizationId: organization.id, id: c.req.valid('param').linkId, at: c.get('now')() });
      if (!link) throw new ApiError('NOT_FOUND', 'No such live link');
      return c.json(linkView(c, link), 200);
    },
  );

  return app;
}

const nameInvalid = () => validationError('TYPE_NAME_INVALID', `A name is 1 to ${TYPE_NAME_MAX} characters`, { field: 'name' });

/** Makhzan's answer about types; what it refuses says why, anything else is 503. Its own message is not logged: it could carry a name. */
export async function fromLibrary<T>(logger: Pick<Logger, 'warn'>, call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DocumentTypeRefused) {
      if (err.reason === 'NAME') throw nameInvalid();
      if (err.reason === 'LIST_FULL') throw new ApiError('CONFLICT', 'The list of document types is full', { reason: 'TYPE_LIST_FULL', ...(err.max === null ? {} : { max: err.max }) });
      throw new ApiError('NOT_FOUND', 'Not found');
    }
    logger.warn({ event: 'document_types_unavailable', error: err instanceof MakhzanUnavailable ? err.reason : err instanceof Error ? err.name : 'error' }, 'document types unavailable');
    throw new ApiError('SERVICE_UNAVAILABLE', "Document types can't be reached right now", { reason: 'DOCUMENT_TYPES_UNAVAILABLE' });
  }
}

/** A signed download of a paper file, only when READY and CLEAN. */
export async function signedFile(storage: AttachmentStorage, file: AttachmentRecord | null, now: Date): Promise<{ url: string; expiresAt: string }> {
  if (!file) throw new ApiError('NOT_FOUND', 'No such file');
  if (file.status !== 'READY' || file.scanStatus !== 'CLEAN') throw new ApiError('CONFLICT', 'The file is not ready yet', { reason: 'FILE_NOT_READY' });
  const signed = await storage.signDownload(file.storageKey, { filename: file.filename, mimeType: file.mimeType, ttlSeconds: PAPER_DOWNLOAD_TTL_SECONDS, now, disposition: 'inline', generation: file.objectGeneration ?? null });
  return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
}

export { paperKindSpec };
