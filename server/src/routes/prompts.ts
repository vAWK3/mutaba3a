import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { ownedProfileOf } from '../personal-profile.js';
import { getStartedFactsOf } from '../get-started/facts.js';
import { getStartedSteps } from '../get-started/steps.js';
import { featurePromptsOpen, nextFeaturePrompt } from '../prompts/feature-catalog.js';
import { featureCountsOf, ladderOf } from '../prompts/feature-facts.js';
import { resolveReminderPrefs } from '../reminders/prefs.js';
import { promptPolicy, promptView, resolvePrompt, takesAnswer, type PromptScope } from '../prompts/policy.js';
import { MARKETING_ASK_KEY } from '../prompts/marketing-email-ask.js';
import { momentOfApproach, RECEIPT_AI_ASK_KEY } from '../prompts/receipt-ai-ask.js';
import { receiptAiAskFor } from '../receipts/ai/view.js';
import type { LedgerStore } from '../repositories/ports.js';
import { AnswerPromptRequestSchema, ErrorEnvelopeSchema, NextPromptQuerySchema, NextPromptResponseSchema, ProfilePromptKeyParamSchema, PromptKeyParamSchema, PromptStateSchema } from '../schemas.js';
import { z } from '@hono/zod-openapi';
import { channelOfSession, recordLegacyPromptAnswer } from '../moments/ledger.js';
import { ladderOf as settingsLadder, MOMENTS_OFF, type MomentsServerSettings } from '../moments/settings.js';
import { MomentSwitchCache } from '../moments/switches.js';
import { legacyPromptAllowed } from './moments.js';

/**
 * MUT-603 (ADR-383): one place where phone and portal answer a soft ask, so its limits hold across both.
 *
 *   GET  /v1/me/prompts                                 the person's asks (notifications, dailyCheckin, and any answered)
 *   GET  /v1/me/prompts/next?surface=…                  the one feature prompt to offer now, or null (MUT-611, ADR-384)
 *   POST /v1/me/prompts/{key}/answer                     notifications · dailyCheckin · backoff.<kind> · feature.<id> · receiptAi (MUT-1647: with `approach`)
 *   POST /v1/profiles/{profileId}/prompts/{key}/answer   rhythm · inviteAccountant (owners and co-owners)
 *
 * The profile's asks are read on GET /v1/profiles/{profileId}/period-status. An unknown key, or one of the other
 * scope, is 404; an answer the key doesn't take is 422.
 */
export const PROMPT_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/prompts', 'GET /v1/me/prompts/next', 'POST /v1/me/prompts/:key/answer', 'POST /v1/profiles/:profileId/prompts/:key/answer']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
/** The person's asks GET always lists, answered or not. */
const USER_KEYS = ['notifications', 'dailyCheckin'] as const;

export const UserPromptsResponseSchema = z.object({ prompts: z.record(z.string(), PromptStateSchema) }).openapi('UserPromptsResponse');

function policyFor(key: string, scope: PromptScope) {
  const policy = promptPolicy(key);
  // MUT-2381: the marketing-email ask has its own route, which records the consent; a yes here would record none.
  if (!policy || policy.scope !== scope || key === MARKETING_ASK_KEY) throw new ApiError('NOT_FOUND', 'No such prompt');
  return policy;
}

