import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { DEFAULT_CHECKIN_TIMEZONE, mergeDailyCheckin, resolveDailyCheckin } from '../reminders/daily-checkin.js';
import { DailyCheckinPrefsSchema, ErrorEnvelopeSchema, UpdateDailyCheckinRequestSchema } from '../schemas.js';

/**
 * MUT-1002 (ADR-384): the person's daily check-in, "Anything to log from today?". Push and email are their own
 * switches, both off until the person turns one on; the time (17:00–20:30, half hours) and the days are in the
 * person's zone (the phone sends its own; until then the personal profile's).
 *
 *   GET /v1/me/reminders/daily-checkin
 *   PUT /v1/me/reminders/daily-checkin   only the fields named change
 *
 * The offer's soft ask is the `dailyCheckin` prompt (POST /v1/me/prompts/dailyCheckin/answer).
 */
export const ME_DAILY_CHECKIN_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/reminders/daily-checkin', 'PUT /v1/me/reminders/daily-checkin']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function meDailyCheckinRoutes(options: { store: LedgerStore }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const app = new OpenAPIHono<AppEnv>();
  const fallbackOf = async (userId: string) => (await store.dailyCheckin.fallbackTimezoneOf(userId)) ?? DEFAULT_CHECKIN_TIMEZONE;

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/reminders/daily-checkin',
      tags: ['Reminders'],
      summary: 'Your daily check-in (MUT-1002)',
      description: 'Defaults: push and email off, 19:30, Sunday to Thursday, the personal profile’s zone. Additive since 1.244.0-mut1002.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The check-in', content: { 'application/json': { schema: DailyCheckinPrefsSchema } } },
        401: errorResponse('No valid session'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      return c.json(resolveDailyCheckin(await store.reminders.prefsOf(user.id), await fallbackOf(user.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/reminders/daily-checkin',
      tags: ['Reminders'],
      summary: 'Change your daily check-in (MUT-1002)',
      description: 'Only the fields named change. `time` is 17:00 to 20:30 in 30-minute steps; `days` are the weekdays it comes on; `timezone` an IANA zone. Additive since 1.244.0-mut1002.',
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: UpdateDailyCheckinRequestSchema } } } },
      responses: {
        200: { description: 'The check-in now', content: { 'application/json': { schema: DailyCheckinPrefsSchema } } },
        401: errorResponse('No valid session'),
        422: errorResponse('Validation failed'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const patch = c.req.valid('json');
      const fallback = await fallbackOf(user.id);
      const stored = await store.reminders.updatePrefsRaw({ userId: user.id, apply: (current) => mergeDailyCheckin(current, patch, fallback), at: c.get('now')() });
      if (!stored) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json(resolveDailyCheckin(stored, fallback), 200);
    },
  );

  return app;
}
