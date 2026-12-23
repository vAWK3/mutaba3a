import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { ServerEvents } from '../analytics/server-events.js';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { clientSurfaceOf, emitMarketingEmailChanged, marketingEmailRow } from '../consent/marketing-email.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { momentEntry } from '../moments/catalog.js';
import { channelOfSession, ledgerRow, recordQuietly, serverEventId } from '../moments/ledger.js';
import { MARKETING_ASK_MOMENT_ID, type MarketingAskStep } from '../prompts/marketing-email-ask.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, MarketingEmailAskRequestSchema, MarketingEmailAskResponseSchema } from '../schemas.js';

/**
 * MUT-2381 (ADR-724 addendum): the one more ask after a self-service sign-up. GET /v1/me says when it is due
 * (`marketingEmailAsk`); the client reports here that it was shown and what the person tapped.
 */
export const MARKETING_ASK_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['POST /v1/me/marketing-email-ask']);

const EVENT_STEP: Readonly<Record<MarketingAskStep, string>> = { shown: 'shown', accept: 'accepted', decline: 'declined' };
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function marketingEmailAskRoutes(options: { store: LedgerStore; serverEvents: ServerEvents; logger: Logger }): OpenAPIHono<AppEnv> {
  const { store, serverEvents, logger } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/marketing-email-ask',
      tags: ['Reminders'],
      summary: 'Report a step of the marketing-email ask after sign-up (MUT-2381)',
      description:
        'For the ask GET /v1/me `marketingEmailAsk` says is due. `shown` when the screen appears; `accept` or `decline` for the tap. Any step ends the ask for good on every device, and the first answer stands: a repeat, or another answer later, changes nothing. ' +
        '`accept` records the person’s yes only while their latest answer is still the no they left at sign-up; `shown` and `decline` record no consent. The server writes the moments ledger row itself, so do not report this moment to POST /v1/me/moments/events. Additive since 1.520.0-mut2381.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: MarketingEmailAskRequestSchema } } } },
      responses: {
        200: { description: 'Whether marketing email is on now', content: { 'application/json': { schema: MarketingEmailAskResponseSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED, or CROSS_SITE_REQUEST'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { user, session } = personSession(c);
      const { step } = c.req.valid('json');
      const at = c.get('now')();
      const change = { on: true, source: 'signup_ask' as const, surface: clientSurfaceOf(c.req.header('x-app-platform')), at };
      const taken = await store.reminders.takeMarketingAsk({ userId: user.id, step, at, change: marketingEmailRow(change) });
      if (!taken) throw new ApiError('NOT_FOUND', 'No such person');
      if (taken.counted) serverEvents.emit('marketing_ask', { step: EVENT_STEP[step], surface: change.surface });
      if (taken.recorded) emitMarketingEmailChanged(serverEvents, change);
      // One row per person, whichever step arrives first; the id makes a retry a duplicate.
      const entry = momentEntry(MARKETING_ASK_MOMENT_ID);
      if (taken.spent && entry) await recordQuietly(store, [ledgerRow({ userId: user.id, entry, kind: 'shown', channel: channelOfSession(session), at, clientEventId: serverEventId('marketing-ask', user.id) })], logger);
      return c.json({ marketingEmail: taken.marketingEmail }, 200);
    },
  );
  return app;
}
