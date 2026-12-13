import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp } from '../auth/sessions.js';
import { ApiError } from '../errors.js';
import type { Form101EmployeeService } from '../payroll/form101/employee.js';
import { inviteTokenDigest } from '../payroll/form101/invitations.js';
import {
  Form101CodeSentSchema,
  Form101CompleteAttachmentRequestSchema,
  Form101ConfirmParamSchema,
  Form101DownloadRequestSchema,
  Form101DownloadSchema,
  Form101HelloSchema,
  Form101LockRequestSchema,
  Form101MissingSchema,
  Form101PartParamSchema,
  Form101PasscodeRequestSchema,
  Form101ReuseAttachmentRequestSchema,
  Form101SavePartRequestSchema,
  Form101SendCodeRequestSchema,
  Form101SessionSchema,
  Form101SignInRequestSchema,
  Form101StartAttachmentRequestSchema,
  Form101TokenRequestSchema,
  Form101VersionListSchema,
  Form101ViewSchema,
} from '../payroll/form101/schemas.js';
import { FORM_101_SESSION_HEADER } from '../payroll/form101/session.js';
import { StartPayrollUploadResponseSchema } from '../payroll/schemas.js';
import type { RateLimiter } from '../rate-limit.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-1902 (story MUT-1887, ADR-546 d5): the employee's door to their Form 101, with no account (portal page `/101`).
 * Public: the invitation's token (in the body only) opens the first three; after the code (and, on a first visit, the
 * passcode) a signed session in `X-Form101-Session` opens the rest, and every answer carries a renewed one in the same
 * header. In order, on each: same origin, the client address's budget, then the invitation's. Every refusal of a link is
 * one 404 LINK_NOT_USABLE. Bodies are never logged. FORM_101 off: 404 before anything (app.ts).
 *
 *     POST /v1/form-101/hello                    employer, first name, year, masked contact, which step
 *     POST /v1/form-101/code                     send the code (a return visit: with the passcode)
 *     POST /v1/form-101/sign-in                  the code: a SETUP session (first visit) or a FULL one
 *     POST /v1/form-101/passcode                 first visit: set the personal passcode (SETUP → FULL)
 *     POST /v1/form-101/draft                    the year's form (a new draft carried over from the last accepted)
 *     POST /v1/form-101/new-version              a change after acceptance, or a new form after a rejection
 *     PUT  /v1/form-101/parts/{part}             one part's answers
 *     POST /v1/form-101/parts/{part}/confirm     the active confirmation of ב, ג or ו
 *     POST /v1/form-101/attachments              start a document's upload
 *     POST /v1/form-101/attachments/complete     the document is in
 *     POST /v1/form-101/attachments/reuse        an earlier document, unchanged
 *     POST /v1/form-101/missing                  what still blocks sending
 *     POST /v1/form-101/lock                     the declaration, the passcode again: locked (EMPLOYEE_SIGNED)
 *     POST /v1/form-101/versions                 the year's versions
 *     POST /v1/form-101/download                 a 60-second link to a version's PDF
 */
const PATHS = ['hello', 'code', 'sign-in', 'passcode', 'draft', 'new-version', 'parts/:part/confirm', 'attachments', 'attachments/complete', 'attachments/reuse', 'missing', 'lock', 'versions', 'download'] as const;
export const FORM_101_PUBLIC_ENDPOINTS: ReadonlySet<string> = new Set([...PATHS.map((p) => `POST /v1/form-101/${p}`), 'PUT /v1/form-101/parts/:part']);

export interface Form101PublicRouteOptions {
  employee: Form101EmployeeService;
  settings: SessionSettings;
  ipLimiter: RateLimiter;
  invitationLimiter: RateLimiter;
}

const PUBLIC: [] = [];
const SessionHeader = z.object({ 'x-form101-session': z.string().max(2048).optional().openapi({ description: 'The signed session from sign-in or the last answer.' }) });
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const common = {
  403: errorResponse('CROSS_SITE_REQUEST'),
  404: errorResponse('NOT_FOUND, details.reason LINK_NOT_USABLE: unknown, expired, revoked or replaced (one answer), the employee has left, or Form 101 is off on this server'),
  422: errorResponse('VALIDATION_FAILED (details.reason F101_*)'),
  429: errorResponse('RATE_LIMITED: too many requests; details.reason F101_LOCKED (with lockedUntil) after wrong codes or passwords, F101_CODE_RESEND'),
};
const sessionCommon = { ...common, 401: errorResponse('UNAUTHENTICATED, details.reason F101_SESSION: sign in again'), 409: errorResponse('CONFLICT, details.reason F101_LOCKED_VERSION (sent), F101_WAITING_REVIEW') };
const since = ' MUT-1902 (ADR-546). Additive since 1.421.0-mut1902.';

