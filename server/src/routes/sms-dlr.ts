import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, SmsDlrResponseSchema } from '../schemas.js';
import { smsDeliveryIntentFrom, verifyDlrSignature } from '../sms/dlr.js';

/**
 * MUT-1436: the SMS provider's delivery receipt. A `security: []` route under /v1 like the mail webhook; the raw body is
 * verified (HMAC-SHA256 under SMS_DLR_SECRET, header `x-sms-signature`) before it is parsed. A verified receipt moves the
 * document copy's delivery row the way a mail event does (DELIVERED; a failure is BOUNCED).
 */
export const SMS_DLR_PATH = '/v1/sms/dlr';
const SMS_DLR_MAX_BYTES = 16 * 1024;

export interface SmsDlrRouteOptions {
  /** Null: no secret, and the route answers 503 SMS_NOT_CONFIGURED. */
  dlr: { secret: string } | null;
  /** The unguarded store: a webhook is not a principal's request. */
  store: LedgerStore;
  logger: Logger;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function smsDlrRoutes(options: SmsDlrRouteOptions): OpenAPIHono<AppEnv> {
  const { dlr, store, logger } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.use(
    SMS_DLR_PATH,
    bodyLimit({
      maxSize: SMS_DLR_MAX_BYTES,
      onError: (c) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', `A delivery receipt is at most ${SMS_DLR_MAX_BYTES / 1024} KB`);
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      },
    }),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: SMS_DLR_PATH,
      tags: ['Issuing'],
      summary: 'SMS provider webhook: a document text was delivered or failed',
      description:
        'MUT-1436. Called by the SMS provider only. The raw body is verified against `x-sms-signature` (hex HMAC-SHA256 under the endpoint secret); anything else is 401 and nothing is stored. ' +
        '`{ id, status }`: `delivered` marks the document copy DELIVERED; `failed`, `undelivered`, `rejected` and `expired` mark it BOUNCED; every other status is acknowledged and ignored. Additive since 1.356.0-mut1436.',
      security: [],
      responses: {
        200: { description: 'Applied, or acknowledged and ignored', content: { 'application/json': { schema: SmsDlrResponseSchema } } },
        401: errorResponse('INVALID_WEBHOOK_SIGNATURE'),
        413: errorResponse('PAYLOAD_TOO_LARGE'),
        503: errorResponse('SMS_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      if (!dlr) throw new ApiError('SMS_NOT_CONFIGURED', 'SMS delivery receipts are not configured on this server');
      const raw = await c.req.text();
      if (!verifyDlrSignature(dlr.secret, raw, c.req.header('x-sms-signature'))) throw new ApiError('INVALID_WEBHOOK_SIGNATURE', 'The signature does not verify for this endpoint');
      let event: unknown = null;
      try {
        event = JSON.parse(raw);
      } catch {
        logger.warn({ requestId: c.get('requestId') }, 'sms dlr: a signed body that is not JSON; ignored');
      }
      const intent = smsDeliveryIntentFrom(event);
      if (!intent) return c.json({ received: true as const, result: 'ignored' as const }, 200);
      const applied = await store.issuing.applyDeliveryEvent(intent.messageId, intent.state, c.get('now')());
      return c.json({ received: true as const, result: applied ? ('applied' as const) : ('ignored' as const) }, 200);
    },
  );

  return app;
}
