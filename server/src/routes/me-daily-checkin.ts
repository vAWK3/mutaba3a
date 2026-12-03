import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { promptPolicy, promptView, resolvePrompt } from '../prompts/policy.js';
import { REMINDERS_OFF, type ReminderServerSettings } from '../reminders/settings.js';
import { DEFAULT_CHECKIN_TIMEZONE, mergeDailyCheckin, resolveDailyCheckin } from '../reminders/daily-checkin.js';
import { DailyCheckinPrefsSchema, ErrorEnvelopeSchema, UpdateDailyCheckinRequestSchema } from '../schemas.js';

/**
 * MUT-1002 (ADR-385): the person's daily check-in, "Anything to log from today?". Push and email are their own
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

export function meDailyCheckinRoutes(options: { store: LedgerStore; reminders?: ReminderServerSettings }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const enabled = (options.reminders ?? REMINDERS_OFF).dailyCheckin;
  const app = new OpenAPIHono<AppEnv>();
  /** MUT-1004: the portal's one-time offer: offered here, nothing on yet (either channel), the soft ask due, and 3 days with an expense. */
  const offerDue = async (userId: string, prefs: { push: boolean; email: boolean }, now: Date): Promise<boolean> => {
    if (!enabled || prefs.push || prefs.email) return false;
    const policy = promptPolicy('dailyCheckin')!;
    if (!promptView(resolvePrompt(await store.reminders.userPromptsOf(userId), 'dailyCheckin'), policy, now).due) return false;
    return store.dailyCheckin.expenseDaysAtLeast(userId, 3);
  };
  const fallbackOf = async (userId: string) => (await store.dailyCheckin.fallbackTimezoneOf(userId)) ?? DEFAULT_CHECKIN_TIMEZONE;

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/reminders/daily-checkin',
      tags: ['Reminders'],
      summary: 'Your daily check-in (MUT-1002)',
      description: 'Defaults: push and email off, 19:30, Sunday to Thursday, the personal profile’s zone. Additive since 1.249.0-mut1002. MUT-1004 (since 1.255.0): also `enabled` (the operator’s DAILY_CHECKIN_ENABLED) and `phones` (live phones) and `offerDue` (show the portal\'s one-time offer).',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The check-in', content: { 'application/json': { schema: DailyCheckinPrefsSchema } } },
        401: errorResponse('No valid session'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const now = c.get('now')();
      const phones = await store.pushDevices.countLive(user.id, now);
      const prefs = resolveDailyCheckin(await store.reminders.prefsOf(user.id), await fallbackOf(user.id));
      return c.json({ ...prefs, enabled, phones, offerDue: await offerDue(user.id, prefs, now) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/reminders/daily-checkin',
      tags: ['Reminders'],
      summary: 'Change your daily check-in (MUT-1002)',
      description: 'Only the fields named change. `time` is 17:00 to 20:30 in 30-minute steps; `days` are the weekdays it comes on; `timezone` an IANA zone. Additive since 1.249.0-mut1002.',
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
      const phones = await store.pushDevices.countLive(user.id, c.get('now')());
      const resolved = resolveDailyCheckin(stored, fallback);
      return c.json({ ...resolved, enabled, phones, offerDue: await offerDue(user.id, resolved, c.get('now')()) }, 200);
    },
  );

  return app;
}
