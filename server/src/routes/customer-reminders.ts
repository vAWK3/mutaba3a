import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { featureOn } from '../feature-grants.js';
import type { Context } from 'hono';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { sessionAuth, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { DOCUMENT_LANGUAGES, type DocumentLanguage } from '../issuing/labels.js';
import type { Currency } from '../money.js';
import { canIssueOn, notOwner } from '../personal-profile.js';
import type { RateLimiter } from '../rate-limit.js';
import {
  askFirst,
  CHANNEL_OF_WIRE,
  contactOf,
  daysLateBucket,
  itemsBucket,
  overdueItemsOf,
  REMINDER_UNDO_WINDOW_MS,
  serializeDraftItem,
  WIRE_OF_CHANNEL,
} from '../reminders/customer-reminder.js';
import type { ServerEvents } from '../analytics/server-events.js';
import type { CustomerRecord, LedgerStore } from '../repositories/ports.js';
import { CurrencySchema, CustomerIdParamSchema, ErrorEnvelopeSchema, IsoDateSchema } from '../schemas.js';
import { ensureLiveLink, statementLinkToken, statementLinkUrl } from '../statements/links.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { prevLinkOf, recordPayOnLink, resolveForSend, waysToPayApply } from '../pay-methods/send.js';
import { isQuiet } from '../collections/engine.js';
import { collectionsOn } from '../collections/flag.js';
import { effectivePolicyOf } from '../collections/policy.js';
import { COLLECTION_STAGES } from '../collections/records.js';
import { stepOfSend } from '../collections/steps.js';
import { idempotentWhenKeyed } from '../idempotency.js';

/**
 * MUT-2006 (epic MUT-2005, amends ADR-630 d7): remind a customer about overdue amounts. A draft (the overdue items in one
 * currency, the contact, the live statement link), a record of the send, an Undo for ten seconds, and the dated history.
 * The text of the message is the client's: it never reaches the server. Dark behind CUSTOMER_REMINDERS (404 off).
 */
export interface CustomerReminderRouteOptions {
  store: LedgerStore;
  settings: SessionSettings;
  /** Drafts per person per hour (REMINDER_DRAFT_POLICY). */
  draftLimiter: RateLimiter;
  events: ServerEvents;
}

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const LanguageSchema = z.enum(DOCUMENT_LANGUAGES);

const PayMethodIdsSchema = z
  .array(z.string().uuid())
  .max(6)
  .nullable()
  .openapi({ description: 'MUT-2275. This send’s ticked ways to pay (ids from /v1/pay-methods); `[]` shows none, null or absent follows the customer, then the business. Ignored while HOW_TO_PAY is off.' });

const OwnerPayMethodSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(['BANK_TRANSFER', 'PAY_LINK', 'PHONE', 'OFFICE', 'CHEQUE', 'CASH']),
    bankName: z.string().nullable().optional(),
    last4: z.string().nullable().optional(),
    urlHost: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    payee: z.string().nullable().optional(),
  })
  .openapi('OwnerPayMethod');

/** MUT-2322: a collection step this send is (ignored while COLLECTIONS is off, so the shipped phone's bodies are unchanged). */
const StepFields = {
  stage: z.enum(COLLECTION_STAGES).optional().openapi({ description: 'MUT-2322 (COLLECTIONS). The collection step this send is: it must be the sequence’s next one (409 STAGE_NOT_NEXT). Absent: a step that is due is recorded anyway.' }),
  sequenceId: z.string().uuid().optional().openapi({ description: 'MUT-2322 (COLLECTIONS). The active sequence the client read; 409 SEQUENCE_NOT_ACTIVE when it is not the open active one.' }),
};

const DraftRequestSchema = z
  .object({
    ...StepFields,
    currency: CurrencySchema,
    language: LanguageSchema.optional().openapi({ description: 'The language of the message and of the statement link the draft makes. Default: ar.' }),
    payMethodIds: PayMethodIdsSchema.optional(),
  })
  .openapi('CustomerReminderDraftRequest');

