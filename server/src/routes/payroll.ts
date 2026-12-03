import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor, ownerDoor, type PayrollActor, type PayrollDoor } from '../payroll/access.js';
import {
  CreateEmployeeRequestSchema,
  EmployeeIdParamSchema,
  EmployeeListSchema,
  EmployeeSchema,
  ChecklistItemSchema,
  ItemFileParamSchema,
  ItemKeyParamSchema,
  PayrollDownloadQuerySchema,
  PayrollDownloadSchema,
  SetItemStatusRequestSchema,
  StartPayrollUploadRequestSchema,
  StartPayrollUploadResponseSchema,
  UpdateEmployeeRequestSchema,
  UploadLinkCreatedSchema,
} from '../payroll/schemas.js';
import type { PayrollRequest, PayrollService } from '../payroll/service.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';

/**
 * MUT-992 (epic MUT-989, ADR-395, ADR-396): employees of a business and their document checklist, through two doors
 * that share one service:
 *
 *   Owner (owners and co-owners; a firm's bookkeeper or submitter is 403 NOT_OWNER):   /v1/profiles/{profileId}/payroll
 *   Accountant (an ACTIVE grant; else one 404, 402 past the free client books):        /v1/clients/{profileId}/payroll
 *
 *     GET    /employees                                                  the list (ID numbers as their last 4 only)
 *     POST   /employees                                                  add one (its Start-of-job items are copied)
 *     GET    /employees/{employeeId}                                     one, with the full ID number (audited once a day)
 *     PATCH  /employees/{employeeId}                                     edit, end (endOn) or reopen (endOn null)
 *     DELETE /employees/{employeeId}                                     delete (soft; the ID number is cleared)
 *     PATCH  /employees/{employeeId}/items/{itemKey}                     Confirmed, Not applicable, or reopen
 *     POST   /employees/{employeeId}/items/{itemKey}/uploads             start an upload: a signed PUT URL
 *     POST   /employees/{employeeId}/items/{itemKey}/uploads/{fileId}/complete   the file is in: the item is Uploaded
 *     GET    /employees/{employeeId}/items/{itemKey}/download            a 60-second signed link (audited)
 *     POST   /employees/{employeeId}/upload-link                         MUT-993: a new 14-day link (the old one revoked)
 *     DELETE /employees/{employeeId}/upload-link                         MUT-993: revoke it
 *
 * The accountant never writes through a profile route (ADR-245 d3 stands there); his payroll lives under /v1/clients
 * (ADR-395, after ADR-343). Sessions only, both doors: an API key, an MCP agent and Malafat's key never reach payroll.
 * Business profiles only. PAYROLL off: every route answers 404 before authentication (the dark-launch gate, app.ts).
 * Request bodies here are never logged (logger.ts redaction and the access log keeps no body).
 */

const PREFIX: Readonly<Record<PayrollDoor, string>> = { owner: '/v1/profiles/{profileId}/payroll', accountant: '/v1/clients/{profileId}/payroll' };
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

/** Each endpoint under both doors, as Hono keys them (`METHOD /path/:param`). */
const SUBPATHS: ReadonlyArray<readonly [string, string]> = [
  ['GET', '/employees'],
  ['POST', '/employees'],
  ['GET', '/employees/:employeeId'],
  ['PATCH', '/employees/:employeeId'],
  ['DELETE', '/employees/:employeeId'],
  ['PATCH', '/employees/:employeeId/items/:itemKey'],
  ['POST', '/employees/:employeeId/items/:itemKey/uploads'],
  ['POST', '/employees/:employeeId/items/:itemKey/uploads/:fileId/complete'],
  ['GET', '/employees/:employeeId/items/:itemKey/download'],
  // MUT-993: the employee's upload link.
  ['POST', '/employees/:employeeId/upload-link'],
  ['DELETE', '/employees/:employeeId/upload-link'],
];
const honoPrefix = (door: PayrollDoor) => PREFIX[door].replace('{profileId}', ':profileId');

/** These name their profile in the path: no X-Mutaba3a-Profile. */
export const PAYROLL_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set((['owner', 'accountant'] as const).flatMap((door) => SUBPATHS.map(([method, path]) => `${method} ${honoPrefix(door)}${path}`)));

/** Every endpoint this file adds: the dark-launch switch (PAYROLL off) answers 404 for each, before authentication. */
export const PAYROLL_ENDPOINTS: ReadonlySet<string> = PAYROLL_ORGANIZATION_INDEPENDENT_ROUTES;

export interface PayrollRouteOptions {
  store: LedgerStore;
  /** The store under every guard, for the Accountant plan's check (as ADR-343's routes). */
  baseStore: LedgerStore;
  service: PayrollService;
  accountantPlan?: AccountantPlanConfig;
}

