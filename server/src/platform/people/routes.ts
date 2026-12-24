import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { keyAuth, requireScope, type AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import { idempotent, partnerIdempotentWhenKeyed } from '../../idempotency.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../../schemas.js';
import {
  CreateDirectoryEmployeeRequestSchema,
  DirectoryEmployeePageSchema,
  DirectoryEmployeeParamSchema,
  DirectoryEmployeeSchema,
  DirectoryListQuerySchema,
  PeopleEventListQuerySchema,
  PeopleEventPageSchema,
  UpdateDirectoryEmployeeRequestSchema,
} from './schemas.js';
import type { PeopleRequest, PeopleService } from './service.js';

/**
 * MUT-1882 (ADR-543, Mthool ADR 0001 d1, d5): the people directory as a platform module. Who works where, for a partner
 * app's key (`people:read` / `people:write`, Mthool's set); never a person's session, whose door to the same rows is
 * payroll's. Business-scoped by the key's profile. PAYROLL off (it holds the ID-number vault): every route is 404.
 *
 *   GET   /v1/people/employees           the directory, by id, paged
 *   POST  /v1/people/employees           add one (idempotent by key; optional on the app's door); records employee.created
 *   GET   /v1/people/employees/{id}      one
 *   PATCH /v1/people/employees/{id}      edit, end (endOn: records employee.ended) or reopen (endOn null)
 *   GET   /v1/people/events?after=       the change feed: employee.created | employee.updated | employee.ended, ids only
 */
export const PEOPLE_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/people/employees',
  'POST /v1/people/employees',
  'GET /v1/people/employees/:employeeId',
  'PATCH /v1/people/employees/:employeeId',
  'GET /v1/people/events',
]);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const errors = { 401: errorResponse('Missing, malformed, unknown, revoked or expired key'), 403: errorResponse('The key lacks the scope') } as const;
const IdempotencyHeader = z.object({ 'idempotency-key': z.string().min(8).max(128).openapi({ description: 'Client-generated key, unique per operation attempt (plan §14.2).' }) });

/**
 * The same directory through the app's own door (MUT-1881): `/partner/v1/{provider}/people/...`, with the app's service
 * token and the tenant it names in `X-Tenant-Id` (partnerTenant below). A profile a person owns cannot hold an API key, so
 * this is how a connected owner's profile (Sader's) is reached; an operator-made firm may use either door.
 */
export const PEOPLE_PARTNER_ENDPOINTS: ReadonlySet<string> = new Set([...PEOPLE_ENDPOINTS].map((e) => e.replace(' /v1/people', ' /partner/v1/:provider/people')));

/** The tenant a partner app's call names (partnerTenant reads it); documented so the contract carries it. Required on the app's door only. */
const TenantHeader = z.object({ 'x-tenant-id': z.string().min(1).max(128).openapi({ description: 'The app’s own tenant id for the business, as connected (MUT-1881). A tenant that is unknown, not connected or disconnected is 404.' }) });
/** MUT-1822: the app's door takes a key without requiring one, so a lost answer can be asked for again. */
const TenantAddHeader = TenantHeader.extend({ 'idempotency-key': z.string().min(8).max(128).optional().openapi({ description: 'Optional, 8–128 characters of [A-Za-z0-9_-:.], unique per add. The same key with the same body answers as the first time (`Idempotent-Replayed: true`) and adds nothing; with another body 422 IDEMPOTENCY_KEY_REUSED; while the first is running 409 OPERATION_IN_PROGRESS. A key belongs to the app and the connected profile. Since 1.601.0-mut1822.' }) });

type Door = 'key' | 'partner';

