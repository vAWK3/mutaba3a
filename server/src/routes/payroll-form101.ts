import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor, ownerDoor, type PayrollActor, type PayrollDoor } from '../payroll/access.js';
import type { Form101EmployerService } from '../payroll/form101/employer.js';
import { ACCOUNTANT_REVIEWS_FORM_101, type Form101ReviewService } from '../payroll/form101/review.js';
import { ApiError } from '../errors.js';
import {
  CreateForm101InvitationRequestSchema,
  EmployeeIdParamSchema,
  Form101ArchiveQuerySchema,
  Form101ArchiveSchema,
  Form101AttachmentParamSchema,
  Form101CurrentInvitationSchema,
  Form101DecisionSchema,
  Form101DownloadSchema,
  Form101InvitationCreatedSchema,
  Form101PdfQuerySchema,
  Form101QueueQuerySchema,
  Form101QueueSchema,
  Form101RejectRequestSchema,
  Form101ReviewQuerySchema,
  Form101ReviewSchema,
  Form101TaxYearQuerySchema,
  Form101VersionParamSchema,
} from '../payroll/form101/schemas.js';
import type { PayrollRequest } from '../payroll/service.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';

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
  // MUT-1903: the archive and the review.
  ['GET', ''],
  ['GET', '/versions/:versionId'],
  ['GET', '/versions/:versionId/attachments/:attachmentId/download'],
  ['GET', '/versions/:versionId/pdf'],
  ['POST', '/versions/:versionId/signed'],
  ['POST', '/versions/:versionId/accept'],
  ['POST', '/versions/:versionId/reject'],
];
/** MUT-1903: the profile's review queue (one per door). */
const QUEUE: Readonly<Record<PayrollDoor, string>> = { owner: '/v1/profiles/{profileId}/payroll/form-101/queue', accountant: '/v1/clients/{profileId}/payroll/form-101/queue' };
const honoPrefix = (door: PayrollDoor) => PREFIX[door].replace('{profileId}', ':profileId').replace('{employeeId}', ':employeeId');

/** These name their profile in the path (no X-Mutaba3a-Profile), and FORM_101 off answers 404 for each. */
export const FORM_101_EMPLOYER_ENDPOINTS: ReadonlySet<string> = new Set((['owner', 'accountant'] as const).flatMap((door) => [...SUBPATHS.map(([method, path]) => `${method} ${honoPrefix(door)}${path}`), `GET ${QUEUE[door].replace('{profileId}', ':profileId')}`]));

export interface PayrollForm101RouteOptions {
  store: LedgerStore;
  baseStore: LedgerStore;
  employer: Form101EmployerService;
  review: Form101ReviewService;
  accountantPlan?: AccountantPlanConfig;
}

const since = ' MUT-1902 (ADR-546). Additive since 1.421.0-mut1902.';

