import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientBooksOf } from '../accountants/grants.js';
import { clientCapOf, resolveAccountantPlan } from '../billing/accountant-plan.js';
import { clientDoor, ownerDoor, payrollClientsOf, type PayrollActor, type PayrollDoor } from '../payroll/access.js';
import { defaultDeskMonth, monthRange } from '../payroll/month.js';
import { PayslipService } from '../payroll/payslips.js';
import {
  CompletePayslipRequestSchema,
  MatchIdsRequestSchema,
  MatchIdsResponseSchema,
  PayrollMonthStatusQuerySchema,
  PayrollMonthStatusSchema,
  PayslipIdParamSchema,
  PayslipListSchema,
  PayslipReadingSchema,
  LinkPayslipExpenseRequestSchema,
  PayslipSchema,
  StartPayslipUploadRequestSchema,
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
import { HoursReadQuerySchema, PayrollHoursAnswerSchema } from '../payroll/hours/schemas.js';
import type { PayrollHoursService } from '../payroll/hours/service.js';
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
  // MUT-994: payslips. MUT-1575: the owner files, replaces and withdraws as the accountant does.
  ['GET', '/employees/:employeeId/payslips'],
  ['POST', '/employees/:employeeId/payslips'],
  ['POST', '/employees/:employeeId/payslips/:payslipId/complete'],
  ['DELETE', '/employees/:employeeId/payslips/:payslipId'],
  ['GET', '/employees/:employeeId/payslips/:payslipId/download'],
  // MUT-1575 (ADR-628): the payslip's proposed pay and its salary expense.
  ['POST', '/employees/:employeeId/payslips/:payslipId/read'],
  ['PUT', '/employees/:employeeId/payslips/:payslipId/expense'],
];
/** MUT-994: accountant-only endpoints (the desk's read, and MUT-997's match). */
/** MUT-2575 (PAYROLL_HOURS): the accountant's read of a month of hours. The owner's door has none, on purpose (ADR-780 d2). */
const HOURS_READ = 'GET /v1/clients/:profileId/payroll/hours';
export const PAYROLL_HOURS_ENDPOINTS: ReadonlySet<string> = new Set([HOURS_READ]);
const ACCOUNTANT_ONLY: readonly string[] = [HOURS_READ, 'GET /v1/clients/payroll/month-status', 'POST /v1/clients/:profileId/payroll/match-ids'];
const honoPrefix = (door: PayrollDoor) => PREFIX[door].replace('{profileId}', ':profileId');

/** These name their profile in the path: no X-Mutaba3a-Profile. */
export const PAYROLL_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([...(['owner', 'accountant'] as const).flatMap((door) => SUBPATHS.map(([method, path]) => `${method} ${honoPrefix(door)}${path}`)), ...ACCOUNTANT_ONLY]);

/** Every endpoint this file adds: the dark-launch switch (PAYROLL off) answers 404 for each, before authentication. */
export const PAYROLL_ENDPOINTS: ReadonlySet<string> = PAYROLL_ORGANIZATION_INDEPENDENT_ROUTES;

export interface PayrollRouteOptions {
  store: LedgerStore;
  /** The store under every guard, for the Accountant plan's check (as ADR-343's routes). */
  baseStore: LedgerStore;
  service: PayrollService;
  accountantPlan?: AccountantPlanConfig;
  /** MUT-2431: a payslip was filed, withdrawn or linked; never fails the request. Absent while PAYROLL_HOURS is off. */
  payslipChanged?: ((organizationId: string, at: Date) => Promise<void>) | undefined;
  /** MUT-2575: the filed hours, on the store beneath the guard: the client door is asked first, then the readers' rule. */
  hours: Pick<PayrollHoursService, 'open'>;
}

