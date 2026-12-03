import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp } from '../auth/sessions.js';
import { ApiError } from '../errors.js';
import type { GuestUploads } from '../payroll/guest.js';
import { uploadTokenDigest } from '../payroll/links.js';
import {
  StartPayrollUploadResponseSchema,
  UploadLinkCheckSchema,
  UploadLinkCompleteRequestSchema,
  UploadLinkCompleteSchema,
  UploadLinkStartRequestSchema,
  UploadLinkTokenRequestSchema,
} from '../payroll/schemas.js';
import type { RateLimiter } from '../rate-limit.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-993 (epic MUT-989, ADR-396): the employee's upload page's three doors. Public: the token, in the body only (never
 * a path or query, so it never reaches an access log or a referrer), is the credential.
 *
 *     POST /v1/upload-links/check              the employee's first name and the items, PENDING or DONE
 *     POST /v1/upload-links/uploads            start an upload onto one item: a signed PUT URL
 *     POST /v1/upload-links/uploads/complete   the file is in: the item is Uploaded (audited GUEST_LINK)
 *
 * In order, on each: same origin (the portal's page is the one caller), the client address's budget (60 an hour, before
 * any lookup, so guessing tokens costs it too), the token (one 404 LINK_NOT_USABLE for unknown, expired and revoked),
 * then the link's own budget (30 an hour). Nothing here reads a file back. PAYROLL off: 404 before anything.
 */

export const UPLOAD_LINK_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/upload-links/check', 'POST /v1/upload-links/uploads', 'POST /v1/upload-links/uploads/complete']);

export interface UploadLinkRouteOptions {
  guest: GuestUploads;
  settings: SessionSettings;
  /** UPLOAD_LINK_POLICY.perIpPerHour per client address. */
  ipLimiter: RateLimiter;
  /** UPLOAD_LINK_POLICY.perLinkPerHour per link. */
  linkLimiter: RateLimiter;
}

const PUBLIC: [] = [];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const common = {
  403: errorResponse('CROSS_SITE_REQUEST'),
  404: errorResponse('NOT_FOUND, details.reason LINK_NOT_USABLE: unknown, expired or revoked (one answer), or payroll is off on this server'),
  422: errorResponse('VALIDATION_FAILED'),
  429: errorResponse('RATE_LIMITED: too many requests from this address or on this link'),
};

export function uploadLinkRoutes(options: UploadLinkRouteOptions): OpenAPIHono<AppEnv> {
  const { guest, settings } = options;
  const app = new OpenAPIHono<AppEnv>();

  function rateLimited(c: Context<AppEnv>, retryAfterSeconds: number): ApiError {
    c.header('Retry-After', String(retryAfterSeconds));
    return new ApiError('RATE_LIMITED', 'Too many requests; try again later', { retryAfterSeconds });
  }

  /** Same origin, then the address's budget, then the link's (keyed by the token's digest, never the token). */
  async function guard(c: Context<AppEnv>, token: string): Promise<Date> {
    if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
    const now = c.get('now')();
    const ip = await options.ipLimiter.check(`upload-link-ip:${requestClientIp((name) => c.req.header(name), settings)}`, now);
    if (!ip.allowed) throw rateLimited(c, ip.retryAfterSeconds);
    const link = await options.linkLimiter.check(`upload-link:${uploadTokenDigest(settings.pepper, token)}`, now);
    if (!link.allowed) throw rateLimited(c, link.retryAfterSeconds);
    return now;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/upload-links/check',
      tags: ['Payroll'],
      summary: 'What an upload link is for: the employee’s first name and the documents asked for',
      description: 'MUT-993 (ADR-396). Public: the token in the body. Only the first name and each item’s names with PENDING or DONE; nothing else of the employee or any file. Additive since 1.269.0-mut993.',
      security: PUBLIC,
      request: { body: jsonBody(UploadLinkTokenRequestSchema) },
      responses: { 200: { description: 'The link’s page', content: { 'application/json': { schema: UploadLinkCheckSchema } } }, ...common },
    }),
    async (c) => {
      const { token } = c.req.valid('json');
      return c.json(await guest.check(token, await guard(c, token)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/upload-links/uploads',
      tags: ['Payroll'],
      summary: 'Start uploading one document through an upload link: a short-lived signed PUT URL',
      description: 'MUT-993 (ADR-396). Public: the token in the body. PDF, JPEG, PNG or HEIC up to 15 MB, onto an item still open (409 CONFLICT, details.reason ITEM_CLOSED once the owner confirmed it or marked it not needed). Additive since 1.269.0-mut993.',
      security: PUBLIC,
      request: { body: jsonBody(UploadLinkStartRequestSchema) },
      responses: {
        201: { description: 'Upload started', content: { 'application/json': { schema: StartPayrollUploadResponseSchema } } },
        ...common,
        409: errorResponse('CONFLICT, details.reason ITEM_CLOSED'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { token, ...body } = c.req.valid('json');
      return c.json(await guest.startUpload(token, await guard(c, token), body, c.get('requestId')), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/upload-links/uploads/complete',
      tags: ['Payroll'],
      summary: 'Finish an upload made through an upload link',
      description: 'MUT-993 (ADR-396). Public: the token in the body. The item is Uploaded with this file (the earlier one kept, deleted, in the audit trail), the link’s count goes up, and the upload is audited as GUEST_LINK with the link’s id. The file is scanned (MUT-56) before anyone downloads it. 422 UPLOAD_INCOMPLETE / UPLOAD_MISMATCH as for any upload. Additive since 1.269.0-mut993.',
      security: PUBLIC,
      request: { body: jsonBody(UploadLinkCompleteRequestSchema) },
      responses: {
        200: { description: 'Done', content: { 'application/json': { schema: UploadLinkCompleteSchema } } },
        ...common,
        409: errorResponse('CONFLICT, details.reason ITEM_CLOSED'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const { token, itemKey, fileId } = c.req.valid('json');
      return c.json(await guest.completeUpload(token, await guard(c, token), { itemKey, fileId }, c.get('requestId')), 200);
    },
  );

  return app;
}
