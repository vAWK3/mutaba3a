import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { validationError } from '../agreements/compose.js';
import { firmRoleOf, roleNotPermitted } from '../auth/firm-roles.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { MAX_ENTRIES_PER_CALL, projectsOff } from '../projects/rules.js';
import { ForeignKeyViolation } from '../repositories/memory.js';
import type { LedgerStore, Organization, ProjectEntryIds, ProjectEntryKind, ProjectRecord } from '../repositories/ports.js';
import { ProjectEntriesAddedSchema, ProjectEntriesRemovedSchema, ProjectEntriesRequestSchema, ProjectIdParamSchema } from '../schemas.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

const PERSON_ONLY = [{ session: [] }, { deviceSession: [] }];
const body = { required: true as const, content: { 'application/json': { schema: ProjectEntriesRequestSchema } } };
const RULES =
  'Every id must be a live entry of this profile (422 ENTRY_NOT_FOUND, `details.kind` and `details.id`); 500 ids at most in all (422 TOO_MANY_ENTRIES), at least one (422 ENTRIES_REQUIRED). An Owed or a Received needs payments:write. A firm SUBMITTER moves only their own expenses, only onto a project with no customer (403 ROLE_NOT_PERMITTED).';

/**
 * MUT-1456 (ADR-475): put entries on a project in bulk ("Add entries" on the project page), or take them off (its
 * Undo, with the `moved` list putting moved ones back). One transaction; only entries whose project changes are
 * written. An expense or Received keeps its own customer; on a project with a customer it must have none or the same
 * one (an empty one takes the project's). An Owed needs a project with its own customer and may not belong to an
 * agreement (those follow their agreement's project).
 */
