import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth/middleware.js';
import { requestClientIp } from '../auth/sessions.js';
import type { DocumentRequests } from '../document-requests/service.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { isRequestEvent, MakhzanEventSchema, TYPES_CHANGED_EVENT } from '../makhzan/contract.js';
import { verifyMakhzanSignature } from '../makhzan/signature.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-2398 (ADR-774): Makhzan tells MTB3A that a request or an office's list of types changed. The route only checks the
 * signature over the raw body, keeps the event's id once and answers; the every-minute sweep reads Makhzan and does the
 * work, because work left until after the answer can be cut off on Cloud Run. The event's id is the signed body's, never
 * the unsigned header's.
 */
export const MAKHZAN_WEBHOOK_PATH = '/webhooks/makhzan';
export const MAKHZAN_SWEEP_JOB_PATH = '/jobs/v1/makhzan/sweep';
export const MAKHZAN_WEBHOOK_POLICY = { ipPerMinute: 60 } as const;
const MAX_BYTES = 16 * 1024;
/** Under the Scheduler's deadline (280 s); what is left waits for the next minute. */
const SWEEP_BUDGET_MS = 180_000;
const UUID = z.string().uuid();

export interface MakhzanWebhookRouteOptions {
  /** Null: no signing secret, and the webhook answers 503, so Makhzan keeps the event and tries again. */
  secret: string | null;
  requests: DocumentRequests | null;
  /** The unguarded store: a webhook is not a principal's request. */
  store: LedgerStore;
  ipLimiter: RateLimiter;
  trustedProxyHops: number;
  frontDoorToken?: string;
  forwarderToken?: string;
  logger: Logger;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ReceivedSchema = z.object({ received: z.literal(true) }).openapi('MakhzanWebhookReceived');
const count = z.number().int();
const SweepSchema = z.object({ events: count, files: count, retried: count, failed: count }).openapi('MakhzanSweepSummary');

export function makhzanWebhookRoutes(options: MakhzanWebhookRouteOptions): OpenAPIHono<AppEnv> {
  const { secret, store, ipLimiter, logger } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.use(
    MAKHZAN_WEBHOOK_PATH,
    bodyLimit({
      maxSize: MAX_BYTES,
      onError: (c) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', `An event is at most ${MAX_BYTES / 1024} KB`);
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      },
    }),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: MAKHZAN_WEBHOOK_PATH,
      tags: ['Document requests'],
      summary: 'Makhzan webhook: a document request or an office’s document types changed',
      description:
        'MUT-2398 (ADR-774). Called by Makhzan only. The raw body is verified against `Makhzan-Signature` (`t=<unix>,v1=<hex HMAC-SHA256 of "t.body">`, any `v1` is enough) within 5 minutes; anything else is 401 and nothing is stored. ' +
        'Each event id is kept once and worked by the sweep; an event type we don’t know is acknowledged and forgotten. Additive since 1.610.0-mut2398.',
      security: [],
      responses: {
        200: { description: 'Taken, or acknowledged and ignored', content: { 'application/json': { schema: ReceivedSchema } } },
        401: errorResponse('INVALID_WEBHOOK_SIGNATURE'),
        413: errorResponse('PAYLOAD_TOO_LARGE'),
        429: errorResponse('Too many failed signatures from this address; `Retry-After` says when to try again'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      if (!secret || !options.requests) throw new ApiError('PARTNER_SERVICE_NOT_CONFIGURED', 'Makhzan is not configured on this server');
      const raw = await c.req.text();
      const now = c.get('now')();
      if (!verifyMakhzanSignature({ secret, header: c.req.header('makhzan-signature'), body: raw, now })) {
        const ip = await ipLimiter.check(`makhzan-webhook:${requestClientIp((name) => c.req.header(name), options)}`, now);
        if (!ip.allowed) {
          c.header('Retry-After', String(ip.retryAfterSeconds));
          throw new ApiError('RATE_LIMITED', 'Too many requests; try again in a minute', { retryAfterSeconds: ip.retryAfterSeconds });
        }
        throw new ApiError('INVALID_WEBHOOK_SIGNATURE', 'The signature does not verify for this endpoint');
      }
      const event = MakhzanEventSchema.safeParse(jsonOf(raw));
      // Signed but nothing we can use: trying again would not change it.
      if (!event.success) logger.error({ event: 'makhzan_event_unreadable', requestId: c.get('requestId') }, 'makhzan webhook: a signed body we cannot read; ignored');
      else if ((event.data.type === TYPES_CHANGED_EVENT || (isRequestEvent(event.data.type) && event.data.requestId)) && UUID.safeParse(event.data.orgId).success) {
        const { id, type, orgId, requestId, version } = event.data;
        await store.documentRequests.takeEvent({ id, type, askingOrganizationId: orgId, makhzanRequestId: requestId ?? null, version: version ?? null }, now);
      }
      return c.json({ received: true as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: MAKHZAN_SWEEP_JOB_PATH,
      tags: ['Document requests'],
      summary: 'Work Makhzan’s events and fetch the documents clients sent (Cloud Scheduler, every minute)',
      description: 'MUT-2398 (ADR-774). An event is done only once its work succeeded; a run cut off is taken up again by the next, and a document is never stored twice. After 72 hours of failures it is given up. Counts only. Additive since 1.610.0-mut2398.',
      security: [{ jobToken: [] }],
      responses: { 200: { description: 'What the run did', content: { 'application/json': { schema: SweepSchema } } }, 401: errorResponse('JOB_UNAUTHORIZED'), 404: errorResponse('Makhzan is not configured on this server') },
    }),
    async (c) => {
      if (!options.requests) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await options.requests.sweep(new Date(c.get('now')().getTime() + SWEEP_BUDGET_MS));
      if (Object.values(summary).some((n) => n > 0)) logger.info({ job: 'makhzan-sweep', ...summary }, 'makhzan sweep');
      return c.json(summary, 200);
    },
  );

  return app;
}

function jsonOf(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
