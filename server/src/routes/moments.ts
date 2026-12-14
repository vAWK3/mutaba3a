import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { budgetLeft, BUDGET_WINDOW_DAYS, LEDGER_LOOKBACK_DAYS, spendsPush, type BudgetEvent, type TipsLevel } from '../moments/budget.js';
import { momentEntry, MOMENTS_CATALOG, type MomentEntry } from '../moments/catalog.js';
import { chooseMoment, type MomentSlot, type SessionEntry } from '../moments/choose.js';
import { eligibleMoments } from '../moments/eligibility.js';
import { holdoutRow, inHoldout } from '../moments/holdout.js';
import { learnedOf } from '../moments/learned.js';
import { clampEventTime, ledgerRow, serverEventId } from '../moments/ledger.js';
import { holdoutOf, ladderOf, MOMENTS_OFF, type MomentsServerSettings } from '../moments/settings.js';
import { MomentSwitchCache } from '../moments/switches.js';
import { ownedProfileOf } from '../personal-profile.js';
import { featurePromptsOpen, nextFeaturePrompt, featureKey, type FeaturePrompt } from '../prompts/feature-catalog.js';
import { featureCountsOf } from '../prompts/feature-facts.js';
import { PROMPT_ANSWERS, promptPolicy, takesAnswer, type PromptAnswer } from '../prompts/policy.js';
import { approachOfMoment } from '../prompts/receipt-ai-ask.js';
import { getStartedFactsOf } from '../get-started/facts.js';
import { getStartedSteps } from '../get-started/steps.js';
import { resolveReminderPrefs } from '../reminders/prefs.js';
import type { LedgerStore, MomentEventRecord } from '../repositories/ports.js';
import {
  ErrorEnvelopeSchema,
  MomentEventsRequestSchema,
  MomentEventsResponseSchema,
  MomentsNextQuerySchema,
  MomentsNextResponseSchema,
  PushPlanQuerySchema,
  PushPlanResponseSchema,
} from '../schemas.js';
import { PERSON } from './security.js';

/**
 * MUT-1224 (epic MUT-1222, ADR-441, ADR-442): the moments arbiter both clients ask.
 *
 *   GET  /v1/me/moments/next        at most one moment to show now, the offline allowance, the Tips level, switches off
 *   POST /v1/me/moments/events      shown / answered / sent / opened / goal / suppressed rows (≤50; idempotent per id)
 *   GET  /v1/me/moments/push-plan   what the phone's push planner may spend (MUT-1228)
 *
 * The person's own session or phone token only (PERSON): a moment is shown to a person, never to an API key or agent.
 * Clients choose when (slot, entry); the server chooses which, keeps the budget and the ledger.
 */
export const MOMENT_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/moments/next', 'POST /v1/me/moments/events', 'GET /v1/me/moments/push-plan']);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const DAY_MS = 86_400_000;
const META_MAX_KEYS = 8;
/** MUT-1247: the catalog moment of an accountant message push (`push/service.ts`, `accountant-messages/dispatch.ts`). */
const ACCOUNTANT_PUSH = 'push.accountant_message';

export interface MomentRouteOptions {
  store: LedgerStore;
  settings?: MomentsServerSettings;
  switches?: MomentSwitchCache;
  taxEnvironment?: string | null;
}

const toBudgetEvents = (rows: readonly MomentEventRecord[]): BudgetEvent[] => rows.map((r) => ({ momentId: r.momentId, class: r.class, kind: r.kind, channel: r.channel, interrupting: r.interrupting, at: r.at, meta: r.meta, answer: r.answer }));

function momentView(entry: MomentEntry, profileId: string | null, prompt: FeaturePrompt | undefined) {
  const { source } = entry;
  return {
    id: entry.id,
    class: entry.class,
    interrupting: entry.interrupting,
    source: {
      kind: source.kind,
      ...(source.kind === 'prompt' ? { key: source.key, scope: source.scope } : {}),
      ...(source.kind === 'consent' ? { consentId: source.consentId } : {}),
      ...(source.kind === 'client' || source.kind === 'server' ? { detector: source.detector } : {}),
    },
    payload: {
      ...(source.kind === 'prompt' && source.scope === 'profile' && profileId ? { profileId } : {}),
      ...(prompt ? { guideId: prompt.guideId } : {}),
    },
  };
}