export function projectEntryRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  async function prepare(c: Context<AppEnv>, projectId: string, raw: { expenseIds?: string[] | undefined; receivableIds?: string[] | undefined; paymentIds?: string[] | undefined }) {
    if (!c.get('projectsV2')) throw projectsOff();
    const { organization, membershipRole } = sessionAuth(c);
    const ids: ProjectEntryIds = { expenseIds: unique(raw.expenseIds), receivableIds: unique(raw.receivableIds), paymentIds: unique(raw.paymentIds) };
    const total = ids.expenseIds.length + ids.receivableIds.length + ids.paymentIds.length;
    if (total === 0) throw validationError('ENTRIES_REQUIRED', 'Name at least one entry', { field: 'expenseIds' });
    if (total > MAX_ENTRIES_PER_CALL) throw validationError('TOO_MANY_ENTRIES', `At most ${MAX_ENTRIES_PER_CALL} entries in one call`, { max: MAX_ENTRIES_PER_CALL });
    // Owed and Received are money: the same scope their own routes need (and the same refusal, by profile or role).
    if (ids.receivableIds.length + ids.paymentIds.length > 0) await requireScope('payments:write')(c, async () => {});
    const project = await store.projects.getById(organization.id, projectId);
    if (!project) throw new ApiError('NOT_FOUND', 'No such project');
    const role = firmRoleOf(organization, membershipRole);
    if (role === 'SUBMITTER' && project.customerId !== null) throw roleNotPermitted(role, { action: 'projects.entries' });
    return { organization, project, ids };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/projects/{projectId}/entries',
      tags: ['Projects'],
      summary: 'Put entries on a project',
      description:
        `MUT-1456 (ADR-475). Entries on another project move here and are listed in \`moved\` with that project, so Undo can put them back; entries already here are left alone. Only onto an active project (422 PROJECT_ARCHIVED). On a project with a customer, an expense or Received with another customer is refused (422 PROJECT_CUSTOMER_MISMATCH), and one with none takes the project's. An Owed needs the project's own customer (422 PROJECT_CUSTOMER_MISMATCH) and may not belong to an agreement (422 RECEIVABLE_ON_AGREEMENT). ${RULES}`,
      security: PERSON_ONLY,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ProjectIdParamSchema, body },
      responses: { 200: { description: 'Added', content: { 'application/json': { schema: ProjectEntriesAddedSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, project, ids } = await prepare(c, c.req.valid('param').projectId, c.req.valid('json'));
      if (project.status !== 'ACTIVE') throw validationError('PROJECT_ARCHIVED', 'The project is archived; bring it back first', { field: 'projectId' });
      await checkEntries(store, organization, project, ids, true);
      const changes = await setEntries(store, organization.id, project.id, ids, project.customerId, c.get('now')());
      const moved = changes.filter((ch) => ch.fromProjectId !== null);
      await auditEntries(c, store, 'project.entries_added', project.id, changes.length, moved.length);
      return c.json({ added: changes.length, moved }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/projects/{projectId}/entries',
      tags: ['Projects'],
      summary: 'Take entries off a project',
      description: `MUT-1456 (ADR-475). Entries not on this project are left alone. Works on an archived project too. ${RULES}`,
      security: PERSON_ONLY,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ProjectIdParamSchema, body },
      responses: { 200: { description: 'Removed', content: { 'application/json': { schema: ProjectEntriesRemovedSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, project, ids } = await prepare(c, c.req.valid('param').projectId, c.req.valid('json'));
      const on = await checkEntries(store, organization, project, ids, false);
      const changes = await setEntries(store, organization.id, null, on, null, c.get('now')());
      await auditEntries(c, store, 'project.entries_removed', project.id, changes.length, 0);
      return c.json({ removed: changes.length }, 200);
    },
  );

  return app;
}

function unique(ids: readonly string[] | undefined): string[] {
  return [...new Set(ids ?? [])];
}

const notFound = (kind: ProjectEntryKind, id: string) => validationError('ENTRY_NOT_FOUND', `No such ${kind} in this profile`, { kind, id });
const mismatch = (kind: ProjectEntryKind, id: string) => validationError('PROJECT_CUSTOMER_MISMATCH', 'The entry belongs to another customer than the project', { field: 'projectId', kind, id });

/**
 * Reads every entry through the store (a SUBMITTER's view holds only their own expenses, so another person's is not
 * found), checks it may join (`adding`) and answers, for a removal, the ids that are on this project.
 */
async function checkEntries(store: LedgerStore, organization: Organization, project: ProjectRecord, ids: ProjectEntryIds, adding: boolean): Promise<ProjectEntryIds> {
  const on: ProjectEntryIds = { expenseIds: [], receivableIds: [], paymentIds: [] };
  for (const id of ids.expenseIds) {
    const e = await store.expenses.getById(organization.id, id);
    if (!e || e.deletedAt !== null) throw notFound('expense', id);
    if (adding && project.customerId !== null && e.customerId !== null && e.customerId !== project.customerId) throw mismatch('expense', id);
    if (e.projectId === project.id) (on.expenseIds as string[]).push(id);
  }
  for (const id of ids.receivableIds) {
    const r = await store.receivables.getById(organization.id, id);
    if (!r || r.deletedAt !== null) throw notFound('receivable', id);
    if (adding && (project.customerId === null || r.customerId !== project.customerId)) throw mismatch('receivable', id);
    if (adding && r.agreementId !== null && r.projectId !== project.id) throw validationError('RECEIVABLE_ON_AGREEMENT', 'This Owed follows its agreement\'s project', { kind: 'receivable', id });
    if (!adding && r.agreementId !== null && r.projectId === project.id) throw validationError('RECEIVABLE_ON_AGREEMENT', 'This Owed follows its agreement\'s project', { kind: 'receivable', id });
    if (r.projectId === project.id) (on.receivableIds as string[]).push(id);
  }
  for (const id of ids.paymentIds) {
    const p = await store.payments.getById(organization.id, id);
    if (!p) throw notFound('payment', id);
    if (adding && project.customerId !== null && p.customerId !== null && p.customerId !== project.customerId) throw mismatch('payment', id);
    if (p.projectId === project.id) (on.paymentIds as string[]).push(id);
  }
  return on;
}

async function setEntries(store: LedgerStore, organizationId: string, projectId: string | null, ids: ProjectEntryIds, fillCustomerId: string | null, at: Date) {
  try {
    return await store.projects.setEntries(organizationId, projectId, ids, fillCustomerId, at);
  } catch (err) {
    // An entry deleted, or the project removed, between the checks and the write.
    if (err instanceof ForeignKeyViolation) throw new ApiError('CONFLICT', 'An entry or the project changed; try again', { reason: 'ENTRIES_CHANGED' });
    throw err;
  }
}

function auditEntries(c: Context<AppEnv>, store: LedgerStore, action: string, projectId: string, count: number, moved: number) {
  const { organization, user } = sessionAuth(c);
  if (count === 0) return Promise.resolve();
  return store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: 'project', entityId: projectId, metadata: { count, moved }, requestId: c.get('requestId') });
}