export function payrollRoutes(options: PayrollRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, service } = options;
  const planConfig = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();

  async function requestOf(c: Context<AppEnv>, door: PayrollDoor, profileId: string): Promise<PayrollRequest> {
    const { user, session, via } = c.get('identity');
    const now = c.get('now')();
    const actor: PayrollActor = door === 'owner' ? await ownerDoor(store, user.id, profileId) : await clientDoor(store, baseStore, planConfig, user.id, profileId, now);
    return { actor, now, requestId: c.get('requestId'), principal: { kind: 'session', sessionKind: session?.kind ?? null, delegated: via != null }, planCheckout: c.get('planCheckout') ?? false };
  }

  const who = (door: PayrollDoor) => (door === 'owner' ? 'Owners and co-owners of a business profile (403 NOT_OWNER for a firm’s bookkeeper or submitter).' : 'An accountant with an ACTIVE grant on the client (else 404; 402 ACCOUNTANT_PLAN_REQUIRED past the free client books).');
  const doorErrors = (door: PayrollDoor) => ({
    ...(door === 'owner' ? { 403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER') } : { 402: errorResponse('ACCOUNTANT_PLAN_REQUIRED') }),
    404: errorResponse('No such business profile, employee or item for you, or payroll is off on this server (PAYROLL)'),
  });
  const since = ' MUT-992 (ADR-395, ADR-396). Additive since 1.269.0-mut992.';

  for (const door of ['owner', 'accountant'] as const) {
    const prefix = PREFIX[door];
    const tags = ['Payroll'];

    app.openapi(
      createRoute({
        method: 'get',
        path: `${prefix}/employees`,
        tags,
        summary: 'The business’s employees, with their checklist progress',
        description: `${who(door)} ID numbers appear as their last 4 only.${since}`,
        security: SESSION_ONLY,
        request: { params: ProfileIdParamSchema },
        responses: { 200: { description: 'Live employees, by last name', content: { 'application/json': { schema: EmployeeListSchema } } }, ...doorErrors(door) },
      }),
      async (c) => c.json(await service.list(await requestOf(c, door, c.req.valid('param').profileId)), 200),
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/employees`,
        tags,
        summary: 'Add an employee',
        description: `${who(door)} The Start-of-job items of the country’s current checklist are copied onto them (and the Leaving items when an end day is given). The ID number is optional; when given it is unique on the profile (409 CONFLICT, details.reason ID_NUMBER_TAKEN) and never returned by this answer. Over the plan’s \`employees\` limit: 409 PLAN_LIMIT.${since}`,
        security: SESSION_ONLY,
        request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: CreateEmployeeRequestSchema } } } },
        responses: {
          201: { description: 'The employee (idNumber null in this answer)', content: { 'application/json': { schema: EmployeeSchema } } },
          ...doorErrors(door),
          409: errorResponse('CONFLICT (ID_NUMBER_TAKEN) or PLAN_LIMIT (employees)'),
          422: errorResponse('VALIDATION_FAILED: ID_NUMBER_INVALID, DATE_INVALID, END_BEFORE_START'),
        },
      }),
      async (c) => c.json(await service.create(await requestOf(c, door, c.req.valid('param').profileId), c.req.valid('json')), 201),
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: `${prefix}/employees/{employeeId}`,
        tags,
        summary: 'One employee, with the full ID number and the checklist',
        description: `${who(door)} The full number is returned here only, and each read is audited (payroll.employee.id_viewed, once per person, employee and UTC day).${since}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema },
        responses: { 200: { description: 'The employee', content: { 'application/json': { schema: EmployeeSchema } } }, ...doorErrors(door) },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await service.get(await requestOf(c, door, profileId), employeeId), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'patch',
        path: `${prefix}/employees/{employeeId}`,
        tags,
        summary: 'Edit, end or reopen an employee',
        description: `${who(door)} An end day ends them (the Leaving items are added the first time); \`endOn: null\` reopens them (a re-hire keeps the Leaving items as history). \`idNumber: null\` clears the number.${since}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema, body: { required: true, content: { 'application/json': { schema: UpdateEmployeeRequestSchema } } } },
        responses: {
          200: { description: 'The employee now (idNumber null in this answer)', content: { 'application/json': { schema: EmployeeSchema } } },
          ...doorErrors(door),
          409: errorResponse('CONFLICT, details.reason ID_NUMBER_TAKEN'),
          422: errorResponse('VALIDATION_FAILED: ID_NUMBER_INVALID, DATE_INVALID, END_BEFORE_START'),
        },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await service.update(await requestOf(c, door, profileId), employeeId, c.req.valid('json')), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'delete',
        path: `${prefix}/employees/{employeeId}`,
        tags,
        summary: 'Delete an employee',
        description: `${who(door)} Soft: the row stays for the audit trail without its ID number; the files stay until the profile is deleted.${since}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema },
        responses: { 204: { description: 'Deleted' }, ...doorErrors(door) },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        await service.remove(await requestOf(c, door, profileId), employeeId);
        return c.body(null, 204);
      },
    );

    app.openapi(
      createRoute({
        method: 'patch',
        path: `${prefix}/employees/{employeeId}/items/{itemKey}`,
        tags,
        summary: 'Mark a checklist item Confirmed or Not applicable, or reopen it',
        description: `${who(door)} CONFIRMED needs a file (409 CONFLICT, details.reason NO_FILE). PENDING reopens it: UPLOADED when it has a file, else PENDING.${since}`,
        security: SESSION_ONLY,
        request: { params: ItemKeyParamSchema, body: { required: true, content: { 'application/json': { schema: SetItemStatusRequestSchema } } } },
        responses: { 200: { description: 'The item now', content: { 'application/json': { schema: ChecklistItemSchema } } }, ...doorErrors(door), 409: errorResponse('CONFLICT, details.reason NO_FILE') },
      }),
      async (c) => {
        const { profileId, employeeId, itemKey } = c.req.valid('param');
        return c.json(await service.setStatus(await requestOf(c, door, profileId), employeeId, itemKey, c.req.valid('json').status), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/employees/{employeeId}/items/{itemKey}/uploads`,
        tags,
        summary: 'Start uploading a file for a checklist item: a short-lived signed PUT URL',
        description: `${who(door)} PDF, JPEG, PNG or HEIC up to 15 MB. PUT the bytes to upload.url with upload.headers, then POST …/uploads/{fileId}/complete. The object key holds ids only.${since}`,
        security: SESSION_ONLY,
        request: { params: ItemKeyParamSchema, body: { required: true, content: { 'application/json': { schema: StartPayrollUploadRequestSchema } } } },
        responses: {
          201: { description: 'Upload started', content: { 'application/json': { schema: StartPayrollUploadResponseSchema } } },
          ...doorErrors(door),
          422: errorResponse('VALIDATION_FAILED: MIME_TYPE_UNSUPPORTED, FILE_TOO_LARGE, FILENAME_INVALID'),
          503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId, itemKey } = c.req.valid('param');
        return c.json(await service.startUpload(await requestOf(c, door, profileId), employeeId, itemKey, c.req.valid('json')), 201);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/employees/{employeeId}/items/{itemKey}/uploads/{fileId}/complete`,
        tags,
        summary: 'Finish an upload: the item is Uploaded with this file',
        description: `${who(door)} The object must match what was declared (422 UPLOAD_INCOMPLETE / UPLOAD_MISMATCH). The item’s earlier file is kept, deleted, in the audit trail. The file is scanned (MUT-56) before anyone can download it. Repeating it changes nothing.${since}`,
        security: SESSION_ONLY,
        request: { params: ItemFileParamSchema },
        responses: {
          200: { description: 'The item now', content: { 'application/json': { schema: ChecklistItemSchema } } },
          ...doorErrors(door),
          422: errorResponse('VALIDATION_FAILED: UPLOAD_INCOMPLETE, UPLOAD_MISMATCH'),
          503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId, itemKey, fileId } = c.req.valid('param');
        return c.json(await service.completeUpload(await requestOf(c, door, profileId), employeeId, itemKey, fileId), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: `${prefix}/employees/{employeeId}/items/{itemKey}/download`,
        tags,
        summary: 'A 60-second signed link to the item’s file',
        description: `${who(door)} Only once the file is uploaded and scanned clean (422 ATTACHMENT_NOT_READY with details.scanStatus otherwise). Audited: payroll.document.viewed (inline) or payroll.document.downloaded.${since}`,
        security: SESSION_ONLY,
        request: { params: ItemKeyParamSchema, query: PayrollDownloadQuerySchema },
        responses: {
          200: { description: 'Signed URL', content: { 'application/json': { schema: PayrollDownloadSchema } } },
          ...doorErrors(door),
          422: errorResponse('VALIDATION_FAILED: ATTACHMENT_NOT_READY'),
          503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId, itemKey } = c.req.valid('param');
        const query: z.infer<typeof PayrollDownloadQuerySchema> = c.req.valid('query');
        return c.json(await service.download(await requestOf(c, door, profileId), employeeId, itemKey, query.disposition ?? 'attachment'), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/employees/{employeeId}/upload-link`,
        tags,
        summary: 'A new upload link for the employee to send their own documents',
        description: `${who(door)} MUT-993: valid 14 days; the employee's previous link stops working in the same step. The token is in this answer only (the server keeps its digest): put it in the link's fragment. Audited (payroll.link.created, and payroll.link.revoked for the one it replaced). Additive since 1.270.0-mut993.`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema },
        responses: { 201: { description: 'The link’s token, once', content: { 'application/json': { schema: UploadLinkCreatedSchema } } }, ...doorErrors(door) },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await service.createLink(await requestOf(c, door, profileId), employeeId), 201);
      },
    );

    app.openapi(
      createRoute({
        method: 'delete',
        path: `${prefix}/employees/{employeeId}/upload-link`,
        tags,
        summary: 'Revoke the employee’s upload link',
        description: `${who(door)} MUT-993: the link stops working at once (audited). No live link: 204, nothing changes. Additive since 1.270.0-mut993.`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema },
        responses: { 204: { description: 'Revoked (or there was none)' }, ...doorErrors(door) },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        await service.revokeLink(await requestOf(c, door, profileId), employeeId);
        return c.body(null, 204);
      },
    );
  }

  return app;
}
