import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { ownedProfilesOf } from '../personal-profile.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import type { SupportStatus, SupportThreadRecord } from '../support/records.js';
import type { SupportNotifier } from '../support/notify.js';
import { auditDesk, auditOperatorView, auditSupport, setPriority, setStatus, staffWrites, type SupportEvents } from '../support/service.js';
import { assertOperatorStepUp } from '../auth/step-up.js';
import { staffNameOf, SUPPORT_RETENTION_FLOOR_MONTHS } from '../support/settings.js';
import { namesById, operatorCallView, operatorContext, operatorMessages, operatorSummary, savedReplyView, settingsView, staffIdsOf, type RequesterInfo } from '../support/views.js';
import { callAllowanceFor, callOn, offerCall, recordBooked, recordOutcome, suggestedCallSlots, type OfferCallInput } from '../support/calls.js';
import type { RateLimiter } from '../rate-limit.js';
import { aiErrorOf } from '../receipts/ai/model.js';
import { storedContextPack } from '../support/context-pack.js';
import { draftReply, guidesFor, type SupportDraftModel } from '../support/ai/draft.js';
import type { SupportGuide } from '../support/ai/guides-corpus.js';
import { personPlanOf } from '../usage/plan-of.js';
import { decodeSupportCursor, encodeSupportCursor } from './support.js';
import {
  CreateSupportSavedReplyRequestSchema,
  OperatorSupportAssignRequestSchema,
  OperatorSupportMessageRequestSchema,
  OperatorSupportPriorityRequestSchema,
  OperatorSupportQueueQuerySchema,
  OperatorSupportQueueSchema,
  OperatorSupportStatusRequestSchema,
  OperatorSupportThreadSchema,
  SupportNameRequestSchema,
  SupportNameSchema,
  SupportSavedReplyIdParamSchema,
  SupportSavedReplyListSchema,
  SupportSavedReplySchema,
  SupportSettingsRequestSchema,
  SupportDraftSchema,
  SupportSettingsSchema,
  SupportThreadIdParamSchema,
  OperatorSupportCallOfferRequestSchema,
  OperatorSupportCallBookedRequestSchema,
  OperatorSupportCallOutcomeRequestSchema,
  SupportCallIdParamSchema,
} from './support-schemas.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): the operator console's support desk. Behind the /v1 authenticate() and the
 * operator gate (a non-operator gets 404), on the unguarded base store. Unlike every other operator write, these need no
 * passkey step-up (D3: OPERATOR_STEP_UP_EXEMPT_PREFIXES in operator-gate.ts): answering a person is not an account
 * action. An account action started from a thread still goes through its own operator route and its step-up.
 * They stay on while SUPPORT_DESK_ENABLED is off, so staff can test.
 *
 *   GET    /v1/operator/support/threads                  the queue, reply-by first (filter: all|mine|unassigned|p1)
 *   GET    /v1/operator/support/threads/{id}             a thread: context, messages and notes, the account in brief
 *   POST   /v1/operator/support/threads/{id}/messages    reply or note
 *   POST   /v1/operator/support/threads/{id}/assign      owner (an operator) or null
 *   POST   /v1/operator/support/threads/{id}/status      open | waiting_on_person | closed (closing needs an outcome)
 *   POST   /v1/operator/support/threads/{id}/priority    P1 | P2 | P3 (recomputes the reply-by)
 *   GET    /v1/operator/support/saved-replies            the saved replies
 *   POST   /v1/operator/support/saved-replies            add one
 *   DELETE /v1/operator/support/saved-replies/{id}       remove one
 *   GET    /v1/operator/support/settings                 hours, days, holidays, the name on a reply, retention, cost
 *   PUT    /v1/operator/support/settings                 change them
 *   GET    /v1/operator/support/name                     the name people see on my replies
 *   PUT    /v1/operator/support/name                     set it (null = my first name, or full name per settings)
 *   POST   /v1/operator/support/threads/{id}/draft       an AI draft of a reply (MUT-1244; 404 while SUPPORT_AI_DRAFTS_ENABLED is off)
 *   POST   /v1/operator/support/threads/{id}/calls       offer a call: online (a Google link), callback (1-3 times), on-site quote (MUT-1245)
 *   POST   /v1/operator/support/calls/{callId}/booked    record the time the person booked an online call
 *   POST   /v1/operator/support/calls/{callId}/outcome   held, no show or cancelled (a staff note on the thread)
 *
 * Reads of a thread are audited once an hour per operator (D4); every write is audited, a thread with no profile on the
 * operator's own personal profile (security review M2), and so are changes to the desk (settings, saved replies, names).
 * Changing retention needs a passkey step-up even here (M1): it decides what the sweep deletes.
 */
