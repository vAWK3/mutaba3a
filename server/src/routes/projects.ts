import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { actorOf, requireFirmRecordsWriter, requireScope, type AppEnv } from '../auth/middleware.js';
import { validationError } from '../agreements/compose.js';
import { ApiError } from '../errors.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { adoptionTarget, announce, moneyInMtb3a } from '../malafat/two-way.js';
import { capReached, nameTaken, patchDates, projectCapacity, projectDates, projectName, projectsOff } from '../projects/rules.js';
import { connectedForMatters, inMalafat } from '../matters/view.js';
import { ForeignKeyViolation, InsufficientCapacity, UniqueViolation } from '../repositories/memory.js';
import type { IntegrationProvider, JsonObject, LedgerStore, ProjectRecord, UpdateProjectPatch } from '../repositories/ports.js';
import {
  CreateProjectRequestSchema,
  IfMatchHeaderSchema,
  ListProjectsQuerySchema,
  ProjectIdParamSchema,
  ProjectPageSchema,
  ProjectSchema,
  UpdateProjectRequestSchema,
} from '../schemas.js';
import { serializeProject } from '../serializers.js';
import {
  conflictResponse,
  encodeNextCursor,
  errorResponses,
  IdempotencyHeaderSchema,
  notFoundResponse,
  referencesByEntity,
  requireConnectedIntegration,
  toPageRequest,
  validationResponse,
  versionMismatch,
} from './shared.js';

const projectJson = { content: { 'application/json': { schema: ProjectSchema } } };
/** The key (Malafat) and a person (MUT-65; MUT-1456 widened the changes to people). */
const KEY_OR_PERSON = [{ apiKey: [] }, { session: [] }, { deviceSession: [] }];
const PERSON_ONLY = [{ session: [] }, { deviceSession: [] }];

/**
 * /v1/projects — the container every agreement, receivable and payment hangs off (M2 brief §2.2). MUT-1456 (ADR-475):
 * a person's project may have no customer (expenses and Received only), dates and notes; expense groups became such
 * projects. Malafat's matters keep a customer and a currency, and their names are Malafat's.
 */
