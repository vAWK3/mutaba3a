import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { consentEntry } from '../consent/catalog.js';
import { answerConsent, consentStatesFor } from '../consent/view.js';
import { identityIdempotent } from '../idempotency.js';
import type { LedgerStore } from '../repositories/ports.js';
import { AnswerConsentRequestSchema, ConsentCountedSchema, ConsentListSchema, ConsentStateSchema, ErrorEnvelopeSchema } from '../schemas.js';
import { PERSON } from './security.js';
import { channelOfSession, recordConsentAnswer } from '../moments/ledger.js';

/**
 * MUT-1112 (epic MUT-1110, ADR-386): a person's consents.
 *
 *   GET /v1/me/consents               each person-scope consent: current version, the person's answer, whether to ask
 *   PUT /v1/me/consents/{consentId}   one answer: kept with the account (person scope) or only counted (device scope)
 *
 * Person-level, the person's own session or phone token only (PERSON): never Malafat's delegated token, an API key or
 * an MCP agent. A consent is the person's own act, so nobody answers it for them.
 */
export const CONSENT_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/consents', 'PUT /v1/me/consents/:consentId']);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

const ConsentIdParamSchema = z.object({
  consentId: z
    .string()
    .min(1)
    .max(48)
    .openapi({ param: { name: 'consentId', in: 'path' }, example: 'usage_analytics' }),
});

/** A device-scope answer counts once per Idempotency-Key (required there); a person-scope answer is idempotent by itself. */
function idempotentForDeviceScope(store: LedgerStore): MiddlewareHandler<AppEnv> {
  const claim = identityIdempotent(store, 'consents.answer');
  return async (c, next) => (consentEntry(c.req.param('consentId') ?? '')?.scope === 'device' ? claim(c, next) : next());
}

export function consentRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/consents',
      tags: ['Sessions'],
      summary: 'Your consents: each one’s current version, your answer and whether to ask you (MUT-1112)',
      description:
        'Every person-scope consent of the catalog, in catalog order. `answer` is your latest answer under any version (null when never answered); `ask` says whether a client asks you now. ' +
        'A yes is never asked again; a "no" given to the ask under an older version is asked once more; a "no" from Settings or You, or under the current version, is final. ' +
        'GET /v1/me carries the same list as `consents`. Additive since 1.250.0-mut1112.',
      security: PERSON,
      responses: {
        200: { description: 'Your consents', content: { 'application/json': { schema: ConsentListSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      return c.json({ consents: await consentStatesFor(store, user.id) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/consents/{consentId}',
      tags: ['Sessions'],
      summary: 'Answer a consent (MUT-1112)',
      description:
        'Person scope (`usage_analytics`, `receipt_ai`): your answer is kept with your account, so your other devices and your next sign-in read it; the latest answer wins. ' +
        '`source: legacy` is a version-1 answer a device kept from before, sent once: kept only when you have no answer yet. Answers 200 with the consent as GET /v1/me/consents shows it. ' +
        'Repeating the same answer changes nothing, so no Idempotency-Key. ' +
        'Device scope (`notifications_desk`, `notifications_reminders`): nothing about you is stored; needs an Idempotency-Key (a retry replays the first answer); answers 202 with whether it was counted. ' +
        'Either way, an answer to the ask (`source: prompt`) adds one to an anonymous count per consent, version, surface and answer (no person, no time), once per new or changed answer. ' +
        '404 for an unknown consent; 422 for a version that is neither current nor in its history, a surface the consent is not asked on, or a legacy answer to a device-scope consent. Additive since 1.250.0-mut1112.',
      security: PERSON,
      middleware: [idempotentForDeviceScope(store)] as const,
      request: {
        params: ConsentIdParamSchema,
        headers: z.object({ 'idempotency-key': z.string().min(8).max(128).optional().openapi({ description: 'Required for a device-scope consent.' }) }),
        body: { required: true, content: { 'application/json': { schema: AnswerConsentRequestSchema } } },
      },
      responses: {
        200: { description: 'The consent now (person scope)', content: { 'application/json': { schema: ConsentStateSchema } } },
        202: { description: 'Taken in (device scope): nothing about you is kept', content: { 'application/json': { schema: ConsentCountedSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: no such consent'),
        409: errorResponse('OPERATION_IN_PROGRESS: the same Idempotency-Key is still running'),
        422: errorResponse('VALIDATION_FAILED, IDEMPOTENCY_KEY_REQUIRED or IDEMPOTENCY_KEY_REUSED'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { consentId } = c.req.valid('param');
      const answer = c.req.valid('json');
      const at = c.get('now')();
      const state = await answerConsent(store, { userId: user.id, consentId, answer, at });
      // MUT-1224: an answer to the ask is a show (and, person scope, an answer) in the moments ledger. Settings changes are not moments.
      const session = c.get('identity').session;
      if (answer.source === 'prompt' && session) {
        await recordConsentAnswer(store, { userId: user.id, consentId, version: answer.version, choice: answer.choice, deviceScope: state === null, channel: channelOfSession(session), at });
      }
      // A JSON 202, not a 204: an Idempotency-Key replay answers with the stored body as JSON.
      return state ? c.json(state, 200) : c.json({ id: consentId, counted: answer.source === 'prompt' }, 202);
    },
  );

  return app;
}
