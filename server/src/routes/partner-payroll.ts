import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { FilePayrollHoursRequestSchema, HOURS_LIMITS, HoursFilingParamSchema, hoursIssues, HoursMonthParamSchema, HoursProfileParamSchema, PayrollAccountantListSchema, PayrollHoursFiledSchema, PayrollHoursFilingSchema, PayrollHoursMonthSchema } from '../payroll/hours/schemas.js';
import type { HoursNotice } from '../payroll/hours/notice.js';
import type { PayrollHoursService } from '../payroll/hours/service.js';
import { partnerProfileCaller, type PartnerDoorOptions } from '../platform/partner-door.js';
import { limiterFor } from '../rate-limit.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-2431 (epic MUT-1747, ADR-780; docs/contracts/payroll-hours.md): an HR app files an approved month of hours to the
 * business's accountant, and reads back what became of the payslip.
 *
 *   GET /partner/v1/{provider}/profiles/{profileId}/payroll/accountants          who a month can be filed to
 *   PUT /partner/v1/{provider}/profiles/{profileId}/payroll/hours/{month}        file or replace employees' months
 *   GET /partner/v1/{provider}/profiles/{profileId}/payroll/hours/{month}        the state of every employee filed
 *   GET /partner/v1/{provider}/profiles/{profileId}/payroll/filings/{filingId}   the state of one
 *
 * The app's service token only (`payroll:file`). No answer or refusal carries a figure. The routes check the credential
 * themselves (platform/partner-door.ts); app.ts keeps the plain service-token door off them, so PAYROLL_HOURS off is a 404
 * before any credential is read.
 */
const BASE = '/partner/v1/{provider}/profiles/{profileId}/payroll';
export const PARTNER_PAYROLL_PATTERN = /^\/partner\/v1\/[^/]+\/profiles\/[^/]+\/payroll(\/|$)/;
const PATHS = { accountants: `${BASE}/accountants`, month: `${BASE}/hours/{month}`, filing: `${BASE}/filings/{filingId}` } as const;
const keyOf = (method: string, path: string) => `${method} ${path.replace(/\{([^}]+)\}/g, ':$1')}`;
export const PARTNER_PAYROLL_ENDPOINTS: ReadonlySet<string> = new Set([keyOf('GET', PATHS.accountants), keyOf('PUT', PATHS.month), keyOf('GET', PATHS.month), keyOf('GET', PATHS.filing)]);

const HOUR_MS = 3_600_000;
const SINCE = ' MUT-2431 (ADR-780). Since 1.612.0-mut2431.';
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonResponse = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const SECURITY = [{ serviceToken: [] }];
const ERRORS = {
  401: errorResponse('UNAUTHENTICATED or SERVICE_UNAUTHORIZED'),
  403: errorResponse('INSUFFICIENT_SCOPE: not the service token of an app that may hold `payroll:file`; PRINCIPAL_NOT_ACCEPTED: a person’s token'),
  404: errorResponse('NOT_FOUND: not connected to this app, not a business, no such filing, or off on this server; all the same answer'),
  422: errorResponse('VALIDATION_FAILED: `details.field`, and `details.issues` with a path, a code and a rule; never a value'),
  429: errorResponse(`RATE_LIMITED: ${HOURS_LIMITS.filingsPerHour} filings and ${HOURS_LIMITS.readsPerHour} reads an hour per profile (details.retryAfterSeconds)`),
  503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
};

export interface PartnerPayrollOptions extends PartnerDoorOptions {
  service: PayrollHoursService;
  portalOrigin: string | undefined;
  /** MUT-2575: tells the accountant the month arrived; never fails the filing. */
  notice: HoursNotice;
}