export const OPERATOR_SUPPORT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/operator/support/threads',
  'GET /v1/operator/support/threads/:id',
  'POST /v1/operator/support/threads/:id/messages',
  'POST /v1/operator/support/threads/:id/assign',
  'POST /v1/operator/support/threads/:id/status',
  'POST /v1/operator/support/threads/:id/priority',
  'GET /v1/operator/support/saved-replies',
  'POST /v1/operator/support/saved-replies',
  'DELETE /v1/operator/support/saved-replies/:id',
  'GET /v1/operator/support/settings',
  'PUT /v1/operator/support/settings',
  'GET /v1/operator/support/name',
  'PUT /v1/operator/support/name',
  'POST /v1/operator/support/threads/:id/draft',
  'POST /v1/operator/support/threads/:id/calls',
  'POST /v1/operator/support/calls/:callId/booked',
  'POST /v1/operator/support/calls/:callId/outcome',
]);

/** What a settings change can touch, for its audit row (names of fields, never values except retention). */
const SETTINGS_FIELDS = ['timezone', 'workingDays', 'startMinute', 'endMinute', 'holidays', 'replyName', 'retentionMonths', 'screenshotRetentionMonths', 'hourlyCostMinor', 'callAllowance'] as const;

/** MUT-1244: one draft per operator and thread a minute. */
export const SUPPORT_DRAFTS_PER_MINUTE = 1;

const SESSION = [{ session: [] }];
const QUEUE_DEFAULT = 50;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonBody = <T extends z.ZodTypeAny>(schema: T) => ({ required: true, content: { 'application/json': { schema } } });
const WRITE_ERRORS = { 401: errorResponse('Not signed in'), 403: errorResponse('CROSS_SITE_REQUEST'), 404: errorResponse('Not an operator, or no such thread'), 422: errorResponse('VALIDATION_FAILED') };

export interface OperatorSupportOptions {
  store: LedgerStore;
  logger: Pick<Logger, 'info' | 'warn'>;
  events: SupportEvents;
  /** MUT-1374: the person's reply mail after a staff reply. */
  notifier: SupportNotifier;
  settings: SessionSettings;
  /** MUT-1244 (SUPPORT_AI_DRAFTS_ENABLED, ADR-471). Absent or `model: null` = off: the draft route answers 404. */
  drafts?: { model: SupportDraftModel | null; corpus: readonly SupportGuide[]; limiter: RateLimiter };
}

const STATUS_FILTER: Readonly<Record<string, readonly SupportStatus[]>> = {
  active: ['open', 'waiting_on_person'],
  open: ['open'],
  waiting_on_person: ['waiting_on_person'],
  closed: ['closed'],
};