export function promptRoutes(options: { store: LedgerStore; taxEnvironment?: string | null; moments?: MomentsServerSettings; momentSwitches?: MomentSwitchCache }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const moments = options.moments ?? MOMENTS_OFF;
  const momentSwitches = options.momentSwitches ?? new MomentSwitchCache();
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/prompts',
      tags: ['Reminders'],
      summary: 'Your soft asks and whether each is due (MUT-603)',
      description: 'Always lists notifications and dailyCheckin; other keys (backoff.<kind>, feature.<id>) once answered. Additive since 1.244.0-mut603.',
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
        if (policy?.scope === 'user' && key !== MARKETING_ASK_KEY) prompts[key] = promptView(resolvePrompt(stored, key), policy, now);
      }
      return c.json({ prompts }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/prompts/next',
      tags: ['Reminders'],
      summary: 'The one feature prompt to offer now (MUT-611)',
      description:
        'At most one prompt, or `{ prompt: null }`. Offered only while the Tips switch (GET /v1/me/reminders `tips`) is on, no feature prompt was answered in the last 14 days, the prompt’s own key is still due ' +
        '(Not now = answer `stop`, Show me how = `accept`, each ends it; `later` hides it 30 days, at most 3 answers), it is not a step the Get started card is showing, and `surface` matches. The first eligible in catalog order wins (with MOMENTS_ENGINE on, the feature ladder picks instead: the first unlocked feature not yet used, MUT-1229): ' +
        '`scan` (5 or more expenses without a receipt in the current period of the profiles you own; portal and phone), `bankTexts` (3 or more expenses typed in by hand in 30 days and none shared in; phone), ' +
        '`portal` (the phone sends periodReviewedOnPhone=true; phone). Counts only; no copy: clients render the copy deck’s tips.* keys. `guideId` is set only when a guide with that id exists. ' +
        '`inAppCaptures` is accepted and ignored. Additive since 1.259.0-mut611.',
      security: SESSION_ONLY,
      request: { query: NextPromptQuerySchema },
      responses: {
        200: { description: 'The prompt, or null', content: { 'application/json': { schema: NextPromptResponseSchema } } },
        401: errorResponse('No valid session'),
        422: errorResponse('VALIDATION_FAILED: surface missing or unknown'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const query = c.req.valid('query');
      const now = c.get('now')();
      const [stored, prefs] = await Promise.all([store.reminders.userPromptsOf(user.id), store.reminders.prefsOf(user.id)]);
      const gate = { tipsOn: resolveReminderPrefs(prefs).tips, stored, now };
      if (!featurePromptsOpen(gate)) return c.json({ prompt: null }, 200);
      const periodReviewedOnPhone = query.periodReviewedOnPhone === 'true';
      // MUT-1229: under the moments engine the feature ladder picks (first unlocked, not yet used); off, catalog order.
      const [counts, started, me, ladder] = await Promise.all([
        featureCountsOf(store, user.id, now),
        getStartedFactsOf({ store, userId: user.id, now, invoicingForAll: c.get('invoicingForAll'), agentAccessForAll: c.get('agentAccessForAll'), taxEnvironment: options.taxEnvironment ?? null }),
        store.users.getById(user.id),
        moments.engine ? ladderOf(store, user.id, now, { rungs: settingsLadder(moments), periodReviewedOnPhone }) : undefined,
      ]);
      const steps = getStartedSteps(started);
      // The card is showing only while the person has not hidden it and a step is left (the portal's and the phone's rule).
      const cardSteps = me?.getStartedDismissedAt || steps.every((s) => s.done) ? [] : steps;
      const prompt = nextFeaturePrompt({
        surface: query.surface,
        ...gate,
        cardSteps,
        steps,
        facts: { ...counts, periodReviewedOnPhone },
        ...(ladder ? { ladder } : {}),
      });
      // MUT-1224: under the moments engine an old app's feature prompt spends the shared budget too: held back when its
      // moment is switched off or the budget refuses a discovery moment now.
      if (prompt && moments.engine) {
        const allowed = await legacyPromptAllowed({ store, userId: user.id, promptKey: prompt.key, surface: query.surface, settings: moments, switches: momentSwitches, now, tipsLevel: resolveReminderPrefs(prefs).tipsLevel });
        if (!allowed) return c.json({ prompt: null }, 200);
      }
      return c.json({ prompt }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/prompts/{key}/answer',
      tags: ['Reminders'],
      summary: 'Answer one of your soft asks (MUT-603)',
      description:
        'receiptAi (MUT-1647, since 1.456.0-mut1647): later or accept with `approach`, which must be the ask due now (GET /v1/me `receiptAi.ask`; 409 ASK_NOT_DUE otherwise); one of 3 asks in 12 months. notifications and dailyCheckin: later hides it 14 days, at most 3 answers; accept or stop ends it. backoff.<period|receipts|bankTexts|quietDays|owed|streak>: keep, fewer or turn_off. feature.<id>: later hides it 30 days, at most 3. emptyGuide.<income|expenses|customers|bills|reports>: stop hides the empty page’s guide row for good, undo brings it back (MUT-1432). An answer to an ask that is not due changes nothing. Additive since 1.244.0-mut603.',
      security: SESSION_ONLY,
      request: { params: PromptKeyParamSchema, body: { required: true, content: { 'application/json': { schema: AnswerPromptRequestSchema } } } },
      responses: {
        200: { description: 'The ask now', content: { 'application/json': { schema: PromptStateSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('No such ask'),
        409: errorResponse('ASK_NOT_DUE: receiptAi only, the approach answered is not the one due now (nothing spent)'),
        422: errorResponse('VALIDATION_FAILED: this ask does not take that answer'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const { key } = c.req.valid('param');
      const { answer, approach } = c.req.valid('json');
      const policy = policyFor(key, 'user');
      if (!takesAnswer(policy, answer)) throw new ApiError('VALIDATION_FAILED', 'This ask does not take that answer', { key, answer });
      const now = c.get('now')();
      // MUT-1647: the AI reading ask takes later or accept for the approach due now; turn_off comes from the switch only.
      if (key === RECEIPT_AI_ASK_KEY) {
        if (answer !== 'later' && answer !== 'accept') throw new ApiError('VALIDATION_FAILED', 'This ask does not take that answer', { key, answer });
        if (!approach) throw new ApiError('VALIDATION_FAILED', 'receiptAi needs the approach answered', { field: 'approach' });
        if ((await receiptAiAskFor(store, user.id, now, c.get('receiptAi'))) !== approach) throw new ApiError('ASK_NOT_DUE', 'That ask is not the one due now', { approach });
      }
      const state = await store.reminders.answerUserPrompt({ userId: user.id, key, policy, answer, at: now, ...(key === RECEIPT_AI_ASK_KEY && approach ? { approach } : {}) });
      if (!state) throw new ApiError('NOT_FOUND', 'No such ask');
      // MUT-1224: an old app's answer is a show and an answer in the moments ledger, so it counts against the budget.
      await recordLegacyPromptAnswer(store, { userId: user.id, key, answer, channel: channelOfSession(personSession(c).session), at: now, ...(key === RECEIPT_AI_ASK_KEY && approach ? { momentId: momentOfApproach(approach) } : {}) });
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
        'rhythm: later hides it 30 days, at most 3 answers; accept (answered) or stop ends it. inviteAccountant: offered at most 3 times; later hides it 30 days; stop ("I don’t have an accountant") or accept ends it for good. Owners and co-owners. Additive since 1.244.0-mut603.',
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
      if (!takesAnswer(policy, answer)) throw new ApiError('VALIDATION_FAILED', 'This ask does not take that answer', { key, answer });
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
      await recordLegacyPromptAnswer(store, { userId: user.id, key, answer, channel: channelOfSession(personSession(c).session), at: now, profileId: organization.id });
      return c.json(promptView(state, policy, now), 200);
    },
  );

  return app;
}