export function projectRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function audit(c: Context<AppEnv>, action: string, entityId: string, metadata?: JsonObject) {
    const { organization } = c.get('auth');
    const actor = actorOf(c);
    return store.audit.append({ organizationId: organization.id, actorType: actor.actorType, actorId: actor.actorId, action, entityType: 'project', entityId, ...(metadata ? { metadata } : {}), requestId: c.get('requestId') });
  }

  /** A person's name must be free among the active projects of the same customer (or of none); Malafat names its own. The store asks again inside the write (`nameUnique`, MUT-1461). */
  const namesAreUnique = (c: Context<AppEnv>) => c.get('auth').kind !== 'apiKey' && c.get('projectsV2') === true;
  async function assertNameFree(c: Context<AppEnv>, customerId: string | null, name: string, exceptId?: string) {
    if (!namesAreUnique(c)) return;
    if (await store.projects.findActiveByName(c.get('auth').organization.id, customerId, name, exceptId)) throw nameTaken();
  }

  /** MUT-2788: only for a client added here since MTB3A owns the firm's money; anything older stays as it is, for a person to choose. */
  async function takeEarlierIncome(c: Context<AppEnv>, project: ProjectRecord) {
    const { organization } = c.get('auth');
    const since = organization.moneyOwnerMtb3aAt;
    if (!moneyInMtb3a(organization) || !since || project.customerId === null) return;
    const customer = await store.customers.getById(organization.id, project.customerId);
    const link = (await store.externalReferences.findByEntities(organization.id, 'CUSTOMER', [project.customerId])).find((r) => r.provider === 'MALAFAT');
    // A client Malafat sent is linked as it is made; one added here is linked later.
    if (!customer || !link || customer.createdAt < since || link.createdAt <= customer.createdAt) return;
    const { paymentIds, receivableIds } = await store.projects.takeEarlierIncome(organization.id, project.id, organization.closedThroughMonth ?? null, c.get('now')());
    const actor = actorOf(c);
    const entries = [...paymentIds.map((id) => ['payment', id] as const), ...receivableIds.map((id) => ['receivable', id] as const)];
    for (const [entityType, entityId] of entries) {
      await store.audit.append({ organizationId: organization.id, actorType: actor.actorType, actorId: actor.actorId, action: `${entityType}.matter_set`, entityType, entityId, metadata: { projectId: project.id }, requestId: c.get('requestId') });
    }
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/projects',
      tags: ['Projects'],
      summary: 'Create a project',
      description:
        'With `externalReference`, creation is idempotent on that reference: a known reference returns the existing project with 200 when it belongs to the same customer, or 409 CUSTOMER_MISMATCH when it does not. A session may create a project on its own personal profile (MUT-65); it has no external reference to link, so externalReference is refused there. ' +
        'MUT-1456 (ADR-475): a person may leave out the customer (422 CUSTOMER_REQUIRED with an API key or on a profile Malafat writes) and the currency (the fee currency; required with an API key), and add startOn, endOn (not before startOn, 422 END_BEFORE_START) and notes. A person\'s active project names are unique per customer, and among projects with no customer, case-insensitive (409 PROJECT_NAME_TAKEN); a profile holds at most 200 active projects with no customer (409 PROJECT_CAP).',
      security: KEY_OR_PERSON,
      middleware: [requireScope('projects:write'), requireFirmRecordsWriter('projects'), idempotent(store, 'projects.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: { required: true, content: { 'application/json': { schema: CreateProjectRequestSchema } } } },
      responses: {
        200: { description: 'Already exists for this external reference', ...projectJson },
        201: { description: 'Created', ...projectJson },
        ...conflictResponse,
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const auth = c.get('auth');
      const { organization } = auth;
      const body = c.req.valid('json');
      const now = c.get('now')();
      const reference = body.externalReference;
      const byKey = auth.kind === 'apiKey';

      if (auth.kind === 'session' && reference) {
        throw validationError('EXTERNAL_REFERENCE_NOT_ALLOWED', 'A session has no external reference to link', { field: 'externalReference' });
      }
      // MUT-1456: until PROJECTS_V2, every project needs a customer and a currency, as before, and has no dates or notes.
      const v2 = c.get('projectsV2');
      const customerId = body.customerId ?? null;
      if (customerId === null && (byKey || !v2 || auth.writerOfRecord === 'MALAFAT')) throw validationError('CUSTOMER_REQUIRED', 'A customer is required on this profile', { field: 'customerId' });
      if ((byKey || !v2) && !body.currency) throw validationError('CURRENCY_REQUIRED', 'A currency is required', { field: 'currency' });

      if (customerId !== null) {
        const customer = await store.customers.getById(organization.id, customerId);
        if (!customer) throw new ApiError('VALIDATION_FAILED', 'customerId does not name a customer of this organization', { field: 'customerId', reason: 'CUSTOMER_NOT_FOUND' });
        if (customer.status === 'ARCHIVED') throw new ApiError('VALIDATION_FAILED', 'The customer is archived', { field: 'customerId', reason: 'CUSTOMER_ARCHIVED' });
      }

      if (body.linkTo && !reference) throw validationError('LINK_NEEDS_REFERENCE', '`linkTo` needs an `externalReference`', { field: 'linkTo' });
      if (reference) {
        await requireConnectedIntegration(store, organization.id, reference.provider);
        const existing = await findByReference(store, organization.id, reference);
        if (existing) {
          const project = await sameCustomerOrConflict(existing.project, customerId);
          // Asked again after a lost answer: what the first call didn't reach is put on it now.
          if (body.general) await takeEarlierIncome(c, project);
          return c.json(serializeProject(project, existing.ref), 200);
        }
        // MUT-1899 (ADR-662 d4, d5): a matter made in MTB3A becomes Malafat's when Malafat links it (`linkTo`).
        const adopt = await adoptionTarget(store, organization, 'PROJECT', reference.provider, { linkTo: body.linkTo });
        if (adopt) {
          const project = (await store.projects.getById(organization.id, adopt))!;
          // MUT-2612: a person's project never becomes Malafat's matter.
          if (!project.isMatter) throw validationError('LINK_NOT_ALLOWED', '`linkTo` names a project, not a matter', { field: 'linkTo' });
          await sameCustomerOrConflict(project, customerId);
          const ref = await store.externalReferences.link({ organizationId: organization.id, entityType: 'PROJECT', entityId: adopt, ...reference }, now);
          await audit(c, 'project.linked', adopt, { externalReference: reference });
          return c.json(serializeProject(project, ref), 200);
        }
      }

      // MUT-2612 (ADR-793): Malafat's own are matters. A person's is one when they say so; with projects off, where
      // their screens say "matter", it is one wherever Malafat takes it.
      let isMatter = (auth.kind === 'apiKey' && auth.apiKey.provider === 'MALAFAT') || reference?.provider === 'MALAFAT';
      if (!byKey && (body.isMatter === true || (body.isMatter === undefined && !v2))) {
        const offered = customerId !== null && (await connectedForMatters(store, organization));
        if (body.isMatter && !offered) throw validationError('MATTERS_UNAVAILABLE', 'A matter needs a customer and a profile connected to Malafat', { field: 'isMatter' });
        isMatter = offered;
      }

      const name = v2 ? projectName(body.name) : body.name;
      const dates = v2 ? projectDates(body.startOn, body.endOn) : { startOn: null, endOn: null };
      await assertNameFree(c, customerId, name);

      let project: ProjectRecord;
      try {
        project = await store.projects.create(
          { organizationId: organization.id, customerId, name, isMatter, currency: body.currency ?? (isMatter ? organization.defaultCurrency : null), vatTreatment: body.vatTreatment ?? null, ...dates, notes: v2 ? (body.notes ?? null) : null, nameUnique: namesAreUnique(c) },
          now,
          reference,
          v2 ? projectCapacity : undefined,
        );
      } catch (err) {
        if (err instanceof UniqueViolation && reference) {
          const raced = await findByReference(store, organization.id, reference);
          if (raced) return c.json(serializeProject(await sameCustomerOrConflict(raced.project, customerId), raced.ref), 200);
        }
        if (err instanceof UniqueViolation) throw nameTaken();
        if (err instanceof InsufficientCapacity) throw capReached();
        throw err;
      }

      await audit(c, 'project.created', project.id, { customerId: project.customerId, currency: project.currency, ...(v2 ? { hasCustomer: project.customerId !== null } : {}), ...(reference ? { externalReference: reference } : {}) });
      const ref = reference ? await store.externalReferences.findByExternalId(organization.id, reference.provider, 'PROJECT', reference.externalId) : null;
      if (body.general && reference) await takeEarlierIncome(c, project);
      // MUT-2612: only a matter is Malafat's to add; a project is never announced.
      if (!reference && project.isMatter) await announce(store, organization, 'matter.created', project, now);
      return c.json(serializeProject(project, ref), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/projects',
      tags: ['Projects'],
      summary: 'List projects',
      description: 'MUT-1456: `kind` matters (the default) lists projects with a customer and a currency, as before projects; `all` every project; `no-customer` only those with no customer.',
      security: KEY_OR_PERSON,
      middleware: [requireScope('projects:read')] as const,
      request: { query: ListProjectsQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: ProjectPageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = c.get('auth');
      const { organization } = auth;
      const q = c.req.valid('query');
      const page = await store.projects.list(
        organization.id,
        {
          // MUT-1456: with PROJECTS_V2 off the list is the matters, as before projects: after a switch back, a project with
          // no customer never reaches Malafat or a client that reads customerId as always set.
          kind: c.get('projectsV2') || q.kind === 'malafat' ? q.kind : 'matters',
          ...(auth.kind === 'apiKey' && auth.apiKey.provider === 'MALAFAT' ? { mattersOnly: true } : {}),
          ...(q.status ? { status: q.status } : {}),
          ...(q.customerId ? { customerId: q.customerId } : {}),
          ...(q.currency ? { currency: q.currency } : {}),
          ...(q.externalId ? { provider: q.provider, externalId: q.externalId } : {}),
        },
        toPageRequest(q),
      );
      const refs = await referencesByEntity(store, organization.id, 'PROJECT', page.items.map((i) => i.id));
      return c.json({ items: page.items.map((i) => serializeProject(i, refs.get(i.id))), nextCursor: encodeNextCursor(page.nextCursor) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/projects/{projectId}',
      tags: ['Projects'],
      summary: 'Get a project',
      security: KEY_OR_PERSON,
      middleware: [requireScope('projects:read')] as const,
      request: { params: ProjectIdParamSchema },
      responses: { 200: { description: 'The project', ...projectJson }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const project = await mustGet(store, organization.id, c.req.valid('param').projectId);
      const refs = await referencesByEntity(store, organization.id, 'PROJECT', [project.id]);
      return c.json(serializeProject(project, refs.get(project.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/projects/{projectId}',
      tags: ['Projects'],
      summary: 'Update a project (optimistic, If-Match)',
      description:
        '`currency` can change only while nothing is posted against the project; afterwards it is refused with 409 CURRENCY_LOCKED. `customerId` is immutable. MUT-1456: a person may change it too (before, the key only); `startOn`, `endOn` and `notes` (null clears); a person\'s new name must be free (409 PROJECT_NAME_TAKEN).',
      security: KEY_OR_PERSON,
      middleware: [requireScope('projects:write'), requireFirmRecordsWriter('projects'), ifMatch()] as const,
      request: { params: ProjectIdParamSchema, headers: IfMatchHeaderSchema, body: { required: true, content: { 'application/json': { schema: UpdateProjectRequestSchema } } } },
      responses: { 200: { description: 'Updated', ...projectJson }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, kind } = c.get('auth');
      const v2 = c.get('projectsV2');
      const body = c.req.valid('json');
      const id = c.req.valid('param').projectId;
      // MUT-2612: a matter not in Malafat yet is renamed here whether or not projects are on.
      if (!v2 && kind !== 'apiKey' && !(await store.projects.getById(organization.id, id))?.isMatter) throw projectsOff();
      if (!v2 && (body.startOn !== undefined || body.endOn !== undefined || body.notes !== undefined || body.currency === null)) {
        throw validationError('PROJECTS_V2_OFF', 'startOn, endOn, notes and a null currency come with projects', { field: 'body' });
      }
      const current = await mustGet(store, organization.id, id);

      const patch: UpdateProjectPatch = { ...patchDates(current, body) };
      let renamed = false;
      if (body.name !== undefined) {
        patch.name = v2 ? projectName(body.name) : body.name;
        // MUT-2612: a matter Malafat has is named there.
        if (kind !== 'apiKey' && current.isMatter && patch.name !== current.name && (await inMalafat(store, organization.id, current.id))) {
          throw new ApiError('CONFLICT', 'This matter is renamed in Malafat', { reason: 'MATTER_IN_MALAFAT' });
        }
        renamed = patch.name.toLowerCase() !== current.name.toLowerCase() && current.archivedAt === null;
        if (renamed) await assertNameFree(c, current.customerId, patch.name, current.id);
      }
      if (body.notes !== undefined) patch.notes = body.notes;
      if (body.vatTreatment !== undefined) patch.vatTreatment = body.vatTreatment;
      if (body.currency !== undefined && body.currency !== current.currency) {
        if (await store.projects.hasPostedActivity(organization.id, id)) {
          throw new ApiError('CONFLICT', 'Currency is locked: financial activity has been posted against this project', { reason: 'CURRENCY_LOCKED', currency: current.currency });
        }
        if (await store.feeProposals.findOpenByProject(organization.id, id)) {
          throw new ApiError('CONFLICT', 'Currency is locked: a fee proposal is open on this project; withdraw it first', { reason: 'CURRENCY_LOCKED', currency: current.currency });
        }
        patch.currency = body.currency;
      }

      let result;
      try {
        result = await store.projects.update(organization.id, id, c.get('expectedVersion'), renamed ? { ...patch, nameUnique: namesAreUnique(c) } : patch, c.get('now')());
      } catch (err) {
        if (err instanceof UniqueViolation) throw nameTaken();
        throw err;
      }
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such project');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);

      await audit(c, 'project.updated', result.record.id, { fields: Object.keys(patch), version: result.record.version });
      const refs = await referencesByEntity(store, organization.id, 'PROJECT', [result.record.id]);
      return c.json(serializeProject(result.record, refs.get(result.record.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/projects/{projectId}/archive',
      tags: ['Projects'],
      summary: 'Archive a project',
      description: 'Idempotent. Refused with 409 PROJECT_HAS_OUTSTANDING while receivables are outstanding (an Owed dated ahead counts here although the summaries leave it out until its day: it is work still to be paid, MUT-392) and 409 PROPOSAL_OPEN while a fee proposal is open (withdraw it first). Nothing is ever deleted. MUT-1456: a person may archive too.',
      security: KEY_OR_PERSON,
      middleware: [requireScope('projects:write'), requireFirmRecordsWriter('projects'), idempotent(store, 'projects.archive')] as const,
      request: { params: ProjectIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: { description: 'Archived (or already was)', ...projectJson }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, kind } = c.get('auth');
      if (!c.get('projectsV2') && kind !== 'apiKey') throw projectsOff();
      const project = await mustGet(store, organization.id, c.req.valid('param').projectId);
      const refs = await referencesByEntity(store, organization.id, 'PROJECT', [project.id]);
      if (project.status === 'ARCHIVED') return c.json(serializeProject(project, refs.get(project.id)), 200);
      const outstanding = await store.receivables.countOutstandingByProject(organization.id, project.id);
      if (outstanding > 0) throw new ApiError('CONFLICT', 'Receivables are outstanding on this project', { reason: 'PROJECT_HAS_OUTSTANDING', outstandingReceivables: outstanding });
      const openProposal = await store.feeProposals.findOpenByProject(organization.id, project.id);
      if (openProposal) throw new ApiError('CONFLICT', 'A fee proposal is open on this project; withdraw it first', { reason: 'PROPOSAL_OPEN', openProposalId: openProposal.id, status: openProposal.status });
      const archived = await store.projects.archive(organization.id, project.id, c.get('now')());
      if (!archived) throw new ApiError('NOT_FOUND', 'No such project');
      await audit(c, 'project.archived', archived.id);
      return c.json(serializeProject(archived, refs.get(archived.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/projects/{projectId}/unarchive',
      tags: ['Projects'],
      summary: 'Bring an archived project back',
      description: 'MUT-1456. Idempotent. Its name must be free again (409 PROJECT_NAME_TAKEN), and a project with no customer counts toward the 200 (409 PROJECT_CAP).',
      security: PERSON_ONLY,
      middleware: [requireScope('projects:write'), requireFirmRecordsWriter('projects'), idempotent(store, 'projects.unarchive')] as const,
      request: { params: ProjectIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: { description: 'Active again (or already was)', ...projectJson }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      if (!c.get('projectsV2')) throw projectsOff();
      const { organization } = c.get('auth');
      const project = await mustGet(store, organization.id, c.req.valid('param').projectId);
      const refs = await referencesByEntity(store, organization.id, 'PROJECT', [project.id]);
      if (project.status === 'ACTIVE') return c.json(serializeProject(project, refs.get(project.id)), 200);
      await assertNameFree(c, project.customerId, project.name, project.id);
      let restored: ProjectRecord | null;
      try {
        restored = await store.projects.unarchive(organization.id, project.id, c.get('now')(), projectCapacity);
      } catch (err) {
        if (err instanceof UniqueViolation) throw nameTaken();
        throw err;
      }
      if (!restored) throw capReached();
      await audit(c, 'project.unarchived', restored.id);
      return c.json(serializeProject(restored, refs.get(restored.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/projects/{projectId}',
      tags: ['Projects'],
      summary: 'Delete a project with nothing on it',
      description:
        'MUT-1456. Only while no live expense, Owed, Received, agreement, fee proposal or file is on it and Malafat does not name it (409 PROJECT_NOT_EMPTY, `details.counts`). A trashed expense loses the project. 404 for an id this profile does not have.',
      security: PERSON_ONLY,
      middleware: [requireScope('projects:write'), requireFirmRecordsWriter('projects')] as const,
      request: { params: ProjectIdParamSchema },
      responses: { 204: { description: 'Deleted' }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const project = await mustGet(store, organization.id, c.req.valid('param').projectId);
      if (!c.get('projectsV2') && !project.isMatter) throw projectsOff();
      const counts = await store.projects.entryCounts(organization.id, project.id);
      const notEmpty = () => new ApiError('CONFLICT', 'The project has entries; take them off it or archive it', { reason: 'PROJECT_NOT_EMPTY', counts: { ...counts } });
      if (Object.values(counts).some((n) => n > 0)) throw notEmpty();
      try {
        if (!(await store.projects.remove(organization.id, project.id))) throw new ApiError('NOT_FOUND', 'No such project');
      } catch (err) {
        // An entry joined it between the count and the delete.
        if (err instanceof ForeignKeyViolation) throw notEmpty();
        throw err;
      }
      await audit(c, 'project.deleted', project.id, { name: project.name, hasCustomer: project.customerId !== null });
      return c.body(null, 204);
    },
  );

  return app;
}

async function mustGet(store: LedgerStore, organizationId: string, id: string): Promise<ProjectRecord> {
  const project = await store.projects.getById(organizationId, id);
  if (!project) throw new ApiError('NOT_FOUND', 'No such project');
  return project;
}

async function findByReference(store: LedgerStore, organizationId: string, reference: { provider: IntegrationProvider; externalId: string }) {
  const ref = await store.externalReferences.findByExternalId(organizationId, reference.provider, 'PROJECT', reference.externalId);
  if (!ref) return null;
  const project = await store.projects.getById(organizationId, ref.entityId);
  return project ? { project, ref } : null;
}

async function sameCustomerOrConflict(project: ProjectRecord, customerId: string | null): Promise<ProjectRecord> {
  if (project.customerId !== customerId) {
    throw new ApiError('CONFLICT', 'This external reference already names a project of a different customer', {
      reason: 'CUSTOMER_MISMATCH',
      existingProjectId: project.id,
      existingCustomerId: project.customerId,
    });
  }
  return project;
}