export function partnerPayrollRoutes(options: PartnerPayrollOptions): OpenAPIHono<AppEnv> {
  const { service } = options;
  const limiters = { file: limiterFor('payrollHoursFile', HOURS_LIMITS.filingsPerHour, HOUR_MS), read: limiterFor('payrollHoursRead', HOURS_LIMITS.readsPerHour, HOUR_MS) };
  // A validator's own words may repeat what was sent, so a body that doesn't fit answers with fields and codes only.
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) throw new ApiError('VALIDATION_FAILED', 'Request validation failed', hoursIssues(result.error.issues));
    },
  });
  const tags = ['Partner apps'];

  async function caller(c: Context<AppEnv>, params: z.infer<typeof HoursProfileParamSchema>, kind: 'file' | 'read') {
    const { provider, organization } = await partnerProfileCaller(c, options, params.provider, params.profileId, { refusal: 'Hours take the app’s own service token, not a person’s token', anyOf: ['payroll:file'] });
    const now = c.get('now')();
    const budget = await limiters[kind].check(`${provider}:${organization.id}`, now);
    if (!budget.allowed) {
      c.header('Retry-After', String(budget.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many requests for this business this hour', { retryAfterSeconds: budget.retryAfterSeconds });
    }
    return { provider, organization, now, requestId: c.get('requestId') ?? null };
  }
  const origin = (c: Context<AppEnv>) => setupLinkOrigin(options.portalOrigin, c.req.url);

  app.openapi(
    createRoute({
      method: 'get',
      path: PATHS.accountants,
      tags,
      summary: 'Who a month of hours can be filed to',
      description: `The accesses through which somebody with no role in the business reads its payroll. Show the name before the first filing and after a change: the business chooses its accountant.${SINCE}`,
      security: SECURITY,
      request: { params: HoursProfileParamSchema },
      responses: { 200: jsonResponse('The accountants, oldest first', PayrollAccountantListSchema), ...ERRORS },
    }),
    async (c) => c.json(await service.accountants(await caller(c, c.req.valid('param'), 'read')), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: PATHS.month,
      tags,
      summary: 'File or replace employees’ approved months of hours',
      description:
        `To one accountant’s access; nobody else reads the figures, the business included. All or nothing; employees left out are untouched. At most ${HOURS_LIMITS.employees} employees and 1 MiB (413) a call: send a larger month in several.\n\n` +
        '`version` is the idempotency, so there is no Idempotency-Key: the same version with the same figures is `unchanged`, or `moved` when another accountant is named; a higher one is `replaced`. Send the same request again when an answer is lost.' +
        SINCE,
      security: SECURITY,
      request: { params: HoursMonthParamSchema, body: { required: true, content: { 'application/json': { schema: FilePayrollHoursRequestSchema } } } },
      responses: {
        200: jsonResponse('Each employee’s outcome, in the order sent', PayrollHoursFiledSchema),
        ...ERRORS,
        409: errorResponse('CONFLICT, details.reason: NO_ACCOUNTANT; ACCOUNTANT_CHANGED; VERSION_OLD or VERSION_REUSED (details.employeeIds, never which figure)'),
        422: errorResponse('VALIDATION_FAILED, details.reason: MONTH_IN_FUTURE; EMPLOYEE_UNKNOWN, EMPLOYEE_NOT_ACTIVE_IN_MONTH or DAY_TOO_LONG (details.employeeIds, never the day or the figure); or `details.field`'),
      },
    }),
    async (c) => {
      const { month, ...params } = c.req.valid('param');
      const call = await caller(c, params, 'file');
      const { filed } = await service.file({ ...call, month }, c.req.valid('json'));
      const events = c.get('serverEventSink');
      for (const outcome of ['filed', 'replaced', 'moved'] as const) {
        const count = filed.filter((f) => f.outcome === outcome).length;
        if (count > 0) events.emit('payroll_hours_received', { provider: call.provider.toLowerCase(), employees: bandOf(count), outcome });
      }
      if (filed.some((f) => f.outcome !== 'unchanged')) await options.notice({ organization: call.organization, month, grantId: c.req.valid('json').accountantId.toLowerCase() }, call.now);
      return c.json({ month, items: filed }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: PATHS.month,
      tags,
      summary: 'Where every employee filed for a month stands',
      description: `States, days and ids; never a figure. Empty when nothing was filed.${SINCE}`,
      security: SECURITY,
      request: { params: HoursMonthParamSchema },
      responses: { 200: jsonResponse('The month', PayrollHoursMonthSchema), ...ERRORS },
    }),
    async (c) => {
      const { month, ...params } = c.req.valid('param');
      const call = await caller(c, params, 'read');
      return c.json({ month, items: await service.month(call, month, call.now, origin(c)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: PATHS.filing,
      tags,
      summary: 'Where one employee’s month stands',
      description: `Read it on a \`payroll.*\` event, whose \`entityId\` is the filing and \`version\` its \`stateVersion\`.${SINCE}`,
      security: SECURITY,
      request: { params: HoursFilingParamSchema },
      responses: { 200: jsonResponse('The filing', PayrollHoursFilingSchema), ...ERRORS },
    }),
    async (c) => {
      const { filingId, ...params } = c.req.valid('param');
      const call = await caller(c, params, 'read');
      return c.json(await service.filing(call, filingId, call.now, origin(c)), 200);
    },
  );

  return app;
}

/** How many employees, as docs/analytics/events.json bands them. */
function bandOf(count: number): string {
  if (count === 1) return 'one';
  if (count <= 10) return 'up_to_10';
  return count <= 50 ? 'up_to_50' : 'over_50';
}