/** The legacy rule (MOMENTS_ENGINE off): the one feature prompt GET /v1/me/prompts/next would offer, as its moment. */
async function legacyFeatureMoment(store: LedgerStore, userId: string, input: { surface: 'phone' | 'portal'; tipsOn: boolean; stored: unknown; now: Date; periodReviewedOnPhone: boolean; invoicingForAll: boolean; agentAccessForAll: boolean; taxEnvironment: string | null }) {
  if (!featurePromptsOpen(input)) return null;
  const [counts, started, me] = await Promise.all([
    featureCountsOf(store, userId, input.now),
    getStartedFactsOf({ store, userId, now: input.now, invoicingForAll: input.invoicingForAll, agentAccessForAll: input.agentAccessForAll, taxEnvironment: input.taxEnvironment }),
    store.users.getById(userId),
  ]);
  const steps = getStartedSteps(started);
  const cardSteps = me?.getStartedDismissedAt || steps.every((s) => s.done) ? [] : steps;
  const prompt = nextFeaturePrompt({ surface: input.surface, tipsOn: input.tipsOn, stored: input.stored, now: input.now, cardSteps, steps, facts: { ...counts, periodReviewedOnPhone: input.periodReviewedOnPhone } });
  if (!prompt) return null;
  const entry = MOMENTS_CATALOG.moments.find((m) => m.source.kind === 'prompt' && m.source.key === featureKey(prompt.id));
  return entry ? { entry, prompt } : null;
}