export function payrollForm101Routes(options: PayrollForm101RouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, employer, review } = options;
  const planConfig = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();

  /** MUT-1903: the review through the accountant's door follows ADR-395 d3 as amended (one switch). */
  async function reviewOf(c: Context<AppEnv>, door: PayrollDoor, profileId: string): Promise<PayrollRequest> {
    if (door === 'accountant' && !ACCOUNTANT_REVIEWS_FORM_101) throw new ApiError('NOT_FOUND', 'Not found');
    return requestOf(c, door, profileId);
  }

  async function requestOf(c: Context<AppEnv>, door: PayrollDoor, profileId: string): Promise<PayrollRequest> {
    const { user, session, via } = c.get('identity');
    const now = c.get('now')();
    const actor: PayrollActor = door === 'owner' ? await ownerDoor(store, user.id, profileId) : await clientDoor(store, baseStore, planConfig, user.id, profileId, now, c.get('accountantOffice'));
    return { actor, now, requestId: c.get('requestId'), principal: { kind: 'session', sessionKind: session?.kind ?? null, delegated: via != null }, planCheckout: c.get('planCheckout') ?? false };
  }

  for (const door of ['owner', 'accountant'] as const) {
    const prefix = PREFIX[door];
    const tags = ['Form 101'];
    const who = door === 'owner' ? 'Owners and co-owners of a business profile (403 NOT_OWNER for a firm’s bookkeeper or submitter).' : 'An accountant with an ACTIVE grant on the client (else 404; 402 past the free client books). In an office, its owners and the staff an owner lets open clients’ payroll (MUT-2574; else 404).';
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

    // ---- MUT-1903: the review ------------------------------------------------------------------------------------
    const reviewSince = ' MUT-1903 (ADR-546). Additive since 1.422.0-mut1903.';
    const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
    const conflict = { 409: errorResponse('CONFLICT, details.reason F101_NOT_WAITING: the version is not waiting for review') };

    app.openapi(
      createRoute({ method: 'get', path: QUEUE[door], tags, summary: 'Form 101s waiting for review', description: `${who} Sent forms (EMPLOYEE_SIGNED), oldest first, 50 a page (\`next\` is the cursor).${reviewSince}`, security: SESSION_ONLY, request: { params: ProfileIdParamSchema, query: Form101QueueQuerySchema }, responses: { 200: json('The queue', Form101QueueSchema), ...errors } }),
      async (c) => c.json(await review.queue(await reviewOf(c, door, c.req.valid('param').profileId), c.req.valid('query').cursor), 200),
    );

    app.openapi(
      createRoute({ method: 'get', path: prefix, tags, summary: 'The employee’s Form 101 versions (the archive)', description: `${who} Every version, newest year first; with taxYear, \`missing\` says the year has no accepted form.${reviewSince}`, security: SESSION_ONLY, request: { params: EmployeeIdParamSchema, query: Form101ArchiveQuerySchema }, responses: { 200: json('The versions', Form101ArchiveSchema), ...errors } }),
      async (c) => {
        const { profileId, employeeId } = c.req.valid('param');
        return c.json(await review.archive(await reviewOf(c, door, profileId), employeeId, c.req.valid('query').taxYear), 200);
      },
    );

    app.openapi(
      createRoute({ method: 'get', path: `${prefix}/versions/{versionId}`, tags, summary: 'One Form 101 version to review', description: `${who} The form, its documents and the declaration (audited: payroll.form101.viewed). ID and passport numbers as their last 4 unless reveal=true (audited: payroll.form101.revealed).${reviewSince}`, security: SESSION_ONLY, request: { params: Form101VersionParamSchema, query: Form101ReviewQuerySchema }, responses: { 200: json('The version', Form101ReviewSchema), ...errors } }),
      async (c) => {
        const { profileId, employeeId, versionId } = c.req.valid('param');
        return c.json(await review.view(await reviewOf(c, door, profileId), employeeId, versionId, c.req.valid('query').reveal === 'true'), 200);
      },
    );

    app.openapi(
      createRoute({ method: 'get', path: `${prefix}/versions/{versionId}/attachments/{attachmentId}/download`, tags, summary: 'A document the employee attached', description: `${who} A 60-second link (audited: payroll.form101.document_opened).${reviewSince}`, security: SESSION_ONLY, request: { params: Form101AttachmentParamSchema }, responses: { 200: json('The link', Form101DownloadSchema), ...errors } }),
      async (c) => {
        const { profileId, employeeId, versionId, attachmentId } = c.req.valid('param');
        return c.json(await review.attachment(await reviewOf(c, door, profileId), employeeId, versionId, attachmentId), 200);
      },
    );

    app.openapi(
      createRoute({ method: 'get', path: `${prefix}/versions/{versionId}/pdf`, tags, summary: 'A Form 101 version’s PDF', description: `${who} to-sign: the locked file to sign with your own certificate (an empty signature field on the employer’s box); copy: the employee’s copy; signed: the accepted form. A 60-second link (audited).${reviewSince}`, security: SESSION_ONLY, request: { params: Form101VersionParamSchema, query: Form101PdfQuerySchema }, responses: { 200: json('The link', Form101DownloadSchema), ...errors } }),
      async (c) => {
        const { profileId, employeeId, versionId } = c.req.valid('param');
        return c.json(await review.pdf(await reviewOf(c, door, profileId), employeeId, versionId, c.req.valid('query').file), 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${prefix}/versions/{versionId}/signed`,
        tags,
        summary: 'Accept: upload the form signed with your own certificate (U)',
        description: `${who} The to-sign PDF signed in Adobe, Foxit or ComsignTrust with an approved electronic signature, as the request body (application/pdf, at most 15 MB). Accepted only when it is the locked file (an incremental update of its bytes), intact, and signed by a certificate a licensed Israeli CA issued, valid when it signed: 422 F101_WRONG_FILE, F101_NO_SIGNATURE, F101_MODIFIED, F101_UNTRUSTED_CERT, F101_CERT_EXPIRED. Then the version is ACCEPTED, the employee told, form101_accepted. 404 while this server signs in the app.${reviewSince}`,
        security: SESSION_ONLY,
        request: { params: Form101VersionParamSchema, body: { required: true, content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } } } },
        responses: { 200: json('Accepted', Form101DecisionSchema), 422: errorResponse('VALIDATION_FAILED, details.reason F101_*'), ...conflict, ...errors },
      }),
      async (c) => {
        const { profileId, employeeId, versionId } = c.req.valid('param');
        const req = await reviewOf(c, door, profileId);
        return c.json(await review.uploadSigned(req, employeeId, versionId, new Uint8Array(await c.req.arrayBuffer())), 200);
      },
    );

    app.openapi(
      createRoute({ method: 'post', path: `${prefix}/versions/{versionId}/accept`, tags, summary: 'Accept and sign in the app (A)', description: `${who} MTB3A signs on the employer’s behalf (the signing date printed on the form), audited with your id. 503 SIGNING_UNAVAILABLE, details.reason F101_SIGNING_PENDING when the time-stamp authority is down: nothing changed, try again. 404 unless this server signs in the app (FORM_101_SIGNER=inApp).${reviewSince}`, security: SESSION_ONLY, request: { params: Form101VersionParamSchema }, responses: { 200: json('Accepted', Form101DecisionSchema), 503: errorResponse('SIGNING_UNAVAILABLE'), ...conflict, ...errors } }),
      async (c) => {
        const { profileId, employeeId, versionId } = c.req.valid('param');
        return c.json(await review.acceptInApp(await reviewOf(c, door, profileId), employeeId, versionId), 200);
      },
    );

    app.openapi(
      createRoute({ method: 'post', path: `${prefix}/versions/{versionId}/reject`, tags, summary: 'Reject with a reason', description: `${who} The employee is told (the employer’s name only) and starts a new version from this one; the rejected version stays in the archive. form101_rejected.${reviewSince}`, security: SESSION_ONLY, request: { params: Form101VersionParamSchema, body: { required: true, content: { 'application/json': { schema: Form101RejectRequestSchema } } } }, responses: { 200: json('Rejected', Form101DecisionSchema), 422: errorResponse('VALIDATION_FAILED'), ...conflict, ...errors } }),
      async (c) => {
        const { profileId, employeeId, versionId } = c.req.valid('param');
        return c.json(await review.reject(await reviewOf(c, door, profileId), employeeId, versionId, c.req.valid('json').reason), 200);
      },
    );
  }

  return app;
}