export function operatorSupportRoutes(options: OperatorSupportOptions): OpenAPIHono<AppEnv> {
  const { store, events } = options;
  const app = new OpenAPIHono<AppEnv>();
  const operatorId = (c: Context<AppEnv>) => c.get('identity').user.id;

  async function threadOr404(id: string): Promise<SupportThreadRecord> {
    const thread = await store.support.getThread(id);
    if (!thread) throw new ApiError('NOT_FOUND', 'Not found');
    return thread;
  }

  async function requesters(threads: readonly SupportThreadRecord[]): Promise<Map<string, RequesterInfo>> {
    const ids = [...new Set(threads.flatMap((t) => (t.userId ? [t.userId] : [])))];
    const users = await Promise.all(ids.map((id) => store.users.getById(id)));
    return new Map(users.flatMap((u) => (u ? [[u.id, { email: u.email, name: u.displayName.trim() || null }] as const] : [])));
  }

  async function detail(c: Context<AppEnv>, thread: SupportThreadRecord) {
    const now = c.get('now')();
    const [messages, settings, people, calls] = await Promise.all([store.support.messages(thread.id, { includeNotes: true }), store.support.settings(), requesters([thread]), store.support.callsOf(thread.id)]);
    const names = namesById(await store.support.staffNames(staffIdsOf(messages, thread.ownerId)), settings);
    const requester = (thread.userId && people.get(thread.userId)) || { email: null, name: null };
    const account = thread.userId ? await accountSummary(thread.userId, now) : null;
    return {
      ...operatorSummary(thread, { now, settings, staffNames: names, requester }),
      context: operatorContext(thread),
      account,
      messages: operatorMessages(messages, names, requester.name, calls),
      calls: calls.map(operatorCallView),
      callAllowance: await callAllowanceFor(store, thread, account?.plan ?? 'none', now),
      callSlotSuggestions: suggestedCallSlots(now, settings).map((d) => d.toISOString()),
    };
  }

  /** MUT-1245: the requester's plan (a signed-out ask has none: calls by exception only). */
  async function planOfRequester(thread: SupportThreadRecord, now: Date): Promise<string> {
    return thread.userId ? personPlanOf(store, thread.userId, now) : 'none';
  }

  /** The requester's account in brief: the plan, when it was made, how many profiles they own. No money, no customers. */
  async function accountSummary(userId: string, now: Date) {
    const user = await store.users.getById(userId);
    if (!user) return null;
    const [plan, owned] = await Promise.all([personPlanOf(store, userId, now), ownedProfilesOf(store, userId)]);
    return { plan, createdAt: user.createdAt.toISOString(), profileCount: owned.length };
  }

  /** M2: a desk change (settings, a saved reply, a name), on the operator's personal profile. */
  async function desk(c: Context<AppEnv>, action: string, entityType: 'support_settings' | 'support_saved_reply' | 'support_name', entityId: string | null, metadata: Record<string, string | number | boolean> = {}) {
    await auditDesk(store, { action, operatorUserId: operatorId(c), entityType, entityId, requestId: c.get('requestId') ?? null, metadata });
  }

  async function audited(c: Context<AppEnv>, thread: SupportThreadRecord, action: string, metadata: Record<string, string | boolean | null> = {}) {
    await auditSupport(store, thread, { action, actorType: 'USER', actorId: operatorId(c), requestId: c.get('requestId') ?? null, metadata });
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/support/threads',
      tags: ['Operator'],
      summary: 'The support queue, earliest reply-by first (MUT-1240)',
      description: '`filter`: all (default), mine, unassigned, p1. `status`: active (default: open and waiting on the person), open, waiting_on_person, closed. `dueState` only for open threads. Keyset-paginated.',
      security: SESSION,
      request: { query: OperatorSupportQueueQuerySchema },
      responses: {
        200: { description: 'The queue', content: { 'application/json': { schema: OperatorSupportQueueSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not an operator'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { filter = 'all', status = 'active', limit = QUEUE_DEFAULT, cursor } = c.req.valid('query');
      const after = decodeSupportCursor(cursor);
      const rows = await store.support.queue({
        statuses: STATUS_FILTER[status]!,
        ...(filter === 'mine' ? { ownerId: operatorId(c) } : {}),
        ...(filter === 'unassigned' ? { unassigned: true } : {}),
        ...(filter === 'p1' ? { priority: 'P1' as const } : {}),
        limit: limit + 1,
        after: after ? { replyBy: after.at, id: after.id } : null,
      });
      const page = rows.slice(0, limit);
      const now = c.get('now')();
      const [settings, people] = await Promise.all([store.support.settings(), requesters(page)]);
      const names = namesById(await store.support.staffNames([...new Set(page.flatMap((t) => (t.ownerId ? [t.ownerId] : [])))]), settings);
      const threads = page.map((t) => operatorSummary(t, { now, settings, staffNames: names, requester: (t.userId && people.get(t.userId)) || { email: null, name: null } }));
      const last = page.at(-1);
      return c.json({ threads, nextCursor: rows.length > page.length && last ? encodeSupportCursor(last.replyBy, last.id) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/support/threads/{id}',
      tags: ['Operator'],
      summary: 'A support thread with its context, messages and notes, and the account in brief (MUT-1240)',
      description: 'Audited (`support.thread.viewed`) at most once an hour per operator and thread, when the thread belongs to a profile or an account.',
      security: SESSION,
      request: { params: SupportThreadIdParamSchema },
      responses: {
        200: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('Not an operator, or no such thread'),
      },
    }),
    async (c) => {
      const thread = await threadOr404(c.req.valid('param').id);
      await auditOperatorView(store, thread, operatorId(c), c.get('now')(), c.get('requestId') ?? null);
      return c.json(await detail(c, thread), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/threads/{id}/messages',
      tags: ['Operator'],
      summary: 'Reply to the person, or add a staff note (MUT-1240)',
      description: 'A reply leaves the thread waiting on the person; the first one sets `firstReplyAt`. A note is staff-only and changes nothing the person sees. No step-up (D3).',
      security: SESSION,
      request: { params: SupportThreadIdParamSchema, body: jsonBody(OperatorSupportMessageRequestSchema) },
      responses: { 201: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } }, ...WRITE_ERRORS },
    }),
    async (c) => {
      const thread = await threadOr404(c.req.valid('param').id);
      const { kind, body, draftUsed = false } = c.req.valid('json');
      const now = c.get('now')();
      const result = await staffWrites(store, events, thread, { kind, body, operatorUserId: operatorId(c), draftUsed, now });
      await options.notifier.staffReplied(result.thread, result.message, { origin: setupLinkOrigin(options.settings.portalOrigin, c.req.url), now });
      await audited(c, result.thread, kind === 'reply' ? 'support.reply' : 'support.note', { messageId: result.message.id, draftUsed });
      return c.json(await detail(c, result.thread), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/threads/{id}/assign',
      tags: ['Operator'],
      summary: 'Give the thread an owner, or none (MUT-1240)',
      description: 'The owner must be an operator (422 otherwise). No step-up (D3).',
      security: SESSION,
      request: { params: SupportThreadIdParamSchema, body: jsonBody(OperatorSupportAssignRequestSchema) },
      responses: { 200: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } }, ...WRITE_ERRORS },
    }),
    async (c) => {
      const thread = await threadOr404(c.req.valid('param').id);
      const { ownerId } = c.req.valid('json');
      if (ownerId !== null && !(await store.users.getById(ownerId))?.operatorAt) throw new ApiError('VALIDATION_FAILED', 'The owner must be an operator', { field: 'ownerId' });
      const updated = await store.support.updateThread(thread.id, { ownerId }, c.get('now')());
      if (!updated) throw new ApiError('NOT_FOUND', 'Not found');
      await audited(c, updated, 'support.assign', { ownerId });
      return c.json(await detail(c, updated), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/threads/{id}/status',
      tags: ['Operator'],
      summary: 'Open, wait on the person, or close (MUT-1240)',
      description: 'Closing needs an `outcome` (product_fix, guide, answer): 409 SUPPORT_OUTCOME_REQUIRED without one. Opening a thread that was not open starts a new reply-by. No step-up (D3).',
      security: SESSION,
      request: { params: SupportThreadIdParamSchema, body: jsonBody(OperatorSupportStatusRequestSchema) },
      responses: { 200: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } }, ...WRITE_ERRORS, 409: errorResponse('SUPPORT_OUTCOME_REQUIRED') },
    }),
    async (c) => {
      const thread = await threadOr404(c.req.valid('param').id);
      const { status, outcome } = c.req.valid('json');
      const updated = await setStatus(store, events, thread, { status, outcome: outcome ?? null, now: c.get('now')() });
      await audited(c, updated, 'support.status', { status, outcome: updated.outcome });
      return c.json(await detail(c, updated), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/threads/{id}/priority',
      tags: ['Operator'],
      summary: 'Change the priority; the reply-by follows (MUT-1240)',
      description: 'The reply-by is recomputed from the thread’s opening while it has no reply, else from now. No step-up (D3).',
      security: SESSION,
      request: { params: SupportThreadIdParamSchema, body: jsonBody(OperatorSupportPriorityRequestSchema) },
      responses: { 200: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } }, ...WRITE_ERRORS },
    }),
    async (c) => {
      const thread = await threadOr404(c.req.valid('param').id);
      const { priority } = c.req.valid('json');
      const updated = await setPriority(store, thread, priority, c.get('now')());
      if (updated !== thread) await audited(c, updated, 'support.priority', { from: thread.priority, to: priority });
      return c.json(await detail(c, updated), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/support/saved-replies',
      tags: ['Operator'],
      summary: 'The saved replies (MUT-1240)',
      security: SESSION,
      responses: { 200: { description: 'The replies', content: { 'application/json': { schema: SupportSavedReplyListSchema } } }, 401: errorResponse('Not signed in'), 404: errorResponse('Not an operator') },
    }),
    async (c) => c.json({ replies: (await store.support.savedReplies()).map(savedReplyView) }, 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/saved-replies',
      tags: ['Operator'],
      summary: 'Add a saved reply: a title and the text per language (MUT-1240)',
      security: SESSION,
      request: { body: jsonBody(CreateSupportSavedReplyRequestSchema) },
      responses: { 201: { description: 'The reply', content: { 'application/json': { schema: SupportSavedReplySchema } } }, ...WRITE_ERRORS },
    }),
    async (c) => {
      const { title, body } = c.req.valid('json');
      const clean = Object.fromEntries(Object.entries(body).filter((e): e is [string, string] => (e[1] ?? '').trim().length > 0)) as Partial<Record<UserLocale, string>>;
      const reply = await store.support.createSavedReply({ title, body: clean, at: c.get('now')() });
      await desk(c, 'support.saved_reply.created', 'support_saved_reply', reply.id, { locales: Object.keys(clean).sort().join(',') });
      return c.json(savedReplyView(reply), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/operator/support/saved-replies/{id}',
      tags: ['Operator'],
      summary: 'Remove a saved reply (MUT-1240)',
      security: SESSION,
      request: { params: SupportSavedReplyIdParamSchema },
      responses: { 204: { description: 'Removed' }, ...WRITE_ERRORS },
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      if (!(await store.support.deleteSavedReply(id))) throw new ApiError('NOT_FOUND', 'Not found');
      await desk(c, 'support.saved_reply.deleted', 'support_saved_reply', id);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/support/settings',
      tags: ['Operator'],
      summary: 'The desk’s settings (MUT-1240)',
      description: 'Defaults until saved: Monday to Friday, 09:00-17:00 Asia/Jerusalem, no holidays, the first name on a reply, 24 months’ retention, ₪60 an hour.',
      security: SESSION,
      responses: { 200: { description: 'The settings', content: { 'application/json': { schema: SupportSettingsSchema } } }, 401: errorResponse('Not signed in'), 404: errorResponse('Not an operator') },
    }),
    async (c) => c.json(settingsView(await store.support.settings()), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/support/settings',
      tags: ['Operator'],
      summary: 'Change the desk’s settings (MUT-1240)',
      description:
        'Applies to threads opened (or reopened, or re-prioritised) from now on; existing reply-by times stay. 422 for no working day, a day that ends before it starts, or an unknown time zone. ' +
        `Retention is at least ${SUPPORT_RETENTION_FLOOR_MONTHS} months. Changing either retention needs a fresh passkey step-up (403 RECENT_SIGN_IN_REQUIRED). Every change is audited.`,
      security: SESSION,
      request: { body: jsonBody(SupportSettingsRequestSchema) },
      responses: { 200: { description: 'The settings', content: { 'application/json': { schema: SupportSettingsSchema } } }, ...WRITE_ERRORS },
    }),
    async (c) => {
      const input = c.req.valid('json');
      const now = c.get('now')();
      const before = await store.support.settings();
      // M1 (security review): retention drives the sweep's deletes, so changing it is an account-level action.
      const retentionChanged = input.retentionMonths !== before.retentionMonths || input.screenshotRetentionMonths !== before.screenshotRetentionMonths;
      if (retentionChanged) assertOperatorStepUp(c.get('identity').session!, now);
      const saved = await store.support.saveSettings({ ...input, callAllowance: input.callAllowance ?? before.callAllowance, workingDays: [...new Set(input.workingDays)].sort(), holidays: [...new Set(input.holidays)].sort() }, now);
      const changed = SETTINGS_FIELDS.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(saved[k]));
      await desk(c, 'support.settings.changed', 'support_settings', null, {
        changed: changed.join(','),
        ...(retentionChanged ? { retentionMonthsFrom: before.retentionMonths, retentionMonthsTo: saved.retentionMonths, screenshotRetentionMonthsFrom: before.screenshotRetentionMonths, screenshotRetentionMonthsTo: saved.screenshotRetentionMonths } : {}),
      });
      options.logger.info({ requestId: c.get('requestId'), event: 'support_settings_saved', by: `operator:${operatorId(c)}`, changed }, 'support settings saved');
      return c.json(settingsView(saved), 200);
    },
  );

  async function nameView(c: Context<AppEnv>) {
    const [names, settings] = await Promise.all([store.support.staffNames([operatorId(c)]), store.support.settings()]);
    const own = names[0] ?? { userId: operatorId(c), supportName: null, displayName: c.get('identity').user.displayName, email: c.get('identity').user.email };
    return { supportName: own.supportName, shownAs: settings.replyName === 'team' ? null : staffNameOf(own, settings.replyName) };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/support/name',
      tags: ['Operator'],
      summary: 'The name people see on my support replies (MUT-1240)',
      security: SESSION,
      responses: { 200: { description: 'The name', content: { 'application/json': { schema: SupportNameSchema } } }, 401: errorResponse('Not signed in'), 404: errorResponse('Not an operator') },
    }),
    async (c) => c.json(await nameView(c), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/support/name',
      tags: ['Operator'],
      summary: 'Set the name people see on my support replies (MUT-1240)',
      description: 'null or empty = the name from my account (first name, or full name per the desk’s settings).',
      security: SESSION,
      request: { body: jsonBody(SupportNameRequestSchema) },
      responses: { 200: { description: 'The name', content: { 'application/json': { schema: SupportNameSchema } } }, ...WRITE_ERRORS },
    }),
    async (c) => {
      const { supportName } = c.req.valid('json');
      const name = supportName?.trim() ? supportName.trim() : null;
      await store.support.setSupportName(operatorId(c), name);
      await desk(c, 'support.name.changed', 'support_name', operatorId(c), { set: name !== null });
      return c.json(await nameView(c), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/threads/{id}/draft',
      tags: ['Operator'],
      summary: 'An AI draft of a reply, for staff to edit and send (MUT-1244)',
      description:
        'Grounded only in the thread’s words (no staff notes), its context pack and the published guides; never the person’s account, amounts or names. Never sent: staff put it in the reply box and send it with `draftUsed: true`. `refused` (money_amount, tax_advice, refund, account_change, legal, no_source) comes with no text. Logged on the thread as a staff-only note (model, tokens, sources). One per operator and thread a minute (429). 404 while SUPPORT_AI_DRAFTS_ENABLED is off. No step-up (D3).',
      security: SESSION,
      request: { params: SupportThreadIdParamSchema },
      responses: {
        200: { description: 'The draft, or a refusal', content: { 'application/json': { schema: SupportDraftSchema } } },
        ...WRITE_ERRORS,
        429: errorResponse('RATE_LIMITED'),
        502: errorResponse('SUPPORT_DRAFT_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const drafts = options.drafts;
      if (!drafts?.model) throw new ApiError('NOT_FOUND', 'Not found');
      const thread = await threadOr404(c.req.valid('param').id);
      const now = c.get('now')();
      const gate = await drafts.limiter.check(`${operatorId(c)}:${thread.id}`, now);
      if (!gate.allowed) {
        c.header('Retry-After', String(gate.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'One draft a minute for a thread', { retryAfterSeconds: gate.retryAfterSeconds });
      }
      const messages = await store.support.messages(thread.id, { includeNotes: false });
      const context = storedContextPack(thread.context);
      const guides = guidesFor(drafts.corpus, messages, context);
      let answer;
      try {
        answer = await draftReply(drafts.model, { locale: thread.locale, messages, context, guides });
      } catch (err) {
        options.logger.warn({ requestId: c.get('requestId'), event: 'support_draft_failed', code: aiErrorOf(err).code }, 'support draft failed');
        throw new ApiError('SUPPORT_DRAFT_UNAVAILABLE', 'The draft could not be written; try again or answer yourself');
      }
      const sources = answer.sources.map((s) => s.guideId);
      const note = `AI draft · ${answer.model ?? 'pre-check'} · ${answer.usage.inputTokens} in / ${answer.usage.outputTokens} out tokens · sources: ${sources.join(', ') || 'none'} · refused: ${answer.refused ?? 'no'}`;
      await store.support.appendMessage({ threadId: thread.id, message: { authorKind: 'system', authorUserId: operatorId(c), kind: 'note', body: note, draftUsed: false, createdAt: now }, patch: {} });
      options.logger.info({ requestId: c.get('requestId'), event: 'support_draft', model: answer.model, inputTokens: answer.usage.inputTokens, outputTokens: answer.usage.outputTokens, refused: answer.refused }, 'support draft');
      events.draftRequested({ refused: answer.refused !== null });
      await audited(c, thread, 'support.draft', { refused: answer.refused });
      return c.json({ text: answer.text, sources: answer.sources, refused: answer.refused, locale: thread.locale }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/threads/{id}/calls',
      tags: ['Operator'],
      summary: 'Offer the person a call: online, a callback, or an on-site quote (MUT-1245)',
      description:
        'online: a Google appointment, Calendar or Meet link (422 for any other); callback: 1-3 distinct future times; both are a staff reply in the person’s language that names the link or the times, so every client and the reply mail show it. ' +
        'onsite: a quote (minor units and currency) and a line, kept as a staff note; the person never sees it. ' +
        'Online and callback count against the requester’s plan’s calls this quarter (support settings `callAllowance`): past it, 409 CALL_NOT_IN_PLAN with details { plan, allowance, used, reply } (a plain reply in the person’s language), unless `exception: true` (audited support.call.exception). Audited support.call.offer. No step-up (D3). Additive since 1.366.0-mut1245.',
      security: SESSION,
      request: { params: SupportThreadIdParamSchema, body: jsonBody(OperatorSupportCallOfferRequestSchema) },
      responses: { 201: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } }, ...WRITE_ERRORS, 409: errorResponse('CALL_NOT_IN_PLAN') },
    }),
    async (c) => {
      const thread = await threadOr404(c.req.valid('param').id);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const input: OfferCallInput =
        body.kind === 'callback'
          ? { kind: 'callback', slots: body.slots.map((s) => new Date(s)), exception: body.exception ?? false }
          : body.kind === 'online'
            ? { kind: 'online', link: body.link, exception: body.exception ?? false }
            : { kind: 'onsite', quoteMinor: body.quoteMinor, quoteCurrency: body.quoteCurrency, note: body.note ?? null };
      const result = await offerCall(store, events, thread, { ...input, plan: await planOfRequester(thread, now), operatorUserId: operatorId(c), now });
      await options.notifier.staffReplied(result.thread, result.message, { origin: setupLinkOrigin(options.settings.portalOrigin, c.req.url), now });
      await audited(c, result.thread, 'support.call.offer', { callId: result.call.id, kind: result.call.kind, exception: result.call.exception });
      if (result.call.exception) await audited(c, result.thread, 'support.call.exception', { callId: result.call.id, kind: result.call.kind });
      return c.json(await detail(c, result.thread), 201);
    },
  );

  async function callAndThread(callId: string) {
    const call = await store.support.getCall(callId);
    if (!call) throw new ApiError('NOT_FOUND', 'Not found');
    const thread = await threadOr404(call.threadId);
    return { call: await callOn(store, thread, callId), thread };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/calls/{callId}/booked',
      tags: ['Operator'],
      summary: 'Record the time the person booked an online call (MUT-1245)',
      description: 'Online calls only (409 CONFLICT otherwise, and once the call is closed); again to correct it. `slotAt` ahead (422). The sweep reminds the owner 30 minutes before. Audited support.call.booked. Additive since 1.366.0-mut1245.',
      security: SESSION,
      request: { params: SupportCallIdParamSchema, body: jsonBody(OperatorSupportCallBookedRequestSchema) },
      responses: { 200: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } }, ...WRITE_ERRORS, 409: errorResponse('CONFLICT') },
    }),
    async (c) => {
      const { call, thread } = await callAndThread(c.req.valid('param').callId);
      const booked = await recordBooked(store, call, new Date(c.req.valid('json').slotAt), c.get('now')());
      await audited(c, thread, 'support.call.booked', { callId: booked.id });
      return c.json(await detail(c, thread), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/support/calls/{callId}/outcome',
      tags: ['Operator'],
      summary: 'Record how a call ended: held, no show or cancelled (MUT-1245)',
      description: 'Closes the call and adds a staff note on the thread (the outcome and the line). 409 CONFLICT when it is already closed. A cancelled call no longer counts against the plan. Audited support.call.outcome. Additive since 1.366.0-mut1245.',
      security: SESSION,
      request: { params: SupportCallIdParamSchema, body: jsonBody(OperatorSupportCallOutcomeRequestSchema) },
      responses: { 200: { description: 'The thread', content: { 'application/json': { schema: OperatorSupportThreadSchema } } }, ...WRITE_ERRORS, 409: errorResponse('CONFLICT') },
    }),
    async (c) => {
      const { call, thread } = await callAndThread(c.req.valid('param').callId);
      const { outcome, note } = c.req.valid('json');
      const closed = await recordOutcome(store, events, thread, call, { outcome, note: note ?? null, operatorUserId: operatorId(c), now: c.get('now')() });
      await audited(c, thread, 'support.call.outcome', { callId: closed.id, outcome });
      return c.json(await detail(c, (await store.support.getThread(thread.id)) ?? thread), 200);
    },
  );

  return app;
}
