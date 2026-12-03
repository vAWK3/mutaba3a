import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { resolveReminderPrefs } from '../reminders/prefs.js';
import { ErrorEnvelopeSchema, ReminderPrefsSchema, UpdateReminderPrefsRequestSchema } from '../schemas.js';

/**
 * MUT-603 (plan TD-5): the person's reminder preferences, on the server so the portal mirrors every phone switch.
 * Kinds on or off, the best time (learn, or a fixed part of the day), days off. Per person, across profiles.
 *
 *   GET /v1/me/reminders
 *   PUT /v1/me/reminders   only the fields named change
 */
export const ME_REMINDERS_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/reminders', 'PUT /v1/me/reminders']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function meReminderRoutes(options: { store: LedgerStore }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/reminders',
      tags: ['Reminders'],
      summary: 'Your reminder preferences (MUT-603)',
      description: 'Defaults until changed: every kind on, best time learn, no days off. Additive since 1.244.0-mut603.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The preferences', content: { 'application/json': { schema: ReminderPrefsSchema } } },
        401: errorResponse('No valid session'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      return c.json(resolveReminderPrefs(await store.reminders.prefsOf(user.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/reminders',
      tags: ['Reminders'],
      summary: 'Change your reminder preferences (MUT-603)',
      description: 'Only the fields named change; a kind not named keeps its switch. Additive since 1.244.0-mut603.',
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: UpdateReminderPrefsRequestSchema } } } },
      responses: {
        200: { description: 'The preferences now', content: { 'application/json': { schema: ReminderPrefsSchema } } },
        401: errorResponse('No valid session'),
        422: errorResponse('Validation failed'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const prefs = await store.reminders.updatePrefs({ userId: user.id, patch: c.req.valid('json'), at: c.get('now')() });
      if (!prefs) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json(prefs, 200);
    },
  );

  return app;
}