export function peopleRoutes(options: { store: LedgerStore; service: PeopleService; door?: Door }): OpenAPIHono<AppEnv> {
  const { store, service } = options;
  const door: Door = options.door ?? 'key';
  const base = door === 'key' ? '/v1/people' : '/partner/v1/{provider}/people';
  const app = new OpenAPIHono<AppEnv>();
  const KEY = door === 'key' ? [{ apiKey: [] }] : [{ serviceToken: [] }];
  const guard = (scope: 'people:read' | 'people:write') => (door === 'key' ? [requireScope(scope)] : []);
  const params = door === 'key' ? {} : { provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }) };
  const requestOf = (c: Context<AppEnv>): PeopleRequest => {
    const now = c.get('now')();
    const requestId = c.get('requestId') ?? null;
    if (door === 'key') {
      const { organization, apiKey } = keyAuth(c);
      return { actor: { organization, actorType: 'API_KEY', actorId: apiKey.id, via: 'key' }, now, requestId };
    }
    const tenant = c.get('partnerTenant');
    if (!tenant) throw new ApiError('NOT_FOUND', 'Not found');
    return { actor: { organization: tenant.organization, actorType: 'SYSTEM', actorId: null, via: tenant.provider }, now, requestId };
  };

  app.openapi(
    createRoute({
      method: 'get',
      path: `${base}/employees`,
      tags: ['People'],
      summary: 'The people directory: who works for this business (MUT-1882)',
      security: KEY,
      middleware: guard('people:read') as never,
      request: { params: z.object(params), ...(door === 'partner' ? { headers: TenantHeader } : {}), query: DirectoryListQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: DirectoryEmployeePageSchema } } }, ...errors },
    }),
    async (c) => c.json(await service.list(requestOf(c as never), c.req.valid('query')), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${base}/employees`,
      tags: ['People'],
      summary: 'Add an employee to the directory (MUT-1882)',
      description: 'The ID number is sealed on arrival and never returned. A business with the same ID number already is 409 ID_NUMBER_TAKEN, with `details.employeeId` and `details.status` of the employee who has it (ENDED: reopen that one with `endOn` null). Records `employee.created`, sent to the connected app’s webhook. MTB3A’s payroll paperwork for the person starts the first time payroll opens them.',
      security: KEY,
      middleware: [...guard('people:write'), (door === 'key' ? idempotent : partnerIdempotentWhenKeyed)(store, 'people.employee.create')] as never,
      request: { params: z.object(params), headers: door === 'key' ? IdempotencyHeader : TenantAddHeader, body: { required: true, content: { 'application/json': { schema: CreateDirectoryEmployeeRequestSchema } } } },
      responses: {
        201: { description: 'Added', content: { 'application/json': { schema: DirectoryEmployeeSchema } } },
        409: errorResponse('CONFLICT reason ID_NUMBER_TAKEN, with details.employeeId and details.status (ACTIVE or ENDED) of the employee of this business who has it (since 1.601.0-mut1822); or OPERATION_IN_PROGRESS for an Idempotency-Key still running'),
        422: errorResponse('Validation failed (an ID number, a day, END_BEFORE_START, LINKED_USER_NOT_MEMBER)'),
        ...errors,
      },
    }),
    async (c) => c.json(await service.create(requestOf(c as never), c.req.valid('json')), 201),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${base}/employees/{employeeId}`,
      tags: ['People'],
      summary: 'One employee (MUT-1882)',
      security: KEY,
      middleware: guard('people:read') as never,
      request: { params: DirectoryEmployeeParamSchema.extend(params), ...(door === 'partner' ? { headers: TenantHeader } : {}) },
      responses: { 200: { description: 'The employee', content: { 'application/json': { schema: DirectoryEmployeeSchema } } }, 404: errorResponse('Not found'), ...errors },
    }),
    async (c) => c.json(await service.get(requestOf(c as never), c.req.valid('param').employeeId), 200),
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: `${base}/employees/{employeeId}`,
      tags: ['People'],
      summary: 'Edit, end or reopen an employee (MUT-1882)',
      description: 'An end day set for the first time records `employee.ended`; any other change records `employee.updated`; null `endOn` reopens (a re-hire). Each is also sent to the connected app’s webhook (MUT-1822).',
      security: KEY,
      middleware: guard('people:write') as never,
      request: { params: DirectoryEmployeeParamSchema.extend(params), ...(door === 'partner' ? { headers: TenantHeader } : {}), body: { required: true, content: { 'application/json': { schema: UpdateDirectoryEmployeeRequestSchema } } } },
      responses: {
        200: { description: 'Updated', content: { 'application/json': { schema: DirectoryEmployeeSchema } } },
        404: errorResponse('Not found'),
        409: errorResponse('CONFLICT reason ID_NUMBER_TAKEN, with details.employeeId and details.status (ACTIVE or ENDED) of the employee of this business who has it (since 1.601.0-mut1822)'),
        422: errorResponse('Validation failed'),
        ...errors,
      },
    }),
    async (c) => c.json(await service.update(requestOf(c as never), c.req.valid('param').employeeId, c.req.valid('json')), 200),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${base}/events`,
      tags: ['People'],
      summary: 'The directory’s change feed (MUT-1882)',
      description: 'employee.created, employee.updated and employee.ended, oldest first, after the `seq` you last handled. Ids and a type only: fetch the employee by id. An app keeps its own copy of the fields it shows.',
      security: KEY,
      middleware: guard('people:read') as never,
      request: { params: z.object(params), ...(door === 'partner' ? { headers: TenantHeader } : {}), query: PeopleEventListQuerySchema },
      responses: { 200: { description: 'The events', content: { 'application/json': { schema: PeopleEventPageSchema } } }, ...errors },
    }),
    async (c) => c.json(await service.events(requestOf(c as never), c.req.valid('query')), 200),
  );

  return app;
}