export function form101PublicRoutes(options: Form101PublicRouteOptions): OpenAPIHono<AppEnv> {
  const { employee, settings } = options;
  const app = new OpenAPIHono<AppEnv>();

  function rateLimited(c: Context<AppEnv>, retryAfterSeconds: number): ApiError {
    c.header('Retry-After', String(retryAfterSeconds));
    return new ApiError('RATE_LIMITED', 'Too many requests; try again later', { retryAfterSeconds });
  }

  /** Same origin, then the address's budget, then the invitation's (keyed by a digest, never the token). */
  async function guard(c: Context<AppEnv>, key: string): Promise<Date> {
    if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
    const now = c.get('now')();
    const ip = await options.ipLimiter.check(`form101-ip:${requestClientIp((name) => c.req.header(name), settings)}`, now);
    if (!ip.allowed) throw rateLimited(c, ip.retryAfterSeconds);
    const inv = await options.invitationLimiter.check(`form101:${key}`, now);
    if (!inv.allowed) throw rateLimited(c, inv.retryAfterSeconds);
    return now;
  }

  const byToken = (c: Context<AppEnv>, token: string) => guard(c, inviteTokenDigest(settings.pepper, token));

  /** A FULL session; the renewed session goes back in the same header. */
  async function signedIn(c: Context<AppEnv>) {
    const raw = c.req.header(FORM_101_SESSION_HEADER);
    const now = await guard(c, `session:${(raw ?? '').slice(0, 64)}`);
    const opened = await employee.authorize(raw, now);
    c.header(FORM_101_SESSION_HEADER, opened.renewed);
    c.header('Cache-Control', 'no-store');
    return { opened, now };
  }

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/hello', tags: ['Form 101'], summary: 'What a Form 101 link is for, before signing in', description: `${'The employer’s name, the employee’s first name, the year, where the code goes (masked) and which step comes first. Nothing of the form.'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101TokenRequestSchema) }, responses: { 200: json('The link’s first screen', Form101HelloSchema), ...common } }),
    async (c) => {
    const { token } = c.req.valid('json');
    return c.json(await employee.hello(token, await byToken(c, token)), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/code', tags: ['Form 101'], summary: 'Send the one-time code', description: `${'First visit: sent on this press. Return visit: the passcode first (a wrong one counts toward the lock). By SMS to a mobile (in the chosen language, with the WebOTP line) or by e-mail. A new code only 30 seconds after the last.'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101SendCodeRequestSchema) }, responses: { 200: json('Sent', Form101CodeSentSchema), ...common } }),
    async (c) => {
    const { token, password, locale } = c.req.valid('json');
    return c.json(await employee.sendCode(token, { password, locale }, await byToken(c, token), c.get('requestId')), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/sign-in', tags: ['Form 101'], summary: 'Sign in with the code', description: `${'Six digits, ten minutes, single use. Three wrong codes lock the link for 15 minutes; the third lock revokes it. A first visit gets a SETUP session (set the passcode next), a return visit a FULL one. 401 INVALID_CREDENTIALS, details.reason F101_CODE_WRONG (triesLeft) or F101_CODE_EXPIRED.'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101SignInRequestSchema) }, responses: { 200: json('Signed in', Form101SessionSchema), ...common } }),
    async (c) => {
    const { token, code } = c.req.valid('json');
    return c.json(await employee.verifyCode(token, code, await byToken(c, token), c.get('requestId')), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/passcode', tags: ['Form 101'], summary: 'Set the personal passcode (first visit)', description: `${'With the SETUP session from the code. The product’s password length rule. Bound to this employee of this business; recovery is a new invitation from the employer.'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101PasscodeRequestSchema), headers: SessionHeader }, responses: { 200: json('Set: a FULL session', Form101SessionSchema), ...sessionCommon } }),
    async (c) => {
    const raw = c.req.header(FORM_101_SESSION_HEADER);
    const now = await guard(c, `session:${(raw ?? '').slice(0, 64)}`);
    const { password } = c.req.valid('json');
    return c.json(await employee.setPasscode(raw, password, now, c.get('requestId')), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/draft', tags: ['Form 101'], summary: 'The year’s form', description: `${'The latest version of the invitation’s year; none yet: a new draft, carried over from the last accepted form (parts ב, ג under 19, ו; each to be confirmed). Emits form101_started.'}${since}`, security: PUBLIC, request: { headers: SessionHeader }, responses: { 200: json('The form', Form101ViewSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.draft(opened, now), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/new-version', tags: ['Form 101'], summary: 'Start a new version', description: `${'After an accepted form (a change, rule ב.2.י: carried over from it) or a rejected one (from the rejected data). An open draft comes back as it is. 409 F101_WAITING_REVIEW while the employer has it.'}${since}`, security: PUBLIC, request: { headers: SessionHeader }, responses: { 200: json('The new draft', Form101ViewSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.newVersion(opened, now), 200);
  });

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/form-101/parts/{part}',
      tags: ['Form 101'],
      summary: 'Save one part’s answers',
      description: `The part's answers replace it. Forbidden fields (and fields the table doesn't know) are refused: 422 F101_FORBIDDEN_FIELD with details.fields. Editing a confirmed part takes its confirmation away; a change in ב that hides parts drops their answers.${since}`,
      security: PUBLIC,
      request: { params: Form101PartParamSchema, headers: SessionHeader, body: jsonBody(Form101SavePartRequestSchema) },
      responses: { 200: json('The form', Form101ViewSchema), ...sessionCommon },
    }),
    async (c) => {
      const { opened, now } = await signedIn(c);
      const { part } = c.req.valid('param');
      return c.json(await employee.savePart(opened, part, c.req.valid('json').value, now), 200);
    },
  );

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/parts/{part}/confirm', tags: ['Form 101'], summary: 'Confirm part ב, ג or ו', description: `${'Rule ב.2.ב: the active confirmation, stored per part, in order (422 F101_PART_ORDER), each only once complete (422 F101_PART_INCOMPLETE). Emits form101_part_confirmed.'}${since}`, security: PUBLIC, request: { params: Form101ConfirmParamSchema, headers: SessionHeader }, responses: { 200: json('The form', Form101ViewSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.confirmPart(opened, c.req.valid('param').part, now), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/attachments', tags: ['Form 101'], summary: 'Start uploading a document', description: `${'Appendix A’s kind (and the row for a per-row one, a part-ט payslip). PDF or a photo up to 15 MB: a short-lived signed PUT URL.'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101StartAttachmentRequestSchema), headers: SessionHeader }, responses: { 201: json('Upload started', StartPayrollUploadResponseSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.startAttachment(opened, c.req.valid('json'), now, c.get('requestId')), 201);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/attachments/complete', tags: ['Form 101'], summary: 'Finish a document’s upload', description: `${'Verified and attached to the draft as its kind and row (an earlier one of the same kind is replaced).'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101CompleteAttachmentRequestSchema), headers: SessionHeader }, responses: { 200: json('The form', Form101ViewSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.completeAttachment(opened, c.req.valid('json'), now), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/attachments/reuse', tags: ['Form 101'], summary: 'Keep an earlier document', description: `${'"Unchanged": a reusable document on the last accepted form stands in (not the passport or the stay permit, attached at every fill).'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101ReuseAttachmentRequestSchema), headers: SessionHeader }, responses: { 200: json('The form', Form101ViewSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.reuseAttachment(opened, c.req.valid('json'), now), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/missing', tags: ['Form 101'], summary: 'What still blocks sending', description: `${'The Appendix A check with the declaration counted, and the carried parts not yet confirmed.'}${since}`, security: PUBLIC, request: { headers: SessionHeader }, responses: { 200: json('The gaps', Form101MissingSchema), ...sessionCommon } }),
    async (c) => {
    const { opened } = await signedIn(c);
    return c.json(await employee.missing(opened), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/lock', tags: ['Form 101'], summary: 'Send the form', description: `${'Rules ב.2.ג–ו: every mandatory field and document (422 F101_INCOMPLETE with the lists), the carried parts confirmed (422 F101_PART_NOT_CONFIRMED), the declaration ticked and the passcode again (a wrong one counts toward the lock). Stores the declaration verbatim with its SHA-256, renders the employee’s copy and the to-sign file, and locks the version (EMPLOYEE_SIGNED). Emits form101_sent.'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101LockRequestSchema), headers: SessionHeader }, responses: { 200: json('Locked', Form101ViewSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.lock(opened, c.req.valid('json'), now, c.get('requestId')), 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/versions', tags: ['Form 101'], summary: 'The year’s versions', description: `${'Newest first, with status and dates; the rejection’s reason as the employer wrote it.'}${since}`, security: PUBLIC, request: { headers: SessionHeader }, responses: { 200: json('The versions', Form101VersionListSchema), ...sessionCommon } }),
    async (c) => {
    const { opened } = await signedIn(c);
    return c.json({ versions: await employee.versions(opened) }, 200);
  });

  app.openapi(
    createRoute({ method: 'post', path: '/v1/form-101/download', tags: ['Form 101'], summary: 'A version’s PDF', description: `${'The signed form once accepted, else the employee’s copy: a 60-second link. Emits form101_pdf_downloaded.'}${since}`, security: PUBLIC, request: { body: jsonBody(Form101DownloadRequestSchema), headers: SessionHeader }, responses: { 200: json('The link', Form101DownloadSchema), ...sessionCommon } }),
    async (c) => {
    const { opened, now } = await signedIn(c);
    return c.json(await employee.download(opened, c.req.valid('json').versionId, now), 200);
  });

  return app;
}