export function payrollRoutes(options: PayrollRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, service } = options;
  const planConfig = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();
  const payslips = new PayslipService(service);

  async function requestOf(c: Context<AppEnv>, door: PayrollDoor, profileId: string): Promise<PayrollRequest> {
    const { user, session, via } = c.get('identity');
    const now = c.get('now')();
    const actor: PayrollActor = door === 'owner' ? await ownerDoor(store, user.id, profileId) : await clientDoor(store, baseStore, planConfig, user.id, profileId, now, c.get('accountantOffice'));
    return { actor, now, requestId: c.get('requestId'), principal: { kind: 'session', sessionKind: session?.kind ?? null, delegated: via != null }, planCheckout: c.get('planCheckout') ?? false };
  }

  /** The payslip write, then what it changed for the app that filed the month (MUT-2431). */
  async function telling<T>(req: PayrollRequest, write: (req: PayrollRequest) => Promise<T>): Promise<T> {
    const result = await write(req);
    await options.payslipChanged?.(req.actor.organization.id, req.now);
    return result;
  }

  const who = (door: PayrollDoor) => (door === 'owner' ? 'Owners and co-owners of a business profile (403 NOT_OWNER for a firm’s bookkeeper or submitter).' : 'An accountant with an ACTIVE grant on the client (else 404; 402 ACCOUNTANT_PLAN_REQUIRED past the free client books). In an office, its owners and the staff an owner lets open clients’ payroll (MUT-2574; else 404).');
  const doorErrors = (door: PayrollDoor) => ({
    ...(door === 'owner' ? { 403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER') } : { 402: errorResponse('ACCOUNTANT_PLAN_REQUIRED') }),
    404: errorResponse('No such business profile, employee or item for you, or payroll is off on this server (PAYROLL)'),
  });
  const since = ' MUT-992 (ADR-395, ADR-396). Additive since 1.271.0-mut992.';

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
        description: `${who(door)} MUT-993: valid 14 days; the employee's previous link stops working in the same step. The token is in this answer only (the server keeps its digest): put it in the link's fragment. Audited (payroll.link.created, and payroll.link.revoked for the one it replaced). Additive since 1.272.0-mut993.`,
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
        description: `${who(door)} MUT-993: the link stops working at once (audited). No live link: 204, nothing changes. Additive since 1.272.0-mut993.`,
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

    // ---- MUT-994: payslips ---------------------------------------------------------------------------------------
    const payslipSince = ' MUT-994 (ADR-395, ADR-396). Additive since 1.273.0-mut994.';
    const payslipWrites = () => ' MUT-1575 (ADR-628): the owner files as the accountant does.';

    app.openapi(
      createRoute({
        method: 'get',
        path: `${prefix}/employees/{employeeId}/payslips`,
        tags,
        summary: 'The employee’s live payslips, newest month first',
        description: `${who(door)} A replaced or withdrawn payslip is not listed (its file stays in the audit trail).${payslipSince}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema },
        responses: { 200: { description: 'Live payslips', content: { 'application/json': { schema: PayslipListSchema } } }, ...doorErrors(door) },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await payslips.list(await requestOf(c, door, profileId), employeeId), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/employees/{employeeId}/payslips`,
        tags,
        summary: 'Start filing a payslip for a month: a short-lived signed PUT URL',
        description: `${who(door)} PDF up to 5 MB, for a month the employee was active in and not after the current one (422 EMPLOYEE_NOT_ACTIVE_IN_MONTH, MONTH_IN_FUTURE). PUT the bytes, then POST …/payslips/{fileId}/complete.${payslipWrites()}${payslipSince}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema, body: { required: true, content: { 'application/json': { schema: StartPayslipUploadRequestSchema } } } },
        responses: {
          201: { description: 'Upload started', content: { 'application/json': { schema: StartPayrollUploadResponseSchema } } },
          ...doorErrors(door),
          ...(door === 'owner' ? {} : { 403: errorResponse('READ_ONLY_PROFILE') }),
          422: errorResponse('VALIDATION_FAILED: MIME_TYPE_UNSUPPORTED, FILE_TOO_LARGE, FILENAME_INVALID, EMPLOYEE_NOT_ACTIVE_IN_MONTH, MONTH_IN_FUTURE'),
          503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await payslips.start(await requestOf(c, door, profileId), employeeId, c.req.valid('json')), 201);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/employees/{employeeId}/payslips/{payslipId}/complete`,
        tags,
        summary: 'Finish filing: the payslip is live for its month',
        description: `${who(door)} \`payslipId\` is the \`fileId\` the start answered. The month's earlier live payslip, if any, is replaced in the same transaction (its file stays in the audit trail). Repeating it changes nothing. Audited payroll.payslip.uploaded or .replaced; metered (PAYSLIP_UPLOADED, never capped).${payslipWrites()}${payslipSince}`,
        security: SESSION_ONLY,
        request: { params: PayslipIdParamSchema, body: { required: true, content: { 'application/json': { schema: CompletePayslipRequestSchema } } } },
        responses: {
          200: { description: 'The payslip now', content: { 'application/json': { schema: PayslipSchema } } },
          ...doorErrors(door),
          409: errorResponse('CONFLICT, details.reason PAYSLIP_CONCURRENT'),
          422: errorResponse('VALIDATION_FAILED: UPLOAD_INCOMPLETE, UPLOAD_MISMATCH, EMPLOYEE_NOT_ACTIVE_IN_MONTH, MONTH_IN_FUTURE'),
          503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId, payslipId } = c.req.valid('param');
        return c.json(await telling(await requestOf(c, door, profileId), (req) => payslips.complete(req, employeeId, payslipId, c.req.valid('json'))), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'delete',
        path: `${prefix}/employees/{employeeId}/payslips/{payslipId}`,
        tags,
        summary: 'Withdraw a live payslip',
        description: `${who(door)} Its file stays in the audit trail. Audited payroll.payslip.withdrawn.${payslipWrites()}${payslipSince}`,
        security: SESSION_ONLY,
        request: { params: PayslipIdParamSchema },
        responses: { 204: { description: 'Withdrawn' }, ...doorErrors(door) },
      }),
      async (c) => {
        const { profileId, employeeId, payslipId } = c.req.valid('param');
        await telling(await requestOf(c, door, profileId), (req) => payslips.withdraw(req, employeeId, payslipId));
        return c.body(null, 204);
      },
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: `${prefix}/employees/{employeeId}/payslips/{payslipId}/download`,
        tags,
        summary: 'A 60-second signed link to a live payslip',
        description: `${who(door)} Only once the file is uploaded and scanned clean (422 ATTACHMENT_NOT_READY). Audited payroll.payslip.downloaded.${payslipSince}`,
        security: SESSION_ONLY,
        request: { params: PayslipIdParamSchema },
        responses: {
          200: { description: 'Signed URL', content: { 'application/json': { schema: PayrollDownloadSchema } } },
          ...doorErrors(door),
          422: errorResponse('VALIDATION_FAILED: ATTACHMENT_NOT_READY'),
          503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId, payslipId } = c.req.valid('param');
        return c.json(await payslips.download(await requestOf(c, door, profileId), employeeId, payslipId), 200);
      },
    );
    // ---- MUT-1575 (ADR-628): read the payslip's pay, link its salary expense -----------------------------------------
    const salarySince = ' MUT-1575 (ADR-628). Additive.';

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/employees/{employeeId}/payslips/{payslipId}/read`,
        tags,
        summary: 'Read a payslip’s net pay and list the Salaries expenses it could attach to',
        description: `${who(door)} Reads the PDF's text layer in memory (no OCR, no model, no third party): a proposal only, nothing is stored and the text never leaves the call. A scanned or unreadable payslip answers status NONE so the person types the amount. Only once the file is scanned clean (422 ATTACHMENT_NOT_READY). Audited payroll.payslip.read with the status code only.${salarySince}`,
        security: SESSION_ONLY,
        request: { params: PayslipIdParamSchema },
        responses: {
          200: { description: 'The proposal', content: { 'application/json': { schema: PayslipReadingSchema } } },
          ...doorErrors(door),
          422: errorResponse('VALIDATION_FAILED: ATTACHMENT_NOT_READY'),
          503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId, payslipId } = c.req.valid('param');
        return c.json(await payslips.read(await requestOf(c, door, profileId), employeeId, payslipId), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'put',
        path: `${prefix}/employees/{employeeId}/payslips/{payslipId}/expense`,
        tags,
        summary: 'Link a live payslip to the salary expense it proves',
        description: `${who(door)} The expense is the profile's own, made by POST /v1/expenses (or an existing Salaries expense). One live payslip per expense and one expense per payslip; repeating the same pair changes nothing; another pair answers 409 CONFLICT, details.reason EXPENSE_ALREADY_LINKED. No amount is stored on the payslip or the employee (ADR-396 d1). Audited payroll.payslip.expense_linked.${salarySince}`,
        security: SESSION_ONLY,
        request: { params: PayslipIdParamSchema, body: { required: true, content: { 'application/json': { schema: LinkPayslipExpenseRequestSchema } } } },
        responses: {
          200: { description: 'The payslip now', content: { 'application/json': { schema: PayslipSchema } } },
          ...doorErrors(door),
          409: errorResponse('CONFLICT, details.reason EXPENSE_ALREADY_LINKED'),
        },
      }),
      async (c) => {
        const { profileId, employeeId, payslipId } = c.req.valid('param');
        return c.json(await telling(await requestOf(c, door, profileId), (req) => payslips.linkExpense(req, employeeId, payslipId, c.req.valid('json').expenseId)), 200);
      },
    );
  }

  // ---- MUT-994: the accountant's own routes ---------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/payroll/match-ids',
      tags: ['Payroll'],
      summary: 'Which of these ID numbers are employees of this client',
      description: 'An accountant with an ACTIVE grant on the client (else 404). MUT-997: the device reads candidate ID numbers from the payslip files and sends only those; the answer names the matching employees of this client and nothing else. At most 500 candidates of at most 20 characters. The body is never logged. Additive since 1.273.0-mut994.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: MatchIdsRequestSchema } } } },
      responses: { 200: { description: 'Matches', content: { 'application/json': { schema: MatchIdsResponseSchema } } }, 402: errorResponse('ACCOUNTANT_PLAN_REQUIRED'), 404: errorResponse('Not one of your clients, or payroll is off on this server (PAYROLL)'), 422: errorResponse('VALIDATION_FAILED: more than 500 candidates, or one longer than 20 characters') },
    }),
    async (c) => c.json(await payslips.matchIds(await requestOf(c, 'accountant', c.req.valid('param').profileId), c.req.valid('json').candidates), 200),
  );

  // ---- MUT-2575 (ADR-780): the month of hours an HR app filed -------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/payroll/hours',
      tags: ['Payroll'],
      summary: 'The month of hours an HR app filed to you for this client',
      description:
        'Read only by somebody who works through the access the month was filed to, may open the client’s payroll, and has no role in the business. Checked on every request. `access` is `hidden`, with nothing else, for an owner, co-owner, bookkeeper or submitter of the business who is also its accountant. An empty `items` means nothing is filed to you for the month: an accountant who is new gets none until the app files it again. Employees who were not filed are not listed.\n\n' +
        'The figures are employees’ health data: show them, never store them. `Cache-Control: private, no-store`. Audited payroll.hours.viewed, once per person, client, month and UTC day. The business has no such route. MUT-2575 (ADR-780). Since 1.616.0-mut2575.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, query: HoursReadQuerySchema },
      responses: { 200: { description: 'The month, or `hidden`', content: { 'application/json': { schema: PayrollHoursAnswerSchema } } }, 402: errorResponse('ACCOUNTANT_PLAN_REQUIRED'), 404: errorResponse('Not one of your clients, not a client whose payroll you open, or off on this server (PAYROLL_HOURS)'), 422: errorResponse('VALIDATION_FAILED: `month` is not YYYY-MM') },
    }),
    async (c) => {
      const { month } = c.req.valid('query');
      const { actor, now, requestId } = await requestOf(c, 'accountant', c.req.valid('param').profileId);
      const read = await options.hours.open({ userId: actor.userId, organization: actor.organization, now, requestId: requestId ?? null }, month);
      c.header('Cache-Control', 'private, no-store');
      if (read.access === 'hidden') return c.json({ access: read.access, month }, 200);
      return c.json({ access: read.access, month, items: read.items.map(({ earlier, figuresAt, ...item }) => ({ ...item, figuresAt: figuresAt.toISOString(), changed: earlier })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/payroll/month-status',
      tags: ['Payroll'],
      summary: 'The desk: for each client, the employees active in a month and how many have a payslip',
      description: 'An accountant (session). Your active clients readable under the Accountant plan, as GET /v1/clients/vat-periods lists them; two grouped reads however many clients (ADR-343 d10). `month` defaults to the previous month until the 15th (Asia/Jerusalem), then the current one. Clients with no employees answer 0 and 0. Office staff an owner has not let open clients’ payroll get none of the office’s clients (MUT-2574). MUT-994. Additive since 1.273.0-mut994.',
      security: SESSION_ONLY,
      request: { query: PayrollMonthStatusQuerySchema },
      responses: { 200: { description: 'One item per readable client', content: { 'application/json': { schema: PayrollMonthStatusSchema } } }, 404: errorResponse('Payroll is off on this server (PAYROLL)') },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const month = c.req.valid('query').month ?? defaultDeskMonth(now);
      const plan = planConfig.on ? resolveAccountantPlan(user.id, await store.billing.factsFor({ ownerUserIds: [user.id], organizationIds: [] }), now) : null;
      const books = await clientBooksOf(store, user.id, plan ? clientCapOf(plan, planConfig) : null, undefined, undefined, false, c.get('accountantOffice'));
      const readable = books.rows.filter((r) => r.status === 'active' && !r.needsPlan).map((r) => r.profileId);
      // MUT-2574: only the clients whose payroll they open.
      const profileIds = await payrollClientsOf(store, user.id, readable, c.get('accountantOffice'));
      const { start, end } = monthRange(month);
      const status = await store.payroll.monthStatusOf(profileIds, month, start, end);
      return c.json({ month, items: profileIds.map((profileId) => ({ profileId, active: status.get(profileId)?.active ?? 0, withPayslip: status.get(profileId)?.withPayslip ?? 0, paid: status.get(profileId)?.paid ?? 0 })) }, 200);
    },
  );

  return app;
}
