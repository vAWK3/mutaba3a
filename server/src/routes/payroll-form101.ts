import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor, ownerDoor, type PayrollActor, type PayrollDoor } from '../payroll/access.js';
import type { Form101EmployerService } from '../payroll/form101/employer.js';
import { CreateForm101InvitationRequestSchema, EmployeeIdParamSchema, Form101CurrentInvitationSchema, Form101InvitationCreatedSchema, Form101TaxYearQuerySchema } from '../payroll/form101/schemas.js';
import type { PayrollRequest } from '../payroll/service.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-1902 (story MUT-1887, ADR-546; ADR-395 d3 as amended: the accountant's payroll access includes Form 101): the
 * employer's side of Form 101 through payroll's two doors.
 *
 *   Owner:      /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/...
 *   Accountant: /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/...
 *
 *     POST   /invitations                 a new invitation for a tax year (the live one replaced); the token once
 *     GET    /invitations?taxYear=        the live invitation, or null
 *     DELETE /invitations?taxYear=        stop it
 *
 * Sessions only. FORM_101 off (or PAYROLL): every route answers 404 before authentication (app.ts).
 */
const PREFIX: Readonly<Record<PayrollDoor, string>> = { owner: '/v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101', accountant: '/v1/clients/{profileId}/payroll/employees/{employeeId}/form-101' };
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SUBPATHS: ReadonlyArray<readonly [string, string]> = [
  ['POST', '/invitations'],
  ['GET', '/invitations'],
  ['DELETE', '/invitations'],
];
const honoPrefix = (door: PayrollDoor) => PREFIX[door].replace('{profileId}', ':profileId').replace('{employeeId}', ':employeeId');

/** These name their profile in the path (no X-Mutaba3a-Profile), and FORM_101 off answers 404 for each. */
export const FORM_101_EMPLOYER_ENDPOINTS: ReadonlySet<string> = new Set((['owner', 'accountant'] as const).flatMap((door) => SUBPATHS.map(([method, path]) => `${method} ${honoPrefix(door)}${path}`)));

export interface PayrollForm101RouteOptions {
  store: LedgerStore;
  baseStore: LedgerStore;
  employer: Form101EmployerService;
  accountantPlan?: AccountantPlanConfig;
}

const since = ' MUT-1902 (ADR-546). Additive since 1.421.0-mut1902.';

export function payrollForm101Routes(options: PayrollForm101RouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, employer } = options;
  const planConfig = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();

  async function requestOf(c: Context<AppEnv>, door: PayrollDoor, profileId: string): Promise<PayrollRequest> {
    const { user, session, via } = c.get('identity');
    const now = c.get('now')();
    const actor: PayrollActor = door === 'owner' ? await ownerDoor(store, user.id, profileId) : await clientDoor(store, baseStore, planConfig, user.id, profileId, now, c.get('accountantOffice'));
    return { actor, now, requestId: c.get('requestId'), principal: { kind: 'session', sessionKind: session?.kind ?? null, delegated: via != null }, planCheckout: c.get('planCheckout') ?? false };
  }

  for (const door of ['owner', 'accountant'] as const) {
    const prefix = PREFIX[door];
    const tags = ['Form 101'];
    const who = door === 'owner' ? 'Owners and co-owners of a business profile (403 NOT_OWNER for a firm’s bookkeeper or submitter).' : 'An accountant with an ACTIVE grant on the client (else 404; 402 past the free client books).';
    const errors = { ...(door === 'owner' ? { 403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER') } : { 402: errorResponse('ACCOUNTANT_PLAN_REQUIRED') }), 404: errorResponse('No such business profile or employee for you, or Form 101 is off on this server (FORM_101)') };

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/invitations`,
        tags,
        summary: 'Invite the employee to fill Form 101 for a tax year',
        description: `${who} The employee's mobile or e-mail (where the one-time code goes; stored sealed). One live invitation per employee and year: this one replaces the last in the same step. The token is in this answer only: put it in the link's fragment (/101#token). The link works 14 days until the employee's first sign-in, then until stopped, replaced, or the employee's end day. Audited (payroll.form101.invited). 422 F101_CONTACT_INVALID, F101_TAX_YEAR.${since}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema, body: { required: true, content: { 'application/json': { schema: CreateForm101InvitationRequestSchema } } } },
        responses: { 201: { description: 'The invitation and its token, once', content: { 'application/json': { schema: Form101InvitationCreatedSchema } } }, 422: errorResponse('VALIDATION_FAILED'), ...errors },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await employer.create(await requestOf(c, door, profileId), employeeId, c.req.valid('json')), 201);
      },
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: `${prefix}/invitations`,
        tags,
        summary: 'The employee’s live Form 101 invitation for a tax year',
        description: `${who} Masked contact, dates, whether the passcode is set and any lock; null when there is none.${since}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema, query: Form101TaxYearQuerySchema },
        responses: { 200: { description: 'The invitation, or null', content: { 'application/json': { schema: Form101CurrentInvitationSchema } } }, ...errors },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await employer.current(await requestOf(c, door, profileId), employeeId, c.req.valid('query').taxYear), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'delete',
        path: `${prefix}/invitations`,
        tags,
        summary: 'Stop the employee’s Form 101 invitation for a tax year',
        description: `${who} The link stops working at once (audited); the forms already sent stay. None live: 204, nothing changes.${since}`,
        security: SESSION_ONLY,
        request: { params: EmployeeIdParamSchema, query: Form101TaxYearQuerySchema },
        responses: { 204: { description: 'Stopped (or there was none)' }, ...errors },
      }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        await employer.revoke(await requestOf(c, door, profileId), employeeId, c.req.valid('query').taxYear);
        return c.body(null, 204);
      },
    );
  }

  return app;
}
