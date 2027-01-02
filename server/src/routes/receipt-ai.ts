import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { dismissReceiptAiOffer, setReceiptAi, type OptInStore, type ReceiptAiRequester } from '../receipts/ai/opt-in.js';
import { receiptAiViewFor } from '../receipts/ai/view.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ReceiptAiSchema, SetReceiptAiRequestSchema } from '../schemas.js';
import { PERSON } from './security.js';

/**
 * MUT-1013 (epic MUT-1006): the person's AI receipt reading switch and the review offer's "Not now".
 *
 *   PUT  /v1/me/receipt-ai                  on (consent recorded; needs the `receipt_ai` agreement, MUT-1253) or off; from the offer with `readFirst`
 *   POST /v1/me/receipt-ai/offer-dismissed  "Not now" under the current consent version
 *
 * Person-level, the person's own session or phone token only: never Malafat's delegated token, an API key or an MCP
 * agent (PERSON). A person-level route acts on the caller only, so nobody (an accountant included) turns it on for
 * someone else. Both answer 404 while RECEIPT_AI is off on this server.
 */
export const RECEIPT_AI_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['PUT /v1/me/receipt-ai', 'POST /v1/me/receipt-ai/offer-dismissed']);

export interface ReceiptAiRouteOptions {
  /** The guarded store: the person's own row. */
  sessionStore: LedgerStore;
  /** The unguarded store: the person's receipts and their payers' plans across profiles. */
  store: LedgerStore & OptInStore;
  /** MUT-1009's door to the AI reader; null until it is wired (the backfill then waits, unclaimed). */
  requester: ReceiptAiRequester | null;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function receiptAiRoutes(options: ReceiptAiRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const { sessionStore, store } = options;

  const requireOn = (flag: boolean) => {
    if (!flag) throw new ApiError('NOT_FOUND', 'AI receipt reading is not available here');
  };

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/receipt-ai',
      tags: ['Sessions'],
      summary: 'Turn AI receipt reading on or off (MUT-1013)',
      description:
        'On records your consent with its time and the current consent version, in every profile’s audit log (`user.receipt_ai_changed`); off clears it. ' +
        'Needs a plan with AI reads (Starter, Solo, Business or Firm) on one of your profiles (403 PLAN_REQUIRED; turning off always works), and since 1.299.0-mut1253 your yes to the current ' +
        '`receipt_ai` agreement (PUT /v1/me/consents/receipt_ai; 409 AI_AGREEMENT_REQUIRED without it, nothing changed, nothing read). The first time it is on, your To-review receipts ' +
        'from the last 30 days that still miss date, total or vendor are read once, up to the remaining AI reads of each profile’s plan. From the review’s offer, ' +
        '`readFirst` names your own To-review receipt to read first (404 otherwise). Since 1.456.0-mut1647, `at` and `approach` go in the audit row; a yes whose `approach` is the ask due now (`receiptAi.ask`) records it answered, and off from Settings keeps the ask quiet 30 days. Idempotent, so no Idempotency-Key. 404 where AI reading is off on this server. ' +
        'Additive since 1.232.0-mut1013.',
      security: PERSON,
      request: { body: { required: true, content: { 'application/json': { schema: SetReceiptAiRequestSchema } } } },
      responses: {
        200: { description: 'AI receipt reading now, as /v1/me reports it', content: { 'application/json': { schema: ReceiptAiSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PLAN_REQUIRED, PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: AI reading is off here, or `readFirst` is not your To-review receipt'),
        409: errorResponse('AI_AGREEMENT_REQUIRED: no yes to the current `receipt_ai` agreement (MUT-1253)'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      requireOn(c.get('receiptAi'));
      const { user } = c.get('identity');
      const now = c.get('now')();
      const body = c.req.valid('json');
      await setReceiptAi({ sessionStore, store, requester: options.requester }, { userId: user.id, on: body.on, readFirst: body.readFirst, at: body.at, approach: body.approach, requestId: c.get('requestId'), now, billingGate: c.get('billingGate') === true });
      return c.json(await receiptAiViewFor(store, user.id, now, true), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/receipt-ai/offer-dismissed',
      tags: ['Sessions'],
      summary: 'Answer the review’s AI offer "Not now" (MUT-1013)',
      description:
        'Since 1.456.0-mut1647 the offer is approach (b) of the AI reading ask: this records Not now on it while `review` is the ask due (one of the 3 asks a year), and changes nothing otherwise. The switch under You still turns it on. ' +
        'Idempotent, so no Idempotency-Key; no audit row. 404 where AI reading is off on this server. Additive since 1.232.0-mut1013.',
      security: PERSON,
      responses: {
        200: { description: 'AI receipt reading now', content: { 'application/json': { schema: ReceiptAiSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: AI reading is off here'),
      },
    }),
    async (c) => {
      requireOn(c.get('receiptAi'));
      const { user } = c.get('identity');
      const now = c.get('now')();
      await dismissReceiptAiOffer({ sessionStore, store }, user.id, now);
      return c.json(await receiptAiViewFor(store, user.id, now, true), 200);
    },
  );

  return app;
}
