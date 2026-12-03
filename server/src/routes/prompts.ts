import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { ownedProfileOf } from '../personal-profile.js';
import { promptPolicy, promptView, resolvePrompt, type PromptScope } from '../prompts/policy.js';
import type { LedgerStore } from '../repositories/ports.js';
import { AnswerPromptRequestSchema, ErrorEnvelopeSchema, ProfilePromptKeyParamSchema, PromptKeyParamSchema, PromptStateSchema } from '../schemas.js';
import { z } from '@hono/zod-openapi';

/**
 * MUT-603 (ADR-383): one place where phone and portal answer a soft ask, so its limits hold across both.
 *
 *   GET  /v1/me/prompts                                 the person's asks (notifications, dailyCheckin, and any answered)
 *   POST /v1/me/prompts/{key}/answer                     notifications · dailyCheckin · backoff.<kind> · feature.<id>
 *   POST /v1/profiles/{profileId}/prompts/{key}/answer   rhythm · inviteAccountant (owners and co-owners)
 *
 * The profile's asks are read on GET /v1/profiles/{profileId}/period-status. An unknown key, or one of the other
 * scope, is 404; an answer the key doesn't take is 422.
 */
export const PROMPT_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/prompts', 'POST /v1/me/prompts/:key/answer', 'POST /v1/profiles/:profileId/prompts/:key/answer']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
/** The person's asks GET always lists, answered or not. */
const USER_KEYS = ['notifications', 'dailyCheckin'] as const;

export const UserPromptsResponseSchema = z.object({ prompts: z.record(z.string(), PromptStateSchema) }).openapi('UserPromptsResponse');

function policyFor(key: string, scope: PromptScope) {
  const policy = promptPolicy(key);
  if (!policy || policy.scope !== scope) throw new ApiError('NOT_FOUND', 'No such prompt');
  return policy;
}

export function promptRoutes(options: { store: LedgerStore }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/prompts',
      tags: ['Reminders'],
      summary: 'Your soft asks and whether each is due (MUT-603)',
      description: 'Always lists notifications and dailyCheckin; other keys (backoff.<kind>, feature.<id>) once answered. Additive since 1.243.0-mut603.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The asks', content: { 'application/json': { schema: UserPromptsResponseSchema } } },
        401: errorResponse('No valid session'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const now = c.get('now')();
      const stored = await store.reminders.userPromptsOf(user.id);
      const keys = new Set<string>([...USER_KEYS, ...Object.keys(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {})]);
      const prompts: Record<string, ReturnType<typeof promptView>> = {};
      for (const key of keys) {
        const policy = promptPolicy(key);
        if (policy?.scope === 'user') prompts[key] = promptView(resolvePrompt(stored, key), policy, now);
      }
      return c.json({ prompts }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/prompts/{key}/answer',
      tags: ['Reminders'],
      summary: 'Answer one of your soft asks (MUT-603)',
      description:
        'notifications and dailyCheckin: later hides it 14 days, at most 3 answers; accept or stop ends it. backoff.<period|receipts|bankTexts|quietDays|owed>: keep, fewer or turn_off. feature.<id>: later hides it 30 days, at most 3. An answer to an ask that is not due changes nothing. Additive since 1.243.0-mut603.',
      security: SESSION_ONLY,
      request: { params: PromptKeyParamSchema, body: { required: true, content: { 'application/json': { schema: AnswerPromptRequestSchema } } } },
      responses: {
        200: { description: 'The ask now', content: { 'application/json': { schema: PromptStateSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('No such ask'),
        422: errorResponse('VALIDATION_FAILED: this ask does not take that answer'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const { key } = c.req.valid('param');
      const { answer } = c.req.valid('json');
      const policy = policyFor(key, 'user');
      if (!policy.answers.includes(answer)) throw new ApiError('VALIDATION_FAILED', 'This ask does not take that answer', { key, answer });
      const now = c.get('now')();
      const state = await store.reminders.answerUserPrompt({ userId: user.id, key, policy, answer, at: now });
      if (!state) throw new ApiError('NOT_FOUND', 'No such ask');
      return c.json(promptView(state, policy, now), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/prompts/{key}/answer',
      tags: ['Reminders'],
      summary: 'Answer one of this profile’s soft asks (MUT-603)',
      description:
        'rhythm: later hides it 30 days, at most 3 answers; accept (answered) or stop ends it. inviteAccountant: offered at most 3 times; later hides it 30 days; stop ("I don’t have an accountant") or accept ends it for good. Owners and co-owners. Additive since 1.243.0-mut603.',
      security: SESSION_ONLY,
      request: { params: ProfilePromptKeyParamSchema, body: { required: true, content: { 'application/json': { schema: AnswerPromptRequestSchema } } } },
      responses: {
        200: { description: 'The ask now', content: { 'application/json': { schema: PromptStateSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile for you, or no such ask'),
        422: errorResponse('VALIDATION_FAILED: this ask does not take that answer'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const { profileId, key } = c.req.valid('param');
      const { answer } = c.req.valid('json');
      const organization = await ownedProfileOf(store, user.id, profileId);
      const policy = policyFor(key, 'profile');
      if (!policy.answers.includes(answer)) throw new ApiError('VALIDATION_FAILED', 'This ask does not take that answer', { key, answer });
      const now = c.get('now')();
      const state = await store.reminders.answerProfilePrompt({
        organizationId: organization.id,
        key,
        policy,
        answer,
        at: now,
        audit: [{ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'prompt.answered', entityType: 'organization', entityId: organization.id, metadata: { key, answer }, requestId: c.get('requestId') }],
      });
      if (!state) throw new ApiError('NOT_FOUND', 'No such ask');
      return c.json(promptView(state, policy, now), 200);
    },
  );

  return app;
}