const DraftItemSchema = z.object({
  receivableId: z.string().uuid(),
  documentType: z.string().nullable().openapi({ description: 'The issued document of this Owed, when it has one.' }),
  documentNumber: z.string().nullable(),
  dueDate: IsoDateSchema,
  daysLate: z.number().int(),
  outstanding: z.string().openapi({ description: 'A decimal string in the draft’s currency.' }),
});

const DraftSchema = z
  .object({
    customerName: z.string(),
    contact: z.object({ email: z.string().nullable(), whatsapp: z.string().nullable().openapi({ description: 'International digits for wa.me, or null for a local number.' }) }),
    language: LanguageSchema,
    currency: CurrencySchema,
    items: z.array(DraftItemSchema),
    statementUrl: z.string(),
    lastRemindedAt: z.string().datetime().nullable(),
    lastChannel: z.enum(['whatsapp', 'email', 'copy', 'document_email']).nullable(),
    askFirst: z.boolean().openapi({ description: 'True when this customer was reminded in this currency in the last 7 days: the client asks before sending another.' }),
    payMethods: z.array(OwnerPayMethodSchema).optional().openapi({ description: 'MUT-2275. The same ways as objects (kind and a short label: bank name and last 4 of the account, the payment link’s host, the cheque payee, the office’s city; never a full number), what the link will show. Absent while HOW_TO_PAY is off.' }),
    payMethodsSource: z.enum(['request', 'customer', 'business', 'none']).optional().openapi({ description: 'MUT-2275. Where they came from: this send’s ticks, the customer’s own choice, the business’s defaults, or none.' }),
    payMethodIds: z.array(z.string().uuid()).optional().openapi({ description: 'MUT-2275. The ways to pay this send would show (this send’s ticks, else the customer’s, else the business’s), in the business’s order. Absent while HOW_TO_PAY is off and on personal profiles. Non-empty: the message gains its one “View and pay” line.' }),
    stage: z.enum(COLLECTION_STAGES).nullable().optional().openapi({ description: 'MUT-2322 (COLLECTIONS). The collection step this send would record (the one asked for, or the one due); null: a plain reminder. Absent while COLLECTIONS is off.' }),
    sequenceId: z.string().uuid().nullable().optional(),
    deadlineOn: IsoDateSchema.nullable().optional().openapi({ description: 'MUT-2322. The pay-by day the step’s message names (final and pre-legal); null otherwise.' }),
    quietNow: z.boolean().optional().openapi({ description: 'MUT-2322. True inside the profile’s quiet hours (its zone): the client asks before handing the message off. Absent while COLLECTIONS is off.' }),
  })
  .openapi('CustomerReminderDraft');

const RecordRequestSchema = z
  .object({
    ...StepFields,
    currency: CurrencySchema,
    channel: z.enum(['whatsapp', 'email', 'copy', 'document_email']),
    language: LanguageSchema.optional(),
    receivableIds: z.array(z.string().uuid()).max(50).optional().openapi({ description: 'The Owed the message listed. Default: everything overdue now in the currency.' }),
    payMethodIds: PayMethodIdsSchema.optional(),
    surface: z.enum(['portal', 'ios', 'android']).optional(),
  })
  .openapi('CustomerReminderRecordRequest');

const RecordedSchema = z
  .object({ id: z.string().uuid(), remindedAt: z.string().datetime(), stage: z.enum(COLLECTION_STAGES).nullable().optional().openapi({ description: 'MUT-2322. The collection step recorded; null: a plain reminder. Absent while COLLECTIONS is off.' }) })
  .openapi('CustomerReminderRecorded');

const HistorySchema = z
  .object({
    items: z.array(z.object({ id: z.string().uuid(), currency: CurrencySchema, channel: z.enum(['whatsapp', 'email', 'copy', 'document_email']), remindedAt: z.string().datetime(), count: z.number().int() })),
  })
  .openapi('CustomerReminderHistory');

