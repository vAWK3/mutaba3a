import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { ServerEvents } from '../analytics/server-events.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { collectionsOn } from '../collections/flag.js';
import { effectivePolicyOf, SPACING_MAX, STAGE_DEADLINE_MAX, STAGE_OFFSET_MAX, stagesProblem, type EffectivePolicy } from '../collections/policy.js';
import { COLLECTION_PAUSE_REASONS, COLLECTION_STAGES, type CollectionPolicyInput, type CollectionSequenceRecord } from '../collections/records.js';
import { applyPatch, auditSequence, endSequence, oldestDueOf, sentStepsOf, viewOf, type ChangeContext, type SequenceView } from '../collections/sequences.js';
import { stepOfSend } from '../collections/steps.js';
import { addDays, todayIn, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { formatMoney, type Currency } from '../money.js';
import { decodeCursor, encodeCursor, parseLimit } from '../pagination.js';
import { isOwner } from '../payment-accounts/transfer.js';
import { canIssueOn, isBusinessProfile, notOwner } from '../personal-profile.js';
import { CONTACT_CHANNEL_OF_WIRE, overdueItemsOf, WIRE_OF_CHANNEL } from '../reminders/customer-reminder.js';
import { startOfLocalDay } from '../reminders/local-time.js';
import type { CustomerRecord, CustomerReminderLogRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { CurrencySchema, CustomerIdParamSchema, IfMatchHeaderSchema, IsoDateSchema } from '../schemas.js';
import { ifMatch } from '../if-match.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * MUT-2322 (epic MUT-2321): Collections over the API. A profile's policy; a sequence per customer and currency (start,
 * pause, resume, stop); the next step computed from the reminder log; contacts the person logs by hand. Steps go out
 * through Remind (customer-reminders.ts) from the person's own app: the server never sends. 404 while COLLECTIONS is
 * off; 404 NOT_A_BUSINESS_PROFILE on a personal profile. Start, pause, resume, stop and logging a contact: owners,
 * co-owners and bookkeepers; the policy: owners and co-owners; accountants read.
 */

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const StageSchema = z.enum(COLLECTION_STAGES).openapi('CollectionStage');
const CurrencyParamSchema = CustomerIdParamSchema.extend({ currency: CurrencySchema });
const IfMatchOptionalSchema = z.object({ 'if-match': z.string().optional().openapi({ description: 'The `version` you read; a stale one is 409 VERSION_MISMATCH. Optional.' }) });

/** How far ahead a promise date may be, and how far back a logged contact. */
export const PROMISE_MAX_DAYS = 180;
export const CONTACT_BACKDATE_MAX_DAYS = 30;

const StageRuleSchema = z
  .object({
    key: StageSchema,
    offsetDays: z.number().int().min(0).max(STAGE_OFFSET_MAX).openapi({ description: 'Days after the anchor (the oldest overdue due day) the step is due.' }),
    deadlineDays: z.number().int().min(1).max(STAGE_DEADLINE_MAX).nullable().openapi({ description: 'The pay-by days the step’s message names; null for none.' }),
  })
  .openapi('CollectionStageRule');

const PolicySchema = z
  .object({
    version: z.number().int().openapi({ description: 'Send it back as If-Match with the next PUT.' }),
    custom: z.boolean().openapi({ description: 'True when the profile changed something; false = the defaults throughout.' }),
    autoStart: z.boolean().openapi({ description: 'Start a sequence by itself for every late customer (the daily run). Off by default.' }),
    stages: z.array(StageRuleSchema),
    minDaysBetweenSteps: z.number().int(),
    defaults: z.object({ stages: z.array(StageRuleSchema), minDaysBetweenSteps: z.number().int() }).openapi({ description: 'The country’s defaults, for Reset.' }),
  })
  .openapi('CollectionPolicy');

const PutPolicySchema = z
  .object({
    autoStart: z.boolean(),
    stages: z.array(StageRuleSchema).max(COLLECTION_STAGES.length).nullable().openapi({ description: 'In the order friendly, firm, final, prelegal (any may be left out), offsets rising. Null: the defaults.' }),
    minDaysBetweenSteps: z.number().int().min(1).max(SPACING_MAX).nullable().openapi({ description: 'Null: the default.' }),
  })
  .openapi('PutCollectionPolicyRequest');

const NextStepSchema = z
  .object({
    stage: StageSchema,
    dueOn: IsoDateSchema,
    deadlineOn: IsoDateSchema.nullable().openapi({ description: 'The pay-by day the message names if it goes out today (final and pre-legal).' }),
    due: z.boolean().openapi({ description: '`dueOn` is today or earlier in the profile’s zone.' }),
  })
  .openapi('CollectionNextStep');

const SequenceSchema = z
  .object({
    id: z.string().uuid(),
    customerId: z.string().uuid(),
    currency: CurrencySchema,
    state: z.enum(['ACTIVE', 'PAUSED', 'ENDED']).openapi({ description: 'ENDED with endReason PAID and a null endedAt: nothing is overdue now; the daily run records the end.' }),
    anchorOn: IsoDateSchema,
    startedAt: z.string().datetime(),
    startedBy: z.enum(['person', 'auto']),
    pausedAt: z.string().datetime().nullable(),
    pauseReason: z.enum(COLLECTION_PAUSE_REASONS).nullable(),
    promisedOn: IsoDateSchema.nullable(),
    endedAt: z.string().datetime().nullable(),
    endReason: z.enum(['PAID', 'STOPPED', 'CASE', 'CUSTOMER_ARCHIVED']).nullable(),
    version: z.number().int(),
    nextStep: NextStepSchema.nullable(),
    stepsSent: z.array(z.object({ stage: StageSchema, on: IsoDateSchema })),
  })
  .openapi('CollectionSequence');

const ContactSchema = z
  .object({
    id: z.string().uuid(),
    at: z.string().datetime(),
    channel: z.enum(['whatsapp', 'email', 'copy', 'document_email', 'phone_call', 'in_person', 'letter']),
    stage: StageSchema.nullable(),
    registered: z.boolean().nullable().openapi({ description: 'A letter sent by registered mail.' }),
  })
  .openapi('CollectionContact');

const CustomerCollectionsSchema = z
  .object({
    customerId: z.string().uuid(),
    currencies: z.array(
      z.object({
        currency: CurrencySchema,
        outstanding: z.string().openapi({ description: 'What is overdue now in this currency, a decimal string.' }),
        overdueCount: z.number().int(),
        oldestDueOn: IsoDateSchema.nullable(),
        sequence: SequenceSchema.nullable().openapi({ description: 'The open sequence (or one that ends on this read); null when there is none.' }),
        attempts: z.number().int().openapi({ description: 'Live contacts in this currency: every send and every logged contact.' }),
        contacts: z.array(ContactSchema).openapi({ description: 'The newest 20, newest first. Never the message.' }),
      }),
    ),
  })
  .openapi('CustomerCollections');

const ListItemSchema = z
  .object({
    sequenceId: z.string().uuid(),
    customerId: z.string().uuid(),
    customerName: z.string(),
    currency: CurrencySchema,
    state: z.enum(['ACTIVE', 'PAUSED']),
    stage: StageSchema.nullable().openapi({ description: 'The next step’s stage; null when none is left or it is paused.' }),
    dueOn: IsoDateSchema.nullable(),
    pauseReason: z.enum(COLLECTION_PAUSE_REASONS).nullable(),
    promisedOn: IsoDateSchema.nullable(),
  })
  .openapi('CollectionListItem');

const ListSchema = z.object({ items: z.array(ListItemSchema), nextCursor: z.string().nullable() }).openapi('CollectionList');

const PauseSchema = z
  .object({
    reason: z.enum(COLLECTION_PAUSE_REASONS),
    promisedOn: IsoDateSchema.optional().openapi({ description: `PROMISED only, required: the day the customer promised to pay (after today, within ${PROMISE_MAX_DAYS} days). The sequence resumes the day after it, counting from it.` }),
  })
  .openapi('PauseCollectionRequest');

const ContactAttemptSchema = z
  .object({
    currency: CurrencySchema,
    channel: z.enum(['phone_call', 'in_person', 'letter']),
    on: IsoDateSchema.optional().openapi({ description: `The day of the contact (default today; up to ${CONTACT_BACKDATE_MAX_DAYS} days back). Only today’s can be undone.` }),
    registered: z.boolean().optional().openapi({ description: 'letter only: sent by registered mail.' }),
    stage: StageSchema.optional().openapi({ description: 'The step this contact was (“I called instead”): it must be the next one. Absent: a step that is due is recorded.' }),
    promisedOn: IsoDateSchema.optional().openapi({ description: 'The customer promised to pay by this day: the active sequence pauses until it.' }),
  })
  .openapi('ContactAttemptRequest');

const ContactRecordedSchema = z.object({ id: z.string().uuid(), at: z.string().datetime(), stage: StageSchema.nullable(), sequence: SequenceSchema.nullable() }).openapi('ContactAttemptRecorded');

const ListQuerySchema = z.object({
  state: z.enum(['due', 'active', 'paused']).optional().openapi({ description: 'due: active with a step due today or earlier (the default); active; paused.' }),
  limit: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

export interface CollectionRouteOptions {
  store: LedgerStore;
  events: ServerEvents;
}

type Auth = ReturnType<typeof sessionAuth>;

export function collectionRoutes(options: CollectionRouteOptions): OpenAPIHono<AppEnv> {
  const { store, events } = options;
  const app = new OpenAPIHono<AppEnv>();

  /** The flag and a business profile whose jurisdiction has collection rules; then the policy. */
  async function gate(c: Context<AppEnv>): Promise<{ auth: Auth; policy: EffectivePolicy }> {
    if (!(await collectionsOn(c, store))) throw new ApiError('NOT_FOUND', 'Not found');
    const auth = sessionAuth(c);
    if (!isBusinessProfile(auth.organization)) throw new ApiError('NOT_FOUND', 'Collections are for business profiles', { reason: 'NOT_A_BUSINESS_PROFILE' });
    const policy = await effectivePolicyOf(store, auth.organization.id);
    if (!policy) throw new ApiError('NOT_FOUND', 'Collections are not offered in this profile’s country', { reason: 'COLLECTIONS_NOT_AVAILABLE' });
    return { auth, policy };
  }

  /** Owners, co-owners and bookkeepers (as Remind, MUT-2006). */
  async function actor(c: Context<AppEnv>) {
    const g = await gate(c);
    if (!canIssueOn(g.auth.organization, g.auth.user.id, g.auth.membershipRole)) throw notOwner();
    return g;
  }

  async function customerOf(organizationId: string, customerId: string): Promise<CustomerRecord> {
    const customer = await store.customers.getById(organizationId, customerId);
    if (!customer || customer.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'No such customer');
    return customer;
  }

  const changeCtx = (c: Context<AppEnv>, auth: Auth): ChangeContext => ({ store, events, organization: auth.organization, userId: auth.user.id, requestId: c.get('requestId'), at: c.get('now')() });

  function serializePolicy(policy: EffectivePolicy) {
    const r = policy.record;
    return {
      version: policy.version,
      custom: r !== null && (r.stages !== null || r.minDaysBetweenSteps !== null || r.autoStart),
      autoStart: policy.autoStart,
      stages: policy.stages.map((s) => ({ ...s })),
      minDaysBetweenSteps: policy.minDaysBetweenSteps,
      defaults: { stages: policy.rules.stages.map((s) => ({ ...s })), minDaysBetweenSteps: policy.rules.minDaysBetweenSteps },
    };
  }

  /** A view as the API reads it. An open sequence with nothing overdue reads as ended (PAID); the daily run records it. */
  function serializeView(view: SequenceView) {
    const q = view.sequence;
    const paidNow = q.state !== 'ENDED' && view.overdue.length === 0;
    return {
      id: q.id,
      customerId: q.customerId,
      currency: q.currency as Currency,
      state: paidNow ? ('ENDED' as const) : q.state,
      anchorOn: q.anchorOn,
      startedAt: q.startedAt.toISOString(),
      startedBy: q.startedByUserId ? ('person' as const) : ('auto' as const),
      pausedAt: paidNow ? null : (q.pausedAt?.toISOString() ?? null),
      pauseReason: paidNow ? null : q.pauseReason,
      promisedOn: paidNow ? null : q.promisedOn,
      endedAt: q.endedAt?.toISOString() ?? null,
      endReason: paidNow ? ('PAID' as const) : q.endReason,
      version: q.version,
      nextStep: view.nextStep,
      stepsSent: view.sent,
    };
  }

  function serializeContact(r: CustomerReminderLogRecord) {
    return { id: r.id, at: r.remindedAt.toISOString(), channel: WIRE_OF_CHANNEL[r.channel] as z.infer<typeof ContactSchema>['channel'], stage: r.stage, registered: r.registered };
  }

  /** The open sequence of a customer in a currency, or 404 NO_SEQUENCE. */
  async function openSequence(organization: Organization, customerId: string, currency: string): Promise<CollectionSequenceRecord> {
    const open = (await store.collectionSequences.openOf(organization.id, customerId)).find((q) => q.currency === currency);
    if (!open) throw new ApiError('NOT_FOUND', 'There is no collection for this customer in this currency', { reason: 'NO_SEQUENCE' });
    return open;
  }

  function checkVersion(c: Context<AppEnv>, sequence: CollectionSequenceRecord) {
    const raw = c.req.header('If-Match');
    if (raw === undefined) return;
    const version = Number(raw.trim().replace(/^"|"$/g, ''));
    if (!Number.isInteger(version) || version < 1) throw new ApiError('VALIDATION_FAILED', 'If-Match must be a positive integer version', { field: 'If-Match' });
    if (version !== sequence.version) throw versionMismatch(sequence.version);
  }

  async function bodyOf(c: Context<AppEnv>, organization: Organization, policy: EffectivePolicy, sequence: CollectionSequenceRecord) {
    return serializeView(await viewOf(store, organization, policy, sequence, c.get('now')()));
  }

  // ---- The policy ----------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/collections/policy',
      tags: ['Collections'],
      summary: 'The profile’s collection steps and spacing, over its country’s defaults (MUT-2322)',
      description: 'Everyone on the profile reads it, accountants too. 404 while COLLECTIONS is off; 404 NOT_A_BUSINESS_PROFILE; 404 COLLECTIONS_NOT_AVAILABLE where the country has no collection rules.',
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      responses: { 200: { description: 'The policy', content: { 'application/json': { schema: PolicySchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { policy } = await gate(c);
      return c.json(serializePolicy(policy), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/collections/policy',
      tags: ['Collections'],
      summary: 'Replace the profile’s collection steps, spacing and auto start (MUT-2322, If-Match)',
      description: 'Owners and co-owners (403 ROLE_NOT_PERMITTED otherwise). Null fields go back to the defaults. 422 STAGES_INVALID (order, each once, offsets rising). 409 VERSION_MISMATCH. Sequences already running take the new steps from their next one.',
      security: SESSION_ONLY,
      middleware: [ifMatch()] as const,
      request: { headers: IfMatchHeaderSchema, body: jsonBody(PutPolicySchema) },
      responses: { 200: { description: 'The policy now', content: { 'application/json': { schema: PolicySchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      if (!isOwner(auth)) throw new ApiError('ROLE_NOT_PERMITTED', 'Only the profile’s owners set how customers are chased', { action: 'collections.policy', role: auth.firmRole ?? auth.membershipRole ?? 'ACCOUNTANT' });
      const expected = c.get('expectedVersion');
      const body = c.req.valid('json');
      const problem = body.stages ? stagesProblem(body.stages) : null;
      if (problem) throw new ApiError('VALIDATION_FAILED', problem, { reason: 'STAGES_INVALID', field: 'stages' });
      const keep = policy.record;
      const input: CollectionPolicyInput = { autoStart: body.autoStart, stages: body.stages, minDaysBetweenSteps: body.minDaysBetweenSteps, caseMinDaysOverdue: keep?.caseMinDaysOverdue ?? null, caseMinAmount: keep?.caseMinAmount ?? null, caseMinAttempts: keep?.caseMinAttempts ?? null };
      const result = await store.collectionPolicies.put({ organizationId: auth.organization.id, expectedVersion: expected, policy: input, userId: auth.user.id, at: c.get('now')() });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action: 'collections.policy_changed', entityType: 'collection_policy', entityId: auth.organization.id, metadata: { version: result.record.version, autoStart: body.autoStart, customStages: body.stages !== null }, requestId: c.get('requestId') });
      const updated = await effectivePolicyOf(store, auth.organization.id);
      return c.json(serializePolicy(updated!), 200);
    },
  );

  // ---- The list and a customer's read ----------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/collections',
      tags: ['Collections'],
      summary: 'The profile’s collections: steps due, active or paused (MUT-2322)',
      description: 'One row per customer and currency, oldest started first, no amounts. `due` may return fewer rows than `limit` with a `nextCursor`: keep reading. Everyone on the profile reads it, accountants too.',
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      request: { query: ListQuerySchema },
      responses: { 200: { description: 'The rows', content: { 'application/json': { schema: ListSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      const query = c.req.valid('query');
      const state = query.state ?? 'due';
      const page = await store.collectionSequences.list(auth.organization.id, { states: state === 'paused' ? ['PAUSED'] : ['ACTIVE'] }, { limit: parseLimit(query.limit), cursor: query.cursor ? decodeCursor(query.cursor) : null });
      const now = c.get('now')();
      const steps = await store.customerReminders.stepsOf(auth.organization.id, page.items.map((q) => q.id));
      const views = await Promise.all(page.items.map((q) => viewOf(store, auth.organization, policy, q, now, steps.get(q.id) ?? [])));
      const shown = views.filter((v) => v.overdue.length > 0 && (state !== 'due' || v.nextStep?.due === true));
      const customers = await Promise.all([...new Set(shown.map((v) => v.sequence.customerId))].map((id) => store.customers.getById(auth.organization.id, id)));
      const names = new Map(customers.flatMap((cu) => (cu ? [[cu.id, cu.name] as const] : [])));
      return c.json(
        {
          items: shown.map((v) => ({
            sequenceId: v.sequence.id,
            customerId: v.sequence.customerId,
            customerName: names.get(v.sequence.customerId) ?? '',
            currency: v.sequence.currency as Currency,
            state: v.sequence.state as 'ACTIVE' | 'PAUSED',
            stage: v.nextStep?.stage ?? null,
            dueOn: v.nextStep?.dueOn ?? null,
            pauseReason: v.sequence.pauseReason,
            promisedOn: v.sequence.promisedOn,
          })),
          nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/collections',
      tags: ['Collections'],
      summary: 'A customer’s collections, per currency: what is overdue, the sequence, its next step and the contact log (MUT-2322)',
      description: 'Every currency with something overdue or an open sequence. Never a message. Everyone on the profile reads it, accountants too.',
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      request: { params: CustomerIdParamSchema },
      responses: { 200: { description: 'The customer’s collections', content: { 'application/json': { schema: CustomerCollectionsSchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await gate(c);
      const organization = auth.organization;
      const customer = await customerOf(organization.id, c.req.valid('param').customerId);
      const now = c.get('now')();
      const today = todayIn(organization.timezone, now);
      const [open, overduePage] = await Promise.all([store.collectionSequences.openOf(organization.id, customer.id), store.receivables.list(organization.id, { customerId: customer.id, status: 'OPEN', dueBefore: today }, { limit: 200, cursor: null })]);
      const currencies = [...new Set([...overduePage.items.filter((r) => !r.deletedAt).map((r) => r.currency), ...open.map((q) => q.currency)])].sort();
      const rows = await Promise.all(
        currencies.map(async (currency) => {
          const [items, log] = await Promise.all([overdueItemsOf(store, organization, customer.id, currency, now), store.customerReminders.logOf(organization.id, customer.id, currency)]);
          const sequence = open.find((q) => q.currency === currency) ?? null;
          const view = sequence ? await viewOf(store, organization, policy, sequence, now, log.filter((r) => r.sequenceId === sequence.id)) : null;
          return {
            currency: currency as Currency,
            outstanding: formatMoney({ minor: items.reduce((sum, i) => sum + i.outstandingMinor, 0n), currency: currency as Currency }),
            overdueCount: items.length,
            oldestDueOn: oldestDueOf(items),
            sequence: view ? serializeView(view) : null,
            attempts: log.length,
            contacts: [...log].reverse().slice(0, 20).map(serializeContact),
          };
        }),
      );
      return c.json({ customerId: customer.id, currencies: rows.filter((r) => r.overdueCount > 0 || r.sequence !== null) }, 200);
    },
  );

  // ---- A sequence's changes --------------------------------------------------------------------------------------------

  const sequenceResponses = { 200: { description: 'The sequence now', content: { 'application/json': { schema: SequenceSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/start',
      tags: ['Collections'],
      summary: 'Start chasing a late customer in one currency (MUT-2322)',
      description: 'Counts the steps from the oldest overdue due day. 409 NOTHING_OVERDUE; 409 SEQUENCE_EXISTS (one open per customer and currency; `details.sequenceId`). Owners, co-owners and bookkeepers.',
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema },
      responses: { 201: { description: 'Started', content: { 'application/json': { schema: SequenceSchema } } }, ...notFoundResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      const customer = await customerOf(auth.organization.id, customerId);
      const ctx = changeCtx(c, auth);
      const items = await overdueItemsOf(store, auth.organization, customer.id, currency, ctx.at);
      const oldest = oldestDueOf(items);
      if (oldest === null) throw new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });
      const result = await store.collectionSequences.start({ organizationId: auth.organization.id, customerId: customer.id, currency, anchorOn: oldest, userId: auth.user.id, at: ctx.at });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such customer');
      if (result.kind === 'exists') throw new ApiError('CONFLICT', 'This customer is already being chased in this currency', { reason: 'SEQUENCE_EXISTS', sequenceId: result.record.id });
      await auditSequence(ctx, 'collections.sequence_started', result.record, {});
      events.emit('collection_sequence_started', { trigger: 'owner' });
      return c.json(await bodyOf(c, auth.organization, policy, result.record), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/pause',
      tags: ['Collections'],
      summary: 'Pause a collection: disputed, promised by a day, a payment plan, or another reason (MUT-2322)',
      description: `PROMISED needs \`promisedOn\` (after today, within ${PROMISE_MAX_DAYS} days): the daily run resumes it the day after, counting from that day. Other reasons stay paused until a person resumes. 404 NO_SEQUENCE; 409 SEQUENCE_NOT_ACTIVE; 409 VERSION_MISMATCH with a stale If-Match. Owners, co-owners and bookkeepers.`,
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, headers: IfMatchOptionalSchema, body: jsonBody(PauseSchema) },
      responses: sequenceResponses,
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      const body = c.req.valid('json');
      const ctx = changeCtx(c, auth);
      const sequence = await openSequence(auth.organization, customerId, currency);
      checkVersion(c, sequence);
      if (sequence.state !== 'ACTIVE') throw new ApiError('CONFLICT', 'This collection is not active', { reason: 'SEQUENCE_NOT_ACTIVE' });
      const promisedOn = checkedPromise(body.reason, body.promisedOn ?? null, todayIn(auth.organization.timezone, ctx.at));
      const paused = await pause(ctx, sequence, body.reason, promisedOn);
      return c.json(await bodyOf(c, auth.organization, policy, paused), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/resume',
      tags: ['Collections'],
      summary: 'Resume a paused collection (MUT-2322)',
      description: 'From the next step not yet sent. 404 NO_SEQUENCE; 409 SEQUENCE_NOT_PAUSED; 409 VERSION_MISMATCH. Owners, co-owners and bookkeepers.',
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, headers: IfMatchOptionalSchema },
      responses: sequenceResponses,
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      const ctx = changeCtx(c, auth);
      const sequence = await openSequence(auth.organization, customerId, currency);
      checkVersion(c, sequence);
      if (sequence.state !== 'PAUSED') throw new ApiError('CONFLICT', 'This collection is not paused', { reason: 'SEQUENCE_NOT_PAUSED' });
      const result = await applyPatch(ctx, sequence, { state: 'ACTIVE', pausedAt: null, pauseReason: null, promisedOn: null });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await auditSequence(ctx, 'collections.sequence_resumed', result.record, {});
      events.emit('collection_sequence_resumed', { by: 'owner' });
      return c.json(await bodyOf(c, auth.organization, policy, result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/collections/{currency}/stop',
      tags: ['Collections'],
      summary: 'Stop chasing a customer in one currency (MUT-2322)',
      description: 'Ends the sequence (STOPPED); a new one can be started later. 404 NO_SEQUENCE; 409 VERSION_MISMATCH. Owners, co-owners and bookkeepers.',
      security: SESSION_ONLY,
      request: { params: CurrencyParamSchema, headers: IfMatchOptionalSchema },
      responses: sequenceResponses,
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const { customerId, currency } = c.req.valid('param');
      const ctx = changeCtx(c, auth);
      const sequence = await openSequence(auth.organization, customerId, currency);
      checkVersion(c, sequence);
      const steps = (await store.customerReminders.stepsOf(auth.organization.id, [sequence.id])).get(sequence.id) ?? [];
      const ended = await endSequence(ctx, sequence, 'STOPPED', sentStepsOf(steps, auth.organization.timezone));
      if (!ended) throw versionMismatch((await store.collectionSequences.get(auth.organization.id, sequence.id))?.version ?? sequence.version);
      return c.json(await bodyOf(c, auth.organization, policy, ended), 200);
    },
  );

  // ---- Contacts the person logs ----------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/contact-attempts',
      tags: ['Collections'],
      summary: 'Log a call, a meeting or a letter with a late customer (MUT-2322)',
      description: `One contact-log row (who, when, channel, currency; never what was said). While a step is due it counts as that step (or the one named in \`stage\`, which must be the next: 409 STAGE_NOT_NEXT). \`promisedOn\` pauses the active sequence until that day. Undo today’s through POST /v1/customer-reminders/{reminderId}/undo within 10 seconds. 409 NOTHING_OVERDUE. Owners, co-owners and bookkeepers.`,
      security: SESSION_ONLY,
      request: { params: CustomerIdParamSchema, body: jsonBody(ContactAttemptSchema) },
      responses: { 201: { description: 'Logged', content: { 'application/json': { schema: ContactRecordedSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { auth, policy } = await actor(c);
      const organization = auth.organization;
      const body = c.req.valid('json');
      const customer = await customerOf(organization.id, c.req.valid('param').customerId);
      const ctx = changeCtx(c, auth);
      const today = todayIn(organization.timezone, ctx.at);
      const on = body.on ?? today;
      if (on > today || on < addDays(today, -CONTACT_BACKDATE_MAX_DAYS)) throw new ApiError('VALIDATION_FAILED', `The day is today or up to ${CONTACT_BACKDATE_MAX_DAYS} days back`, { reason: 'CONTACT_DAY_OUT_OF_RANGE', field: 'on' });
      if (body.registered !== undefined && body.channel !== 'letter') throw new ApiError('VALIDATION_FAILED', 'Only a letter is registered', { reason: 'FIELD_NOT_ALLOWED', field: 'registered' });
      const promisedOn = body.promisedOn === undefined ? null : checkedPromise('PROMISED', body.promisedOn, today);
      const items = await overdueItemsOf(store, organization, customer.id, body.currency, ctx.at);
      if (items.length === 0) throw new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });
      const step = await stepOfSend(store, organization, { customerId: customer.id, currency: body.currency, stage: body.stage ?? null, now: ctx.at });
      // A back-dated contact sits at noon of its day in the profile's zone (it can no longer be undone).
      const at = on === today ? ctx.at : new Date(startOfLocalDay(organization.timezone, on).getTime() + 12 * 3_600_000);
      const row = await store.customerReminders.record({
        organizationId: organization.id,
        customerId: customer.id,
        userId: auth.user.id,
        at,
        currency: body.currency,
        channel: CONTACT_CHANNEL_OF_WIRE[body.channel]!,
        messageLanguage: 'ar',
        receivableIds: items.map((i) => i.receivable.id),
        ...(body.channel === 'letter' ? { registered: body.registered ?? false } : {}),
        ...(step ? { sequenceId: step.sequence.id, stage: step.stage } : {}),
      });
      if (!row) throw new ApiError('NOT_FOUND', 'No such customer');
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: auth.user.id, action: 'collections.attempt_logged', entityType: 'customer', entityId: customer.id, metadata: { currency: body.currency, channel: body.channel, ...(step ? { stage: step.stage } : {}) }, requestId: c.get('requestId') });
      events.emit('collection_attempt_logged', { channel: body.channel });
      // A promise pauses the active sequence until that day.
      const open = (await store.collectionSequences.openOf(organization.id, customer.id)).find((q) => q.currency === body.currency) ?? null;
      const after = promisedOn !== null && open?.state === 'ACTIVE' ? await pause(ctx, open, 'PROMISED', promisedOn) : open;
      const view = after ? await viewOf(store, organization, policy, after, ctx.at) : null;
      return c.json({ id: row.id, at: row.remindedAt.toISOString(), stage: row.stage, sequence: view ? serializeView(view) : null }, 201);
    },
  );

  /** A promise day after today and within PROMISE_MAX_DAYS; only with PROMISED (422 otherwise). */
  function checkedPromise(reason: (typeof COLLECTION_PAUSE_REASONS)[number], promisedOn: IsoDate | null, today: IsoDate): IsoDate | null {
    if (reason !== 'PROMISED') {
      if (promisedOn !== null) throw new ApiError('VALIDATION_FAILED', 'Only a promise has a day', { reason: 'FIELD_NOT_ALLOWED', field: 'promisedOn' });
      return null;
    }
    if (promisedOn === null) throw new ApiError('VALIDATION_FAILED', 'Say the day they promised to pay', { reason: 'REQUIRED', field: 'promisedOn' });
    if (promisedOn <= today || promisedOn > addDays(today, PROMISE_MAX_DAYS)) throw new ApiError('VALIDATION_FAILED', `The promised day is after today and within ${PROMISE_MAX_DAYS} days`, { reason: 'PROMISE_OUT_OF_RANGE', field: 'promisedOn' });
    return promisedOn;
  }

  async function pause(ctx: ChangeContext, sequence: CollectionSequenceRecord, reason: (typeof COLLECTION_PAUSE_REASONS)[number], promisedOn: IsoDate | null): Promise<CollectionSequenceRecord> {
    const result = await applyPatch(ctx, sequence, { state: 'PAUSED', pausedAt: ctx.at, pauseReason: reason, promisedOn });
    if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
    if (result.kind === 'stale') throw versionMismatch(result.record.version);
    await auditSequence(ctx, 'collections.sequence_paused', result.record, { reason });
    events.emit('collection_sequence_paused', { reason: reason.toLowerCase() });
    return result.record;
  }

  return app;
}