export function momentRoutes(options: MomentRouteOptions): OpenAPIHono<AppEnv> {
  const { store } = options;
  const settings = options.settings ?? MOMENTS_OFF;
  const switches = options.switches ?? new MomentSwitchCache();
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/moments/next',
      tags: ['Reminders'],
      summary: 'The one moment to show now, and what the budget still allows (MUT-1224)',
      description:
        'At most one moment (`moment: null` when none): highest class first (required > consent > service > accountant > celebration > discovery > commercial), older first within a class. ' +
        'A moment shown on the phone counts on the portal and the other way round (one rolling-7-day ledger): 2 interrupting in-app and 3 pushes a week, at most 1 of each a day. ' +
        'Required moments come even when the budget is spent; consent, service and accountant spend it but are never refused; discovery and commercial use only what is left, scaled by the Tips level. ' +
        '`entry` other than app, or `slot` launch, returns only required moments. `exclude` lists ids the client cannot render now: they are skipped (no ledger row) and the next is chosen. Switched-off, done, expired and ineligible moments never come; `off` lists the switched-off ids. ' +
        '`allowance` is what the phone may spend offline until `validUntil` (24 h). Ids and counts only; clients render the copy deck. ' +
        'With MOMENTS_ENGINE off (`engine: false`) the moment is what GET /v1/me/prompts/next would offer. Additive since 1.300.0-mut1224; `exclude` since MUT-1226.',
      security: PERSON,
      request: { query: MomentsNextQuerySchema },
      responses: {
        200: { description: 'The moment, or null', content: { 'application/json': { schema: MomentsNextResponseSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const query = c.req.valid('query');
      const now = c.get('now')();
      const [rows, prefsStored, userPrompts, off, learned] = await Promise.all([
        store.moments.eventsOf(user.id, new Date(now.getTime() - LEDGER_LOOKBACK_DAYS * DAY_MS)),
        store.reminders.prefsOf(user.id),
        store.reminders.userPromptsOf(user.id),
        switches.off(store, now),
        learnedOf(store, settings, user.id, now),
      ]);
      const prefs = resolveReminderPrefs(prefsStored);
      const tipsLevel: TipsLevel = prefs.tipsLevel;
      const events = toBudgetEvents(rows);
      // MUT-1232 (ADR-444): stable per person, the same on every surface; holdout people get no discovery moments.
      const holdout = settings.engine && inHoldout(user.id, holdoutOf(settings));
      const excluded = new Set((query.exclude ?? '').split(',').filter((id) => id.length > 0));
      const periodReviewedOnPhone = query.periodReviewedOnPhone === 'true';
      const invoicingForAll = c.get('invoicingForAll');
      const agentAccessForAll = c.get('agentAccessForAll');
      const taxEnvironment = options.taxEnvironment ?? null;
      let profileId: string | null = null;
      if (query.profileId) {
        try {
          profileId = (await ownedProfileOf(store, user.id, query.profileId)).id;
        } catch {
          // A profile the person doesn't own: its asks are not theirs to answer; the rest still comes.
          profileId = null;
        }
      }

      if (!settings.engine) {
        const budget = budgetLeft(events, settings.budget, now);
        const legacy = await legacyFeatureMoment(store, user.id, { surface: query.surface, tipsOn: prefs.tips, stored: userPrompts, now, periodReviewedOnPhone, invoicingForAll, agentAccessForAll, taxEnvironment });
        const moment = legacy && !off.has(legacy.entry.id) && !excluded.has(legacy.entry.id) ? momentView(legacy.entry, null, legacy.prompt) : null;
        return c.json(
          { moment, allowance: { inApp: Math.min(1, budget.inApp.left), push: budget.push.left, validUntil: new Date(now.getTime() + DAY_MS).toISOString() }, tipsLevel, holdout: false, engine: false, off: [...off].sort() },
          200,
        );
      }

      const budget = budgetLeft(events, settings.budget, now, learned.multiplier);
      const candidateIds = new Set((query.candidates ?? '').split(',').filter((id) => id.length > 0 && momentEntry(id) !== null));
      const { candidates, featurePrompts } = await eligibleMoments({
        store,
        userId: user.id,
        surface: query.surface,
        clientCandidates: candidateIds,
        profileId,
        userPrompts,
        discoveryPossible: tipsLevel !== 'off' && budget.inApp.left > 0,
        ladder: ladderOf(settings),
        periodReviewedOnPhone,
        invoicingForAll,
        agentAccessForAll,
        taxEnvironment,
        ownerInvites: c.get('ownerInvites'),
        receiptAi: c.get('receiptAi'),
        now,
      });
      const pick = { candidates, switchedOff: off, excluded, events, config: settings.budget, multiplier: learned.multiplier, rhythm: learned.rhythm, tipsLevel, surface: query.surface, slot: query.slot as MomentSlot, entry: query.entry as SessionEntry, now };
      const result = chooseMoment({ ...pick, holdout });
      // ADR-444: a held-out person is shown no discovery moment; the one they would have been shown (what the same call
      // chooses without the holdout) leaves a `suppressed` row, once per person and moment, so goal rates compare like with like.
      const wouldHave = holdout ? chooseMoment(pick).moment : null;
      const holdoutRows = wouldHave && wouldHave.class === 'discovery' ? [holdoutRow({ userId: user.id, entry: wouldHave, channel: query.surface, at: now, profileId })] : [];
      // Plan §1.8: `suppressed` rows the server knows of: expired (once per first-eligible time) and switched off (once a
      // day per moment). Neither spends anything.
      const stamps = new Map(candidates.map((cand) => [cand.entry.id, cand.firstEligibleAt]));
      const day = now.toISOString().slice(0, 10);
      const switchedOff = result.skipped.filter((s) => s.reason === 'switched_off').map((s) => momentEntry(s.id)!);
      const suppressed = [
        ...result.expired.map((entry) => ledgerRow({ userId: user.id, entry, kind: 'suppressed', channel: query.surface, at: now, clientEventId: serverEventId('expired', user.id, entry.id, String(stamps.get(entry.id)?.getTime() ?? 0)), meta: { reason: 'expired' } })),
        ...switchedOff.map((entry) => ledgerRow({ userId: user.id, entry, kind: 'suppressed', channel: query.surface, at: now, clientEventId: serverEventId('switched', user.id, entry.id, day), meta: { reason: 'switched_off' } })),
      ];
      if (suppressed.length + holdoutRows.length > 0) await store.moments.record([...suppressed, ...holdoutRows]);
      const moment = result.moment ? momentView(result.moment, profileId, featurePrompts.get(result.moment.id)) : null;
      return c.json({ moment, allowance: result.allowance, tipsLevel, holdout, engine: true, off: [...off].sort() }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/moments/events',
      tags: ['Reminders'],
      summary: 'Report what happened to moments: shown, answered, sent, opened, goal, suppressed (MUT-1224)',
      description:
        'Up to 50 events. Each `clientEventId` counts once per person: a retry or an offline replay of the same id is a duplicate, never a second spend. ' +
        'Class and interrupting come from the catalog, not the client. `at` is the device time, clamped to the last 7 days and at most 5 minutes ahead. ' +
        'An `answered` event of an ADR-383 ask (`source.kind` prompt) also applies the answer to that ask, once (as POST /v1/me/prompts/{key}/answer or the profile one; a profile ask needs `profileId` of a profile you own). ' +
        '`ignored` hides a prompt ask 3 days (a second one ends it). `fewer_like_this` skips the moment’s group 30 days; `undo` within 10 seconds takes it back. Consent answers keep PUT /v1/me/consents, which writes its own rows. ' +
        '422 for an unknown moment, an answer the ask does not take, or more than 8 meta keys; nothing is written then. Additive since 1.300.0-mut1224.',
      security: PERSON,
      request: { body: { required: true, content: { 'application/json': { schema: MomentEventsRequestSchema } } } },
      responses: {
        200: { description: 'Taken in', content: { 'application/json': { schema: MomentEventsResponseSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED, CROSS_SITE_REQUEST, or READ_ONLY_PROFILE (a profile ask on a profile you do not own)'),
        404: errorResponse('NOT_FOUND: a profile ask on a profile that is not yours'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const { events } = c.req.valid('json');
      const now = c.get('now')();

      // Validate the whole batch first: nothing is written when one event is wrong.
      const checked = events.map((event, index) => {
        const entry = momentEntry(event.momentId);
        if (!entry) throw new ApiError('VALIDATION_FAILED', 'Unknown moment', { field: `events[${index}].momentId` });
        if (event.meta && Object.keys(event.meta).length > META_MAX_KEYS) throw new ApiError('VALIDATION_FAILED', 'Too many meta keys', { field: `events[${index}].meta` });
        let promptAnswer: PromptAnswer | null = null;
        if (event.kind === 'answered' && entry.source.kind === 'prompt' && event.answer && (PROMPT_ANSWERS as readonly string[]).includes(event.answer)) {
          const policy = promptPolicy(entry.source.key);
          if (!policy || !takesAnswer(policy, event.answer as PromptAnswer)) {
            throw new ApiError('VALIDATION_FAILED', 'This ask does not take that answer', { field: `events[${index}].answer` });
          }
          if (entry.source.scope === 'profile' && !event.profileId) throw new ApiError('VALIDATION_FAILED', 'A profile ask needs profileId', { field: `events[${index}].profileId` });
          promptAnswer = event.answer as PromptAnswer;
        }
        return { event, entry, promptAnswer };
      });
      const unique = new Map<string, (typeof checked)[number]>();
      for (const item of checked) if (!unique.has(item.event.clientEventId)) unique.set(item.event.clientEventId, item);

      // An answer is applied once: only for ids this person has not reported before (applyPromptAnswer is also a no-op
      // on an ask that is no longer due, so a crash between the two steps cannot spend a second show).
      const known = await store.moments.knownClientEventIds(user.id, [...unique.keys()]);
      for (const { event, entry, promptAnswer } of unique.values()) {
        if (!promptAnswer || known.has(event.clientEventId) || entry.source.kind !== 'prompt') continue;
        const policy = promptPolicy(entry.source.key)!;
        const at = clampEventTime(new Date(event.at), now);
        if (entry.source.scope === 'user') {
          // MUT-1647: the AI reading ask's three moments share one key; the moment says which approach was answered.
          const approach = approachOfMoment(entry.id);
          await store.reminders.answerUserPrompt({ userId: user.id, key: entry.source.key, policy, answer: promptAnswer, at, ...(approach ? { approach } : {}) });
        } else {
          const organization = await ownedProfileOf(store, user.id, event.profileId!);
          await store.reminders.answerProfilePrompt({
            organizationId: organization.id,
            key: entry.source.key,
            policy,
            answer: promptAnswer,
            at,
            audit: [{ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'prompt.answered', entityType: 'organization', entityId: organization.id, metadata: { key: entry.source.key, answer: promptAnswer, via: 'moments' }, requestId: c.get('requestId') }],
          });
        }
      }

      const rows = [...unique.values()].map(({ event, entry }) =>
        ledgerRow({
          userId: user.id,
          entry,
          kind: event.kind,
          channel: event.channel,
          at: clampEventTime(new Date(event.at), now),
          clientEventId: event.clientEventId,
          profileId: event.profileId ?? null,
          answer: event.answer ?? null,
          meta: event.meta ?? null,
        }),
      );
      const { accepted, duplicates } = await store.moments.record(rows);
      return c.json({ accepted: accepted.length, duplicates: duplicates.length + (events.length - unique.size) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/moments/push-plan',
      tags: ['Reminders'],
      summary: 'What the phone’s push planner may spend (MUT-1224, for MUT-1228)',
      description:
        'Pushes left now (the smaller of the rolling 7-day and 24-hour budgets), the caps, pushes sent in the last 7 days (local and server; `serverSentThisWeek` is the server’s share), and the pushes the server will send in the next `days` (default 7): the accountant message deliveries held for their `notBefore`, one entry each with the moment id and when (an overdue one counts as now). ' +
        'Only pushes that spend count: an accountant push is recorded but not counted while MOMENTS_ACCOUNTANT_SPENDS is off. Additive since 1.300.0-mut1224; `serverSentThisWeek` and the planned list since MUT-1247.',
      security: PERSON,
      request: { query: PushPlanQuerySchema },
      responses: {
        200: { description: 'The plan', content: { 'application/json': { schema: PushPlanResponseSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => {
      const { user } = personSession(c);
      const now = c.get('now')();
      const { days } = c.req.valid('query');
      const [rows, due, learned] = await Promise.all([
        store.moments.eventsOf(user.id, new Date(now.getTime() - LEDGER_LOOKBACK_DAYS * DAY_MS)),
        store.accountantMessages.pendingPushTimes(user.id, { from: now, to: new Date(now.getTime() + days * DAY_MS) }),
        learnedOf(store, settings, user.id, now),
      ]);
      const events = toBudgetEvents(rows);
      const budget = budgetLeft(events, settings.budget, now, learned.multiplier);
      const weekAgo = now.getTime() - BUDGET_WINDOW_DAYS * DAY_MS;
      const serverSentThisWeek = events.filter((e) => e.channel === 'push_server' && e.at.getTime() > weekAgo && spendsPush(e, settings.budget)).length;
      return c.json(
        {
          pushLeft: budget.push.left,
          perDay: budget.push.perDay,
          perWeek: budget.push.perWeek,
          sentThisWeek: budget.push.week,
          serverSentThisWeek,
          // MUT-1247: a held accountant push spends once it goes; with the switch off it is recorded only, so it plans nothing.
          serverPushesSent: rows
            .filter((r) => r.kind === 'sent' && r.channel === 'push_server' && r.at.getTime() > now.getTime() - 2 * DAY_MS)
            .sort((x, y) => y.at.getTime() - x.at.getTime())
            .map((r) => ({ at: r.at.toISOString(), momentId: r.momentId })),
          serverPushesPlanned: settings.budget.accountantSpends ? due.map((at) => ({ at: at.toISOString(), momentId: ACCOUNTANT_PUSH })) : [],
          validUntil: new Date(now.getTime() + DAY_MS).toISOString(),
        },
        200,
      );
    },
  );

  return app;
}

/**
 * Legacy GET /v1/me/prompts/next under MOMENTS_ENGINE: the feature prompt it would offer is held back when its moment is
 * switched off or the budget (Tips level, what is left, spacing) refuses a discovery moment now.
 */
export async function legacyPromptAllowed(input: { store: LedgerStore; userId: string; promptKey: string; surface: 'phone' | 'portal'; settings: MomentsServerSettings; switches: MomentSwitchCache; now: Date; tipsLevel: TipsLevel }): Promise<boolean> {
  const { store, now } = input;
  const entry = MOMENTS_CATALOG.moments.find((m) => m.source.kind === 'prompt' && m.source.key === input.promptKey);
  if (!entry) return true;
  const [rows, off] = await Promise.all([store.moments.eventsOf(input.userId, new Date(now.getTime() - LEDGER_LOOKBACK_DAYS * DAY_MS)), input.switches.off(store, now)]);
  if (off.has(entry.id)) return false;
  const events = toBudgetEvents(rows);
  const pick = { candidates: [{ entry, firstEligibleAt: now }], switchedOff: off, events, config: input.settings.budget, tipsLevel: input.tipsLevel, surface: input.surface, slot: 'idle' as const, entry: 'app' as const, now };
  // MUT-1232 (ADR-444): a held-out person is offered no feature tip by the old route either; the tip they would have had is marked once.
  if (entry.class === 'discovery' && input.settings.engine && inHoldout(input.userId, holdoutOf(input.settings))) {
    if (chooseMoment(pick).moment !== null) await store.moments.record([holdoutRow({ userId: input.userId, entry, channel: input.surface, at: now })]);
    return false;
  }
  return chooseMoment(pick).moment !== null;
}