const ReminderIdParamSchema = z.object({ reminderId: z.string().uuid() });

export function customerReminderRoutes(options: CustomerReminderRouteOptions): OpenAPIHono<AppEnv> {
  const { store, settings, draftLimiter, events } = options;
  const app = new OpenAPIHono<AppEnv>();

  /** The flag, then the role: owners, co-owners and bookkeepers; an accountant or a submitter reads nothing here. */
  async function gate(c: Context<AppEnv>) {
    if (!(await featureOn(c, store, 'customer_reminders'))) throw new ApiError('NOT_FOUND', 'Not found');
    const auth = sessionAuth(c);
    if (!canIssueOn(auth.organization, auth.user.id, auth.membershipRole)) throw notOwner();
    return auth;
  }

  async function customerOf(organizationId: string, customerId: string): Promise<CustomerRecord> {
    const customer = await store.customers.getById(organizationId, customerId);
    if (!customer || customer.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'No such customer');
    return customer;
  }

  const nothingOverdue = () => new ApiError('CONFLICT', 'Nothing is overdue in this currency', { reason: 'NOTHING_OVERDUE' });

  /** MUT-2322: a draft's collection fields: the step it would record, its pay-by day, and whether it is quiet now. */
  async function draftStepOf(organization: Parameters<typeof stepOfSend>[1], customerId: string, body: { currency: string; stage?: (typeof COLLECTION_STAGES)[number] | undefined; sequenceId?: string | undefined }, now: Date) {
    const step = await stepOfSend(store, organization, { customerId, currency: body.currency, stage: body.stage ?? null, sequenceId: body.sequenceId ?? null, now });
    const policy = step?.policy ?? (await effectivePolicyOf(store, organization.id));
    const next = step?.view.nextStep ?? null;
    return { stage: step?.stage ?? null, sequenceId: step?.sequence.id ?? null, deadlineOn: next?.deadlineOn ?? null, quietNow: policy ? isQuiet(policy.rules.quietHours, organization.timezone, now) : false };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/reminders/draft',
      tags: ['Customers'],
      summary: 'The facts of a payment reminder: overdue items in one currency, the contact and the statement link (MUT-2006)',
      description:
        'Owners, co-owners and bookkeepers; 404 while CUSTOMER_REMINDERS is off. MUT-2275: with HOW_TO_PAY, `payMethods` and `payMethodsSource` say what the link will show for this send (422 PAY_METHOD_UNKNOWN, 409 BANK_SHARE_NOT_CONFIRMED for a bad tick). Reuses the customer’s live statement link in the currency, or makes one in `language`. 409 NOTHING_OVERDUE when nothing is overdue in that currency. 429 after 30 drafts per person per hour. Writes nothing else; the message is the client’s.',
      security: SESSION_ONLY,
      request: { params: CustomerIdParamSchema, body: jsonBody(DraftRequestSchema) },
      responses: { 200: { description: 'The draft', content: { 'application/json': { schema: DraftSchema } } }, 409: { description: 'NOTHING_OVERDUE', content: { 'application/json': { schema: ErrorEnvelopeSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = await gate(c);
      const body = c.req.valid('json');
      const customer = await customerOf(organization.id, c.req.valid('param').customerId);
      const now = c.get('now')();
      const budget = await draftLimiter.check(`customer-reminder-draft:${user.id}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many reminders; try again later', { retryAfterSeconds: budget.retryAfterSeconds });
      }
      const items = await overdueItemsOf(store, organization, customer.id, body.currency, now);
      if (items.length === 0) throw nothingOverdue();
      const language: DocumentLanguage = body.language ?? 'ar';
      const { link } = await ensureLiveLink(store, settings.pepper, { organizationId: organization.id, customerId: customer.id, currency: body.currency, language, userId: user.id, at: now });
      const last = (await store.customerReminders.lastByCurrency(organization.id, customer.id)).get(body.currency) ?? null;
      // MUT-2275: what this send would show, so the Remind drawer can tick and the message knows whether to carry its line. Writes nothing.
      const resolved = (await waysToPayApply(store, organization, c.get('howToPay'))) ? await resolveForSend(store, organization, customer.id, body.payMethodIds) : null;
      // MUT-2322: with COLLECTIONS, the step this send would record, its pay-by day and whether it is quiet now. Writes nothing.
      const collections = (await collectionsOn(c, store)) ? await draftStepOf(organization, customer.id, body, now) : null;
      return c.json(
        {
          ...(resolved ? { payMethodIds: resolved.ids, payMethods: resolved.methods, payMethodsSource: resolved.source } : {}),
          ...(collections ?? {}),
          customerName: customer.name,
          contact: contactOf(customer),
          language,
          currency: body.currency,
          items: items.map((i) => serializeDraftItem(i, body.currency as Currency)),
          statementUrl: statementLinkUrl(setupLinkOrigin(settings.portalOrigin, c.req.url), statementLinkToken(settings.pepper, link.id)),
          lastRemindedAt: last?.remindedAt.toISOString() ?? null,
          lastChannel: last ? (WIRE_OF_CHANNEL[last.channel] as 'whatsapp' | 'email' | 'copy' | 'document_email') : null,
          askFirst: askFirst(last?.remindedAt ?? null, now),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/reminders',
      tags: ['Customers'],
      summary: 'Record that the person reminded a customer (MUT-2006)',
      description:
        'Writes one dated history row (who, when, channel, currency, the Owed listed, the message language) and moves the customer’s latest reminder, which Home’s 3-day hide reads. Never the message. MUT-2275: with HOW_TO_PAY, `payMethodIds` (this send’s ticks; null or absent follows the customer, then the business) and the message language are stored on the live link with a 60-day window, and Undo puts the link back; 422 PAY_METHOD_UNKNOWN, 409 BANK_SHARE_NOT_CONFIRMED for a bad tick. 409 NOTHING_OVERDUE. Owners, co-owners and bookkeepers; 404 while CUSTOMER_REMINDERS is off. Send an optional `Idempotency-Key` to make a retry safe (MUT-2389): the same key and body replays the first answer and writes nothing; the same key with another body is 422 IDEMPOTENCY_KEY_REUSED.',
      security: SESSION_ONLY,
      middleware: [idempotentWhenKeyed(store, 'customer_reminders.record')] as const,
      request: { params: CustomerIdParamSchema, body: jsonBody(RecordRequestSchema) },
      responses: { 201: { description: 'Recorded', content: { 'application/json': { schema: RecordedSchema } } }, 409: { description: 'NOTHING_OVERDUE', content: { 'application/json': { schema: ErrorEnvelopeSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = await gate(c);
      const body = c.req.valid('json');
      const customer = await customerOf(organization.id, c.req.valid('param').customerId);
      const now = c.get('now')();
      const items = await overdueItemsOf(store, organization, customer.id, body.currency, now);
      if (items.length === 0) throw nothingOverdue();
      const listed = body.receivableIds ? items.filter((i) => body.receivableIds!.includes(i.receivable.id)) : items;
      const last = (await store.customerReminders.lastByCurrency(organization.id, customer.id)).get(body.currency) ?? null;
      // MUT-2322: with COLLECTIONS, the step this send records (checked before anything is written).
      const withSteps = await collectionsOn(c, store);
      const step = withSteps ? await stepOfSend(store, organization, { customerId: customer.id, currency: body.currency, stage: body.stage ?? null, sequenceId: body.sequenceId ?? null, now }) : null;
      // MUT-2275: this send's ways to pay and language go onto the customer's live link for the currency (the latest send wins). Checked first, so a refused tick writes nothing.
      const language: DocumentLanguage = body.language ?? 'ar';
      const applies = await waysToPayApply(store, organization, c.get('howToPay'));
      const link = applies ? (await ensureLiveLink(store, settings.pepper, { organizationId: organization.id, customerId: customer.id, currency: body.currency, language, userId: user.id, at: now })).link : null;
      if (applies) await resolveForSend(store, organization, customer.id, body.payMethodIds);
      const row = await store.customerReminders.record({
        organizationId: organization.id,
        customerId: customer.id,
        userId: user.id,
        at: now,
        currency: body.currency,
        channel: CHANNEL_OF_WIRE[body.channel]!,
        messageLanguage: language,
        receivableIds: listed.map((i) => i.receivable.id),
        ...(link ? { prevLink: prevLinkOf(link) } : {}),
        ...(step ? { sequenceId: step.sequence.id, stage: step.stage } : {}),
      });
      if (!row) throw new ApiError('NOT_FOUND', 'No such customer');
      const payIds = link ? await recordPayOnLink(store, organization, link, { requested: body.payMethodIds, language, now }) : null;
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'customer.reminded', entityType: 'customer', entityId: customer.id, metadata: { currency: body.currency, channel: body.channel }, requestId: c.get('requestId') });
      events.emit('customer_reminded', {
        channel: body.channel,
        items_bucket: itemsBucket(listed.length),
        days_late_bucket: daysLateBucket(Math.max(0, ...listed.map((i) => i.daysLate))),
        is_repeat: last !== null,
        // MUT-2274 / MUT-2275: whether the link this reminder carries shows at least one way to pay.
        has_pay_methods: payIds !== null && payIds.length > 0,
      });
      if (step) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'collections.step_sent', entityType: 'collection_sequence', entityId: step.sequence.id, metadata: { currency: body.currency, stage: step.stage }, requestId: c.get('requestId') });
        events.emit('collection_step_sent', { stage: step.stage, channel: body.channel, days_late_bucket: daysLateBucket(Math.max(0, ...listed.map((i) => i.daysLate))), is_manual_remind: step.auto });
      }
      return c.json({ id: row.id, remindedAt: row.remindedAt.toISOString(), ...(withSteps ? { stage: step?.stage ?? null } : {}) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customer-reminders/{reminderId}/undo',
      tags: ['Customers'],
      summary: 'Undo a recorded reminder within ten seconds (MUT-2006)',
      description: 'The sheet’s Undo after Copy. The person’s own reminder only; 409 REMINDER_UNDO_EXPIRED after the window. The customer’s latest falls back to the previous one.',
      security: SESSION_ONLY,
      request: { params: ReminderIdParamSchema },
      responses: { 204: { description: 'Undone' }, 409: { description: 'REMINDER_UNDO_EXPIRED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = await gate(c);
      const done = await store.customerReminders.undo({ organizationId: organization.id, id: c.req.valid('param').reminderId, userId: user.id, at: c.get('now')(), windowMs: REMINDER_UNDO_WINDOW_MS });
      if (!done) throw new ApiError('CONFLICT', 'This reminder can no longer be undone', { reason: 'REMINDER_UNDO_EXPIRED' });
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/reminders',
      tags: ['Customers'],
      summary: 'The reminders sent to a customer, newest first (MUT-2006)',
      description: 'Up to 20, undone ones left out; `currency` narrows. For the customer page’s collapsed list.',
      security: SESSION_ONLY,
      request: { params: CustomerIdParamSchema, query: z.object({ currency: CurrencySchema.optional() }) },
      responses: { 200: { description: 'The history', content: { 'application/json': { schema: HistorySchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = await gate(c);
      const customer = await customerOf(organization.id, c.req.valid('param').customerId);
      const rows = await store.customerReminders.history(organization.id, customer.id, { ...(c.req.valid('query').currency ? { currency: c.req.valid('query').currency as string } : {}), limit: 20 });
      return c.json({ items: rows.map((r) => ({ id: r.id, currency: r.currency as Currency, channel: WIRE_OF_CHANNEL[r.channel] as 'whatsapp' | 'email' | 'copy' | 'document_email', remindedAt: r.remindedAt.toISOString(), count: r.receivableIds.length })) }, 200);
    },
  );

  return app;
}
